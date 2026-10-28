// 正解データ作り（印付け）の使い方。新しく担当するスタッフに、画面の写真と番号で教える。
// 見た目はアプリの「チュートリアル」（pages/Tutorial.tsx）と同じ。写真は lib/labelTutorialShots.ts と public/tutorial-img/label-*.jpg
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles, Square, Send, Swords, MessageCircleQuestion, ListChecks, Lightbulb, Keyboard, PartyPopper, Upload,
  ChevronLeft, ChevronRight, type LucideIcon,
} from 'lucide-react';
import Kenta from '@/components/kendo/Kenta';
import { LABEL_SHOTS } from '@/lib/labelTutorialShots';

type Step = {
  key: string; chapter: string; icon: LucideIcon; color: string; title: string;
  say: string;                       // けんたくんのひとこと
  lines: string[];                   // 手順（短く）
  shots?: string[];                  // 写真（LABEL_SHOTS の名前）
  tips?: string[];                   // コツ・注意
  table?: [string, string][];        // 見分け方やキーの表
  video?: string;                    // 字幕つきの操作動画（public/tutorial-video/〇〇.mp4）
  go?: { to: string; label: string };
};

const CHAPTERS = ['はじめに', '選手の位置', '打突', '見分け方', 'さいごに'];

const STEPS: Step[] = [
  {
    key: 'intro', chapter: 'はじめに', icon: Sparkles, color: 'bg-amber-500', title: '正解データ作りって なに？',
    say: 'AIが合っているか、人の目で「正解」を作るよ！',
    lines: [
      '試合の動画を見て、人が「正解」の印を付けます。',
      'アプリのAIの答えと比べて、どれくらい合っているかを測り、AIを正確にしていきます。',
      '作業は2つです。先に「選手の位置」、次に「打突」をやります。',
      '動画はこのPCの中だけで開きます。サーバーに送るのは印だけです。',
    ],
    shots: ['label-top'],
    tips: ['迷ったら「分からない」。推測で付けた印は、印がないことより害になります。', 'スタッフのアカウントでログインしてから使います。'],
    go: { to: '/label', label: '正解データ作りを開く' },
  },
  // ---- 選手の位置 ----
  {
    key: 'pos-setup', chapter: '選手の位置', icon: Upload, color: 'bg-emerald-600', title: '動画を開く', video: 'label-positions',
    say: 'まずは名前を入れて、動画を選ぼう。',
    lines: ['「選手の位置」を開きます。', '自分の名前を入れます。', '動画を選んで「はじめる」を押します。'],
    shots: ['label-pos-setup'],
    tips: ['動画を選ぶと「動画の指紋」を自動で取ります（大きい動画は少し待ちます）。'],
    go: { to: '/label/positions', label: '選手の位置を開く' },
  },
  {
    key: 'pos-box', chapter: '選手の位置', icon: Square, color: 'bg-emerald-600', title: '①②を四角で囲む',
    say: '試合をしている2人を、頭から足まで囲もう！',
    lines: [
      '「①を付ける」（キー 1）のまま、①の選手を頭から足までドラッグして囲みます。',
      '「②を付ける」（キー 2）を押して、もう1人を囲みます。',
      '①は「最初にはっきり見えたときに左にいた人」。途中で左右が入れかわっても同じ人を①のまま追います。',
      '間合（q〜t）と中心（a〜f）を1つずつ押します。そろうと自動で次のコマへ進みます。',
      '見えない選手は、囲まずに「隠れている」「鍔迫り合い」などのボタンを押します。',
    ],
    shots: ['label-pos-box'],
    tips: [
      '「b」で前のコマの枠をそのまま写せます。動いたときだけ直せば速いです。',
      'スペースで再生・停止。動きを見てから決められます。止めると印を付けるコマに戻ります。',
      '最初に1回「本人確認の基準にする」を押します（①②が分からなくなったら、分かるコマでもう1回）。',
      '枠は付け終わって、間合・中心だけ残っているときは「間合・中心だけ付ける」が速いです。',
    ],
  },
  {
    key: 'pos-send', chapter: '選手の位置', icon: Send, color: 'bg-emerald-600', title: '抜けを確かめて送る',
    say: '抜けがなければ「完成」。そのまま送ろう！',
    lines: [
      '右下の「抜けあり」に、まだ付けていないコマが出ます。「移動」でそのコマに飛べます。',
      '抜けがなくなったら「アプリに送る」を押します。',
      '送ると「○回目として送りました」と出ます。',
    ],
    shots: ['label-pos-send'],
    tips: ['途中でも送れますが「途中データ」になり、採点には使われません。', '途中で閉じても、同じPC・同じブラウザなら続きからできます。'],
  },
  // ---- 打突 ----
  {
    key: 'str-setup', chapter: '打突', icon: Upload, color: 'bg-blue-600', title: '打突の印付けを開く', video: 'label-strikes',
    say: '次は「打った瞬間」に印を付けるよ。',
    lines: ['「打突の印付け」を開きます。', '動画と、その動画の骨格のファイルを選んで「はじめる」を押します。'],
    shots: ['label-str-setup'],
    go: { to: '/label/strikes', label: '打突の印付けを開く' },
  },
  {
    key: 'str-main', chapter: '打突', icon: Swords, color: 'bg-blue-600', title: '打った瞬間に印を付ける',
    say: 'スローにして、打った瞬間で止めて押そう！',
    lines: [
      '再生（space）して、打突があったら止めます。「,」「.」で1コマずつ合わせます。',
      '打った選手のボタン（1＝左／①、2＝右／②）を押します。',
      '「選手位置ファイル」で選手の位置の正解を読み込むと、①②の枠が出て、枠をクリックでも付けられます。',
      '打たずに攻めた場面は「攻めた」（3・4）を押します。',
      '最後まで再生かコマ送りで見ます。下の帯の色が「見た範囲」です。',
    ],
    shots: ['label-str-main'],
    tips: ['スロー：[ 0.25倍 ／ ] 0.5倍 ／ \\ 1倍。', '間違えたら u で取り消し、x で近くの印を消します。'],
  },
  {
    key: 'str-ask', chapter: '打突', icon: MessageCircleQuestion, color: 'bg-blue-600', title: '動画の下の質問に答える',
    say: 'ボタンを押すだけで、次の質問に進むよ。',
    lines: [
      '印を付けると、動画の下に質問が1つずつ出ます（人物 → 技 → 分類 → 好機 → 命中 → 一本 → 順序 → 守り → 残心）。',
      'ボタン（数字キー）を押すと、次の質問に進みます。0は「分からない」。',
      '分からない質問は「とばす」（s）、もう十分なら「ここで終わる」（Esc）。',
    ],
    shots: ['label-str-ask'],
    tips: ['スペースで質問を閉じて、再生に戻れます。'],
  },
  {
    key: 'str-detail', chapter: '打突', icon: ListChecks, color: 'bg-blue-600', title: 'あとから直す・送る',
    say: '右のプルダウンで、いつでも直せるよ。',
    lines: [
      '右の「付けた印」で印を選ぶと、「打突の中身」のプルダウンで直せます（狙い・相打ちもここ）。',
      '質問が要らないときは「印のあとに質問を出す」のチェックを外します。',
      '最後まで見たら「アプリに送る」を押します。',
    ],
    shots: ['label-str-detail'],
  },
  // ---- 見分け方 ----
  {
    key: 'judge', chapter: '見分け方', icon: Lightbulb, color: 'bg-violet-600', title: '間合・中心・本人確認の見分け方',
    say: '竹刀の先を見ると、だいたい分かるよ。',
    lines: ['間合と中心は、竹刀の先を見て決めます。迷ったら「分からない」。'],
    table: [
      ['遠間', '竹刀の先どうしが触れていない'],
      ['一足一刀', '竹刀の先が少しだけ重なる（1歩で打てる）'],
      ['近間', '竹刀が深く重なる'],
      ['鍔迫り合い', '手元（鍔）どうしがくっついている'],
      ['中心', '竹刀の先が相手ののど（体の真ん中）に向いている方。2人とも向いていれば互角'],
      ['本人確認の基準', '最初に1回。①②が分からなくなったら、分かるコマでもう1回'],
    ],
  },
  {
    key: 'who', chapter: '見分け方', icon: Lightbulb, color: 'bg-violet-600', title: 'どっちが打ったか分からないとき',
    say: '先に動いた人を見てみよう。',
    lines: [
      'スロー再生で、竹刀が先に上がった人・先に踏み込んだ人を見ます。',
      '打った人は、そのまま前へ抜けます（残心）。',
      '背中の赤・白の目印や、審判の旗の色も手がかりになります。',
      '2人同時なら両方に印を付けて「相打ち」の組をそろえます。',
      'それでも分からなければ、人物を「分からない」（0）にします。',
    ],
  },
  {
    key: 'keys', chapter: '見分け方', icon: Keyboard, color: 'bg-stone-700', title: 'キーの早見表',
    say: 'キーを覚えると、ぐっと速くなるよ！',
    lines: ['よく使うキーです。'],
    table: [
      ['共通', 'space 再生・停止 ／ [ ] \\ 速さ ／ , . 1コマ'],
      ['選手の位置', '1 ① ／ 2 ② ／ b 前と同じ ／ ← → 前・次 ／ h c u n o 見えないとき'],
      ['間合', 'q 遠間 ／ w 一足一刀 ／ e 近間 ／ r 鍔迫り合い ／ t 分からない'],
      ['中心', 'a ① ／ s ② ／ d 互角 ／ f 分からない'],
      ['打突', '1 左（①）／ 2 右（②）／ 3 4 攻め ／ u 取り消し ／ x 近くの印を消す'],
      ['質問', '数字で答える ／ 0 分からない ／ s とばす ／ Esc 終わる'],
    ],
  },
  {
    key: 'done', chapter: 'さいごに', icon: PartyPopper, color: 'bg-[#e8553d]', title: 'さあ、始めよう！',
    say: 'まずは1本、やってみよう！',
    lines: [
      'はじめは、同じ動画を2人で付けて、答えが合うか確かめます。',
      '送った正解は、管理者の「正解データ」ページで見られます。',
      '分からないことは、管理者に聞いてください。',
    ],
    go: { to: '/label/positions', label: '選手の位置から始める' },
  },
];

