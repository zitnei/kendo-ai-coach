import React from 'react';
import { Link } from 'react-router-dom';

export default function LabelGuide() {
  return <div className="min-h-screen bg-white text-stone-900"><style>{`@media print{.no-print{display:none} body{font-size:11pt} @page{margin:16mm}}`}</style>
    <main className="max-w-3xl mx-auto px-8 py-10 space-y-8"><Link className="no-print text-sm underline" to="/label">印付けトップへ戻る</Link>
      <header className="border-b pb-5"><p className="text-sm tracking-widest">剣道AI 正解データ作成・社内スタッフ向け</p><h1 className="text-3xl font-bold mt-2">印付け 作業手順書</h1></header>
      <section><h2 className="text-xl font-bold">作業は3ステップ</h2><ol className="mt-3 list-decimal pl-6 space-y-2"><li>指定された動画を開きます。</li><li>先に「選手の位置」、次に「打突」を付けます。</li><li>スタッフのアカウントでログインし、「アプリに送る」を押します。「書き出す」はバックアップ用です。</li></ol></section>
      <section><h2 className="text-xl font-bold">判断の決まり</h2><ul className="mt-3 list-disc pl-6 space-y-2"><li>①②は固定の人物です。最初にはっきり見えた時に左にいる人が①です。</li><li>打突の左・右は、その瞬間の画面の左右です。振り＝当たらなくても打ちにいった動作です。複合技は1本目と2本目を別々に付けます。</li><li>仕掛けは相手より前に始めた打ち、応じは相手の打突を受ける・避ける動きから始めた打ちです。</li><li>タイミングは相手の動作との前後、残心は打った後も構えと気勢が続くかを見ます。</li><li>中心は竹刀の先で中心線を取る方、間合は遠間・一足一刀・近間・鍔迫り合いから選びます。</li><li>攻めは剣先・足・見せ技・声で相手を動かそうとした場面です。相手の反応も選びます。</li><li>好機を映像だけで決められない、旗が見えないなど、分からない時は推測せず「分からない」にします。</li><li>位置は頭から足までを囲み、胴を必ず入れます。</li></ul></section>
      <section><h2 className="text-xl font-bold">時間の目安</h2><p className="mt-2">位置は1本10〜15分、打突は2分の動画で30〜45分ほどです。途中で閉じても同じPC・ブラウザなら続けられます。</p></section>
      <section className="border p-4"><h2 className="font-bold">送信</h2><p className="mt-2">各作業画面の「アプリに送る」から社内の正解データへ登録します。</p></section>
      <button className="no-print border px-4 py-2" onClick={() => window.print()}>印刷する</button>
    </main></div>;
}
