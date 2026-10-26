import React from 'react';
import { Link } from 'react-router-dom';

export default function LabelGuide() {
  return <div className="min-h-screen bg-white text-stone-900"><style>{`@media print{.no-print{display:none} body{font-size:11pt} @page{margin:16mm}}`}</style>
    <main className="max-w-3xl mx-auto px-8 py-10 space-y-8"><Link className="no-print text-sm underline" to="/label">印付けトップへ戻る</Link>
      <header className="border-b pb-5"><p className="text-sm tracking-widest">剣道AI 正解データ作成</p><h1 className="text-3xl font-bold mt-2">印付け 作業手順書</h1></header>
      <section><h2 className="text-xl font-bold">作業は3ステップ</h2><ol className="mt-3 list-decimal pl-6 space-y-2"><li>指定された動画を開きます。</li><li>先に「選手の位置」、次に「打突」を付けます。</li><li>書き出した <code>動画名__名前.json</code> を共有Google Driveの指定フォルダへ入れます。</li></ol></section>
      <section><h2 className="text-xl font-bold">判断の決まり</h2><ul className="mt-3 list-disc pl-6 space-y-2"><li>①②は固定の人物です。最初にはっきり見えた時に左にいる人が①です。</li><li>打突の左・右は、その瞬間の画面の左右です。</li><li>分からない時は推測せず「分からない」にします。</li><li>位置は頭から足までを囲み、胴を必ず入れます。</li></ul></section>
      <section><h2 className="text-xl font-bold">時間の目安</h2><p className="mt-2">位置は1本10〜15分、打突は2分の動画で30〜45分ほどです。途中で閉じても同じPC・ブラウザなら続けられます。</p></section>
      <section className="border p-4"><h2 className="font-bold">提出先</h2><p className="mt-2">共有Google DriveのフォルダURL：未設定です。まとめ役がここに記入してください。</p></section>
      <button className="no-print border px-4 py-2" onClick={() => window.print()}>印刷する</button>
    </main></div>;
}