function Shot({ name }: { name: string }) {
  const sh = LABEL_SHOTS[name];
  if (!sh) return null;
  return (
    <figure className="rounded-2xl border-4 border-[#f0e3c8] bg-[#fffaf0] p-2 sm:p-3 shadow-[0_6px_0_#ead9b5]">
      <div className="relative">
        <img src={`/tutorial-img/${name}.jpg`} alt="" width={sh.w} height={sh.h} loading="lazy"
          className="w-full h-auto rounded-xl border border-[#e3dac7] bg-white" />
        {sh.points.map((p) => (
          <span key={p.n} aria-hidden="true"
            className="absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-[#e8553d] text-white font-black text-sm sm:text-base flex items-center justify-center ring-4 ring-white shadow-lg"
            style={{ left: `max(14px, calc(${p.x * 100}% - 26px))`, top: `${p.y * 100}%` }}>
            {p.n}
          </span>
        ))}
      </div>
      {sh.points.length > 0 && (
        <figcaption className="mt-3 grid sm:grid-cols-2 gap-x-4 gap-y-1.5 px-1">
          {sh.points.map((p) => (
            <div key={p.n} className="flex items-center gap-2 text-[15px] text-stone-800">
              <span className="w-6 h-6 shrink-0 rounded-full bg-[#e8553d] text-white text-sm font-black flex items-center justify-center">{p.n}</span>
              {p.label}
            </div>
          ))}
        </figcaption>
      )}
    </figure>
  );
}

