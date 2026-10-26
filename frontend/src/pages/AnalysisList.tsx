import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, ArrowRight, BarChart3, Trash2, Pencil, RotateCcw, Check, X, TrendingUp, TrendingDown, Minus, Loader2, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import { listAnalyses, listPlayers, updateAnalysis, deleteAnalysis, analysisDate } from '@/lib/store';
import { useAuth } from '@/lib/AuthContext';
import type { Analysis, Player } from '@/lib/types';
import { fetchIntakePlayers, nameKey, type IntakePlayer } from '@/lib/intakePlayers';
import {
  analysisPlayerName, buildKarteData, defaultLatestTechnique, indexKarteAnalyses,
  isPlayersAnalysis, karteShinGiTai, type KarteData,
} from '@/lib/karteData';
import PlayerSlider from '@/components/kendo/PlayerSlider';
import { dismissAllDemo, isDemoId, visibleDemoAnalyses, visibleDemoPlayers } from '@/lib/demoSeed';
import { isSampleName } from '@/lib/demoMaker';
import KarteView from '@/components/kendo/KarteView';
import PresetAnalysisSection from '@/components/kendo/PresetAnalysisSection';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';

const CATEGORY_COLORS = { total: '#5c4124', shin: '#9c6b3f', gi: '#b98f42', tai: '#6f7d4a' };
const CATEGORY_LABELS = { total: '総合', shin: '心', gi: '技', tai: '体' };

function formatDate(dateStr) {
  const d = new Date(dateStr);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}
function formatFullDate(dateStr) {
  const d = new Date(dateStr);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}
function ScoreChange({ current, previous }) {
  if (previous == null) return null;
  const diff = current - previous;
  if (diff > 0) return <span className="inline-flex items-center gap-0.5 text-emerald-600"><TrendingUp className="h-3 w-3" />+{diff}</span>;
  if (diff < 0) return <span className="inline-flex items-center gap-0.5 text-red-500"><TrendingDown className="h-3 w-3" />{diff}</span>;
  return <span className="inline-flex items-center gap-0.5 text-stone-400"><Minus className="h-3 w-3" />±0</span>;
}

const AGE_TABS = [
  { key: 'all', label: 'すべて' },
  { key: 'adult', label: '大人' },
  { key: 'child', label: '子供' },
];

