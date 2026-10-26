// 選手1人の「心技体の結果」ページ（/karte?name=…）。選手管理の「心技体の結果」から別タブで開く。
//
// 手書きの設計図（2026-10-08）のとおり:
//   上 … 心技体・氏名・期間
//   左 … 心（結果＋AIコーチ）／技（動画＋AIコーチ: 分析・課題・けいこ内容・トレーニング計画）
//         ／体（スポーツ体力テスト 小学生・中高生・一般＋AIコーチ）
//   右 … 総合評価
//
// 点や記録はすでにある結果をそのまま出す。AIの文章は、サーバーの検査（事実に無い数字は捨てる）を
// 通ったものだけ。AIが使えないときは、アプリの決まった文章を出し、そのことを書いておく。
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Printer, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Kokoro52Section from '@/components/kendo/Kokoro52Section';
import FitnessResultSection from '@/components/kendo/FitnessResultSection';
import PracticeMenuSection from '@/components/kendo/PracticeMenuSection';
import {
  SectionHead, CoachBox, CoachPart, VideoTile, BandTabs, fmtDate,
} from '@/components/kendo/KarteParts';
import {
  loadKarte, defaultPeriod, inPeriod, karteShinGiTai, kokoroForSection, type KarteData,
} from '@/lib/karteData';
import { buildFacts, fetchAiCommentsCached, type AiCommentResult } from '@/lib/aiComment';
import { overallComment } from '@/lib/coachAssessment';
import { techniqueFacts, withElements } from '@/lib/techniqueFacts';
import MatchAnalysisSection from '@/components/kendo/MatchAnalysisSection';
import PlayerCountsSection from '@/components/kendo/PlayerCountsSection';
import ShinGiTaiSection, { scoreEvaluation } from '@/components/kendo/ShinGiTaiSection';
import { prepareUploadFor, nameKey } from '@/lib/intakePlayers';
import { listPlayers } from '@/lib/store';


