import React, { useState } from 'react';
import { SCENE_STATES, SCENE_TECHS, MEMO_MAX, type SceneNote, type SceneState } from '@/lib/sceneNotes';

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}.${Math.floor((s * 10) % 10)}`;

// 骨格が見えない場面で、何が起きていたかを入れる（試合ビューアの動画の下に出す）。
export default function SceneNotePanel({ who, color, from, to, now, note, onSave, onRemove, onClose }: {
  who: string; color: string; from: number; to: number; now: number;
  note: SceneNote | null;
  onSave: (v: { state: SceneState; tech?: string | null; memo?: string; t?: number }) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const [state, setState] = useState<SceneState | null>(note?.state ?? null);
  const [tech, setTech] = useState<string | null>(note?.tech ?? null);
  const [memo, setMemo] = useState(note?.memo ?? '');
  const ready = state && (state !== 'strike' || tech);
  const chip = (on: boolean) => `h-9 rounded-lg border px-2.5 text-xs font-bold ${on ? 'border-brand-600 bg-brand-600 text-white' : 'border-stone-300 bg-white text-stone-700'}`;
  return (
    <div className="space-y-2 rounded-xl border border-purple-200 bg-purple-50/60 p-2.5 text-xs text-stone-700" data-testid="scene-note">
      <p className="font-bold text-stone-800">
        <span style={{ color }}>{who}</span> が見えない場面（{fmt(from)}〜{fmt(to)}）で、何が起きていましたか？
      </p>
      <p className="text-[11px] text-stone-500">分かるときだけで大丈夫です。入れなくても分析はそのままです。</p>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="起きていたこと">
        {SCENE_STATES.map((s) => (
          <button key={s.key} type="button" aria-pressed={state === s.key} onClick={() => setState(s.key)} className={chip(state === s.key)}>{s.jp}</button>
        ))}
      </div>
      {state === 'strike' && (
        <div className="space-y-1">
          <p className="font-semibold text-stone-800">どの技でしたか？（打った時刻は、いまの再生位置 {fmt(Math.min(to, Math.max(from, now)))} にします）</p>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="技">
            {SCENE_TECHS.map((t) => (
              <button key={t.key} type="button" aria-pressed={tech === t.key} onClick={() => setTech(t.key)} className={chip(tech === t.key)}>{t.jp}</button>
            ))}
          </div>
        </div>
      )}
      {state && state !== 'strike' && (
        <label className="block">
          <span className="text-[11px] text-stone-500">メモ（なくてもよい・{MEMO_MAX}文字まで）</span>
          <input value={memo} maxLength={MEMO_MAX} onChange={(e) => setMemo(e.target.value)}
            className="mt-0.5 h-9 w-full rounded-lg border border-stone-300 bg-white px-2 text-sm" placeholder="例: 相手が転んだ" />
        </label>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" disabled={!ready}
          onClick={() => state && onSave({ state, tech: state === 'strike' ? tech : null, memo: state === 'strike' ? undefined : memo, t: state === 'strike' ? now : undefined })}
          className="h-9 rounded-lg bg-brand-600 px-4 text-xs font-bold text-white disabled:opacity-40">保存</button>
        {note && <button type="button" onClick={onRemove} className="h-9 rounded-lg border border-stone-300 bg-white px-3 text-xs text-stone-600">入力を消す</button>}
        <button type="button" onClick={onClose} className="h-9 px-2 text-xs text-stone-500 underline">閉じる</button>
      </div>
    </div>
  );
}