function PlayerResultCard({ player, data, onSelect }: { player: Player; data: KarteData; onSelect: (playerId: string) => void }) {
  const latest = defaultLatestTechnique(data);
  const score = karteShinGiTai(data, latest);
  const byKey = Object.fromEntries(score.categories.map((c) => [c.key, c]));
  const updated = Math.max(
    data.intake?.updated ? data.intake.updated * 1000 : 0,
    ...data.techniques.map((t) => new Date(t.date).getTime()).filter(Number.isFinite),
  );
  const href = `/karte?player_id=${encodeURIComponent(player.id)}&name=${encodeURIComponent(data.name)}`;
  const value = (key: 'shin' | 'gi' | 'tai') => byKey[key]?.score == null
    ? (key === 'gi' ? '未分析' : '未回答')
    : `${byKey[key].score}点`;

  return (
    <div className="relative h-full rounded-xl border border-[#ddd2bf] bg-white p-5 transition-colors hover:border-brand-400">
      <button
        type="button"
        aria-label={`${data.name || '選手'}さんの詳しい結果を見る`}
        onClick={() => onSelect(player.id)}
        className="absolute inset-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" />
      <div className="pointer-events-none">
        <div className="flex items-start justify-between gap-4 border-b border-stone-100 pb-4">
          <div className="min-w-0">
            <p className="truncate text-lg font-bold text-stone-900">{data.name || '名前なし'}</p>
            <p className="mt-1 text-xs text-stone-500">骨格分析 {data.techniques.length}件</p>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[11px] font-medium text-stone-500">総合</p>
            <p className="text-2xl font-bold text-brand-700">{score.total == null ? '—' : score.total}<span className="ml-0.5 text-xs font-medium text-stone-500">{score.total == null ? '' : '点'}</span></p>
          </div>
        </div>
        <dl className="grid grid-cols-3 divide-x divide-stone-100 py-4 text-center">
          {(['shin', 'gi', 'tai'] as const).map((key) => (
            <div key={key} className="px-1">
              <dt className="text-xs font-semibold text-stone-600">{{ shin: '心', gi: '技', tai: '体' }[key]}</dt>
              <dd className={`mt-1 text-sm font-bold ${byKey[key]?.score == null ? 'text-stone-400' : 'text-stone-900'}`}>{value(key)}</dd>
            </div>
          ))}
        </dl>
        <div className="flex items-center justify-between border-t border-stone-100 pt-3 text-xs text-stone-500">
          <span>{data.fitness?.complete ? `体力評価 ${data.fitness.grade}` : '体力評価 未回答'}</span>
          <span>{updated > 0 ? `更新 ${new Date(updated).toLocaleDateString('ja-JP')}` : 'まだ記録がありません'}</span>
        </div>
      </div>
      <Link to={href} target="_blank" rel="noreferrer" className="relative z-10 mt-3 inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline">
        別ページで開く／印刷 <ExternalLink className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

export default function AnalysisList() {
  const { toast } = useToast();
  const { isAdmin } = useAuth();
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [players, setPlayers] = useState<Player[]>([]);
  const [intake, setIntake] = useState<IntakePlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const [ageFilter, setAgeFilter] = useState('all');
  const [playerFilter, setPlayerFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [resetOpen, setResetOpen] = useState(false);
  const [deleteWord, setDeleteWord] = useState('');
  const [resetting, setResetting] = useState(false);
  const karteRef = useRef<HTMLDivElement>(null);
  const selectPlayer = (playerId: string) => {
    setPlayerFilter(playerId);
    window.setTimeout(() => karteRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const refresh = async () => {
    try {
      const [analysisRows, playerRows, intakeRows] = await Promise.all([
        listAnalyses(),
        listPlayers(),
        fetchIntakePlayers().catch(() => [] as IntakePlayer[]),
      ]);
      setAnalyses(analysisRows);
      setPlayers(playerRows);
      setIntake(intakeRows);
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };
  useEffect(() => { refresh(); }, []);

  const demoAnalyses = visibleDemoAnalyses() as unknown as Analysis[];
  const realAnalyses = analyses.filter((a) => !isDemoId(a.id));
  const historyAnalyses = [...realAnalyses, ...demoAnalyses]
    .filter((a, i, rows) => rows.findIndex((x) => x.id === a.id) === i)
    .sort((a, b) => +new Date(analysisDate(b)) - +new Date(analysisDate(a)));
  const summaryPlayers = useMemo(() => {
    const regular = players.filter((p) => !isDemoId(p.id) && !isSampleName(p.name));
    const samples: Player[] = [];
    for (const p of [...visibleDemoPlayers() as Player[], ...players.filter((x) => isDemoId(x.id) || isSampleName(x.name))]) {
      if (!samples.some((q) => nameKey(q.name) === nameKey(p.name))) samples.push(p);
    }
    return [...regular, ...samples];
  }, [players]);
  const analysisIndex = useMemo(() => indexKarteAnalyses(historyAnalyses), [analyses, demoAnalyses]);
  const playerResults = useMemo(
    () => summaryPlayers.map((player) => ({ player, data: buildKarteData(player, intake, analysisIndex) })),
    [summaryPlayers, intake, analysisIndex],
  );
  const regularResults = playerResults.filter(({ player }) => !isDemoId(player.id) && !isSampleName(player.name));
  const sampleResults = playerResults.filter(({ player }) => isDemoId(player.id) || isSampleName(player.name));
  const selectedPlayer = summaryPlayers.find((p) => p.id === playerFilter);
  const selectedRealAnalyses = selectedPlayer ? realAnalyses.filter((a) => (
    a.player_id ? a.player_id === selectedPlayer.id : isPlayersAnalysis(a, String(selectedPlayer.name || ''))
  )) : [];
  const matchesFilters = (a: Analysis) => {
    const ageMatches = ageFilter === 'all' || a.age_category === ageFilter;
    const playerMatches = !selectedPlayer
      || (a.player_id ? a.player_id === selectedPlayer.id : isPlayersAnalysis(a, String(selectedPlayer.name || '')));
    return ageMatches && playerMatches;
  };
  const filtered = historyAnalyses.filter(matchesFilters);

  // 全員では実データを優先し、実データがないときだけサンプルを使う。選手指定時はその選手の表示中データを使う。
  const chartSource = playerFilter === 'all' ? (realAnalyses.length > 0 ? realAnalyses : demoAnalyses) : historyAnalyses;
  const chartAnalyses = chartSource
    .filter(matchesFilters)
    .filter((a) => Number.isFinite(Number(a.total_score)))
    .sort((a, b) => +new Date(analysisDate(a)) - +new Date(analysisDate(b)));
  const scoreNumber = (value: unknown): number | null => {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  const chartData = chartAnalyses.map((a, idx) => ({
    label: formatDate(analysisDate(a)),
    date: formatFullDate(analysisDate(a)),
    index: idx + 1,
    total: scoreNumber(a.total_score),
    shin: scoreNumber(a.shin_score),
    gi: scoreNumber(a.gi_score),
    tai: scoreNumber(a.tai_score),
  }));
  const latest = chartAnalyses[chartAnalyses.length - 1];
  const previous = chartAnalyses.length > 1 ? chartAnalyses[chartAnalyses.length - 2] : null;
  const summaryCards = latest ? [
    { key: 'total', label: '総合', score: latest.total_score, prev: previous?.total_score },
    { key: 'shin', label: '心（メンタル）', score: latest.shin_score, prev: previous?.shin_score },
    { key: 'gi', label: '技（技術）', score: latest.gi_score, prev: previous?.gi_score },
    { key: 'tai', label: '体（フィジカル）', score: latest.tai_score, prev: previous?.tai_score },
  ] : [];

  const handleDelete = async (e, a) => {
    e.preventDefault();
    e.stopPropagation();
    if (!confirm('この分析を削除しますか？')) return;
    try {
      await deleteAnalysis(a);
      await refresh();
      toast({ title: '削除しました' });
    } catch (err) {
      console.error(err);
      toast({ title: '削除に失敗しました', variant: 'destructive' });
    }
  };

  const handleStartRename = (e, a) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(a.id);
    setEditName(a.title || '動画');
  };

  const handleSaveRename = async (e, a) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      await updateAnalysis(a, { title: editName });
      setEditingId(null);
      setEditName('');
      await refresh();
      toast({ title: '名前を変更しました' });
    } catch (err) {
      console.error(err);
      toast({ title: '名前の変更に失敗しました', variant: 'destructive' });
    }
  };

  const handleCancelRename = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setEditingId(null);
    setEditName('');
  };

  const closeReset = () => {
    setResetOpen(false);
    setDeleteWord('');
  };

  const deleteRealRows = async (rows: Analysis[]) => {
    if (!rows.length || resetting) return;
    setResetting(true);
    const results = await Promise.allSettled(rows.map((a) => deleteAnalysis(a)));
    const deleted = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.length - deleted;
    if (selectedPlayer && rows.some((a) => (
      a.player_id ? a.player_id === selectedPlayer.id : isPlayersAnalysis(a, String(selectedPlayer.name || ''))
    ))) setPlayerFilter('all');
    await refresh();
    setResetting(false);
    closeReset();
    toast({
      title: `${deleted}件削除しました`,
      description: failed > 0 ? `${failed}件は削除できませんでした。もう一度お試しください。` : undefined,
      variant: failed > 0 ? 'destructive' : 'default',
    });
  };

  const deleteSamples = async () => {
    if (!demoAnalyses.length || resetting) return;
    setResetting(true);
    const count = demoAnalyses.length;
    dismissAllDemo();
    if (selectedPlayer && isDemoId(selectedPlayer.id)) setPlayerFilter('all');
    await refresh();
    setResetting(false);
    closeReset();
    toast({ title: `${count}件のサンプルを消しました` });
  };

  return (
    <div className={`${selectedPlayer ? 'max-w-6xl' : 'max-w-4xl'} mx-auto space-y-6`}>
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">分析一覧</h1>
          <p className="text-stone-500 text-sm">選手の分析結果とスコアの変化を確認できます</p>
        </div>
        {realAnalyses.length + demoAnalyses.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => setResetOpen(true)}
            className="gap-1.5 text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300">
            <RotateCcw className="h-4 w-4" />
            リセット
          </Button>
        )}
      </div>

      <Dialog open={resetOpen} onOpenChange={(open) => { if (!resetting) { setResetOpen(open); if (!open) setDeleteWord(''); } }}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader className="">
            <DialogTitle>分析履歴をリセット</DialogTitle>
            <DialogDescription>消す範囲を選んでください。消した分析は元に戻せません。</DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {selectedPlayer && (
              <div className="rounded-xl border border-stone-200 bg-white p-4">
                <p className="font-semibold text-stone-900">選んでいる選手の分析だけ消す</p>
                <p className="mt-1 text-sm text-stone-600">{selectedPlayer.name || '名前なし'}さんの実分析：{selectedRealAnalyses.length}件</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={resetting || selectedRealAnalyses.length === 0}
                  onClick={() => deleteRealRows(selectedRealAnalyses)}
                  className="mt-3 border-red-200 text-red-700 hover:bg-red-50">
                  {selectedRealAnalyses.length}件を消す
                </Button>
              </div>
            )}

            <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
              <p className="font-semibold text-stone-900">サンプル（デモ）を消す</p>
              <p className="mt-1 text-sm text-stone-600">表示中のサンプル：{demoAnalyses.length}件。サーバーの分析は消しません。</p>
              <Button
                type="button"
                variant="outline"
                disabled={resetting || demoAnalyses.length === 0}
                onClick={deleteSamples}
                className="mt-3 border-amber-300 text-amber-800 hover:bg-amber-50">
                {demoAnalyses.length}件のサンプルを消す
              </Button>
            </div>

            <div className="rounded-xl border-2 border-red-200 bg-red-50/60 p-4">
              <p className="font-semibold text-red-900">見えている分析をすべて消す</p>
              <p className="mt-1 text-sm text-red-800">実分析 {realAnalyses.length}件を削除します。サンプルは含みません。</p>
              {isAdmin && (
                <p className="mt-2 rounded-lg bg-white px-3 py-2 text-sm font-semibold text-red-800">
                  管理者には、ほかの家族の分析も表示されています。この操作にはその分析も含まれます。
                </p>
              )}
              <label className="mt-3 block text-sm text-stone-700">
                確認のため「削除」と入力してください
                <Input value={deleteWord} onChange={(e) => setDeleteWord(e.target.value)} className="mt-1 bg-white" placeholder="削除" />
              </label>
              <Button
                type="button"
                disabled={resetting || realAnalyses.length === 0 || deleteWord !== '削除'}
                onClick={() => deleteRealRows(realAnalyses)}
                className="mt-3 bg-red-700 text-white hover:bg-red-800">
                見えている実分析 {realAnalyses.length}件を消す
              </Button>
            </div>
          </div>

          <DialogFooter className="">
            <Button type="button" variant="outline" disabled={resetting} onClick={closeReset}>閉じる</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 本格分析プリセット（小太郎/三郎/小次郎・骨格分析ボタンで解析） */}
      <PresetAnalysisSection onDone={refresh} />

      {!loading && (
        <section className="space-y-4 border-t border-stone-200 pt-7">
          <div>
            <p className="text-xs font-semibold tracking-[0.16em] text-brand-700">選手ごとの記録</p>
            <h2 className="mt-1 text-xl font-bold text-stone-900">心・技・体のまとめ</h2>
            <p className="mt-1 text-sm text-stone-600">選手を選ぶと、詳しい結果を見られます。</p>
          </div>
          {regularResults.length > 0 ? (
            <PlayerSlider>
              {regularResults.map(({ player, data }) => <PlayerResultCard key={player.id} player={player} data={data} onSelect={selectPlayer} />)}
            </PlayerSlider>
          ) : (
            <div className="rounded-xl border border-stone-200 bg-white px-5 py-8 text-center text-sm text-stone-500">
              選手管理で選手を登録すると、ここに結果が出ます。
            </div>
          )}
          {sampleResults.length > 0 && (
            <details className="rounded-xl border border-stone-200 bg-stone-50/70 px-4 py-3" open={regularResults.length === 0}>
              <summary className="cursor-pointer text-sm font-semibold text-stone-700">サンプル（{sampleResults.length}人）</summary>
              <div className="mt-4">
                <PlayerSlider>
                  {sampleResults.map(({ player, data }) => <PlayerResultCard key={player.id} player={player} data={data} onSelect={selectPlayer} />)}
                </PlayerSlider>
              </div>
            </details>
          )}
        </section>
      )}

      <section className="space-y-4 border-t border-stone-200 pt-7">
        <div>
          <p className="text-xs font-semibold tracking-[0.16em] text-brand-700">動画の記録</p>
          <h2 className="mt-1 text-xl font-bold text-stone-900">骨格分析</h2>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <label className="block min-w-0 sm:w-64">
            <span className="mb-1 block text-xs font-semibold text-stone-600">選手で絞りこむ</span>
            <select value={playerFilter} onChange={(e) => e.target.value === 'all' ? setPlayerFilter('all') : selectPlayer(e.target.value)} className="h-10 w-full rounded-lg border border-[#d8cdbb] bg-white px-3 text-sm text-stone-800">
              <option value="all">全員</option>
              {regularResults.length > 0 && (
                <optgroup label="選手">
                  {regularResults.map(({ player }) => <option key={player.id} value={player.id}>{player.name || '名前なし'}</option>)}
                </optgroup>
              )}
              {sampleResults.length > 0 && (
                <optgroup label="サンプル">
                  {sampleResults.map(({ player }) => <option key={player.id} value={player.id}>{player.name || '名前なし'}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          <div className="flex gap-2">
            {AGE_TABS.map((tab) => (
              <button
                key={tab.key}
                onClick={() => setAgeFilter(tab.key)}
                className={`px-4 py-2 rounded-lg text-sm font-semibold border shadow-sm transition-all active:translate-y-px ${
                  ageFilter === tab.key
                    ? 'bg-brand-600 border-brand-700 text-white'
                    : 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'
                }`}>
                {tab.label}
                <span className={`ml-1.5 text-xs ${ageFilter === tab.key ? 'text-brand-100' : 'text-stone-400'}`}>
                  {tab.key === 'all' ? historyAnalyses.length : historyAnalyses.filter((a) => a.age_category === tab.key).length}
                </span>
              </button>
            ))}
          </div>
        </div>
        {analyses.length >= 500 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">表示できる最新500件までを集計しています。</p>
        )}
      </section>

      {selectedPlayer && (
        <section ref={karteRef} className="scroll-mt-4 rounded-2xl border border-[#d8cdbb] bg-[#faf8f4] p-4 sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
            <div>
              <p className="text-xs font-semibold tracking-[0.16em] text-brand-700">選手の詳しい結果</p>
              <h2 className="mt-1 text-xl font-bold text-stone-900">{selectedPlayer.name || '名前なし'}さんの心技体</h2>
            </div>
            <Link
              to={`/karte?player_id=${encodeURIComponent(selectedPlayer.id)}&name=${encodeURIComponent(String(selectedPlayer.name || ''))}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">
              別ページで開く／印刷 <ExternalLink className="h-4 w-4" />
            </Link>
          </div>
          <KarteView key={selectedPlayer.id} playerId={selectedPlayer.id} name={String(selectedPlayer.name || '')} embedded />
        </section>
      )}

      {/* 成長推移（旧「成長推移」ページから統合）— フィルターに連動 */}
      {chartAnalyses.length > 0 && (
        <div className="space-y-6">
          {/* 最新スコアサマリー */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {summaryCards.map((card) => (
              <div key={card.key} className="bg-white rounded-xl border border-stone-100 p-4">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-medium text-stone-500">{card.label}</span>
                  {card.prev != null && <ScoreChange current={card.score ?? 0} previous={card.prev} />}
                </div>
                <p className="text-2xl font-bold" style={{ color: CATEGORY_COLORS[card.key] }}>
                  {card.score != null ? card.score : '—'}
                  <span className="text-xs text-stone-400 ml-0.5">/100</span>
                </p>
              </div>
            ))}
          </div>

          {/* 推移グラフ */}
          <div className="bg-white rounded-2xl border border-stone-100 p-5 sm:p-6">
            <h2 className="font-semibold text-stone-900 mb-4 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-brand-500" />
              スコア推移
            </h2>
            {chartAnalyses.length === 1 ? (
              <div className="h-64 flex items-center justify-center text-stone-400 text-sm">
                2件目の分析を完了すると推移が表示されます
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ece5d6" />
                  <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#a89f8c' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#a89f8c' }} axisLine={false} tickLine={false} />
                  <Tooltip content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const data = payload[0].payload;
                    return (
                      <div className="bg-white border border-stone-100 rounded-lg shadow-md p-3 text-xs">
                        <p className="font-medium text-stone-700 mb-2">{data.date}（{data.index}件目）</p>
                        {Object.keys(CATEGORY_LABELS).map((key) => (
                          <div key={key} className="flex items-center justify-between gap-4 mb-0.5">
                            <span className="flex items-center gap-1.5 text-stone-500">
                              <span className="w-2 h-2 rounded-full" style={{ background: CATEGORY_COLORS[key] }} />
                              {CATEGORY_LABELS[key]}
                            </span>
                            <span className="font-medium text-stone-700">{data[key] ?? '—'}</span>
                          </div>
                        ))}
                      </div>
                    );
                  }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} iconType="circle" formatter={(value) => <span className="text-stone-600">{value}</span>} />
                  {Object.keys(CATEGORY_LABELS).map((key) => (
                    <Line key={key} type="monotone" dataKey={key} name={CATEGORY_LABELS[key]}
                      stroke={CATEGORY_COLORS[key]} strokeWidth={2} dot={{ r: 3 }} activeDot={{ r: 5 }}
                      isAnimationActive={false} connectNulls />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-2xl border border-stone-100">
          <BarChart3 className="h-10 w-10 text-stone-200 mx-auto mb-3" />
          <p className="text-stone-400 mb-4">このカテゴリーの分析結果はありません</p>
          <Link to="/upload" className="text-brand-600 text-sm font-medium hover:underline">
            動画をアップロードして分析を始める →
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {chartAnalyses.length > 0 && (
            <h2 className="font-semibold text-stone-900 pt-2">分析履歴</h2>
          )}
          {filtered.map((a) => (
            <Link
              key={a.id}
              to={`/analysis/${a.id}`}
              className="block bg-white rounded-xl border border-stone-100 p-4 transition-all hover:shadow-md hover:border-brand-100 cursor-pointer">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full text-emerald-600 bg-emerald-50">
                    <CheckCircle className="h-3.5 w-3.5" />
                    完了
                  </div>
                  {isDemoId(a.id) && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full border border-amber-200 bg-amber-50 text-amber-800">サンプル</span>
                  )}
                  {a.age_category && (
                    <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                      a.age_category === 'child' ? 'text-orange-600 bg-orange-50' : 'text-brand-600 bg-brand-50'
                    }`}>
                      {a.age_category === 'child' ? '子供' : '大人'}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    {editingId === a.id ? (
                      <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                        <Input
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveRename(e, a);
                            if (e.key === 'Escape') handleCancelRename(e);
                          }}
                          className="h-7 text-sm"
                          autoFocus />
                        <button onClick={(e) => handleSaveRename(e, a)} className="text-emerald-600 hover:bg-emerald-50 p-1 rounded">
                          <Check className="h-4 w-4" />
                        </button>
                        <button onClick={handleCancelRename} className="text-stone-400 hover:bg-stone-100 p-1 rounded">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm font-medium text-stone-900 truncate">{a.title || '動画'}</p>
                        <p className="text-xs text-stone-400">
                          {analysisPlayerName(a) ? `${analysisPlayerName(a)} ・ ` : ''}{new Date(analysisDate(a)).toLocaleDateString('ja-JP')}
                        </p>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  {a.total_score != null && (
                    <div className="text-right">
                      <span className="text-2xl font-bold text-stone-900">{a.total_score}</span>
                      <span className="text-xs text-stone-400 ml-0.5">/100</span>
                    </div>
                  )}
                  {editingId !== a.id && (
                    <div className="flex items-center gap-1">
                      <button onClick={(e) => handleStartRename(e, a)} className="text-stone-300 hover:text-brand-600 p-1 rounded hover:bg-brand-50 transition-colors">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={(e) => handleDelete(e, a)} className="text-stone-300 hover:text-red-600 p-1 rounded hover:bg-red-50 transition-colors">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  {editingId !== a.id && <ArrowRight className="h-4 w-4 text-stone-300" />}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
