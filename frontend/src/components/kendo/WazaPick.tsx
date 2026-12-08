// 技を確かめる（試合ビューアの打突を開いたところ）。
// AI が先に技を決めて出す → 見た人が「合ってる／ちがう」を押す → ちがうときは一覧から選ぶ。
// 外れの打突には「何が起きたか」も選べる。つばぜり合いの場面にも「合ってる／ちがう」を出す。
import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { FAILS, WAZA, WAZA_BY_KEY, WAZA_GROUP_LABEL, type FailKey, type WazaGroup, type WazaGuess, type WazaKey } from '@/lib/wazaKinds';
import type { MarkedStrike } from '@/lib/strikeMarks';

const GROUPS: WazaGroup[] = ['shikake', 'oji', 'other'];
const btn = (on: boolean) => `h-9 rounded-lg border px-3 text-sm font-bold ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-stone-700'}`;

/** 一覧の行に出す短い印。人が確かめた技は緑、まだなら「AI: 〜？」 */
export function WazaBadge({ e, g }: { e: MarkedStrike; g: WazaGuess }) {
  if (e.twin) return null;
  if (e.waza) {
    return <span data-testid="waza-badge" className="shrink-0 rounded bg-emerald-100 px-1.5 text-[11px] font-bold text-emerald-800">{WAZA_BY_KEY[e.waza].name}</span>;
  }
  return <span data-testid="waza-badge" title="AIの見立て（まだ確かめていません）" className="shrink-0 rounded border border-dashed border-stone-300 px-1.5 text-[11px] text-stone-500">AI: {WAZA_BY_KEY[g.key].name}？</span>;
}

export function WazaPick({ e, g, onPick }: { e: MarkedStrike; g: WazaGuess; onPick: (waza: WazaKey | null) => void }) {
  const ai = WAZA_BY_KEY[g.key];
  const decided = e.waza ? WAZA_BY_KEY[e.waza] : null;
  const agreed = !!e.waza && e.waza === g.key;
  const [choosing, setChoosing] = useState(false);
  const showList = choosing || (!!e.waza && !agreed);
  return (
    <div className="space-y-1.5 rounded-lg border border-brand-200 bg-brand-50/60 p-2" data-testid="waza-pick">
      <p className="font-semibold text-stone-800">技（{g.src === 'model' ? '学習したAIの見立て' : 'AIの見立て'}）</p>
      <div className="rounded-lg bg-white px-2 py-1.5">
        <p className="text-sm font-bold text-stone-900">{ai.name}<span className="ml-1.5 text-[11px] font-normal text-stone-500">{WAZA_GROUP_LABEL[ai.group].split('（')[0]}・自信{g.sure === 'mid' ? 'ふつう' : '低い'}</span></p>
        <p className="text-[11px] text-stone-500">見立ての理由: {g.why}</p>
      </div>
      <p className="font-semibold text-stone-800">合っていますか？</p>
      <div className="flex flex-wrap gap-1.5">
        <button data-testid="waza-ok" aria-pressed={agreed} onClick={() => { setChoosing(false); onPick(agreed ? null : g.key); }}
          className={`flex items-center gap-1 ${btn(agreed)} ${agreed ? '!border-emerald-600 !bg-emerald-600' : ''}`}><Check className="h-4 w-4" />合ってる</button>
        <button data-testid="waza-ng" aria-pressed={showList} onClick={() => { if (agreed) onPick(null); setChoosing(true); }}
          className={`flex items-center gap-1 ${btn(showList)} ${showList ? '!border-stone-600 !bg-stone-600' : ''}`}><X className="h-4 w-4" />ちがう</button>
      </div>
      {showList && (
        <div className="space-y-1.5" data-testid="waza-list">
          <p className="text-stone-700">どの技でしたか？</p>
          {GROUPS.map((grp) => (
            <div key={grp} className="space-y-1">
              <p className="text-[11px] font-semibold text-stone-500">{WAZA_GROUP_LABEL[grp]}</p>
              <div className="flex flex-wrap gap-1.5">
                {WAZA.filter((w) => w.group === grp && w.key !== g.key).map((w) => {
                  const on = e.waza === w.key;
                  return <button key={w.key} title={w.desc} aria-pressed={on} onClick={() => onPick(on ? null : w.key)} className={btn(on)}>{w.name}</button>;
                })}
              </div>
            </div>
          ))}
          {decided && <p className="text-[11px] text-stone-600">{decided.name}: {decided.desc}</p>}
        </div>
      )}
      <p className="text-stone-500">
        {decided ? `人が確かめた技: ${decided.name}（もう一度押すと取り消し）。` : 'まだ確かめていません。'}
        出ばな技は、ふつうは仕掛け技に入れますが、ここでは応じ技に入れています。
      </p>
    </div>
  );
}

/** 外れのとき、何が起きたか */
export function FailPick({ e, onPick }: { e: MarkedStrike; onPick: (fail: FailKey | null) => void }) {
  if (e.hit !== false || e.twin) return null;
  return (
    <div className="space-y-1" data-testid="fail-pick">
      <p className="font-semibold text-stone-800">うまくいかなかったのは、なぜですか？</p>
      <div className="flex flex-wrap gap-1.5">
        {FAILS.map((f) => {
          const on = e.fail === f.key;
          return <button key={f.key} aria-pressed={on} onClick={() => onPick(on ? null : f.key)} className={`${btn(on)} !h-auto min-h-9 py-1 text-xs`}>{f.name}</button>;
        })}
      </div>
    </div>
  );
}

/** つばぜり合いの場面を確かめる。ok=false は「つばぜり合いではなかった」 */
export function TsubaPick({ ok, onPick }: { ok: boolean | undefined; onPick: (ok: boolean | null) => void }) {
  return (
    <div className="space-y-1 rounded-lg border border-purple-200 bg-purple-50/60 p-2" data-testid="tsuba-pick">
      <p className="font-semibold text-stone-800">AIの見立て: つばぜり合い。合っていますか？</p>
      <div className="flex flex-wrap gap-1.5">
        <button aria-pressed={ok === true} onClick={() => onPick(ok === true ? null : true)} className={`flex items-center gap-1 ${btn(ok === true)} ${ok === true ? '!border-emerald-600 !bg-emerald-600' : ''}`}><Check className="h-4 w-4" />合ってる</button>
        <button aria-pressed={ok === false} onClick={() => onPick(ok === false ? null : false)} className={`flex items-center gap-1 ${btn(ok === false)} ${ok === false ? '!border-stone-600 !bg-stone-600' : ''}`}><X className="h-4 w-4" />ちがう（近づいただけ）</button>
      </div>
      <p className="text-stone-500">{ok == null ? 'まだ確かめていません。' : '人が確かめた印です（もう一度押すと取り消し）。'}この間に打突があったら、動画の下のボタンで足してください。</p>
    </div>
  );
}
