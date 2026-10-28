// 打突の中身（技・分類・好機・残心）を選ぶ欄。打突の印付け（動画ファイル版・YouTube版）で共通。
// 分かる人だけ・分かる所だけ。選んだものをもう一度押すと「答えていない」に戻す。
import React from 'react';
import { Button } from '@/components/ui/button';
import { DETAIL_FIELDS, type DetailField, type StrikeMark } from '@/lib/labeling';

export default function StrikeDetailPanel({ sel, timeText, onSet, compact = false }: {
  sel: StrikeMark | null;
  timeText: (t: number) => string;
  onSet: (field: DetailField, value: string) => void;
  compact?: boolean;
}) {
  const setFromSelect = (field: DetailField, value: string) => {
    if (!sel) return;
    if (value) onSet(field, value);
    else if (sel[field] != null) onSet(field, String(sel[field]));
  };

  return (
    <div className={`border rounded-lg ${compact ? 'p-2 space-y-1.5' : 'p-3 space-y-2'}`}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className={compact ? 'text-sm font-bold' : 'font-bold'}>打突の中身（分かる所だけ）</span>
        {sel ? (
          <span className="text-sm">
            <span className="tabular-nums">{timeText(sel.t)}</span>
            <span className="ml-1" style={{ color: sel.side === 'L' ? '#d08c00' : '#3a6fe0' }}>{sel.side === 'L' ? '左' : '右'}の選手</span>
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">印を付けるか、右の一覧で印を選ぶと、ここで中身を付けられます</span>
        )}
      </div>
      {sel && compact && (
        <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
          {DETAIL_FIELDS.map((f) => {
            const options = f.key === 'aiuchi_group'
              ? [...f.options, ['none', 'なし'] as [string, string]]
              : f.options;
            return (
              <label key={f.key} className="min-w-0 text-xs font-semibold">
                <span className="mb-0.5 block">{f.title}</span>
                <select
                  className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs font-normal text-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-1"
                  value={sel[f.key] == null ? '' : String(sel[f.key])}
                  onChange={(e) => setFromSelect(f.key, e.target.value)}
                >
                  <option value="">—（未選択）</option>
                  {options.map(([value, text]) => (
                    <option key={value} value={value}>
                      {f.key === 'attacker' ? `${value === 'p1' ? '1: ' : value === 'p2' ? '2: ' : value === 'unsure' ? '0: ' : ''}${text}` : text}
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
      )}
      {sel && !compact && DETAIL_FIELDS.map((f) => (
        <div key={f.key} className={`grid items-center ${compact ? 'grid-cols-[2.75rem_minmax(0,1fr)] gap-1' : 'grid-cols-[3rem_minmax(0,1fr)] gap-1.5'}`}>
          <span className="text-xs font-semibold">{f.title}</span>
          <div className="flex flex-wrap gap-1">
          {f.options.map(([k, text]) => (
            <Button key={k} size="sm" variant={sel[f.key] === k ? 'default' : 'outline'}
              className={`${compact ? 'min-h-8 h-8 px-2 text-xs' : 'h-8'} ${k === 'unsure' ? 'text-muted-foreground' : ''}`} onClick={() => onSet(f.key, k)}>
              {text}
            </Button>
          ))}
          </div>
        </div>
      ))}
      {sel && !compact && (
        <p className="text-xs text-muted-foreground">
          選んだものをもう一度押すと取り消せます。<b>迷ったら選ばない</b>（空のままは「答えていない」として扱い、採点に使いません）。
        </p>
      )}
    </div>
  );
}
