import React, { useMemo, useState } from 'react';
import { TrendingUp, TrendingDown, Minus, HelpCircle, Upload, Loader2, ExternalLink } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/AuthContext';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { masterGrowth, type Verdict } from '@/lib/masterGrowth';

// 1年分の分析から「八段の先生との近さ」の推移と、伸びたかの判定を出す（lib/masterGrowth.ts）。
const V: Record<Verdict, { label: string; cls: string; Icon: any }> = {
  up: { label: '伸びた', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', Icon: TrendingUp },
  down: { label: '下がった', cls: 'bg-red-50 text-red-800 border-red-200', Icon: TrendingDown },
  flat: { label: 'はっきりした差はまだ無い', cls: 'bg-stone-50 text-stone-700 border-stone-200', Icon: Minus },
  unknown: { label: 'まだ判断できない', cls: 'bg-stone-50 text-stone-500 border-stone-200', Icon: HelpCircle },
};

const parse = (sd: unknown): any => { if (!sd) return null; if (typeof sd === 'object') return sd; try { return JSON.parse(String(sd)); } catch { return null; } };

/** スプレッドシートに書く「分析ごと」の行（八段の先生と比べていない分析も、総合スコアなどは残す） */
function exportRows(analyses: any[]) {
  return analyses.map((a) => {
    const sd = parse(a.score_details) || {};
    const mc = sd.masterComparison, sgt = sd.shinGiTai;
    const cat = (k: string) => sgt?.categories?.find((c: any) => c.key === k)?.score ?? null;
    return {
      id: a.id, date: String(a.performed_date || a.created_date || '').slice(0, 10),
      overall: mc?.overall ?? null, kamae: mc?.phaseScores?.kamae ?? null, furikaburi: mc?.phaseScores?.furikaburi ?? null,
      datotsu: mc?.phaseScores?.datotsu ?? null, zanshin: mc?.phaseScores?.zanshin ?? null, strikes: mc?.strikes?.length ?? null,
      main: mc?.main?.title ?? (mc ? '大きなずれなし' : ''), teaching: sd.teaching?.text ?? '',
      total: a.total_score ?? sgt?.total ?? null, shin: cat('shin'), gi: cat('gi'), tai: cat('tai'), master: mc?.master ?? '',
    };
  });
}

export default function MasterGrowthSection({ analyses, player, playerId }: { analyses: any[]; player?: string; playerId?: string }) {
  const g = useMemo(() => masterGrowth(analyses), [analyses]);
  const v = V[g.verdict];
  const { user } = useAuth() as any;
  // 個人データなので、書き出せるのは管理者とスタッフだけ（サーバーも同じ決まり）
  const canExport = !!player && ['admin', 'staff'].includes(String(user?.role || ''));
  const [exp, setExp] = useState<{ busy: boolean; url?: string; error?: string }>({ busy: false });
  const save = async () => {
    setExp({ busy: true });
    try {
      const r = await api<any>('POST', '/drive/growth', {
        player, playerId,
        rows: exportRows(analyses),
        growth: {
          ...g, label: v.label, points: undefined,
          issues: g.issues.map((x) => ({ ...x, label: x.verdict === 'up' ? '直ってきた' : x.verdict === 'down' ? '増えた' : x.verdict === 'flat' ? '変わらない' : '判断できない' })),
        },
      });
      setExp({ busy: false, url: r?.url });
    } catch (e: any) {
      setExp({ busy: false, error: String(e?.message || e) });
    }
  };
  return (
    <section className="rounded-2xl border border-brand-200 bg-white p-4 sm:p-5 space-y-3">
      <div>
        <h3 className="font-bold text-stone-900">八段の先生との近さ — 1年の成長</h3>
        <p className="text-xs text-stone-500">この1年の分析（{g.points.length}回）で、打突を八段の先生と比べた結果の移り変わり</p>
        {canExport && (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button onClick={save} disabled={exp.busy}
              className="inline-flex items-center gap-1 rounded-full border border-stone-300 bg-white px-3 py-1 text-xs font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60">
              {exp.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}Googleドライブ（個人データ）に保存
            </button>
            {exp.url && <a href={exp.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-brand-700 hover:underline">保存しました・開く <ExternalLink className="h-3 w-3" /></a>}
            {exp.error && <span className="text-xs text-red-700">{exp.error}</span>}
          </div>
        )}
      </div>
      <div className={`flex items-start gap-2 rounded-xl border p-3 ${v.cls}`}>
        <v.Icon className="h-5 w-5 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">{v.label}</p>
          <p className="text-sm leading-relaxed">{g.reason}</p>
          {g.before && g.after && (
            <p className="text-[11px] mt-1 opacity-80">最初の時期 {g.before.from}〜{g.before.to}: {g.before.mean}点（{g.before.n}本） → 最近 {g.after.from}〜{g.after.to}: {g.after.mean}点（{g.after.n}本）</p>
          )}
        </div>
      </div>
      {g.points.length >= 2 && (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={g.points} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="date" tick={{ fontSize: 10 }} />
              <YAxis domain={[50, 100]} tick={{ fontSize: 10 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Line type="monotone" dataKey="overall" name="全体" stroke="#9a6b1f" strokeWidth={2.5} dot />
              <Line type="monotone" dataKey="furikaburi" name="振りかぶり" stroke="#7d8a52" dot={false} />
              <Line type="monotone" dataKey="datotsu" name="打つ瞬間" stroke="#b91d23" dot={false} />
              <Line type="monotone" dataKey="zanshin" name="残心" stroke="#2563eb" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      {g.issues.length > 0 && (
        <div>
          <p className="text-xs font-semibold text-stone-600 mb-1">直す所が出た割合（打突のうち）</p>
          <ul className="space-y-1">
            {g.issues.slice(0, 5).map((x) => (
              <li key={x.key} className="flex flex-wrap items-center gap-x-2 text-sm">
                <span className="text-stone-800">{x.title}</span>
                <span className="tabular-nums text-stone-500">{x.before}% → {x.after}%</span>
                <span className={`text-[11px] rounded-full px-2 border ${V[x.verdict === 'up' ? 'up' : x.verdict].cls}`}>
                  {x.verdict === 'up' ? '直ってきた' : x.verdict === 'down' ? '増えた' : x.verdict === 'flat' ? '変わらない' : '判断できない'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-[10px] text-stone-400 leading-relaxed">
        たまたまの上下で「伸びた」と言わないよう、打突1本ずつのばらつきを見て、差がはっきりしているときだけ判定します。
        撮る向き・距離をそろえるほど正確になります。
      </p>
    </section>
  );
}
