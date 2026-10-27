import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/AuthContext';
import { api } from '@/lib/api';
import { parsePositionLabels, parseSkeleton, parseStrikeLabels, parseTrackLabels, type PositionLabels, type StrikeLabels } from '@/lib/labeling';
import { scoreStrikes, scoreTracking } from '@/lib/gtScore';

type Stored = { id:string; sha256:string; video_name:string; kind:string; labeler:string; created_date:string; data:any };
type ImportResult = { name:string; ok:boolean; reason:string };
const color = (n:number) => n >= .95 ? 'text-green-700' : n < .5 ? 'text-red-700' : 'text-amber-700';
export default function GroundTruth() {
  const { isAdmin, isStaff } = useAuth(); const [rows,setRows]=useState<Stored[]>([]); const [results,setResults]=useState<ImportResult[]>([]);
  const [positionId,setPositionId]=useState(''); const [strikeId,setStrikeId]=useState(''); const [skeleton,setSkeleton]=useState<any>(null); const [board,setBoard]=useState<any>(null);
  const load=()=>api<Stored[]>('GET','/gt/labels').then(setRows).catch(()=>setRows([])); useEffect(()=>{ void load(); },[]);
  const upload=async(list:FileList|null)=>{ if(!list)return; const out:ImportResult[]=[]; for(const f of [...list]) try { const text=await f.text(); const raw=JSON.parse(text);
    const parsed=raw.kind==='positions'?parsePositionLabels(text):raw.kind==='strikes'?parseStrikeLabels(text):raw.kind==='tracking'?parseTrackLabels(text):(()=>{throw Error('kind が対象外です')})();
    if(!parsed.manifest) throw Error('manifest がありません（古い形式は取り込めません）'); await api('POST','/gt/labels',parsed); out.push({name:f.name,ok:true,reason:'取込済み'});
    }catch(e:any){out.push({name:f.name,ok:false,reason:String(e?.message||e)})} setResults(out); await load(); };
  const groups=useMemo(()=>Object.values(rows.reduce<Record<string,Stored[]>>((a,r)=>{(a[r.sha256]??=[]).push(r);return a},{})),[rows]);
  const run=()=>{ if(!skeleton)return; const p=rows.find(r=>r.id===positionId)?.data as PositionLabels|undefined, s=rows.find(r=>r.id===strikeId)?.data as StrikeLabels|undefined;
    setBoard({tracking:p?scoreTracking(p,skeleton):null,strikes:s?scoreStrikes(s,skeleton.detected_strikes||skeleton.strikes||[],skeleton):null}); };
  if(!isAdmin&&!isStaff)return <p>このページは管理者またはスタッフだけが使えます。</p>;
  return <div className="max-w-5xl mx-auto space-y-8"><header><h1 className="text-2xl font-bold">正解データ</h1><p className="text-sm text-stone-500 mt-1">{isAdmin?'SHA-256が同じ動画をまとめて保管し、手元の骨格JSONを採点します。':'自分がアプリに送った正解データを確認できます。'}</p></header>
    {isAdmin&&<section className="border rounded-lg p-5 space-y-3"><h2 className="font-bold">JSONを取り込む</h2><input type="file" multiple accept=".json" onChange={e=>upload(e.target.files)}/>{results.map(r=><p key={r.name} className={`text-sm ${r.ok?'text-green-700':'text-red-700'}`}>{r.ok?'OK':'エラー'} {r.name}: {r.reason}</p>)}</section>}
    <section className="space-y-3"><h2 className="font-bold">保管中</h2>{groups.map(g=><div key={g[0].sha256} className="border rounded-lg p-4"><b>{g[0].video_name||'動画名なし'}</b><p className="text-xs text-stone-500 break-all">{g[0].sha256}</p><div className="mt-2 space-y-1">{g.map(r=><div key={r.id} className="flex justify-between text-sm"><span>{r.kind} / {r.labeler}</span><button className="text-red-700" onClick={async()=>{if(confirm('削除しますか？')){await api('DELETE',`/gt/labels/${r.id}`);load()}}}>削除</button></div>)}</div></div>)}</section>
    {isAdmin&&<section className="border-t pt-6 space-y-3"><h2 className="font-bold">簡易精度ボード</h2><div className="grid sm:grid-cols-2 gap-3"><label className="text-sm">位置の正解<select className="block w-full border p-2" value={positionId} onChange={e=>setPositionId(e.target.value)}><option value="">選択なし</option>{rows.filter(r=>r.kind==='positions').map(r=><option key={r.id} value={r.id}>{r.video_name} / {r.labeler}</option>)}</select></label><label className="text-sm">打突の正解<select className="block w-full border p-2" value={strikeId} onChange={e=>setStrikeId(e.target.value)}><option value="">選択なし</option>{rows.filter(r=>r.kind==='strikes').map(r=><option key={r.id} value={r.id}>{r.video_name} / {r.labeler}</option>)}</select></label></div>
      <label className="text-sm block">骨格frames JSON<input className="block mt-1" type="file" accept=".json" onChange={async e=>{const f=e.target.files?.[0];if(f)try{const raw=JSON.parse(await f.text());setSkeleton({...parseSkeleton(JSON.stringify(raw)),detected_strikes:raw.detected_strikes,strikes:raw.strikes})}catch(x){alert(x)}}}/></label><Button disabled={!skeleton||(!positionId&&!strikeId)} onClick={run}>測る</Button>
      {board?.tracking&&(['p1','p2'] as const).map(p=>{const x=board.tracking[p],d=Math.max(1,x.denominator);return <div key={p} className="text-sm"><b>{p.toUpperCase()}</b> <span className={color(x.correct/d)}>正しい {Math.round(x.correct/d*100)}%</span> / 別人 {Math.round(x.wrong_person/d*100)}% / 欠落 {Math.round(x.missing/d*100)}% / 入替 {x.swaps}</div>})}
      {board?.strikes&&<p className="text-sm"><b>打突</b> <span className={color(board.strikes.precision)}>precision {Math.round(board.strikes.precision*100)}%</span> / recall {Math.round(board.strikes.recall*100)}% / F1 {Math.round(board.strikes.f1*100)}%</p>}<p className="text-xs text-stone-500">緑: 95%以上 / 赤: 50%未満</p></section>}
    {isAdmin&&<Link className="text-sm underline" to="/admin">管理者ページへ戻る</Link>}</div>;
}
