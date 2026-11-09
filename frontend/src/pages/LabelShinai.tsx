// 竹刀の先の印付け（/label/shinai）。backend/shinai/label_tool.py のブラウザ版。
// 手元（手首）は骨格で分かっているので、人は竹刀の先を1回押すだけ。
// 印を付けるコマは、打突の印の「打った瞬間」と「0.1秒前」（無ければ動画全体から60コマ）。
// まちがった印は、印が無いことより害になる。迷ったら「見えない・分からない」。
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Upload, ZoomIn, ZoomOut, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import LabelSetup, { type LabelSource } from '@/components/labeling/LabelSetup';
import { Shell } from '@/pages/LabelStrikes';
import LabelSubmitAction from '@/components/labeling/LabelSubmitAction';
import { useAuth } from '@/lib/AuthContext';
import { api } from '@/lib/api';
import { drawPose, loadDraft, saveDraft, saveExport, exportName, stem, SIDE_COLORS, type Pose } from '@/lib/labeling';
import {
  buildShinaiTargets, handAndScale, newShinaiLabels, playersAt, parseShinaiLabels, shinaiKey, shinaiQueue, shinaiReport,
  type ShinaiItem, type ShinaiLabels,
} from '@/lib/shinaiLabels';

const VIEW = 720;
const draftKey = (s: LabelSource) => `shinai:${s.videoName}:${s.labeler}`;
type StrikeSrc = { from: 'server' | 'file'; times: number[]; note: string } | null;

/** 2人の手元と竹刀が入る四角（正方形）。margin は肩〜腰の何倍まで広げるか */
function cropBox(poses: (Pose | null | undefined)[], W: number, H: number, margin: number): [number, number, number] {
  const xs: number[] = [], ys: number[] = [], sc: number[] = [];
  for (const p of poses) {
    const hs = handAndScale(p);
    if (!hs) continue;
    xs.push(hs.hand.x * W); ys.push(hs.hand.y * H); sc.push(hs.scale * H);
  }
  if (!xs.length) { const side = Math.min(W, H); return [(W - side) / 2, (H - side) / 2, side]; }
  const m = Math.max(...sc) * margin;
  const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, y0 = Math.min(...ys) - m, y1 = Math.max(...ys) + m;
  const side = Math.max(x1 - x0, y1 - y0, 120);
  return [(x0 + x1) / 2 - side / 2, (y0 + y1) / 2 - side / 2, side];
}

