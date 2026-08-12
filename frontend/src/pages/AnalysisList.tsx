import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, ArrowRight, BarChart3, Trash2, Pencil, RotateCcw, Check, X, TrendingUp, TrendingDown, Minus, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { listAnalyses, updateAnalysis, deleteAnalysis, clearAnalyses, analysisDate } from '@/lib/store';
import type { Analysis } from '@/lib/types';
import PresetAnalysisSection from '@/components/kendo/PresetAnalysisSection';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Dot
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

export default function AnalysisList() {
  const { toast } = useToast();
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [loading, setLoading] = useState(true);
  const [ageFilter, setAgeFilter] = useState('all');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');

  const refresh = async () => {
    try {
      setAnalyses(await listAnalyses());
    } catch (err) {
      console.error(err);
    }
    setLoading(false);
  };
  useEffect(() => { refresh(); }, []);

  const filtered = ageFilter === 'all' ? analyses : analyses.filter((a) => a.age_category === ageFilter);

  // 推移グラフ用：フィルタ後の完了分析をスコアありに絞り、古い順に並べる
  const chartAnalyses = [...filtered]
    .filter((a) => a.total_score != null)
    .sort((a, b) => +new Date(analysisDate(a)) - +new Date(analysisDate(b)));
  const chartData = chartAnalyses.map((a, idx) => ({
    label: formatDate(analysisDate(a)),
    date: formatFullDate(analysisDate(a)),
    index: idx + 1,
    total: a.total_score,
    shin: a.shin_score,
    gi: a.gi_score,
    tai: a.tai_score,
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

  const handleReset = async () => {
    if (!confirm('すべての分析結果を削除しますか？この操作は取り消せません。')) return;
    try {
      await clearAnalyses();
      await refresh();
      toast({ title: 'すべての分析結果を削除しました' });
    } catch (err) {
      console.error(err);
      toast({ title: '削除に失敗しました', variant: 'destructive' });
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">分析一覧</h1>
          <p className="text-stone-500 text-sm">この端末内に保存された分析結果とスコア推移</p>
        </div>
        {analyses.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleReset}
            className="gap-1.5 text-red-600 border-red-200 hover:bg-red-50 hover:border-red-300">
            <RotateCcw className="h-4 w-4" />
            リセット
          </Button>
        )}
      </div>

      {/* 本格分析プリセット（小太郎/三郎/小次郎・骨格分析ボタンで解析） */}
      <PresetAnalysisSection onDone={refresh} />

      {/* Age category buttons */}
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
              {tab.key === 'all' ? analyses.length : analyses.filter((a) => a.age_category === tab.key).length}
            </span>
          </button>
        ))}
      </div>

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
                      stroke={CATEGORY_COLORS[key]} strokeWidth={2} dot={<Dot r={3} />} activeDot={{ r: 5 }} connectNulls />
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
                          {new Date(analysisDate(a)).toLocaleDateString('ja-JP')}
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
