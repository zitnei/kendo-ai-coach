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
import { withElements } from '@/lib/techniqueFacts';
import { getAnalysis, getAnalysisVideoUrl, getAnalysisSkeleton } from '@/lib/store';
import { mentalComment, type ShinGiTai } from '@/lib/coachAssessment';
import { buildFacts, fetchAiCommentsCached, pickComment, type AiCommentResult } from '@/lib/aiComment';
import type { Analysis, Frame, ScoreDetails } from '@/lib/types';

/** AIが書いた文章のときだけ付ける小さな断り書き */
function AiNote() {
  return (
    <p className="text-[10px] text-stone-400 mt-2">
      ※ この文章はAIが書いています。点数・記録・全国平均はこのページの検査結果のとおりで、
      それ以外の数字や事実が入っていた場合は表示しない仕組みです。
    </p>
  );
}

// 心技体で採点した分析の並び（2026-09 打ち合わせ: 体 → 技 → 心、総合は右）
const SGT_ORDER: Record<string, number> = { tai: 0, gi: 1, shin: 2 };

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
  const [loading, setLoading] = useState(true);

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

  // AIコーチのコメントをサーバーに作ってもらう。
  // 失敗しても画面は止めない（下のコメント欄は、これまでどおりの文章で必ず埋まる）。
  const [ai, setAi] = useState<AiCommentResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  useEffect(() => {
    if (!analysis?.score_details) return;
    let sd: ScoreDetails | null = null;
    try { sd = JSON.parse(analysis.score_details); } catch { return; }
    if (!sd?.shinGiTai) return;   // 心技体で採点した分析（2026-09以降）のときだけ
    const gi = (sd.categories || []).find((c) => c.key === 'gi');
    const facts = buildFacts({
      name: sd.mental12Name || sd.fitnessMeta?.name,
      mental12: sd.mental12,
      mentalMethod: sd.mental12Method,
      giScore: gi?.score ?? null,
      giNotes: (gi?.items || []).map((i) => `${i.name}（${i.score}点）`),
      fitness: sd.fitness,
      shinGiTai: sd.shinGiTai,
    });
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const count = (r: AiCommentResult | null) => Object.keys(r?.comments || {}).length;
    const run = (attempt: number) => {
      setAiLoading(true);
      fetchAiCommentsCached(id || analysis.id, facts)
        .then((r) => {
          if (cancelled) return;
          // 前より多くそろったときだけ入れ替える（2回目が上限で空でも、1回目の文章は消さない）
          setAi((prev) => (count(r) >= count(prev) ? r : prev));
          // 4つそろわなかった（AIの1分あたりの上限など）ときは、1分後にもう一度だけ取りに行く
          if (attempt === 1 && count(r) < 4) retryTimer = setTimeout(() => run(2), 60_000);
        })
        .finally(() => { if (!cancelled) setAiLoading(false); });
    };
    run(1);
    return () => { cancelled = true; if (retryTimer) clearTimeout(retryTimer); };
  }, [analysis]);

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
  // AIの文章があればそれを、無ければアプリの決まった文章を出す
  const mental = pickComment(ai, 'mental', sgt ? mentalComment(scoreDetails?.mental12, scoreDetails?.mental12Name) : null);
  const overall = pickComment(ai, 'overall', analysis.ai_comment || null);
  const technique = pickComment(ai, 'technique', null);
  const fitnessAi = pickComment(ai, 'fitness', null);
  const totalScore = sgt ? sgt.total : analysis.total_score;

  return (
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

      {/* 心技体のまとめ */}
      {sgt ? (
        <div className="space-y-1.5">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[...sgt.categories].sort((a, b) => SGT_ORDER[a.key] - SGT_ORDER[b.key]).map((c) => {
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
                  <p className="text-[10px] sm:text-[11px] text-stone-400 mt-1 leading-snug">{c.basis}</p>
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

      {sgt && (
        <>
          {/* 広い画面（1400px以上）では左に 体 → 技 → 心、右に総合。それより狭いと 体 → 技 → 心 → 総合 の縦並び
              （狭い画面で2列にすると、体の表の記録が読めなくなるため） */}
          <div className="min-[1400px]:grid min-[1400px]:grid-cols-[minmax(0,1fr)_19rem] min-[1400px]:gap-6 min-[1400px]:items-start">
            <div className="space-y-6 sm:space-y-8 min-w-0">
              {/* 体 */}
              <section className="space-y-3">
                <SectionHeading kanji="体" title="体力" note="新体力テスト" />
                <FitnessResultSection
                  fitness={scoreDetails?.fitness}
                  measuredOn={scoreDetails?.fitnessMeta?.measuredOn}
                  aiComment={fitnessAi.byAi ? fitnessAi.text : null} />
              </section>

              {/* 技 */}
              <section className="space-y-3">
                <SectionHeading kanji="技" title="技術" note="骨格分析" />
                {giCategory && (
                  <ShinGiTaiSection
                    categoryKey="gi"
                    categoryName={giCategory.name}
                    score={giCategory.score}
                    items={giCategory.items} />
                )}
                {technique.text && (
                  <div className="rounded-2xl bg-brand-50 border border-brand-100 p-4 sm:p-5">
                    <p className="text-xs font-semibold text-brand-700 mb-1 flex items-center gap-1">
                      <MessageSquare className="h-3.5 w-3.5" /> AIコーチ（技術）
                    </p>
                    <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">{technique.text}</p>
                    {technique.byAi && <AiNote />}
                  </div>
                )}
              </section>

              {/* 心 */}
              <section className="space-y-3">
                <SectionHeading kanji="心" title="メンタル" note="心理的競技能力診断検査" />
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
                {mental.text ? (
                  <div className="rounded-2xl bg-[#fbf3ec] border border-[#efdccb] p-4 sm:p-5">
                    <p className="text-xs font-semibold text-[#8a5430] mb-1 flex items-center gap-1">
                      <Brain className="h-3.5 w-3.5" /> AIコーチ（メンタル）
                    </p>
                    <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">{mental.text}</p>
                    {mental.byAi && <AiNote />}
                  </div>
                ) : (
                  <p className="text-sm text-stone-500 bg-white rounded-2xl border border-stone-100 p-4">
                    心理的競技能力診断検査が未回答です。アップロード画面の「心理的競技能力診断検査（52問）を開く」から回答すると、採点表・図1・図2とコメントが出ます。
                  </p>
                )}
              </section>
            </div>

            {/* 右: 総合のAIコーチコメント（PCでは画面を下げても見える） */}
            <aside className="mt-6 min-[1400px]:mt-0 min-[1400px]:sticky min-[1400px]:top-4 space-y-2">
              <SectionHeading kanji="総" title="総合" note="心技体をまとめて" />
              <div className="bg-gradient-to-br from-brand-50 to-brand-50 rounded-2xl border border-brand-100 p-4 sm:p-5">
                <div className="flex items-center gap-2 mb-2">
                  <MessageSquare className="h-5 w-5 text-brand-600" />
                  <h3 className="font-semibold text-brand-900">AIコーチコメント（総合）</h3>
                </div>
                {overall.text ? (
                  <p className="text-stone-700 text-sm leading-relaxed whitespace-pre-wrap">{overall.text}</p>
                ) : aiLoading ? (
                  <p className="text-sm text-stone-500 flex items-center gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> AIコーチがコメントを書いています…
                  </p>
                ) : (
                  <p className="text-sm text-stone-500">総合のコメントはまだありません。</p>
                )}
                {overall.text && overall.byAi && <AiNote />}
              </div>
              {aiLoading && (
                <p className="text-[11px] text-stone-400 flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  体・技・心のコメントも、AIが書き終わると入れ替わります（10秒ほど）
                </p>
              )}
            </aside>
          </div>

          <div className="pt-2 border-t border-stone-200">
            <h2 className="text-sm font-bold text-stone-500">動画の詳しい分析</h2>
          </div>
        </>
      )}

      {/* 良いところ・よくないところ（8段基準・数値化・両方）。新しい採点では、骨格で測っている技だけを並べる */}
      <StrengthsWeaknesses
        categories={sgt ? categories.filter((c) => c.key === 'gi') : categories}
        templateComparison={scoreDetails?.templateComparison} />

      {/* お手本との比較（基準テンプレがある場合・フェーズ2） */}
      {scoreDetails?.templateComparison && (
        <div className="bg-white rounded-2xl border border-stone-100 p-5 sm:p-6">
          <div className="flex items-center justify-between mb-1">
            <h3 className="font-bold text-stone-900 flex items-center gap-2">
              <Ruler className="h-4 w-4 text-brand-600" /> お手本との比較
            </h3>
            {scoreDetails.templateComparison.overall != null && (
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
        templateComparison={scoreDetails?.templateComparison} />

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
    </div>
  );
}
