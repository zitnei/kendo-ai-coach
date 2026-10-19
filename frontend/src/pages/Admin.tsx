import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Lock, ShieldCheck, LogOut, Loader2, Users, BarChart3, Database, Video, Trash2, Download,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { base44 } from '@/api/base44Client';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';

// 管理者ゲート。合い言葉の照合はサーバー（base44/functions/adminData）で行う。
// クライアントに合い言葉を埋めるとビルド後のJSから読めてしまうため、ここには持たない。
// 全ユーザー横断の読み取りも同じ関数がサービスロールで行う（RLSは自分の行しか通さない）。
//
// 合い言葉はタブを閉じるまで sessionStorage に置く。以降の呼び出しに毎回添えるため。
const SESSION_KEY = 'kendo_admin_pw';

const TABS = [
  { key: 'dashboard', label: '利用状況', icon: BarChart3 },
  { key: 'users', label: 'ユーザー', icon: Users },
  { key: 'analyses', label: '分析データ', icon: Database },
  { key: 'videos', label: 'お手本動画/スライド資料', icon: Video },
];

const TAB_BASE = 'px-4 py-2 rounded-lg text-sm font-semibold border shadow-sm transition-all active:translate-y-px inline-flex items-center gap-1.5';
const TAB_ON = 'bg-brand-600 border-brand-700 text-white';
const TAB_OFF = 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow';

const AGE_LABELS: Record<string, string> = { adult: '大人', child: '子供', unknown: '未設定' };
const TECH_LABELS: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き', unknown: '未設定' };

// Base44 をやめる前に、全部のデータを手元に残すための書き出し（表ごとに 200 件ずつ取り出してまとめる）
const EXPORT_ENTITIES = ['User', 'Player', 'Analysis', 'Proposal', 'ReferenceVideo', 'UserVideo'];

