import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Loader2, ArrowLeft, MessageSquare, Ruler, Brain } from 'lucide-react';
import { Button } from '@/components/ui/button';
import FaceCloseup from '@/components/kendo/FaceCloseup';
import AnalysisReferences from '@/components/kendo/AnalysisReferences';
import MatchAnalysisSection from '@/components/kendo/MatchAnalysisSection';
import VisibilitySection from '@/components/kendo/VisibilitySection';
import PlayerCountsSection from '@/components/kendo/PlayerCountsSection';
import StrengthsWeaknesses from '@/components/kendo/StrengthsWeaknesses';
import ShinGiTaiSection from '@/components/kendo/ShinGiTaiSection';
import Mental12Section from '@/components/kendo/Mental12Section';
import DipcaResultSection from '@/components/kendo/DipcaResultSection';
import Kokoro52Section from '@/components/kendo/Kokoro52Section';
import FitnessResultSection from '@/components/kendo/FitnessResultSection';
import PracticeMenuSection from '@/components/kendo/PracticeMenuSection';
import CoachNotes from '@/components/kendo/CoachNotes';
import MatchViewer from '@/components/kendo/MatchViewer';
import RepickPlayers from '@/components/kendo/RepickPlayers';
import { isDemoId } from '@/lib/demoSeed';
import MasterComparisonSection from '@/components/kendo/MasterComparisonSection';
import KihonComparisonSection from '@/components/kendo/KihonComparisonSection';
import KidsSummaryCard from '@/components/kendo/KidsSummaryCard';
import { childViewOf, ChildViewProvider } from '@/lib/childView';
import { useIsKids } from '@/lib/kids';
import { useAuth } from '@/lib/AuthContext';
import { buildFacts, fetchAiCommentsCached, pickComment, type AiCommentResult } from '@/lib/aiComment';
import { withElements, techniqueFacts } from '@/lib/techniqueFacts';
import { getAnalysis, getAnalysisVideoUrl, getAnalysisSkeleton } from '@/lib/store';
import { mentalComment, type ShinGiTai } from '@/lib/coachAssessment';
import type { Analysis, Frame, ScoreDetails } from '@/lib/types';

const CATEGORY_META = {
  gi: { kanji: '技', subtitle: '技術', text: 'text-brand-600', bar: 'bg-brand-500' },
  tai: { kanji: '体', subtitle: 'フィジカル', text: 'text-[#5f6a3c]', bar: 'bg-[#7d8a52]' },
  shin: { kanji: '心', subtitle: 'メンタル', text: 'text-[#8a5430]', bar: 'bg-[#a86a3c]' },
};

function SectionHeading({ kanji, title, note }: { kanji: string; title: string; note?: string }) {
  return (
    <div className="flex items-baseline gap-2 pt-2">
      <span className="text-2xl font-bold font-heading text-stone-900">{kanji}</span>
      <h2 className="text-base font-bold text-stone-800">{title}</h2>
      {note && <span className="text-xs text-stone-400">{note}</span>}
    </div>
  );
}

