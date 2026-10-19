// 「書き出す」を押した後に出す案内。保存したファイルを、どこに入れて誰に送るかを1枚で示す。
// 保存先を選ぶ画面が使えないブラウザ（Firefox・Safari など）は「ダウンロード」に入るので、
// その開き方と、同じ名前のときに付く「(1)」の扱いも案内する。
import React, { useEffect, useState } from 'react';
import { CheckCircle2, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SAVED_EVENT, kitNumber, type SavedNotice } from '@/lib/labeling';

/** ダウンロードの一覧を開くキー（ブラウザとOSで違う） */
function downloadsKey(): string {
  const ua = navigator.userAgent;
  const mac = /Macintosh|Mac OS X/.test(ua);
  const safari = /Safari\//.test(ua) && !/Chrome\/|Chromium\/|Edg\/|Firefox\//.test(ua);
  if (safari) return 'Option + ⌘ + L';
  const firefox = /Firefox\//.test(ua);
  if (mac) return firefox ? '⌘ + Shift + Y' : '⌘ + Option + L';
  return firefox ? 'Ctrl + Shift + Y' : 'Ctrl + J';
}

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
  const dl = n.via === 'download';
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" onClick={() => setN(null)}>
      <div className="bg-background text-foreground rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 text-lg font-bold text-green-700 dark:text-green-400">
          <CheckCircle2 className="w-6 h-6" />保存しました
        </div>
        <div className="rounded-lg bg-muted px-3 py-2 font-mono text-sm break-all">{n.name}</div>
        <div className="space-y-2">
          <div className="font-bold flex items-center gap-1.5"><FolderOpen className="w-5 h-5" />次にやること</div>
          <ol className="list-decimal pl-5 space-y-1.5 text-sm">
            {dl ? (
              <li>
                このファイルは、PCの <b>「ダウンロード」</b> フォルダに入っています。
                <span className="block text-muted-foreground">
                  見つからないときは <kbd className="rounded border px-1 font-mono">{downloadsKey()}</kbd> を押すと、ダウンロードした一覧が出ます。
                </span>
              </li>
            ) : (
              <li>選んだ場所に保存しました。</li>
            )}
            <li>
              このファイルを、<b>{folder}</b> フォルダに{dl ? '移して' : '入れて'}ください。
              {!dl && '（保存のときにそのフォルダを選んだなら、もう入っています）'}
            </li>
            <li>全部の作業が終わったら、<b>「送り返すファイル」の中身だけ</b>を、まとめ役に送ってください。</li>
          </ol>
        </div>
        {dl ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs space-y-1">
            <p className="font-bold">2回目からの書き出しで気をつけること</p>
            <p>同じ名前のファイルがあると、名前の最後に <b>(1)</b> や <b>(2)</b> が付きます。いちばん<b>新しいものだけ</b>を「送り返すファイル」に入れ、古いものは消してください（両方あると、同じ人の印が2回分になります）。</p>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">途中で書き出しても大丈夫です。2回目からは、同じ場所に同じ名前で上書きして保存してください。</p>
        )}
        <Button className="w-full" onClick={() => setN(null)}>わかりました</Button>
      </div>
    </div>
  );
}