async function exportAllData(onProgress: (text: string) => void) {
  const out: Record<string, any[]> = {};
  for (const entity of EXPORT_ENTITIES) {
    const rows: any[] = [];
    for (let skip = 0; skip < 100000; skip += 200) {
      onProgress(`${entity}: ${rows.length} 件…`);
      const page = await callAdmin('exportPage', { entity, skip });
      rows.push(...(page?.rows || []));
      if (page?.done || !page?.rows?.length) break;
    }
    out[entity] = rows;
  }
  const counts = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length]));
  const body = { kind: 'base44_export', exported_at: new Date().toISOString(), counts, data: out };
  const blob = new Blob([JSON.stringify(body)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `kendo-base44-全データ_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return counts;
}

function callAdmin(action: string, params: Record<string, any> = {}) {
  const password = sessionStorage.getItem(SESSION_KEY) || '';
  return base44.functions.invoke('adminData', { password, action, ...params });
}

/** サーバーが返す理由（合い言葉未設定など）をそのまま見せる */
function errText(err: any): string {
  return err?.data?.error || err?.message || '通信に失敗しました';
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('ja-JP');
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-stone-100 p-4">
      <p className="text-xs text-stone-400">{label}</p>
      <p className="text-2xl font-bold text-stone-900 mt-1">{value}</p>
    </div>
  );
}

function Breakdown({ title, data, labels }: { title: string; data: Record<string, number>; labels: Record<string, string> }) {
  const entries = Object.entries(data || {}).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((s, [, n]) => s + n, 0);
  return (
    <div className="bg-white rounded-xl border border-stone-100 p-4">
      <p className="text-sm font-semibold text-stone-900 mb-3">{title}</p>
      {entries.length === 0 ? (
        <p className="text-stone-400 text-sm">データがありません</p>
      ) : (
        <div className="space-y-2">
          {entries.map(([k, n]) => (
            <div key={k}>
              <div className="flex justify-between text-xs text-stone-600 mb-1">
                <span>{labels[k] || k}</span>
                <span>{n}件</span>
              </div>
              <div className="h-1.5 bg-stone-100 rounded-full overflow-hidden">
                <div className="h-full bg-brand-500 rounded-full" style={{ width: `${total ? (n / total) * 100 : 0}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const Spinner = () => (
  <div className="flex justify-center py-12">
    <Loader2 className="h-6 w-6 animate-spin text-stone-300" />
  </div>
);

export default function Admin() {
  const { toast } = useToast();
  const [authed, setAuthed] = useState<boolean>(() => !!sessionStorage.getItem(SESSION_KEY));
  const [pw, setPw] = useState('');
  const [checking, setChecking] = useState(false);

  const [tab, setTab] = useState('dashboard');
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState('');   // 全データ書き出しの途中経過
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any>(null);
  const [analyses, setAnalyses] = useState<any[] | null>(null);
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setChecking(true);
    try {
      sessionStorage.setItem(SESSION_KEY, pw);
      await callAdmin('verify');
      setAuthed(true);
      setPw('');
      toast({ title: '管理者ページに入りました' });
    } catch (err: any) {
      sessionStorage.removeItem(SESSION_KEY);
      setPw('');
      toast({ title: errText(err), variant: 'destructive' });
    }
    setChecking(false);
  };

  const lock = () => {
    sessionStorage.removeItem(SESSION_KEY);
    setAuthed(false);
    setStats(null);
    setUsers(null);
    setAnalyses(null);
    toast({ title: 'ロックしました' });
  };

  // タブを開いたときにそのタブの分だけ取りに行く
  useEffect(() => {
    if (!authed) return;
    let cancelled = false;
    const load = async () => {
      if (tab === 'videos') return;
      if (tab === 'dashboard' && stats) return;
      if (tab === 'users' && users) return;
      if (tab === 'analyses' && analyses) return;
      setLoading(true);
      try {
        const data = await callAdmin(tab);
        if (cancelled) return;
        if (tab === 'dashboard') setStats(data);
        if (tab === 'users') setUsers(data);
        if (tab === 'analyses') setAnalyses(data.analyses);
      } catch (err: any) {
        if (!cancelled) toast({ title: errText(err), variant: 'destructive' });
      }
      if (!cancelled) setLoading(false);
    };
    load();
    return () => { cancelled = true; };
  }, [authed, tab]);

  const handleDeleteSelected = async () => {
    if (selected.size === 0) return;
    if (!confirm(`${selected.size}件の分析を削除しますか？この操作は取り消せません。`)) return;
    setLoading(true);
    try {
      for (const id of selected) await callAdmin('deleteAnalysis', { analysis_id: id });
      setSelected(new Set());
      const data = await callAdmin('analyses');
      setAnalyses(data.analyses);
      setStats(null); // 件数が変わるので集計を取り直させる
      toast({ title: '削除しました' });
    } catch (err: any) {
      toast({ title: errText(err), variant: 'destructive' });
    }
    setLoading(false);
  };

  const exportCsv = () => {
    if (!analyses) return;
    const head = ['日時', '所有者', 'タイトル', '総合', '心', '技', '体', '年齢', '技'];
    const rows = analyses.map((a) => [
      a.performed_or_created || '', a.created_by || '', a.title || '',
      a.total_score ?? '', a.shin_score ?? '', a.gi_score ?? '', a.tai_score ?? '',
      AGE_LABELS[a.age_category] || '', TECH_LABELS[a.technique_type] || '',
    ]);
    const csv = [head, ...rows]
      .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    // Excel が UTF-8 と判定できるように BOM を付ける
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `kendo-analyses-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!authed) {
    return (
      <div className="max-w-sm mx-auto mt-8 sm:mt-12">
        <div className="bg-white rounded-2xl border border-stone-100 p-6 sm:p-8 text-center shadow-sm">
          <div className="w-14 h-14 rounded-full bg-brand-100 flex items-center justify-center mx-auto mb-4">
            <Lock className="h-7 w-7 text-brand-600" />
          </div>
          <h1 className="text-xl font-bold text-stone-900 mb-1">管理者ページ</h1>
          <p className="text-sm text-stone-500 mb-6">合い言葉を入力してください</p>
          <form onSubmit={submit} className="space-y-3">
            <Input
              type="password"
              value={pw}
              onChange={(e) => setPw(e.target.value)}
              placeholder="合い言葉"
              autoFocus
              className="text-center"
            />
            <Button type="submit" disabled={checking} className="w-full bg-brand-600 hover:bg-brand-700 text-white">
              {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : '入室する'}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  const owners = analyses ? Array.from(new Set(analyses.map((a) => a.created_by || '不明'))).sort() : [];
  const shownAnalyses = analyses
    ? ownerFilter === 'all' ? analyses : analyses.filter((a) => (a.created_by || '不明') === ownerFilter)
    : [];

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <ShieldCheck className="h-6 w-6 text-brand-600 shrink-0" />
          <h1 className="text-2xl font-bold text-stone-900 truncate">管理者ページ</h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" disabled={!!exporting} className="gap-1.5"
            onClick={async () => {
              setExporting('準備しています…');
              try {
                const c = await exportAllData(setExporting);
                toast({ title: '全データを書き出しました', description: Object.entries(c).map(([k, n]) => `${k} ${n}件`).join(' / ') });
              } catch (err: any) {
                toast({ title: `書き出せませんでした: ${errText(err)}`, variant: 'destructive' });
              } finally {
                setExporting('');
              }
            }}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {exporting || '全データを書き出す（保存用）'}
          </Button>
          <Button variant="outline" size="sm" onClick={lock} className="gap-1.5">
            <LogOut className="h-4 w-4" />
            ロックする
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.key} onClick={() => setTab(t.key)} className={`${TAB_BASE} ${tab === t.key ? TAB_ON : TAB_OFF}`}>
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {loading && <Spinner />}

      {/* 利用状況 */}
      {!loading && tab === 'dashboard' && stats && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Stat label="ユーザー" value={stats.totals.users} />
            <Stat label="分析" value={stats.totals.analyses} />
            <Stat label="選手" value={stats.totals.players} />
            <Stat label="平均スコア" value={stats.avg_total_score ?? '—'} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Stat label="直近7日の分析" value={stats.recent.last7} />
            <Stat label="直近30日の分析" value={stats.recent.last30} />
          </div>

          <div className="bg-white rounded-2xl border border-stone-100 p-4 sm:p-5">
            <p className="text-sm font-semibold text-stone-900 mb-3">日別の分析件数（直近30日）</p>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={stats.daily}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0ebe0" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#a8a29e' }} tickFormatter={(d) => d.slice(5)} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#a8a29e' }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="count" stroke="#a87c38" strokeWidth={2} dot={false} name="分析" />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Breakdown title="年齢カテゴリー別" data={stats.by_age_category} labels={AGE_LABELS} />
            <Breakdown title="技別" data={stats.by_technique} labels={TECH_LABELS} />
          </div>
        </div>
      )}

      {/* ユーザー */}
      {!loading && tab === 'users' && users && (
        <div className="space-y-3">
          {users.users.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-stone-100">
              <Users className="h-10 w-10 text-stone-200 mx-auto mb-3" />
              <p className="text-stone-400">ユーザーがいません</p>
            </div>
          ) : (
            users.users.map((u: any) => (
              <div key={u.id} className="bg-white rounded-xl border border-stone-100 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-stone-900 truncate">{u.full_name || u.email}</p>
                    <p className="text-xs text-stone-400 truncate">{u.email}</p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold text-stone-900">{u.analysis_count}件</p>
                    <p className="text-xs text-stone-400">平均 {u.avg_total_score ?? '—'}</p>
                  </div>
                </div>
                <div className="flex gap-4 mt-2 text-xs text-stone-400">
                  <span>登録 {fmtDate(u.created_date)}</span>
                  <span>最終利用 {fmtDate(u.last_analysis_date)}</span>
                </div>
              </div>
            ))
          )}
          {users.orphan_owners?.length > 0 && (
            <p className="text-xs text-stone-400">
              ユーザー一覧に無い所有者の分析があります: {users.orphan_owners.join(', ')}
            </p>
          )}
        </div>
      )}

      {/* 分析データ */}
      {!loading && tab === 'analyses' && analyses && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="h-9 rounded-lg border border-[#ddd2bf] bg-white/80 px-3 text-sm text-stone-700"
            >
              <option value="all">すべての所有者（{analyses.length}件）</option>
              {owners.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
            <Button variant="outline" size="sm" onClick={exportCsv} className="gap-1.5">
              <Download className="h-4 w-4" />
              CSV
            </Button>
            {selected.size > 0 && (
              <Button size="sm" onClick={handleDeleteSelected} className="gap-1.5 bg-red-600 hover:bg-red-700 text-white">
                <Trash2 className="h-4 w-4" />
                {selected.size}件を削除
              </Button>
            )}
          </div>

          <p className="text-xs text-stone-400">
            削除できるのはサーバー上の分析結果です。動画は各利用者の端末内にあるため、ここからは消せません。
          </p>

          {shownAnalyses.length === 0 ? (
            <div className="text-center py-12 bg-white rounded-2xl border border-stone-100">
              <Database className="h-10 w-10 text-stone-200 mx-auto mb-3" />
              <p className="text-stone-400">分析データがありません</p>
            </div>
          ) : (
            shownAnalyses.map((a) => (
              <label key={a.id} className="flex items-center gap-3 bg-white rounded-xl border border-stone-100 p-4 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected.has(a.id)}
                  onChange={(e) => {
                    const next = new Set(selected);
                    if (e.target.checked) next.add(a.id); else next.delete(a.id);
                    setSelected(next);
                  }}
                  className="h-4 w-4 accent-brand-600 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-stone-900 truncate">{a.title || '動画'}</p>
                  <p className="text-xs text-stone-400 truncate">
                    {a.created_by || '不明'}・{fmtDate(a.performed_or_created)}
                    {a.technique_type ? `・${TECH_LABELS[a.technique_type]}` : ''}
                    {a.age_category ? `・${AGE_LABELS[a.age_category]}` : ''}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-stone-900">{a.total_score ?? '—'}</p>
                  <p className="text-xs text-stone-400">心{a.shin_score ?? '—'} 技{a.gi_score ?? '—'} 体{a.tai_score ?? '—'}</p>
                </div>
              </label>
            ))
          )}
        </div>
      )}

      {/* お手本 */}
      {!loading && tab === 'videos' && (
        <div className="bg-white rounded-2xl border border-stone-100 p-6 sm:p-8 text-center">
          <Video className="h-10 w-10 text-stone-200 mx-auto mb-3" />
          <p className="text-stone-600 text-sm mb-1">お手本動画/スライド資料は全ユーザー共有です</p>
          <p className="text-stone-400 text-xs mb-4">登録・削除は既存のページから行えます。</p>
          <Link to="/reference-videos" className="text-brand-600 text-sm font-medium hover:underline">
            お手本動画/スライド資料のページを開く →
          </Link>
        </div>
      )}
    </div>
  );
}
