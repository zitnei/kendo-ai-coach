// 試合ビューアで人が決めた打突の部位（正解データ）が、どれだけ集まったか。
// 面・小手・胴それぞれ目安の本数に届いたら、竹刀と部位の見分け方を学び直す（開発側の作業）。
import React, { useEffect, useState } from 'react';
import { strikeLabels, type StrikeLabelSummary } from '@/lib/api';

const NAME: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き', none: '打っていない' };

export default function StrikeLabelProgress() {
  const [s, setS] = useState<StrikeLabelSummary | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { strikeLabels.summary().then(setS).catch((e) => setErr(e?.message || '読めませんでした')); }, []);
  return (
    <section className="border-b border-stone-200 pb-10" data-testid="strike-label-progress">
      <h2 className="text-lg font-semibold">人が決めた打突の部位（集まった数）</h2>
      <p className="mt-1 text-sm text-stone-600">
        試合ビューアで打突を開いて「面・小手・胴」「打っていない」を押すと、ここに数えられます（骨格の数字だけを集め、動画は集めません）。
        面・小手・胴が目安の本数に届いたら、竹刀と部位の見分け方を学び直します。
      </p>
      {err && <p className="mt-3 text-sm text-red-700">{err}</p>}
      {s && (
        <div className="mt-4 space-y-3">
          {(['men', 'kote', 'do'] as const).map((p) => {
            const n = s.parts[p] || 0, goal = s.goal[p] || 1, pct = Math.min(100, Math.round((100 * n) / goal));
            return (
              <div key={p}>
                <div className="flex justify-between text-sm"><span className="font-medium">{NAME[p]}</span><span className="text-stone-600">{n} / {goal}本</span></div>
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-stone-100"><div className="h-full rounded-full bg-brand-500" style={{ width: `${pct}%` }} /></div>
              </div>
            );
          })}
          <p className="text-sm text-stone-600">
            突き {s.parts.tsuki || 0}本・打っていない {s.parts.none || 0}本／印のある分析 {s.analyses}件・見逃しを足した打突 {s.added}本
          </p>
        </div>
      )}
    </section>
  );
}
