// 印付けのトップに出す「やる動画」。管理者が正解データのページで預けた動画が並び、
// 押すと動画と骨格がサーバーから自動で読み込まれて、そのまま印付けが始まる。
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Swords, CheckCircle2, Circle, CircleDot } from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';
import { listAssignments, type Assignment } from '@/lib/assigned';

const clock = (t: number) => `${Math.floor(t / 60)}分${String(Math.round(t % 60)).padStart(2, '0')}秒`;

function Status({ v }: { v?: { attempt: number; complete: boolean } }) {
  if (!v) return <span className="inline-flex items-center gap-1 text-stone-500"><Circle className="h-3.5 w-3.5" />まだ</span>;
  if (v.complete) return <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />完成（{v.attempt}回目）</span>;
  return <span className="inline-flex items-center gap-1 text-amber-700"><CircleDot className="h-3.5 w-3.5" />途中（{v.attempt}回目）</span>;
}

export default function AssignedVideos() {
  const { isAdmin, isStaff } = useAuth();
  const [items, setItems] = useState<Assignment[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!isAdmin && !isStaff) return;
    listAssignments().then(setItems).catch(() => setFailed(true));
  }, [isAdmin, isStaff]);
  if (!isAdmin && !isStaff) return null;

  return <section className="space-y-3 rounded-xl border-2 border-[#e8553d] p-4">
    <div>
      <h2 className="text-xl font-bold">やる動画（こちらをやってください）</h2>
      <p className="text-sm text-muted-foreground">押すと、動画と骨格が自動で読み込まれて、そのまま始まります。ファイルを選ぶ必要はありません。</p>
    </div>
    {failed && <p className="text-sm text-amber-800">やる動画を読み込めませんでした。少し待ってから開き直してください。</p>}
    {items && items.length === 0 && <p className="text-sm text-muted-foreground">いまは、やる動画がありません。{isAdmin ? '「正解データ」のページの「評価動画を追加」から入れてください。' : '管理者に入れてもらってください。'}</p>}
    {items && items.length > 0 && <ul className="divide-y rounded-lg border">
      {items.map((v, i) => <li key={v.sha256} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3">
        <div className="min-w-0 flex-1">
          <p className="font-semibold">動画{i + 1}<span className="ml-2 text-xs font-normal text-muted-foreground">{v.name}・{clock(v.duration)}</span></p>
          <p className="mt-0.5 flex flex-wrap gap-x-4 text-xs">
            <span>選手の位置: <Status v={v.mine.positions} /></span>
            <span>打突: <Status v={v.mine.strikes} /></span>
            <span className="text-muted-foreground">完成した人 位置{v.people_done.positions || 0}人・打突{v.people_done.strikes || 0}人</span>
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link to={`/label/positions?sha=${v.sha256}`} className="inline-flex items-center gap-1 rounded-lg bg-[#e8553d] px-3 py-1.5 text-sm font-bold text-white hover:bg-[#d4472f]"><MapPin className="h-4 w-4" />① 選手の位置</Link>
          <Link to={`/label/strikes?sha=${v.sha256}`} className="inline-flex items-center gap-1 rounded-lg border border-[#e8553d] px-3 py-1.5 text-sm font-bold text-[#c2410c] hover:bg-[#e8553d]/10"><Swords className="h-4 w-4" />② 打突</Link>
        </div>
      </li>)}
    </ul>}
  </section>;
}