export default function Karte() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const name = (params.get('name') || '').trim();
  const playerId = (params.get('player_id') || '').trim();
  const [data, setData] = useState<KarteData | null>(null);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [ai, setAi] = useState<AiCommentResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  useEffect(() => {
    let alive = true;
    setError('');
    setData(null);
    const resolveName = async () => {
      if (!playerId) return name;
      const players = await listPlayers();
      return String(players.find((p) => p.id === playerId)?.name || name);
    };
    resolveName()
      .then((resolvedName) => {
        if (!resolvedName) throw new Error('選手が見つかりません。選手管理から開いてください。');
        return loadKarte(resolvedName, playerId || undefined);
      })
      .then((d) => {
        if (!alive) return;
        setData(d);
        const p = defaultPeriod(d);
        setFrom(p.from);
        setTo(p.to);
      })
      .catch((e) => { if (alive) setError(String(e?.message || e)); });
    return () => { alive = false; };
  }, [name, playerId]);

  // 期間内の骨格分析（新しい順）。動画は3つまで並べ、AIコーチは最新の1件を使う
  const techs = useMemo(
    () => (data && from && to ? data.techniques.filter((t) => inPeriod(t.date, from, to)) : []),
    [data, from, to],
  );
  const latest = techs[0] ?? null;
  const sgt = useMemo(() => (data ? karteShinGiTai(data, latest) : null), [data, latest]);

  // AIの文章（技の分析・総合）。同じ中身なら2回目からは端末に保存したものを使う。
  // 技の分析は骨格分析があれば書く（総合はサーバー側で、2分野以上そろったときだけ書かれる）
  useEffect(() => {
    if (!data || !sgt || (sgt.counted < 2 && !latest)) { setAi(null); return; }
    const facts = buildFacts({
      kokoro52: data.kokoro,
      giScore: latest?.giScore ?? null,
      giNotes: latest ? [
        ...latest.weakItems.slice(0, 3).map((i) => `低い項目: ${i.name} ${i.score}点`),
        ...latest.weakItems.slice(-3).reverse().map((i) => `高い項目: ${i.name} ${i.score}点`),
      ] : [],
      giDetail: latest ? techniqueFacts(latest.analysis) : null,
      fitness: data.fitness,
      shinGiTai: sgt,
    });
    let alive = true;
    setAiLoading(true);
    fetchAiCommentsCached(`karte:${nameKey(data.name)}`, facts)
      .then((r) => { if (alive) setAi(r); })
      .finally(() => { if (alive) setAiLoading(false); });
    return () => { alive = false; };
  }, [data, latest, sgt]);

  const openUpload = () => {
    if (!data) return;
    prepareUploadFor(data.name, data.intake, data.playerId);
    navigate('/upload');
  };

  if (error) {
    return (
      <Page>
        <p className="text-stone-600">{error}</p>
        <Link to="/players" className="text-brand-600 underline">選手管理へ</Link>
      </Page>
    );
  }
  if (!data || !sgt) {
    return <Page><div className="flex justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-stone-300" /></div></Page>;
  }

  const aiTech = ai?.by?.technique !== 'fixed' ? ai?.comments?.technique : null;
  const aiOverall = ai?.by?.overall !== 'fixed' ? ai?.comments?.overall : null;
  const fixedOverall = overallComment({
    name: data.name,
    age: data.fitness?.age,
    shinGiTai: sgt,
    fitness: data.fitness,
    giItems: latest?.weakItems,
  });
  const breakdown = sgt.counted === 3 && data.kokoro && latest && data.fitness?.complete
    ? [
        {
          key: 'shin',
          name: '心の自己チェック（52問・6領域）',
          score: data.kokoro.pct,
          items: data.kokoro.areas.map((area) => ({ name: area.name, score: area.pct, comment: scoreEvaluation(area.pct) })),
        },
        {
          key: 'gi',
          name: '最新の骨格分析',
          score: latest.giScore as number,
          items: latest.giItems.map((item) => ({ ...item, comment: scoreEvaluation(item.score) })),
        },
        {
          key: 'tai',
          name: '新体力テスト（8項目）',
          score: data.fitness.score100 as number,
          items: data.fitness.items
            .filter((item) => item.score != null)
            .map((item) => ({ name: item.label, score: (item.score as number) * 10, comment: scoreEvaluation((item.score as number) * 10) })),
        },
      ]
    : null;

  return (
    <Page>
      {/* 上: 心技体・氏名・期間 */}
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b-2 border-stone-800 pb-3 mb-5">
        <h1 className="text-3xl font-bold font-heading tracking-[0.4em] text-stone-900">心技体</h1>
        <p className="text-lg text-stone-900">
          <span className="text-xs text-stone-500 mr-2">氏名</span><b>{data.name}</b>
        </p>
        <div className="ml-auto flex items-center gap-1.5 text-sm text-stone-700">
          <span className="text-xs text-stone-500">期間</span>
          <input type="month" value={from} onChange={(e) => setFrom(e.target.value)}
            className="border border-stone-300 rounded px-1.5 py-0.5 print:border-0" />
          <span>〜</span>
          <input type="month" value={to} onChange={(e) => setTo(e.target.value)}
            className="border border-stone-300 rounded px-1.5 py-0.5 print:border-0" />
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="space-y-6 min-w-0">
          {/* 心（送ったときだけ出す） */}
          {data.kokoro && (
          <section>
            <SectionHead kanji="心" title="心の自己チェック"
              right={data.kokoroAt ? `${fmtDate(data.kokoroAt * 1000)} 回答` : null} />
            {data.kokoro && (
              <>
                <Kokoro52Section data={kokoroForSection(data.kokoro)} />
                <CoachBox note={data.kokoroComment ? 'この文章はAIが書いています。点数は上の表のとおりです。' : undefined}>
                  <p className="text-sm text-stone-800 leading-relaxed whitespace-pre-line">
                    {data.kokoroComment || 'この回答のときのAIコメントはありません。'}
                  </p>
                </CoachBox>
              </>
            )}
          </section>
          )}

          {/* 技（この選手の骨格分析があるときだけ出す） */}
          {data.techniques.length > 0 && (
          <section>
            <SectionHead kanji="技" title="骨格分析（動画）"
              right={techs.length ? `期間内 ${techs.length}件` : null} />
            {latest ? (
              <>
                <p className="text-xs text-stone-500 mb-1.5">動画</p>
                <div className="grid grid-cols-3 gap-2">
                  {techs.slice(0, 3).map((t) => <VideoTile key={t.analysis.id} row={t} />)}
                </div>
                <CoachBox note={`${fmtDate(latest.date)} の分析より。`
                  + (aiTech ? '「分析」はAIが、骨格の点・八段のお手本との比較・古文書・試合分析（動画からの推定）を読んで書いています。AIが動画そのものを見たのではありません。' : '')}>
                  <CoachPart title="分析">
                    {aiLoading && !aiTech
                      ? <p className="text-stone-500 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> AIが分析を書いています</p>
                      : <p className="whitespace-pre-line">{aiTech || latest.overallText || `技の点は ${latest.giScore ?? '—'} 点です。`}</p>}
                  </CoachPart>
                  <TechSources analysis={latest.analysis} />
                  <CoachPart title="課題">
                    {latest.weakItems.length ? (
                      <ul className="space-y-0.5">
                        {latest.weakItems.slice(0, 3).map((i) => (
                          <li key={i.name} className="flex justify-between"><span>{i.name}</span><b>{i.score}点</b></li>
                        ))}
                      </ul>
                    ) : <p className="text-stone-500">記録がありません。</p>}
                  </CoachPart>
                </CoachBox>
                {/* 試合分析・選手別カウント（分析詳細と同じ。4つの争いは骨格の点から出す） */}
                <TechMatch analysis={latest.analysis} />
              </>
            ) : (
              <Empty text="この期間の骨格分析はありません。期間を広げてください。">
                <Button size="sm" variant="outline" className="gap-1.5 print:hidden" onClick={openUpload}>
                  <Upload className="h-4 w-4" /> この選手で動画をアップロード
                </Button>
              </Empty>
            )}
          </section>
          )}

          {/* 体（送ったときだけ出す） */}
          {data.fitness && (
          <section>
            <SectionHead kanji="体" title="スポーツ体力テスト（新体力テスト）"
              right={data.fitnessAt ? `${fmtDate(data.fitnessAt * 1000)} 記録` : null} />
            <BandTabs band={data.fitness?.band ?? null} />
            {data.fitness && (
              <>
                <FitnessResultSection fitness={data.fitness} aiComment={data.fitnessComment} />
                {!data.fitnessComment && (
                  <p className="text-[11px] text-stone-400 mt-1">この記録のときのAIコメントは無いため、アプリの決まった文章を出しています。</p>
                )}
              </>
            )}
          </section>
          )}

          {/* 分析詳細と同じ「パーソナライズ練習メニュー」。心・技・体の3つがそろったときだけ出す */}
          {sgt.counted === 3 && latest?.analysis.practice_menu ? (
            <section>
              <PracticeMenuSection menu={latest.analysis.practice_menu} />
            </section>
          ) : sgt.counted > 0 && (
            <p className="text-xs text-stone-500 print:hidden">
              パーソナライズ練習メニューは、心・技・体の3つがそろうと出ます
              （いまは {sgt.categories.filter((c) => c.score != null).map((c) => c.kanji).join('・')}）。
            </p>
          )}

          {sgt.counted === 0 && data.techniques.length === 0 && (
            <Empty text="まだ結果がありません。心の自己チェックか新体力テストを送ると、ここに出ます。" />
          )}
        </div>

        {/* 右: 総合評価 */}
        <aside className="lg:sticky lg:top-4 self-start rounded-2xl border-2 border-stone-800 p-4">
          <h2 className="text-center text-lg font-bold font-heading tracking-[0.3em] border-b-2 border-stone-800 pb-2 mb-4">総合評価</h2>
          <div className="flex gap-2 text-center mb-3">
            {sgt.categories.filter((c) => c.score != null).map((c) => (
              <div key={c.key} className="flex-1 rounded-lg bg-stone-50 border border-stone-200 py-2">
                <p className="text-lg font-bold font-heading">{c.kanji}</p>
                <p className="text-xl font-bold text-stone-900">{c.score}</p>
              </div>
            ))}
          </div>
          {sgt.counted >= 2 ? (
            <>
              <p className="text-center text-sm text-stone-600 mb-4">
                総合 <b className="text-3xl text-stone-900">{sgt.total}</b>
                <span className="text-xs text-stone-400"> / 100</span>
              </p>
              {sgt.missing.length > 0 && (
                <p className="text-[11px] text-stone-500 mb-3">送られた {sgt.categories.filter((c) => c.score != null).map((c) => c.kanji).join('・')} から出しています。</p>
              )}
              <CoachBox note={aiOverall ? 'この文章はAIが書いています（点数は上のとおり）。' : aiLoading ? undefined : 'AIの文章が作れなかったため、アプリの決まった文章を出しています。'}>
                {aiLoading && !aiOverall
                  ? <p className="text-sm text-stone-500 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> AIがコメントを書いています（10〜30秒）</p>
                  : <p className="text-sm text-stone-800 leading-relaxed whitespace-pre-line">{aiOverall || fixedOverall}</p>}
              </CoachBox>
            </>
          ) : (
            <p className="text-sm text-stone-500 leading-relaxed">
              総合評価は、心と体（または技）の2つ以上の結果がそろうと出ます。
              {sgt.counted === 1 ? 'いまは1つだけ送られています。' : ''}
            </p>
          )}
          <div className="mt-5 space-y-4 border-t border-stone-200 pt-5">
            {breakdown ? breakdown.map((section) => (
              <ShinGiTaiSection
                key={section.key}
                categoryKey={section.key}
                categoryName={section.name}
                score={section.score}
                items={section.items}
              />
            )) : (
              <p className="text-sm leading-relaxed text-stone-600">
                心・技・体の3つがそろうと内訳が出ます（足りないもの：{sgt.missing.join('・')}）。
              </p>
            )}
          </div>
        </aside>
      </div>
    </Page>
  );
}

