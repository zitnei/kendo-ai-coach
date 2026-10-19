// 「書き出す」を押した後に出す案内。保存したファイルを、どこに入れて誰に送るかを1枚で示す。
import React, { useEffect, useState } from 'react';
import { CheckCircle2, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SAVED_EVENT, kitNumber, type SavedNotice } from '@/lib/labeling';

export default function SaveNotice() {
  const [n, setN] = useState<SavedNotice | null>(null);
  useEffect(() => {
    const on = (e: Event) => setN((e as CustomEvent<SavedNotice>).detail);
    window.addEventListener(SAVED_EVENT, on);
    return () => window.removeEventListener(SAVED_EVENT, on);
  }, []);
  if (!n) return null;
  const k = kitNumber(n.videoName);
  const folder = k ? `「印付けセット_動画${k}」の中の「送り返すファイル」` : '「送り返すファイル」';
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setN(null)}>
      <div className="bg-background text-foreground rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-lg font-bold text-green-700 dark:text-green-400">
          <CheckCircle2 className="w-6 h-6" />保存しました
        </div>
        <div className="rounded-lg bg-muted px-3 py-2 font-mono text-sm break-all">{n.name}</div>
        <div className="space-y-2">
          <div className="font-bold flex items-center gap-1.5"><FolderOpen className="w-5 h-5" />次にやること</div>
          <ol className="list-decimal pl-5 space-y-1.5 text-sm">
            {n.via === 'download' ? (
              <li>このファイルは、PCの <b>「ダウンロード」</b> フォルダに入っています。</li>
            ) : (
              <li>選んだ場所に保存しました。</li>
            )}
            <li>このファイルを、<b>{folder}</b> フォルダに入れてください。{n.via === 'picker' && '（保存のときにそのフォルダを選んだなら、もう入っています）'}</li>
            <li>全部の作業が終わったら、<b>「送り返すファイル」の中身だけ</b>を、まとめ役に送ってください。</li>
          </ol>
        </div>
        <p className="text-xs text-muted-foreground">途中で書き出しても大丈夫です。同じ名前で上書きして保存してください。</p>
        <Button className="w-full" onClick={() => setN(null)}>わかりました</Button>
      </div>
    </div>
  );
}
