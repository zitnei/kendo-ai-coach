import React from 'react';
import { checkComplete } from '@/lib/labeling';

export default function CompletenessChecklist({ data, onJump }: { data: any; onJump?: (text: string) => void }) {
  const result = checkComplete(data);
  return <section className="border-y border-stone-200 py-3 text-sm">
    <p className="font-semibold">{result.complete ? 'すべて入力済みです' : `抜けあり（${result.missing.length}件）`}</p>
    {result.complete ? <p className="mt-1 text-emerald-700">完成として送れます。</p> : <ul className="mt-2 space-y-1 text-amber-800">
      {result.missing.map((item) => <li key={item} className="flex items-center justify-between gap-2"><span>・{item}</span>{onJump && <button className="shrink-0 underline" onClick={() => onJump(item)}>移動</button>}</li>)}
    </ul>}
    {!result.complete && <p className="mt-2 text-xs text-stone-600">送信・書き出しはできますが、途中データとして扱われます。</p>}
    {result.notes.length > 0 && <div className="mt-2 text-xs text-stone-600"><p>あると良いもの（無くても使えます）</p><ul>{result.notes.map((item) => <li key={item}>・{item}</li>)}</ul></div>}
  </section>;
}