/** ページの外枠（アプリのメニューは出さない。印刷や共有しやすいように） */
function Page({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-bg min-h-screen bg-[#faf8f4] print:bg-white">
      <div className="app-content max-w-6xl mx-auto px-4 py-4 sm:py-6">
        <div className="flex items-center gap-2 mb-4 print:hidden">
          <Link to="/players" className="text-sm text-stone-500 hover:text-stone-800 flex items-center gap-1">
            <ArrowLeft className="h-4 w-4" /> 選手管理
          </Link>
          <Button size="sm" variant="outline" className="ml-auto gap-1.5" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> 印刷
          </Button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Empty({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-stone-300 bg-white p-4 text-sm text-stone-500 flex flex-wrap items-center gap-3">
      <span>{text}</span>
      {children}
    </div>
  );
}

function parseSd(a: { score_details?: unknown }): any {
  try { return typeof a.score_details === 'string' ? JSON.parse(a.score_details) : (a.score_details || null); } catch { return null; }
}

/** AIが読んだもの（八段のお手本との比較・古文書）を、AIコーチの枠の中に短く出す */
function TechSources({ analysis }: { analysis: { score_details?: unknown } }) {
  const sd = parseSd(analysis);
  const tc = sd?.templateComparison;
  const t = sd?.teaching;
  if (!tc && !t?.text) return null;
  return (
    <CoachPart title="八段のお手本・古文書">
      {tc?.overall != null && (
        <p>
          八段のお手本との一致度 <b>{tc.overall}</b>
          <span className="text-xs text-stone-500">
            （構え {tc.poses?.kamae ?? '—'}・振りかぶり {tc.poses?.furikaburi ?? '—'}・打突 {tc.poses?.uchi ?? '—'}）
            {[tc.source?.technique, tc.source?.master].filter(Boolean).join(' ')}
          </span>
        </p>
      )}
      {t?.text && (
        <p className="mt-1">
          「{t.text}」<span className="text-xs text-stone-500">（{t.source}）</span>
          {t.modern && <span className="block text-xs text-stone-600">{t.modern}</span>}
        </p>
      )}
    </CoachPart>
  );
}

/** 試合分析（打突・技の種類・3分類・好機・5つの力・4つの争い）と選手別カウント */
function TechMatch({ analysis }: { analysis: { score_details?: unknown } }) {
  const sd = parseSd(analysis);
  if (!sd?.matchAnalysis && !sd?.playerCounts) return null;
  return (
    <div className="mt-3 space-y-3">
      <MatchAnalysisSection match={withElements(sd.matchAnalysis, sd)}
        playerLabel={sd.playerB ? '選手①（左）' : undefined} />
      {sd.playerB?.matchAnalysis && (
        <MatchAnalysisSection match={withElements(sd.playerB.matchAnalysis, sd.playerB)} playerLabel="選手②（右）" />
      )}
      <PlayerCountsSection playerCounts={sd.playerCounts} />
    </div>
  );
}
