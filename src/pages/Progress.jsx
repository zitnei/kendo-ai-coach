import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Loader2, TrendingUp, TrendingDown, Minus, ArrowRight } from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend, Dot
} from 'recharts';

const CATEGORY_COLORS = {
  total: '#5c4124',
  shin: '#9c6b3f',
  gi: '#b98f42',
  tai: '#6f7d4a',
};

const CATEGORY_LABELS = {
  total: '総合',
  shin: '心',
  gi: '技',
  tai: '体',
};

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

export default function Progress() {
  const [analyses, setAnalyses] = useState([]);
  const [videos, setVideos] = useState({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const [analysisList, userVids] = await Promise.all([
          base44.entities.Analysis.list('-created_date'),
          base44.entities.UserVideo.list(),
        ]);
        const vMap = {};
        userVids.forEach(v => { vMap[v.id] = v; });
        setVideos(vMap);
        // Only completed analyses with scores, chronological (oldest first for chart)
        const completed = analysisList
          .filter(a => a.status === 'completed' && a.total_score != null)
          .reverse(); // oldest first
        setAnalyses(completed);
      } catch (err) {
        console.error(err);
      }
      setLoading(false);
    };
    load();
  }, []);

  if (loading) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
      </div>
    );
  }

  if (analyses.length === 0) {
    return (
      <div className="max-w-4xl mx-auto text-center py-16">
        <TrendingUp className="h-10 w-10 text-stone-200 mx-auto mb-3" />
        <p className="text-stone-400 mb-4">分析結果がまだありません</p>
        <Link to="/upload" className="text-brand-600 text-sm font-medium hover:underline">
          動画をアップロードして分析を始める →
        </Link>
      </div>
    );
  }

  // Build chart data
  const chartData = analyses.map((a, idx) => ({
    label: `${formatDate(a.created_date)}`,
    date: formatFullDate(a.created_date),
    index: idx + 1,
    total: a.total_score,
    shin: a.shin_score,
    gi: a.gi_score,
    tai: a.tai_score,
  }));

  const latest = analyses[analyses.length - 1];
  const previous = analyses.length > 1 ? analyses[analyses.length - 2] : null;

  const summaryCards = [
    { key: 'total', label: '総合', score: latest.total_score, prev: previous?.total_score },
    { key: 'shin', label: '心（メンタル）', score: latest.shin_score, prev: previous?.shin_score },
    { key: 'gi', label: '技（技術）', score: latest.gi_score, prev: previous?.gi_score },
    { key: 'tai', label: '体（フィジカル）', score: latest.tai_score, prev: previous?.tai_score },
  ];

  // Chronological list (newest first for display)
  const listAnalyses = [...analyses].reverse();

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-stone-900 mb-1">成長の推移</h1>
        <p className="text-stone-500 text-sm">時系列でスコアの変化を比較し、フォームの改善を確認できます</p>
      </div>

      {/* Latest Score Summary */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {summaryCards.map(card => (
          <div key={card.key} className="bg-white rounded-xl border border-stone-100 p-4">
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-stone-500">{card.label}</span>
              {card.prev != null && (
                <ScoreChange current={card.score ?? 0} previous={card.prev} />
              )}
            </div>
            <p className={`text-2xl font-bold`} style={{ color: CATEGORY_COLORS[card.key] }}>
              {card.score != null ? card.score : '—'}
              <span className="text-xs text-stone-400 ml-0.5">/100</span>
            </p>
          </div>
        ))}
      </div>

      {/* Trend Chart */}
      <div className="bg-white rounded-2xl border border-stone-100 p-5 sm:p-6">
        <h2 className="font-semibold text-stone-900 mb-4 flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-brand-500" />
          スコア推移
        </h2>
        {analyses.length === 1 ? (
          <div className="h-64 flex items-center justify-center text-stone-400 text-sm">
            2件目の分析を完了すると推移が表示されます
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={320}>
            <LineChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#ece5d6" />
              <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#a89f8c' }} axisLine={false} tickLine={false} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 12, fill: '#a89f8c' }} axisLine={false} tickLine={false} />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const data = payload[0].payload;
                  return (
                    <div className="bg-white border border-stone-100 rounded-lg shadow-md p-3 text-xs">
                      <p className="font-medium text-stone-700 mb-2">{data.date}（{data.index}件目）</p>
                      {Object.keys(CATEGORY_LABELS).map(key => (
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
                }}
              />
              <Legend
                wrapperStyle={{ fontSize: 12 }}
                iconType="circle"
                formatter={(value) => <span className="text-stone-600">{value}</span>}
              />
              {Object.keys(CATEGORY_LABELS).map(key => (
                <Line
                  key={key}
                  type="monotone"
                  dataKey={key}
                  name={CATEGORY_LABELS[key]}
                  stroke={CATEGORY_COLORS[key]}
                  strokeWidth={2}
                  dot={<Dot r={3} />}
                  activeDot={{ r: 5 }}
                  connectNulls
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Chronological List */}
      <div>
        <h2 className="font-semibold text-stone-900 mb-3">分析履歴（新しい順）</h2>
        <div className="space-y-2">
          {listAnalyses.map((a, idx) => {
            const realIdx = analyses.length - 1 - idx;
            const prev = realIdx > 0 ? analyses[realIdx - 1] : null;
            const userVideo = videos[a.user_video_id];
            return (
              <Link
                key={a.id}
                to={`/analysis/${a.id}`}
                className="block bg-white rounded-xl border border-stone-100 p-4 hover:shadow-md hover:border-brand-100 transition-all"
              >
                <div className="flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900 truncate">
                      {userVideo?.title || '動画'}
                    </p>
                    <p className="text-xs text-stone-400 mt-0.5">{formatFullDate(a.created_date)}</p>
                  </div>
                  <div className="flex items-center gap-4">
                    {/* Category mini-scores */}
                    <div className="hidden sm:flex items-center gap-2.5">
                      {['shin', 'gi', 'tai'].map(key => (
                        <div key={key} className="text-center">
                          <p className="text-[10px] text-stone-400">{CATEGORY_LABELS[key]}</p>
                          <p className="text-sm font-bold" style={{ color: CATEGORY_COLORS[key] }}>
                            {a[`${key}_score`] ?? '—'}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="text-right">
                      <p className="text-2xl font-bold text-stone-900">{a.total_score}</p>
                      <div className="flex justify-end">
                        <ScoreChange current={a.total_score} previous={prev?.total_score} />
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-stone-300 flex-shrink-0" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}