function ShinaiFrame({ video, src, t, player, items, onPick, sides, handTap }: {
  video: HTMLVideoElement | null; src: LabelSource; t: number; player: 0 | 1;
  items: Record<string, ShinaiItem>; onPick: (p: { x: number; y: number }) => void;
  /** このコマの左右（線が無い選手の分も入っている） */
  sides?: Partial<Record<0 | 1, 'L' | 'R'>>;
  /** 線の無い選手で、人が押した手元 */
  handTap?: { x: number; y: number } | null;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const geo = useRef({ bx: 0, by: 0, k: 1, W: 1, H: 1 });
  const [loading, setLoading] = useState(true);
  const [margin, setMargin] = useState(() => { try { return Number(localStorage.getItem('kendo_shinai_margin')) || 3.2; } catch { return 3.2; } });
  const zoom = (m: number) => { setMargin(m); try { localStorage.setItem('kendo_shinai_margin', String(m)); } catch { /* 覚えられなくてもよい */ } };
  // 骨格の線を出すか（線が竹刀にかぶって見づらいときは消す。「左・右」の札と手元の丸は残す）。選んだ方を覚えておく
  const [showSkel, setShowSkel] = useState(() => { try { return localStorage.getItem('kendo_shinai_skel') !== '0'; } catch { return true; } });
  const toggleSkel = () => setShowSkel((v) => { const n = !v; try { localStorage.setItem('kendo_shinai_skel', n ? '1' : '0'); } catch { /* 覚えられなくてもよい */ } return n; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'k' && !(e.target instanceof HTMLInputElement)) { toggleSkel(); e.preventDefault(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!video) return;
    let cancelled = false;
    setLoading(true);
    const fi = Math.round(t * (src.skel.pose_fps || 10));
    const paint = () => {
      if (cancelled) return;
      const c = ref.current, ctx = c?.getContext('2d');
      if (!c || !ctx) return;
      const W = video.videoWidth, H = video.videoHeight;
      const poses = (src.skel.frames[fi]?.poses || []).slice(0, 2) as (Pose | null)[];
      // 線の無い選手の番は、その人が枠の外に出やすいので広めに見せる
      const noLine = !playersAt(src.skel, fi).players.includes(player);
      const [bx, by, side] = cropBox(poses, W, H, noLine ? margin * 1.7 : margin);
      const k = VIEW / side;
      geo.current = { bx, by, k, W, H };
      c.width = VIEW; c.height = VIEW;
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, VIEW, VIEW);
      const sx = Math.max(0, bx), sy = Math.max(0, by), sw = Math.min(W, bx + side) - sx, sh = Math.min(H, by + side) - sy;
      if (sw > 0 && sh > 0) ctx.drawImage(video, sx, sy, sw, sh, (sx - bx) * k, (sy - by) * k, sw * k, sh * k);
      const P = (x: number, y: number): [number, number] => [(x * W - bx) * k, (y * H - by) * k];
      // 人には骨格の①②ではなく「画面の左・右」で聞く（①②は途中で入れ替わる・同じ人に2本乗ることがあるため）
      const info = playersAt(src.skel, fi);
      const shown = info.players;                        // 同じ人に2本乗っていれば1本だけ
      const sideOf = (i: 0 | 1) => sides?.[i] ?? info.sides[i];
      const color = (i: 0 | 1) => { const sd = sideOf(i); return sd ? SIDE_COLORS[sd] : '#ffffff'; };
      const word = (i: 0 | 1) => { const sd = sideOf(i); return sd === 'L' ? '左' : sd === 'R' ? '右' : 'この人'; };
      // いま押す選手だけを左右の色ではっきり、もう一人は灰色でうすく（「骨格を消す」のときは描かない）
      if (showSkel) shown.forEach((i) => {
        ctx.save();
        ctx.globalAlpha = i === player ? 0.9 : 0.3;
        drawPose(ctx, poses[i], i === player ? color(i) : '#9ca3af', (x, y) => P(x, y), '', '', i === player ? 1.4 : 1);
        ctx.restore();
      });
      // 頭の上に「左」「右」。いま押す選手は色つきの大きな札と▼、もう一人は灰色の小さな札
      shown.forEach((i) => {
        const p = poses[i];
        if (!p) return;
        const ys = ['nose', 'left_shoulder', 'right_shoulder'].map((n) => p[n]).filter(Boolean) as { x: number; y: number }[];
        if (!ys.length) return;
        const top = ys.reduce((q, r) => (r.y < q.y ? r : q));
        const [x, y0] = P(top.x, top.y);
        const now = i === player, text = word(i);
        ctx.save();
        ctx.font = `bold ${now ? 22 : 15}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        const w = ctx.measureText(text).width + (now ? 22 : 14), h = now ? 34 : 24;
        const y = Math.max(h / 2 + 2, y0 - (now ? 48 : 34));
        ctx.globalAlpha = now ? 1 : 0.75;
        ctx.fillStyle = now ? color(i) : '#6b7280';
        ctx.strokeStyle = now ? '#000' : '#fff'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.roundRect(x - w / 2, y - h / 2, w, h, 8); ctx.fill(); ctx.stroke();
        ctx.fillStyle = now ? '#000' : '#fff';
        ctx.fillText(text, x, y + 1);
        if (now) {
          ctx.fillStyle = color(i);
          ctx.beginPath(); ctx.moveTo(x - 8, y + h / 2 + 2); ctx.lineTo(x + 8, y + h / 2 + 2); ctx.lineTo(x, y + h / 2 + 12); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        ctx.restore();
      });
      // 線の無い選手: 付け終わった線（手元も人が押したもの）と、いま押した手元
      for (const i of [0, 1] as const) {
        if (shown.includes(i)) continue;
        const it = items[shinaiKey(t, i)];
        const hand = it?.visible && it.hand ? it.hand : i === player ? handTap : null;
        if (!hand) continue;
        const [hx, hy] = P(hand.x, hand.y);
        if (it?.visible && it.tip) {
          const [tx, ty] = P(it.tip.x, it.tip.y);
          ctx.strokeStyle = color(i); ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx, ty, 6, 0, Math.PI * 2); ctx.fill();
        }
        if (i === player) {
          ctx.save();
          ctx.lineWidth = 5; ctx.strokeStyle = '#000'; ctx.beginPath(); ctx.arc(hx, hy, 12, 0, Math.PI * 2); ctx.stroke();
          ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.beginPath(); ctx.arc(hx, hy, 12, 0, Math.PI * 2); ctx.stroke();
          ctx.font = 'bold 16px sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
          ctx.strokeText('手元', hx + 14, hy - 14); ctx.fillText('手元', hx + 14, hy - 14);
          ctx.restore();
        }
      }
      for (const i of shown) {
        const hs = handAndScale(poses[i]);
        if (!hs) continue;
        const it = items[shinaiKey(t, i)];
        // 手元を直したときは、押した所を手元にする（骨格の手首は灰色の小さな丸で残す）
        const fixed = it?.visible && it.hand_by === 'person' && it.hand ? it.hand : i === player && handTap ? handTap : null;
        if (fixed && i === player) {
          const [ox, oy] = P(hs.hand.x, hs.hand.y);
          ctx.save(); ctx.globalAlpha = 0.6; ctx.lineWidth = 2; ctx.strokeStyle = '#9ca3af';
          ctx.beginPath(); ctx.arc(ox, oy, 7, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        }
        const [hx, hy] = fixed ? P(fixed.x, fixed.y) : P(hs.hand.x, hs.hand.y);
        if (it?.visible && it.tip) {
          const [tx, ty] = P(it.tip.x, it.tip.y);
          ctx.strokeStyle = color(i); ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx, ty, 6, 0, Math.PI * 2); ctx.fill();
        }
        if (i !== player) continue;
        // 手元は白い丸（左右の色と見分けやすいように）
        ctx.save();
        ctx.lineWidth = 5; ctx.strokeStyle = '#000';
        ctx.beginPath(); ctx.arc(hx, hy, 12, 0, Math.PI * 2); ctx.stroke();
        ctx.lineWidth = 3; ctx.strokeStyle = '#fff';
        ctx.beginPath(); ctx.arc(hx, hy, 12, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(hx - 26, hy); ctx.lineTo(hx - 14, hy); ctx.moveTo(hx + 14, hy); ctx.lineTo(hx + 26, hy); ctx.stroke();
        ctx.font = 'bold 16px sans-serif'; ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 3;
        ctx.strokeText('手元', hx + 14, hy - 14); ctx.fillText('手元', hx + 14, hy - 14);
        ctx.restore();
      }
      setLoading(false);
    };
    const seek = () => {
      if (cancelled) return;
      if (Math.abs(video.currentTime - t) < 1e-3 && video.readyState >= 2) { paint(); return; }
      video.addEventListener('seeked', paint, { once: true });
      video.currentTime = t + 1e-3;
    };
    if (video.readyState >= 1) seek(); else video.addEventListener('loadedmetadata', seek, { once: true });
    return () => { cancelled = true; video.removeEventListener('seeked', paint); video.removeEventListener('loadedmetadata', seek); };
  }, [video, src, t, player, items, margin, sides, handTap, showSkel]);

  const click = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (loading) return;
    const r = e.currentTarget.getBoundingClientRect(), g = geo.current;
    const cx = ((e.clientX - r.left) / r.width) * VIEW, cy = ((e.clientY - r.top) / r.height) * VIEW;
    onPick({ x: (cx / g.k + g.bx) / g.W, y: (cy / g.k + g.by) / g.H });
  };

  return (
    <div className="space-y-1">
      <div className="relative mx-auto w-full max-w-[min(720px,70vh)]">
        <canvas ref={ref} width={VIEW} height={VIEW} onClick={click} aria-label="竹刀の先を押す画面"
          className="w-full h-auto rounded-md bg-neutral-900 cursor-crosshair touch-manipulation" />
        {loading && <div className="absolute inset-0 flex items-center justify-center text-white text-sm">読み込み中…</div>}
      </div>
      <div className="flex justify-center gap-2">
        <button type="button" onClick={() => zoom(Math.max(1.8, margin - 0.7))} className="flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-700"><ZoomIn className="h-3.5 w-3.5" />拡大</button>
        <button type="button" onClick={() => zoom(Math.min(6, margin + 0.7))} className="flex items-center gap-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-700"><ZoomOut className="h-3.5 w-3.5" />広く見る</button>
        <button type="button" onClick={toggleSkel} aria-pressed={!showSkel}
          className={`flex items-center gap-1 rounded border px-2 py-1 text-xs ${showSkel ? 'border-stone-300 bg-white text-stone-700' : 'border-stone-800 bg-stone-800 text-white'}`}>
          {showSkel ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{showSkel ? 'k 骨格を消す' : 'k 骨格を出す'}
        </button>
      </div>
    </div>
  );
}

export default function LabelShinai() {
  const { isAdmin, isStaff } = useAuth();
  const [src, setSrc] = useState<LabelSource | null>(null);
  const [data, setData] = useState<ShinaiLabels | null>(null);
  const [strikes, setStrikes] = useState<StrikeSrc | 'loading' | 'none'>('loading');
  const [storageOk, setStorageOk] = useState(true);
  const [msg, setMsg] = useState('');
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const [replaying, setReplaying] = useState(false);
  const order = useRef<string[]>([]);

  const queue = useMemo(() => (data ? shinaiQueue(data) : []), [data]);
  const cur = queue[0] ?? null;
  const curTarget = useMemo(() => (cur && data ? data.targets.find((x) => x.t === cur.t) ?? null : null), [cur, data]);
  const curManual = !!(cur && curTarget?.manual?.includes(cur.player));
  const [handTap, setHandTap] = useState<{ x: number; y: number } | null>(null);
  // 骨格の手元がずれているとき: 人が手元を押し直してから、竹刀の先を押す
  const [fixHand, setFixHand] = useState(false);
  useEffect(() => { setHandTap(null); setFixHand(false); }, [cur?.t, cur?.player]);
  const handMode = curManual || fixHand;
  const toggleFix = useCallback(() => {
    if (curManual) return;
    setHandTap(null);
    setMsg(fixHand ? '' : '正しい手元（両手のあいだ）を押してください');
    setFixHand(!fixHand);
  }, [curManual, fixHand]);
  // いま押す選手が画面の左か右か（前に作ったデータで記録が無いときは、骨格から出す）
  const curSide = useMemo(() => {
    if (!cur || !src || !data) return null;
    const tg = data.targets.find((x) => x.t === cur.t);
    return tg?.sides?.[cur.player] ?? playersAt(src.skel, Math.round(cur.t * (src.skel.pose_fps || 10))).sides[cur.player] ?? null;
  }, [cur, src, data]);

  // 動画を選んだら: 前の続きがあればそのまま。無ければ、打突の印を探す（サーバー → ファイル → 無し）
  const start = (s: LabelSource) => {
    setSrc(s);
    const prev = loadDraft<ShinaiLabels>(draftKey(s));
    const sameVideo = (d: ShinaiLabels) => (d.manifest?.sha256 && s.manifest?.sha256
      ? d.manifest.sha256.toLowerCase() === s.manifest.sha256.toLowerCase() : d.video_name === s.videoName);
    if (prev && prev.kind === 'shinai' && sameVideo(prev)) { setData({ ...prev, manifest: prev.manifest || s.manifest }); return; }
    setStrikes('loading');
    const sha = s.manifest?.sha256?.toLowerCase();
    if (!sha || !(isAdmin || isStaff)) { setStrikes('none'); return; }
    api<any[]>('GET', '/gt/labels').then((rows) => {
      const mine = rows.filter((r) => r.kind === 'strikes' && String(r.sha256).toLowerCase() === sha && Array.isArray(r.data?.marks) && r.data.marks.length);
      const best = mine.sort((a, b) => Number(b.complete) - Number(a.complete) || b.data.marks.length - a.data.marks.length)[0];
      setStrikes(best ? { from: 'server', times: best.data.marks.map((m: any) => Number(m.t)), note: `${best.labeler}さんの打突の印 ${best.data.marks.length}本` } : 'none');
    }).catch(() => setStrikes('none'));
  };
  const begin = (times: number[] | null) => {
    if (!src) return;
    const targets = buildShinaiTargets(src.skel, times);
    if (!targets.length) { setMsg('印を付けられるコマがありません（骨格の手元が取れていません）'); return; }
    setData(newShinaiLabels(src.videoName, src.skelName, src.labeler, targets, src.manifest));
  };
  const strikeFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d?.kind !== 'strikes' || !Array.isArray(d.marks)) throw new Error('打突の印のファイルではありません');
      if (src?.manifest?.sha256 && d.manifest?.sha256 && d.manifest.sha256.toLowerCase() !== src.manifest.sha256.toLowerCase()) throw new Error(`別の動画（${d.video_name}）の印です`);
      setStrikes({ from: 'file', times: d.marks.map((m: any) => Number(m.t)), note: `${f.name}（${d.marks.length}本）` });
    } catch (e: any) { setMsg(`読み込めませんでした: ${e?.message || e}`); }
  };

  useEffect(() => { if (src && data) setStorageOk(saveDraft(draftKey(src), data)); }, [src, data]);

  const record = useCallback((item: ShinaiItem) => {
    const key = shinaiKey(item.t, item.player);
    order.current.push(key);
    setData((d) => (d ? { ...d, items: { ...d.items, [key]: item } } : d));
    setMsg('');
  }, []);

  const pick = useCallback((p: { x: number; y: number }) => {
    if (!cur || !src) return;
    const fi = Math.round(cur.t * (src.skel.pose_fps || 10));
    // 動画の外（黒いところ）は押せない
    if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) { setMsg('動画の外です。動画の中を押してください'); return; }
    let hs = handAndScale(src.skel.frames[fi]?.poses?.[cur.player] as Pose | null);
    if (handMode) {
      // 線の無い選手・手元を直すとき: 1回目で手元、2回目で竹刀の先（押した手元から長さを確かめる）
      // 大きさ（肩〜腰）は自分の線、無ければもう一人の線から借りる
      if (!handTap) { setHandTap({ x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) }); setMsg('次に、その選手の竹刀の先を押してください'); return; }
      const other = handAndScale(src.skel.frames[fi]?.poses?.[cur.player] as Pose | null)
        ?? handAndScale(src.skel.frames[fi]?.poses?.[1 - cur.player] as Pose | null);
      if (!other) { setMsg('大きさが分からないコマです。「見えない」で進んでください'); return; }
      hs = { hand: handTap, scale: other.scale };
    }
    if (!hs) return;
    const H = src.manifest?.height || videoEl?.videoHeight || 1, W = src.manifest?.width || videoEl?.videoWidth || 1;
    const ratio = Math.hypot((p.x - hs.hand.x) * W, (p.y - hs.hand.y) * H) / (hs.scale * H);
    // 手元のすぐそば・遠すぎる所は押し間違いの見込みが高い（学習でも捨てる長さ: 肩〜腰の1〜5倍）
    if (ratio < 1 || ratio > 5) {
      const hint = handMode ? '' : '。手元の白い丸がずれているときは「h 手元を直す」';
      setMsg((ratio < 1 ? '手元に近すぎます。竹刀の「先」を押してください（見えないときは「見えない」）' : '手元から遠すぎます。その選手の竹刀の先を押してください') + hint);
      return;
    }
    record({ t: cur.t, player: cur.player, side: curSide ?? undefined, visible: true, tip: { x: Number(p.x.toFixed(4)), y: Number(p.y.toFixed(4)) },
      hand: { x: Number(hs.hand.x.toFixed(4)), y: Number(hs.hand.y.toFixed(4)) }, scale: Number(hs.scale.toFixed(4)),
      ...(handMode ? { hand_by: 'person' as const } : {}) });
  }, [cur, src, videoEl, record, curSide, handMode, handTap]);

  const skip = useCallback((reason: ShinaiItem['reason']) => { if (cur) record({ t: cur.t, player: cur.player, side: curSide ?? undefined, visible: false, reason }); }, [cur, record, curSide]);

  const back = useCallback(() => {
    if (handTap) { setHandTap(null); setMsg('手元を押し直してください'); return; }
    if (fixHand) { setFixHand(false); setMsg('骨格の手元に戻しました'); return; }
    if (!data) return;
    let key = order.current.pop();
    while (key && !(key in data.items)) key = order.current.pop();
    if (!key) {
      const done = data.targets.flatMap((tg) => tg.players.map((p) => shinaiKey(tg.t, p))).filter((k) => k in data.items);
      key = done[done.length - 1];
    }
    if (!key) return;
    const k = key;
    setData((d) => { if (!d) return d; const items = { ...d.items }; delete items[k]; return { ...d, items }; });
    setMsg('1つ前に戻りました');
  }, [data, handTap, fixHand]);

  // 前後を動画で見る（竹刀の向きが止めた絵だけでは分かりにくいとき）
  const replay = () => {
    const v = videoEl;
    if (!v || !cur) return;
    setReplaying(true);
    v.currentTime = Math.max(0, cur.t - 0.6);
    v.playbackRate = 0.5;
    void v.play();
    const stopAt = cur.t + 0.4, t0 = cur.t;
    const tick = () => {
      if (v.currentTime >= stopAt || v.paused) { v.pause(); v.currentTime = t0 + 1e-3; setReplaying(false); return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };

  useEffect(() => {
    if (!data) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'b' || e.key === 'u' || e.key === 'Escape') { back(); e.preventDefault(); }
      else if (e.key === 's') { skip('not_visible'); e.preventDefault(); }
      else if (e.key === 'x') { skip('crossed'); e.preventDefault(); }
      else if (e.key === 'n') { skip('not_player'); e.preventDefault(); }
      else if (e.key === 'h') { toggleFix(); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [data, back, skip, toggleFix]);

  const importFile = async (f: File | undefined) => {
    if (!f || !src) return;
    try {
      const d = parseShinaiLabels(await f.text());
      const other = d.manifest?.sha256 && src.manifest?.sha256
        ? d.manifest.sha256.toLowerCase() !== src.manifest.sha256.toLowerCase() : stem(d.video_name) !== stem(src.videoName);
      if (other) { setMsg(`！ この印は別の動画（${d.video_name}）のものです。読み込みませんでした`); return; }
      if (Object.keys(data?.items || {}).length && !window.confirm('いまの印を、読み込んだファイルで置き換えます。よろしいですか？')) return;
      order.current = [];
      setData({ ...d, labeler: src.labeler, frames_file: src.skelName });
      setMsg(`読み込みました（${Object.keys(d.items).length} 件）`);
    } catch (e: any) { setMsg(`読み込めませんでした: ${e?.message || e}`); }
  };

  if (!src) return <Shell><LabelSetup title="竹刀の先の印付け" onReady={start} /></Shell>;

  if (!data) {
    return (
      <Shell>
        <div className="max-w-xl space-y-4">
          <h2 className="text-lg font-bold">どのコマに印を付けますか</h2>
          <p className="text-sm text-muted-foreground">部位（面・小手・胴）を決めるのに要るのは、打った瞬間の竹刀です。打突の印があれば、各打突の「打った瞬間」と「0.1秒前」に印を付けます。</p>
          {strikes === 'loading' && <p className="text-sm">この動画の打突の印を探しています…</p>}
          {strikes && strikes !== 'loading' && strikes !== 'none' && (
            <div className="rounded-lg border p-3 space-y-2">
              <p className="text-sm">見つかりました: <b>{strikes.note}</b></p>
              <Button className="w-full h-12" onClick={() => begin(strikes.times)}>この打突の印で始める</Button>
            </div>
          )}
          <label className="block rounded-lg border p-3 space-y-1">
            <span className="text-sm">打突の印のファイル（.json）を選ぶ</span>
            <span className="flex items-center gap-1 text-xs"><Upload className="w-3 h-3" /><input type="file" accept=".json" onChange={(e) => strikeFile(e.target.files?.[0])} /></span>
          </label>
          <Button variant="outline" className="w-full" onClick={() => begin(null)}>打突の印なしで始める（動画全体から60コマ）</Button>
          {msg && <p className="text-sm text-orange-600">{msg}</p>}
        </div>
      </Shell>
    );
  }

  const rep = shinaiReport(data);
  return (
    <Shell>
      <video ref={setVideoEl} src={src.videoUrl} muted playsInline preload="auto" className="hidden" />
      <div className="grid lg:grid-cols-[1fr_300px] gap-4">
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap gap-x-4 text-sm">
            <b className="truncate max-w-full">{src.videoName}</b>
            <span>{rep.done + (cur ? 1 : 0)} / {rep.total}</span>
            {cur && <span>{cur.t.toFixed(1)}秒</span>}
            <span className="text-muted-foreground">付けている人: {src.labeler}</span>
          </div>
          {cur ? (
            <>
              <p className="text-base font-bold">
                <span className="mr-1 inline-flex items-center rounded-full border-2 border-black px-3 py-0.5 align-middle text-black" style={{ background: curSide ? SIDE_COLORS[curSide] : '#fff' }}>
                  {curSide === 'L' ? '左の選手' : curSide === 'R' ? '右の選手' : 'この選手'}
                </span>
                {handMode ? (
                  <>{curManual ? 'は骨格の線がありません。' : 'の手元を直します。'}<b className={handTap ? 'text-muted-foreground line-through' : ''}>1. 手元</b> → <b className={handTap ? '' : 'text-muted-foreground'}>2. 竹刀の<u>先</u></b> の順に押してください</>
                ) : (
                  <>の竹刀の<u>先</u>を押してください<span className="ml-1 text-sm font-normal text-muted-foreground">（白い丸が手元）</span></>
                )}
              </p>
              <ShinaiFrame video={videoEl} src={src} t={cur.t} player={cur.player} items={data.items} onPick={pick} sides={curTarget?.sides} handTap={handTap} />
              {!curManual && (
                <Button variant={fixHand ? 'default' : 'outline'} className="h-11 w-full" onClick={toggleFix} aria-pressed={fixHand}>
                  {fixHand ? 'h 手元を直すのをやめる（骨格の手元に戻す）' : 'h 手元を直す（白い丸がずれているとき）'}
                </Button>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Button variant="outline" className="h-12" onClick={() => skip('not_visible')}>s　見えない</Button>
                <Button variant="outline" className="h-12" onClick={() => skip('crossed')}>x　交差して分からない</Button>
                <Button variant="outline" className="h-12" onClick={() => skip('not_player')}>n　手元が選手でない</Button>
                <Button variant="outline" className="h-12" onClick={back}>b　1つ戻す</Button>
              </div>
              <Button variant="ghost" size="sm" disabled={replaying} onClick={replay}>{replaying ? '再生中…' : '▶ 前後を動画で見る（ゆっくり）'}</Button>
            </>
          ) : (
            <div className="border rounded-lg p-6 space-y-2">
              <div className="text-lg font-bold">全部終わりました。おつかれさまでした。</div>
              <p className="text-sm">「アプリに送る」か「書き出す」を押してください。</p>
              <Button variant="outline" onClick={back}>b　1つ戻す</Button>
            </div>
          )}
          {msg && <p className="text-sm text-orange-600 dark:text-orange-400">{msg}</p>}
          {!storageOk && <p className="text-sm text-red-600">このブラウザに保存できません（シークレットウィンドウ等）。こまめに「書き出す」を押してください。</p>}
        </div>

        <aside className="space-y-3 text-sm">
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">押すところ</div>
            <ul className="list-disc pl-5 space-y-1">
              <li>上に出ている<b>左の選手（橙）か右の選手（青）</b>の、白い丸（手元）から伸びている<b>竹刀の先</b>を1回押します。押すと次に進みます。</li>
              <li>竹刀の先が見えない・ぶれて分からないときは <b>s 見えない</b>。2本が重なってどちらか分からないときは <b>x</b>。</li>
              <li>白い丸が審判や観客の手に付いているときは <b>n</b>。2本の骨格が同じ人に重なっているコマは、1回だけ聞きます。</li>
              <li>押し間違えたら <b>b 1つ戻す</b>。<b>迷ったら押さない。</b>まちがった印は、印が無いことより害になります。</li>
              <li>小さくて押しにくいときは「拡大」。竹刀の向きが分からないときは「前後を動画で見る」。</li>
            </ul>
          </div>
          <div className="border rounded-lg p-3 space-y-1">
            <div className="font-bold">ここまで</div>
            <div>押した {rep.visible}・見えない {rep.hidden}・残り {rep.total - rep.done}</div>
            {rep.odd > 0 && <div className="text-orange-600">長さがふつうでない印 {rep.odd} 件（押し間違いかもしれません）</div>}
          </div>
          <div className="border rounded-lg p-3 space-y-2">
            <div className="font-bold">保存</div>
            <p className="text-xs text-muted-foreground">押すたびにこのブラウザに保存しています。</p>
            <LabelSubmitAction data={data} />
            <Button variant="outline" className="w-full" onClick={() => saveExport(exportName(src.videoName, '竹刀の先', src.labeler), data, src.videoName)}>
              <Download className="w-4 h-4 mr-1" />書き出す（.json）
            </Button>
            <label className="block">
              <span className="text-xs text-muted-foreground">別のPCでやった続きを読み込む</span>
              <span className="mt-1 flex items-center gap-1 text-xs"><Upload className="w-3 h-3" /><input type="file" accept=".json" onChange={(e) => importFile(e.target.files?.[0])} /></span>
            </label>
          </div>
        </aside>
      </div>
    </Shell>
  );
}