export default function LabelTutorial() {
  const navigate = useNavigate();
  const [i, setI] = useState(0);
  const s = STEPS[i];
  const last = i >= STEPS.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setI((v) => Math.min(v + 1, STEPS.length - 1));
      if (e.key === 'ArrowLeft') setI((v) => Math.max(v - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [i]);

  const Icon = s.icon;
  const inChapter = STEPS.filter((t) => t.chapter === s.chapter);
  return (
    <div className="min-h-screen bg-[#f6f1e7] px-4 py-6">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-stone-900">正解データ作りの使い方</h1>
            <p className="text-sm text-stone-500">新しく担当するスタッフ向けに、画面の写真で説明します。「つぎへ」（→キー）で進みます。</p>
          </div>
          <button onClick={() => navigate('/label')} className="shrink-0 text-sm text-stone-600 underline">印付けのトップへ</button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CHAPTERS.map((c, n) => {
            const first = STEPS.findIndex((t) => t.chapter === c);
            const on = s.chapter === c;
            return (
              <button key={c} onClick={() => setI(first)}
                className={`rounded-full px-3 py-1.5 text-sm font-semibold border-2 ${on ? 'bg-stone-900 border-stone-900 text-white' : 'bg-white border-[#e6dcc8] text-stone-600 hover:border-amber-400'}`}>
                {n + 1}. {c}
              </button>
            );
          })}
        </div>

        <div className="h-3 rounded-full bg-[#ece3d1] overflow-hidden" aria-hidden="true">
          <div className="h-full bg-gradient-to-r from-amber-400 to-[#e8553d]" style={{ width: `${((i + 1) / STEPS.length) * 100}%` }} />
        </div>

        <section key={s.key} className="bg-white rounded-[2rem] border-4 border-[#f0e3c8] shadow-[0_8px_0_#ead9b5] p-5 sm:p-8">
          <div className="flex items-center gap-4">
            <div className={`w-14 h-14 sm:w-16 sm:h-16 shrink-0 rounded-2xl ${s.color} flex items-center justify-center shadow`}>
              <Icon className="w-7 h-7 sm:w-8 sm:h-8 text-white" />
            </div>
            <div>
              <div className="text-sm font-semibold text-stone-400">
                {s.chapter}（{inChapter.indexOf(s) + 1}/{inChapter.length}）・ぜんぶで {i + 1}/{STEPS.length}
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-stone-900 leading-snug">{s.title}</h2>
            </div>
          </div>

          <div className="mt-5 flex items-end gap-2">
            <Kenta className="w-20 h-20 sm:w-24 sm:h-24 shrink-0" />
            <div className="relative mb-4 rounded-2xl bg-[#fff4d6] border-2 border-[#f2d58a] px-4 py-2.5 text-base sm:text-lg font-bold text-stone-800">
              <span className="absolute -left-2 bottom-3 w-4 h-4 rotate-45 bg-[#fff4d6] border-l-2 border-b-2 border-[#f2d58a]" aria-hidden="true" />
              {s.say}
            </div>
          </div>

          {s.video && (
            <figure className="mt-5 rounded-2xl border-4 border-[#f0e3c8] bg-[#fffaf0] p-2 sm:p-3 shadow-[0_6px_0_#ead9b5]">
              <div className="mb-2 px-1 text-sm font-bold text-stone-800">まず動画で流れを見る（約1分・字幕つき・音なし）</div>
              <video key={s.video} src={`/tutorial-video/${s.video}.mp4`} poster={`/tutorial-video/${s.video}.jpg`}
                controls playsInline preload="metadata" className="w-full rounded-xl bg-black" />
              <figcaption className="mt-1 px-1 text-xs text-stone-500">試合の動画の部分は、顔が分からないようにぼかしています。</figcaption>
            </figure>
          )}

          <ol className="mt-4 space-y-3">
            {s.lines.map((l, n) => (
              <li key={n} className="flex gap-3 text-lg leading-loose text-stone-800">
                <span className="mt-2 w-7 h-7 shrink-0 rounded-full bg-[#f3ead8] text-amber-900 text-sm font-bold flex items-center justify-center">{n + 1}</span>
                <span>{l}</span>
              </li>
            ))}
          </ol>

          {s.shots && <div className="mt-6 space-y-5">{s.shots.map((n) => <Shot key={n} name={n} />)}</div>}

          {s.table && (
            <div className="mt-6 overflow-x-auto">
              <table className="w-full text-[15px]">
                <tbody>
                  {s.table.map(([k, v]) => (
                    <tr key={k} className="border-b border-[#efe6d4]">
                      <th className="py-2 pr-4 text-left align-top font-bold text-stone-900 whitespace-nowrap">{k}</th>
                      <td className="py-2 text-stone-700">{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {s.tips && (
            <div className="mt-6 rounded-2xl border-2 border-dashed border-[#e2d3b3] p-4">
              <div className="text-sm font-bold text-stone-900 mb-2">コツ・注意</div>
              <ul className="space-y-1.5">
                {s.tips.map((c, n) => (
                  <li key={n} className="flex gap-2 text-[15px] leading-relaxed text-stone-700"><span className="text-[#e8553d]">●</span><span>{c}</span></li>
                ))}
              </ul>
            </div>
          )}

          {s.go && (
            <div className="mt-6">
              <button onClick={() => navigate(s.go!.to)}
                className="rounded-2xl bg-[#e8553d] hover:bg-[#d4472f] text-white font-bold px-6 py-3 text-lg shadow-[0_4px_0_#b23a26]">
                {s.go.label} →
              </button>
            </div>
          )}
        </section>

        <div className="flex items-center justify-between gap-3 pb-4">
          <button onClick={() => setI((v) => Math.max(v - 1, 0))} disabled={i === 0}
            className="inline-flex items-center gap-1 rounded-2xl border-2 border-[#ddd2bf] bg-white px-5 py-3 font-bold text-stone-700 disabled:opacity-40">
            <ChevronLeft className="w-5 h-5" />もどる
          </button>
          {last ? (
            <button onClick={() => setI(0)} className="inline-flex items-center gap-1 rounded-2xl border-2 border-[#ddd2bf] bg-white px-5 py-3 font-bold text-stone-700">はじめから見る</button>
          ) : (
            <button onClick={() => setI((v) => Math.min(v + 1, STEPS.length - 1))}
              className="inline-flex items-center gap-1 rounded-2xl bg-stone-900 px-7 py-3 text-lg font-bold text-white shadow-[0_4px_0_#000]">
              つぎへ<ChevronRight className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
