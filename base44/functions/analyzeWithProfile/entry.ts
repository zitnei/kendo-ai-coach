import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

Deno.serve(async (req) => {
  let analysisId = null;
  let base44;
  try {
    base44 = createClientFromRequest(req);

    const { analysis_id, video_url, player_profile, reference_video_id } = await req.json();
    analysisId = analysis_id;
    if (!analysis_id || !video_url) {
      return Response.json({ error: 'Missing required fields' }, { status: 400 });
    }

    await base44.asServiceRole.entities.Analysis.update(analysis_id, { status: 'processing' });

    // Only use training-category reference videos in the analysis
    let referenceVideoUrl = null;
    let usedReferenceVideoId = reference_video_id || null;
    if (reference_video_id) {
      try {
        const refVideo = await base44.asServiceRole.entities.ReferenceVideo.get(reference_video_id);
        if (refVideo && refVideo.category === 'training') {
          referenceVideoUrl = refVideo.video_url;
        }
      } catch { /* reference video not found — proceed without it */ }
    }
    // If no reference video selected, use LLM to find the best matching training video
    if (!referenceVideoUrl) {
      try {
        const trainingVideos = await base44.asServiceRole.entities.ReferenceVideo.filter({ category: 'training' });
        if (trainingVideos && trainingVideos.length > 0) {
          // Build a list of training videos with their metadata for the LLM to choose from
          const videoOptions = trainingVideos.map((v, i) => ({
            index: i,
            id: v.id,
            title: v.title || '',
            description: v.description || '',
            master_name: v.master_name || '',
            technique_type: v.technique_type || '',
            grade: v.grade || ''
          }));

          const matchResult = await base44.asServiceRole.integrations.Core.InvokeLLM({
            prompt: `添付された動画の剣道の動きを観察し、以下のトレーニング動画リストの中から最も適したお手本動画を1つ選んでください。

【選手の動画の内容】
動画を観察して、どのような技（面・小手・胴・突き）を打っているか、どのような場面（試合・練習）かを判断してください。

【トレーニング動画リスト】
${JSON.stringify(videoOptions, null, 2)}

選手の動画の内容（打っている技、場面）に最も近いお手本動画のindex番号を選んでください。
必ずリストの中から1つ選んでください。`,
            file_urls: [video_url],
            model: 'gemini_3_1_pro',
            response_json_schema: {
              type: 'object',
              properties: {
                selected_index: { type: 'number' },
                reason: { type: 'string' }
              }
            }
          });

          const selectedIndex = matchResult?.selected_index;
          if (selectedIndex != null && selectedIndex >= 0 && selectedIndex < trainingVideos.length) {
            referenceVideoUrl = trainingVideos[selectedIndex].video_url;
            usedReferenceVideoId = trainingVideos[selectedIndex].id;
          } else {
            // Fallback: pick first training video
            referenceVideoUrl = trainingVideos[0].video_url;
            usedReferenceVideoId = trainingVideos[0].id;
          }
        }
      } catch { /* proceed without reference video */ }
    }

    // Save the used reference video ID so the detail page can display it
    if (usedReferenceVideoId) {
      try {
        await base44.asServiceRole.entities.Analysis.update(analysis_id, { reference_video_id: usedReferenceVideoId });
      } catch { /* ignore update failure */ }
    }

    const giItems = ['構え', '足さばき', '打突フォーム', '間合い', '攻め', '残心', '技の選択'];
    const taiItems = ['持久力', '瞬発力', '移動速度', '疲労度', '姿勢維持能力', '反応速度'];
    const shinItems = ['集中力', '冷静さ', '積極性', '攻撃性', '判断力', '忍耐力', 'プレッシャー耐性', '自信', '闘争心', '継続力', 'リーダーシップ', '自己管理能力'];

    const profileText = player_profile
      ? `【選手プロフィール】
名前: ${player_profile.name || ''}
年齢: ${player_profile.age || '不明'}歳
性別: ${player_profile.gender === 'male' ? '男性' : '女性'}
身長: ${player_profile.height_cm || '不明'}cm
体重: ${player_profile.weight_kg || '不明'}kg
BMI: ${player_profile.bmi || '不明'}
段位: ${player_profile.kendo_grade || '不明'}
経験年数: ${player_profile.experience_years || '不明'}年
利き手: ${player_profile.dominant_hand === 'right' ? '右' : '左'}
得意な技: ${player_profile.strengths || '特になし'}
課題: ${player_profile.weaknesses || '特になし'}
怪我の履歴: ${player_profile.injury_history || 'なし'}`
      : '【選手プロフィール】登録なし';

    // Step 1: Detect age category from the original uploaded MP4 video
    const ageDetectionResult = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: `添付された動画から、剣道をしている人（防具を着けている、または竹刀を持って剣道の動きをしている人）を特定し、その人が「大人」か「子供（小学生以下）」かを判定してください。

【重要】
- 剣道をしている人のみを対象としてください。防具（面・小手・胴）を着けている、または竹刀を持って剣道の動作（素振り、打突、構えなど）をしている人物のみを判定対象とします。
- 動画に複数人が映っている場合でも、剣道をしている人物のみを考慮してください。

【子供の判定基準】動画内に大人が映っていなくても、以下の特徴から子供かどうかを判定できます：
- 頭の大きさに対する体の比率（子供は頭が体に対して相対的に大きい）
- 四肢の長さに対する胴体の比率（子供は胴体に対して四肢が短い）
- 防具（面・小手・胴）が体に対して大きく見える、またはブカブカに見える
- 竹刀が体に対して相対的に長く見える
- 全体的な体格の小ささ、筋肉量の少なさ
- 手足の短さ、関節の細さ
- 動きの未発達さ（幼い歩き方、バランスの取り方など）

動画内に大人がいない場合（小学生同士の試合など）は、上記の身体的特徴から判断してください。
体格が小さく、防具が大きく見える、頭が相対的に大きい等の特徴があれば「子供」と判定してください。

判定結果とその理由を日本語で答えてください。`,
      file_urls: [video_url],
      model: 'gemini_3_1_pro',
      response_json_schema: {
        type: 'object',
        properties: {
          age_category: { type: 'string', enum: ['adult', 'child'] },
          reason: { type: 'string' }
        }
      }
    });

    const ageCategory = ageDetectionResult?.age_category === 'child' ? 'child' : 'adult';
    const ageCategoryLabel = ageCategory === 'child' ? '子供（小学生以下）' : '大人';
    const ageDetectionReason = ageDetectionResult?.reason || '';

    // Save age category early so it's visible even if analysis fails later
    try {
      await base44.asServiceRole.entities.Analysis.update(analysis_id, { age_category: ageCategory });
    } catch { /* ignore */ }

    const strictnessInstruction = ageCategory === 'child'
      ? `【重要：厳しい評価モード】
この選手は子供（小学生以下）と判定されました。子供の選手に対しては特に厳しい基準で評価してください。
小学生の剣道指導では、基本的な構え、足さばき、礼儀作法、安全意識を徹底的に指導することが重要です。
甘い評価はせず、技術的な課題を率直に指摘し、基礎固めの必要性を強調してください。
スコアは厳しめにつけてください（例：完璧でない限り70点を超えないように）。`
      : `この選手は大人と判定されました。大人の選手として期待されるレベルを基準に評価してください。`;

    const referenceInstruction = referenceVideoUrl
      ? `添付された動画のうち、最初の動画が選手の動画、2番目の動画がお手本（トレーニング）動画です。お手本動画と比較しながら、選手の動きを「心技体」の3カテゴリで分析し、各項目を0-100点でスコア化してください。お手本との違いを具体的に指摘してください。`
      : `添付された動画の剣道の動きを「心技体」の3カテゴリで分析し、各項目を0-100点でスコア化してください。`;

    const analysisPrompt = `あなたは剣道の専門コーチであり、スポーツ科学（野球・サッカーのデータ分析手法を含む）に精通しています。
${referenceInstruction}

${profileText}

【年齢カテゴリー判定結果】${ageCategoryLabel}
判定理由: ${ageDetectionReason}

${strictnessInstruction}

上記プロフィールと年齢カテゴリーを考慮して、選手の体格・年齢・経験に応じた現実的な評価を行ってください。
動画の内容をしっかり観察し、動画から読み取れる具体的な根拠に基づいて評価してください。

【技（フォーム・技術）】${giItems.join('、')}
【体（フィジカル）】${taiItems.join('、')}
【心（メンタル）】${shinItems.join('、')}

各項目について：
- 0-100点のスコア（動画の実際の動きに基づくこと）
- 動画から読み取れる具体的な根拠を含めたコメント

各カテゴリの総合スコアも算出してください。
全体的な評価と練習アドバイスを日本語で書いてください。`;

    const fileList = referenceVideoUrl ? [video_url, referenceVideoUrl] : [video_url];

    const analysisResult = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: analysisPrompt,
      file_urls: fileList,
      model: 'gemini_3_1_pro',
      response_json_schema: {
        type: 'object',
        properties: {
          gi: { type: 'object', properties: {
            score: { type: 'number' },
            items: { type: 'array', items: { type: 'object', properties: {
              name: { type: 'string' }, score: { type: 'number' }, comment: { type: 'string' }
            } } }
          } },
          tai: { type: 'object', properties: {
            score: { type: 'number' },
            items: { type: 'array', items: { type: 'object', properties: {
              name: { type: 'string' }, score: { type: 'number' }, comment: { type: 'string' }
            } } }
          } },
          shin: { type: 'object', properties: {
            score: { type: 'number' },
            items: { type: 'array', items: { type: 'object', properties: {
              name: { type: 'string' }, score: { type: 'number' }, comment: { type: 'string' }
            } } }
          } },
          overall: { type: 'string' },
          advice: { type: 'string' }
        }
      }
    });

    const giScore = analysisResult.gi?.score ?? 50;
    const taiScore = analysisResult.tai?.score ?? 50;
    const shinScore = analysisResult.shin?.score ?? 50;
    const totalScore = Math.round((giScore + taiScore + shinScore) / 3);

    const scoreDetails = {
      total_score: totalScore,
      categories: [
        { name: '技（フォーム・技術）', key: 'gi', score: giScore, items: analysisResult.gi?.items || [] },
        { name: '体（フィジカル）', key: 'tai', score: taiScore, items: analysisResult.tai?.items || [] },
        { name: '心（メンタル）', key: 'shin', score: shinScore, items: analysisResult.shin?.items || [] }
      ]
    };

    // Generate personalized practice menu
    const lowestItems = [];
    for (const cat of scoreDetails.categories) {
      for (const item of (cat.items || [])) {
        lowestItems.push({ ...item, category: cat.key });
      }
    }
    lowestItems.sort((a, b) => a.score - b.score);
    const weakAreas = lowestItems.slice(0, 5).map(i => `${i.name}（${i.score}点）`);

    const menuPrompt = `あなたは剣道のコーチであり、スポーツ科学の専門家です。
以下の分析結果と選手プロフィールに基づいて、パーソナライズされた練習メニューを提案してください。

${profileText}

【年齢カテゴリー】${ageCategoryLabel}

【分析結果サマリー】
総合スコア: ${totalScore}/100
技: ${giScore}/100、体: ${taiScore}/100、心: ${shinScore}/100

【特に改善が必要な項目（下位5項目）】
${weakAreas.join('\n')}

【全分析データ】
${JSON.stringify(scoreDetails, null, 2)}

以下を含む練習メニューを作成してください：
1. focus_areas: 重点改善エリア（3-5個の文字列配列）
2. drills: おすすめ練習ドリル（配列、各ドリルにname, description, category["技"|"体"|"心"], priority["high"|"medium"|"low"], sets, frequency["daily"|"3x_week"|"2x_week"|"weekly"]を含む）
3. weekly_schedule: 週間スケジュール（配列、各dayとactivityを含む、月〜日曜）
4. advice: コーチからの総合アドバイス（プロフィールを踏まえた具体的な文章）

選手の体格・年齢・経験に合わせて現実的なメニューにしてください。`;

    const menuResult = await base44.asServiceRole.integrations.Core.InvokeLLM({
      prompt: menuPrompt,
      model: 'gemini_3_1_pro',
      response_json_schema: {
        type: 'object',
        properties: {
          focus_areas: { type: 'array', items: { type: 'string' } },
          drills: { type: 'array', items: { type: 'object', properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            category: { type: 'string' },
            priority: { type: 'string' },
            sets: { type: 'string' },
            frequency: { type: 'string' }
          } } },
          weekly_schedule: { type: 'array', items: { type: 'object', properties: {
            day: { type: 'string' },
            activity: { type: 'string' }
          } } },
          advice: { type: 'string' }
        }
      }
    });

    const aiComment = `【総合評価】\n${analysisResult.overall || ''}\n\n【練習アドバイス】\n${analysisResult.advice || ''}`;

    await base44.asServiceRole.entities.Analysis.update(analysis_id, {
      status: 'completed',
      age_category: ageCategory,
      total_score: totalScore,
      shin_score: shinScore,
      gi_score: giScore,
      tai_score: taiScore,
      score_details: JSON.stringify(scoreDetails),
      ai_comment: aiComment,
      practice_menu: JSON.stringify(menuResult),
    });

    return Response.json({
      success: true,
      analysis_id,
      total_score: totalScore,
      gi_score: giScore,
      tai_score: taiScore,
      shin_score: shinScore,
    });

  } catch (error) {
    if (analysisId && base44) {
      try {
        await base44.asServiceRole.entities.Analysis.update(analysisId, {
          status: 'error',
          error_message: error.message,
        });
      } catch { /* ignore update failure */ }
    }
    return Response.json({ error: error.message }, { status: 500 });
  }
});