export default function AnalysisDetail() {
  const { id } = useParams();
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [skeleton, setSkeleton] = useState<Frame[] | null>(null);
  const [skelVer, setSkelVer] = useState(0);   // 選手を選び直したら試合ビューアを作り直す
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const kidsMode = useIsKids();
  const [ai, setAi] = useState<AiCommentResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // 心・技・体のAIコメント（VPSのAI）。名前は送らない。同じ中身なら2回目からは端末に保存した文を使う
  useEffect(() => {
    setAi(null);
    if (!analysis?.score_details) return;
    let sd: any = null;
    try { sd = JSON.parse(analysis.score_details); } catch { return; }
    const sgtNow = sd?.shinGiTai;
    if (!sgtNow) return;
    const gi = (sd.categories || []).find((c: any) => c.key === 'gi');
    const items = [...(gi?.items || [])].sort((a: any, b: any) => a.score - b.score);
    const facts = buildFacts({
      kokoro52: sd.kokoro52 ?? null,
      mental12: sd.mental12 ?? null,
      mentalMethod: sd.mental12Method,
      giScore: gi?.score ?? null,
      giNotes: [
        ...items.slice(0, 3).map((i: any) => `低い項目: ${i.name} ${i.score}点`),
        ...items.slice(-3).reverse().map((i: any) => `高い項目: ${i.name} ${i.score}点`),
      ],
      giDetail: techniqueFacts(analysis),
      fitness: sd.fitness ?? null,
      shinGiTai: sgtNow,
    });
    let alive = true;
    setAiLoading(true);
    fetchAiCommentsCached(`analysis:${user?.id || 'guest'}:${analysis.id}`, facts)
      .then((r) => { if (alive) setAi(r); })
      .catch(() => {})
      .finally(() => { if (alive) setAiLoading(false); });
    return () => { alive = false; };
  }, [analysis, user?.id]);

  useEffect(() => {
    let revoked: string | null = null;
    const load = async () => {
      if (!id) { setLoading(false); return; }
      const a = await getAnalysis(id);
      setAnalysis(a);
      if (a) {
        // 動画・骨格はこの端末にしか無い。別の端末で作られた分析では null になり、
        // 下の !videoUrl 分岐が「この端末に保存されていません」を出す。
        const [url, skel] = await Promise.all([getAnalysisVideoUrl(a), getAnalysisSkeleton(a)]);
        setVideoUrl(url);
        revoked = url;
        setSkeleton(skel);
      }
      setLoading(false);
    };
    load();
    return () => { if (revoked) URL.revokeObjectURL(revoked); };
  }, [id]);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="text-center py-20">
        <p className="text-stone-400">分析結果が見つかりません</p>
        <Link to="/analyses" className="text-brand-600 text-sm mt-2 inline-block">一覧に戻る</Link>
      </div>
    );
  }

  let scoreDetails: ScoreDetails | null = null;
  if (analysis.score_details) {
    try { scoreDetails = JSON.parse(analysis.score_details); } catch { /* malformed */ }
  }
  // 心→技→体の順で表示（過去に技体心で保存された結果も並べ替える）
  const CATEGORY_ORDER = { shin: 0, gi: 1, tai: 2 };
  const categories = (scoreDetails?.categories || [])
    .slice()
    .sort((a, b) => (CATEGORY_ORDER[a.key] ?? 9) - (CATEGORY_ORDER[b.key] ?? 9));

  // 心=診断検査・技=骨格・体=新体力テスト で採点した分析（2026-09 以降）。
  // それより前の分析は、骨格だけで心技体を出していたので、今までの並びで出す。
  const sgt: ShinGiTai | undefined = scoreDetails?.shinGiTai;
  const giCategory = categories.find((c) => c.key === 'gi');
  const mentalRule = sgt ? mentalComment(scoreDetails?.mental12, scoreDetails?.mental12Name) : null;
  // AIの文があればそれを、なければ今までの決まった文を出す（未入力の決まり文は AI と書かない）
  const mentalPick = pickComment(ai, 'mental', mentalRule);
  const mentalText = mentalPick.text;
  const techPick = pickComment(ai, 'technique', null);
  const fitnessAi = ai?.by?.fitness === 'fixed' ? null : ai?.comments?.fitness ?? null;
  const AiWriting = () => (aiLoading ? <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-normal text-stone-400"><Loader2 className="h-3 w-3 animate-spin" />AIが書いています…</span> : null);
  const totalScore = sgt ? sgt.total : analysis.total_score;
  // 見る人の年代に合わせる（小学生・こどもモードは大きなカード中心、中学生までは八段との数字を出さない）
  const view = childViewOf({
    age: (scoreDetails as any)?.fitness?.age ?? (scoreDetails as any)?.fitnessMeta?.age ?? null,
    ageCategory: analysis.age_category, kidsMode,
  });

  return (
    <ChildViewProvider value={view}>
    <div className="space-y-6 sm:space-y-8">
      <div className="flex items-center gap-3">
        <Link to="/analyses">
          <Button variant="ghost" size="sm" className="gap-1 text-stone-500">
            <ArrowLeft className="h-4 w-4" /> 一覧に戻る
          </Button>
        </Link>
      </div>

      {/* Title + Total Score */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-stone-900">分析結果</h1>
          <p className="text-sm text-stone-500 mt-0.5">
            {scoreDetails?.mental12Name || scoreDetails?.fitnessMeta?.name || analysis.title || '選手動画'}
            ・{analysis.age_category === 'child' ? '子供' : '大人'}
          </p>
        </div>
        <div className="flex items-center gap-2 bg-gradient-to-r from-brand-600 to-brand-600 text-white rounded-xl px-4 sm:px-5 py-2.5 sm:py-3 self-stretch sm:self-auto justify-center">
          <span className="text-sm font-medium opacity-80">総合スコア</span>
          <span className="text-3xl font-bold">{totalScore ?? '—'}</span>
          <span className="text-sm opacity-60">/100</span>
        </div>
      </div>

      {/* いちばん大事: 八段の先生と打突を1本ずつ比べた結果と、それに合う古文書の教え。小学生は大きなカード1枚 */}
      {view.kids
        ? <KidsSummaryCard saved={scoreDetails?.masterComparison} savedSelf={scoreDetails?.selfRole} skeleton={skeleton}
            aiText={techPick.text && techPick.byAi ? techPick.text : null} technique={analysis.technique_type} />
        : <MasterComparisonSection saved={scoreDetails?.masterComparison} savedSelf={scoreDetails?.selfRole} skeleton={skeleton}
            technique={analysis.technique_type} />}

      {/* 基本技（木刀による基本技稽古法）の3Dのお手本と比べる。ふだんは閉じておく。小学生の画面には出さない */}
      {!view.kids && <KihonComparisonSection skeleton={skeleton} savedSelf={scoreDetails?.selfRole} />}

      {/* 心技体のまとめ */}
      {sgt ? (
        <div className="space-y-1.5">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {sgt.categories.map((c) => {
              const meta = CATEGORY_META[c.key];
              return (
                <div key={c.key} className="bg-white rounded-2xl border border-stone-100 p-3 sm:p-5 text-center">
                  <p className="text-3xl sm:text-5xl font-bold font-heading text-stone-900 mb-0.5">{c.kanji}</p>
                  <p className="text-[11px] sm:text-xs text-stone-400 mb-2">{c.label}</p>
                  <div className="w-full bg-stone-200 rounded-full h-2 mb-2">
                    {c.score != null && <div className={`h-2 rounded-full ${meta.bar}`} style={{ width: `${c.score}%` }} />}
                  </div>
                  {c.score != null
                    ? <p className={`text-xl sm:text-3xl font-bold ${meta.text}`}>{c.score}<span className="text-xs text-stone-400 ml-0.5">/100</span></p>
                    : <p className="text-sm sm:text-base font-bold text-stone-300">未入力</p>}
                  <p className="text-[10px] sm:text-[11px] text-stone-400 mt-1 leading-snug line-clamp-3 sm:line-clamp-none">{c.basis}</p>
                </div>
              );
            })}
          </div>
          {sgt.counted < 3 && sgt.total != null && (
            <p className="text-xs text-stone-500">
              総合スコアは、入力のある{sgt.counted}分野の平均です（{sgt.missing.join('・')}は未入力）。
            </p>
          )}
        </div>
      ) : categories.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {categories.map((cat) => {
            const meta = CATEGORY_META[cat.key] || {};
            return (
              <div key={cat.key} className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-5 text-center">
                <p className="text-4xl sm:text-5xl font-bold font-heading text-stone-900 mb-1">{meta.kanji}</p>
                <p className="text-xs text-stone-400 mb-3">{meta.subtitle}</p>
                <div className="w-full bg-stone-200 rounded-full h-2 mb-2">
                  <div className={`h-2 rounded-full transition-all duration-700 ${meta.bar}`} style={{ width: `${cat.score}%` }} />
                </div>
                <p className={`text-2xl sm:text-3xl font-bold ${meta.text}`}>
                  {cat.score}<span className="text-xs text-stone-400 ml-0.5">/100</span>
                </p>
              </div>
            );
          })}
        </div>
      )}

      {/* 試合ビューア（動画＋①②の骨格＋時間ボタン＋審判の規則＋骨格を直す） */}
      {videoUrl && !isDemoId(analysis.id) && (
        <RepickPlayers analysis={analysis} videoUrl={videoUrl} skeleton={skeleton}
          onDone={(f) => { setSkeleton(f); setSkelVer((v) => v + 1); }} />
      )}
      {videoUrl ? (
        <MatchViewer
          key={`${analysis.id}-${skelVer}`}
          analysis={analysis}
          videoUrl={videoUrl}
          skeleton={skeleton}
          left={scoreDetails?.matchAnalysis}
          right={scoreDetails?.playerB?.matchAnalysis}
          onSkeletonChange={setSkeleton} onAnalysisChange={setAnalysis} />
      ) : (
        <p className="text-sm text-stone-500 bg-white rounded-2xl border border-stone-100 p-4">
          動画はこの端末に保存されていません。試合ビューア（時間ボタン・骨格の表示と直し）は、分析した端末で見られます。
        </p>
      )}

      <MaybeFold on={view.kids} title="心・技・体の くわしい けっか（おうちの人・先生むけ）">
      {sgt && (
        <>
          {/* 心 */}
          <SectionHeading kanji="心" title="メンタル" note="心の自己チェック（52問・6領域）" />
          {scoreDetails?.kokoro52 && (
            <Kokoro52Section data={scoreDetails.kokoro52} />
          )}
          {scoreDetails?.mental12Answers && (
            <DipcaResultSection answers={scoreDetails.mental12Answers} name={scoreDetails.mental12Name} />
          )}
          {scoreDetails?.mental12?.length ? (
            <Mental12Section
              items={scoreDetails.mental12}
              name={scoreDetails.mental12Name}
              note={scoreDetails.mental12Note}
              method={scoreDetails.mental12Method}
              raw={scoreDetails.mental12Raw}
              total={scoreDetails.mental12Total} />
          ) : null}
          {mentalText ? (
            <div className="rounded-2xl bg-[#fbf3ec] border border-[#efdccb] p-4 sm:p-5">
              <p className="text-xs font-semibold text-[#8a5430] mb-1 flex items-center gap-1">
                <Brain className="h-3.5 w-3.5" /> AIコーチ（メンタル）<AiWriting />
              </p>
              <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">{mentalText}</p>
            </div>
          ) : (
            <p className="text-sm text-stone-500 bg-white rounded-2xl border border-stone-100 p-4">
              心理的競技能力診断検査が未回答です。アップロード画面の「心理的競技能力診断検査（52問）を開く」から回答すると、採点表・図1・図2とコメントが出ます。
            </p>
          )}

          {/* 技 */}
          <SectionHeading kanji="技" title="技術" note="骨格分析" />
          {giCategory && (
            <ShinGiTaiSection
              categoryKey="gi"
              categoryName={giCategory.name}
              score={giCategory.score}
              items={giCategory.items} />
          )}
          {(techPick.text && techPick.byAi) || aiLoading ? (
            <div id="ai-comment-gi" className="scroll-mt-20 rounded-2xl bg-brand-50/60 border border-brand-100 p-4 sm:p-5">
              <p className="text-xs font-semibold text-brand-700 mb-1 flex items-center gap-1">
                <MessageSquare className="h-3.5 w-3.5" /> AIコーチ（技）<AiWriting />
              </p>
              {techPick.text && techPick.byAi && <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">{techPick.text}</p>}
            </div>
          ) : null}

          {/* 体 */}
          <SectionHeading kanji="体" title="体力" note="新体力テスト" />
          <FitnessResultSection fitness={scoreDetails?.fitness} measuredOn={scoreDetails?.fitnessMeta?.measuredOn} aiComment={fitnessAi} />

          {/* 総合のAIコーチコメント */}
          {analysis.ai_comment && (
            <div className="bg-gradient-to-br from-brand-50 to-brand-50 rounded-2xl border border-brand-100 p-4 sm:p-6">
              <div className="flex items-center gap-2 mb-3">
                <MessageSquare className="h-5 w-5 text-brand-600" />
                <h3 className="font-semibold text-brand-900">AIコーチコメント（総合）</h3>
              </div>
              <p className="text-stone-700 text-sm sm:text-base leading-relaxed whitespace-pre-wrap">{analysis.ai_comment}</p>
            </div>
          )}
          <CoachNotes analysisId={id} section="ai_comment" />

        </>
      )}
      </MaybeFold>

      <Fold title={view.kids ? 'もっと くわしい 分析（おうちの人・先生むけ）' : 'くわしい分析（数値・お手本と見比べる・試合分析・骨格の取れ具合・顔）'}>
      {/* 良いところ・よくないところ（8段基準・数値化・両方）。新しい採点では、骨格で測っている技だけを並べる */}
      <StrengthsWeaknesses
        categories={sgt ? categories.filter((c) => c.key === 'gi') : categories}
        templateComparison={scoreDetails?.templateComparison} />

      {/* お手本との比較（基準テンプレがある場合・フェーズ2） */}
      {scoreDetails?.templateComparison && (
        <div className="bg-white rounded-2xl border border-stone-100 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-1">
            <h3 className="font-bold text-stone-900 flex items-center gap-2">
              <Ruler className="h-4 w-4 text-brand-600" /> {view.noNumbers ? 'あこがれのお手本をまねしてみよう' : 'お手本との比較'}
            </h3>
            {scoreDetails.templateComparison.overall != null && !view.noNumbers && (
              <span className="text-sm text-stone-500">
                一致度 <b className="text-2xl text-brand-600 align-middle">{scoreDetails.templateComparison.overall}</b>
                <span className="text-xs text-stone-400">/100</span>
              </span>
            )}
          </div>
          {(scoreDetails.templateComparison.source?.technique || scoreDetails.templateComparison.source?.master) && (
            <p className="text-xs text-stone-400 mb-3">
              基準: {scoreDetails.templateComparison.source.technique} {scoreDetails.templateComparison.source.master}
            </p>
          )}
          <div className="grid grid-cols-3 gap-3 mb-3">
            {[['構え', 'kamae'], ['振りかぶり', 'furikaburi'], ['打突', 'uchi']].map(([label, key]) => {
              const v = scoreDetails.templateComparison.poses?.[key];
              return (
                <div key={key} className="text-center">
                  <p className="text-xs text-stone-400 mb-1">{label}</p>
                  <div className="w-full bg-stone-100 rounded-full h-2 mb-1">
                    <div className="h-2 rounded-full bg-brand-500 transition-all duration-700" style={{ width: `${v ?? 0}%` }} />
                  </div>
                  <p className="text-sm font-bold text-stone-800">{v ?? '—'}</p>
                </div>
              );
            })}
          </div>
          {scoreDetails.templateComparison.tips?.length > 0 && (
            <ul className="space-y-1.5 mt-3 pt-3 border-t border-stone-100">
              {scoreDetails.templateComparison.tips.map((tip, i) => (
                <li key={i} className="text-sm text-stone-600 flex gap-2">
                  <span className="text-brand-500 shrink-0">▸</span>{tip}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* お手本・古文書・自分の比較（左＝8段お手本 / 中＝古文書 / 右＝あなた） */}
      <AnalysisReferences
        analysis={analysis}
        teaching={scoreDetails?.teaching}
        scienceRef={scoreDetails?.scienceRef}
        videoUrl={videoUrl}
        skeleton={skeleton}
        templateComparison={scoreDetails?.templateComparison}
        childMode={view.noNumbers} />

      {/* 骨格をどれだけ取得できたか。取れなかった分は理由（重なり・遮蔽など）まで示す */}
      <VisibilitySection
        visibility={scoreDetails?.visibility}
        playerLabel={scoreDetails?.playerB ? '選手①（左）' : undefined} />
      {scoreDetails?.playerB?.visibility && (
        <VisibilitySection visibility={scoreDetails.playerB.visibility} playerLabel="選手②（右）" />
      )}

      {/* 試合分析（打突回数・技種推定・3分類・好機・5つの力）。相手が写っていれば選手ごとに出す */}
      <MatchAnalysisSection
        match={withElements(scoreDetails?.matchAnalysis, scoreDetails)}
        playerLabel={scoreDetails?.playerB ? '選手①（左）' : undefined} />
      {scoreDetails?.playerB?.matchAnalysis && (
        <MatchAnalysisSection match={withElements(scoreDetails.playerB.matchAnalysis, scoreDetails.playerB)} playerLabel="選手②（右）" />
      )}

      {/* 選手別カウント（左＝選手①/右＝選手②） */}
      <PlayerCountsSection playerCounts={scoreDetails?.playerCounts} />

      {/* 選手の顔ドアップ（骨格から自動検出） */}
      {videoUrl && skeleton && skeleton.length > 0 && (
        <FaceCloseup videoUrl={videoUrl} skeletonData={skeleton} />
      )}
      </Fold>

      {/* 以前の分析: 心技体を骨格から出していたときの並び */}
      {!sgt && categories.map((cat) => (
        cat.key === 'shin' && scoreDetails?.mental12?.length ? (
          <Mental12Section
            key={cat.key}
            items={scoreDetails.mental12}
            name={scoreDetails.mental12Name}
            note={scoreDetails.mental12Note}
            method={scoreDetails.mental12Method}
            raw={scoreDetails.mental12Raw}
            total={scoreDetails.mental12Total} />
        ) : (
          <ShinGiTaiSection
            key={cat.key}
            categoryKey={cat.key}
            categoryName={cat.name}
            score={cat.score}
            items={cat.items} />
        )
      ))}

      {/* Practice Menu */}
      {analysis.practice_menu && <PracticeMenuSection menu={analysis.practice_menu} />}
      {analysis.practice_menu && <CoachNotes analysisId={id} section="practice_menu" />}

      {/* AI Comment（以前の分析） */}
      {!sgt && analysis.ai_comment && (
        <div className="bg-gradient-to-br from-brand-50 to-brand-50 rounded-2xl border border-brand-100 p-6">
          <div className="flex items-center gap-2 mb-3">
            <MessageSquare className="h-5 w-5 text-brand-600" />
            <h3 className="font-semibold text-brand-900">AIコーチコメント</h3>
          </div>
          <p className="text-stone-700 leading-relaxed whitespace-pre-wrap">{analysis.ai_comment}</p>
        </div>
      )}
      {!sgt && analysis.ai_comment && <CoachNotes analysisId={id} section="ai_comment" />}
    </div>
    </ChildViewProvider>
  );
}

function MaybeFold({ on, title, children }: { on: boolean; title: string; children: React.ReactNode }) {
  return on ? <Fold title={title}>{children}</Fold> : <>{children}</>;
}

/** 細かい結果をたたむ箱（開けば今までどおり全部見られる） */
function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl border border-stone-200 bg-white/70">
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-stone-700 flex items-center justify-between">
        {title}<span className="text-xs font-normal text-stone-500 group-open:hidden">ひらく ▼</span><span className="text-xs font-normal text-stone-500 hidden group-open:inline">とじる ▲</span>
      </summary>
      <div className="space-y-6 sm:space-y-8 p-3 sm:p-4 pt-0">{children}</div>
    </details>
  );
}
