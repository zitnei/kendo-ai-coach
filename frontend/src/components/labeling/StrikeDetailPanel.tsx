// 打突の中身（技・分類・好機・残心）を選ぶ欄。打突の印付け（動画ファイル版・YouTube版）で共通。
// 分かる人だけ・分かる所だけ。選んだものをもう一度押すと「答えていない」に戻す。
import React from 'react';
import { Button } from '@/components/ui/button';
import { DETAIL_FIELDS, type DetailField, type StrikeMark } from '@/lib/labeling';

export default function StrikeDetailPanel({ sel, timeText, onSet }: {
  sel: StrikeMark | null;
  timeText: (t: number) => string;
  onSet: (field: DetailField, value: string) => void;
}) {
  return (
    <div className="border rounded-lg p-3 space-y-2">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className="font-bold">打突の中身（分かる所だけ）</span>
        {sel ? (
          <span className="text-sm">
            <span className="tabular-nums">{timeText(sel.t)}</span>
            <span className="ml-1" style={{ color: sel.side === 'L' ? '#d08c00' : '#3a6fe0' }}>{sel.side === 'L' ? '左' : '右'}の選手</span>
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">印を付けるか、右の一覧で印を選ぶと、ここで中身を付けられます</span>
        )}
      </div>
      {sel && DETAIL_FIELDS.map((f) => (
        <div key={f.key} className="flex flex-wrap items-center gap-1.5">
          <span className="w-12 text-sm font-semibold">{f.title}</span>
          {f.options.map(([k, text]) => (
            <Button key={k} size="sm" variant={sel[f.key] === k ? 'default' : 'outline'}
              className={`h-8 ${k === 'unsure' ? 'text-muted-foreground' : ''}`} onClick={() => onSet(f.key, k)}>
              {text}
            </Button>
          ))}
        </div>
      ))}
      {sel && (
        <p className="text-xs text-muted-foreground">
          選んだものをもう一度押すと取り消せます。<b>迷ったら選ばない</b>（空のままは「答えていない」として扱い、採点に使いません）。
        </p>
      )}
    </div>
  );
}
