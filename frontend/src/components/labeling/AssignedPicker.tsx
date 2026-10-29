// 印付けの最初の画面: 「やる動画」から1本選ぶだけで始められる。
// 自分のファイルを使うときだけ、下の「自分のファイルから選ぶ」を開く。
import React, { useEffect, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { PlayCircle } from 'lucide-react';
import { listAssignments, type Assignment } from '@/lib/assigned';

const clock = (t: number) => `${Math.floor(t / 60)}分${String(Math.round(t % 60)).padStart(2, '0')}秒`;
const state = (v?: { attempt: number; complete: boolean }) => (!v ? 'まだ' : v.complete ? '完成' : '途中');

export default function AssignedPicker({ kind, children }: { kind: 'positions' | 'strikes'; children: React.ReactNode }) {
  const nav = useNavigate();
  const loc = useLocation();
  const [items, setItems] = useState<Assignment[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { listAssignments().then(setItems).catch(() => setFailed(true)); }, []);
  const none = failed || (items && items.length === 0);

  return <div className="space-y-4">
    <section className="rounded-xl border-2 border-[#e8553d] p-4 space-y-3">
      <h3 className="font-bold">やる動画を選んでください</h3>
      {!items && !failed && <p className="text-sm text-muted-foreground">読み込んでいます…</p>}
      {failed && <p className="text-sm text-amber-800">やる動画を読み込めませんでした。管理者に連絡するか、下の「自分のファイルから選ぶ」を使ってください。</p>}
      {items && items.length === 0 && <p className="text-sm text-muted-foreground">いまは、やる動画がありません。管理者に入れてもらってください。</p>}
      {items && items.length > 0 && <div className="grid gap-2 sm:grid-cols-2">
        {items.map((v, i) => <button key={v.sha256} type="button"
          onClick={() => nav(`${loc.pathname}?sha=${v.sha256}`)}
          className="flex items-center gap-3 rounded-lg border bg-background p-3 text-left hover:border-[#e8553d] hover:bg-[#e8553d]/5">
          <PlayCircle className="h-8 w-8 shrink-0 text-[#e8553d]" />
          <span className="min-w-0">
            <span className="block font-bold">動画{i + 1}<span className="ml-2 text-xs font-normal text-muted-foreground">{clock(v.duration)}</span></span>
            <span className="block text-xs text-muted-foreground">あなた: {state(v.mine[kind])}・完成した人 {v.people_done[kind] || 0}人</span>
          </span>
        </button>)}
      </div>}
    </section>
    <details open={!!none} className="rounded-lg border p-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground">自分のファイルから選ぶ（ふつうは使いません）</summary>
      <div className="mt-3 space-y-4">{children}</div>
    </details>
  </div>;
}

/** kind があるときだけ「やる動画」を上に出し、ファイル選びは折りたたむ */
export function MaybeAssigned({ kind, children }: { kind?: 'positions' | 'strikes' | null; children: React.ReactNode }) {
  return kind ? <AssignedPicker kind={kind}>{children}</AssignedPicker> : <>{children}</>;
}
