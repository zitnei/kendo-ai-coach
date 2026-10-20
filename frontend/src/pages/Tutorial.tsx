// チュートリアル（サイドの「チュートリアル」）。子どもにも親にも分かる言葉で、いまの画面どおりに案内する。
// 1ステップ＝1枚。「やってみる」でその画面に飛べる。立場（親・子ども／管理者・スタッフ）で一部の案内を変える。
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles, House, Users, Camera, Upload, ListChecks, Video, MessageCircle, BookOpen,
  ClipboardList, ShieldCheck, PartyPopper, ChevronLeft, ChevronRight, LogOut, type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/lib/AuthContext';

type Step = {
  key: string;
  icon: LucideIcon;
  color: string;          // アイコンの丸の色
  title: string;
  lines: string[];        // 1行ずつ短く
  menu?: { label: string; icon: LucideIcon }; // 左のメニューのどれを押すか
  go?: { to: string; label: string };         // 「やってみる」の行き先
  parent?: string;        // おうちの方へ（小さく）
  roles?: string[];       // この立場の人にだけ出す
};

const STEPS: Step[] = [
  {
    key: 'start', icon: Sparkles, color: 'bg-amber-500', title: '剣道AIコーチって なに？',
    lines: [
      '稽古や試合の動画をとって入れると、AIが体の動き（骨格）を読み取ります。',
      '「心・技・体」の3つで、いまの自分がわかります。',
      'AIコーチが、よいところと、次にがんばることを教えてくれます。',
    ],
    parent: '動画と結果は、ご家族と、管理者・担当のスタッフだけが見られます。ほかの家族には見えません。',
  },
  {
    key: 'family', icon: House, color: 'bg-emerald-500', title: '家族をつなごう',
    roles: ['parent', 'child'],
    menu: { label: '家族', icon: House },
    lines: [
      '「家族」のページに、家族コード（例: K7Q3-XP9M）が出ています。',
      '親と子どもが同じコードでつながると、おたがいの結果が見られます。',
      'あとから登録する人は、登録のときにこのコードを入れてください。',
    ],
    parent: '家族コードは、家族の外の人には教えないでください。',
    go: { to: '/family', label: '家族のページを開く' },
  },
  {
    key: 'admin', icon: ShieldCheck, color: 'bg-emerald-500', title: '管理者・スタッフのみなさんへ',
    roles: ['admin', 'staff'],
    lines: [
      '管理者は「管理者」のページで、立場（管理者・スタッフ・親・子ども）を変えられます。',
      'スタッフには、担当の選手を割り当ててください。スタッフは担当の選手だけ見られます。',
      '「選手管理」の上のプルダウンで、見る選手を切り替えられます（管理者）。',
    ],
    go: { to: '/admin', label: '管理者のページを開く' },
  },
  {
    key: 'player', icon: Users, color: 'bg-violet-500', title: '選手を たしかめよう',
    menu: { label: '選手管理', icon: Users },
    lines: [
      '子ども（選手）として登録すると、自分の選手カードが自動でできます。',
      '親は「新規登録」で、子どもの選手カードを作ることもできます。',
      '身長・体重・段位を入れると、その人に合った分析になります。',
    ],
    go: { to: '/players', label: '選手管理を開く' },
  },
  {
    key: 'shoot', icon: Camera, color: 'bg-sky-500', title: '動画の とりかた',
    lines: [
      '横から とろう。頭から足まで、ぜんぶ入るように。',
      'スマホは動かさないで、明るい場所で。',
      '長さは30秒〜3分くらい。2人で打ち合う動画もOK（2人まで）。',
    ],
    parent: '三脚や台に置いてとると、骨格がきれいに読み取れます。',
  },
  {
    key: 'upload', icon: Upload, color: 'bg-orange-500', title: '動画を入れよう',
    menu: { label: '動画アップロード', icon: Upload },
    lines: [
      '「年齢区分」（大人・子供）と「技」を選びます（技は「選択しない」でもOK）。',
      '「クリックして動画を選択」を押して、とった動画を選びます。',
      '骨格の線が出るまで、少し待ちます（1分の動画で数分かかることもあります）。',
    ],
    parent: '「心の自己チェック（52問）」や「新体力テスト」も入れると、心と体の点数も出ます（入れなくても大丈夫）。',
    go: { to: '/upload', label: '動画アップロードを開く' },
  },
  {
    key: 'result', icon: ListChecks, color: 'bg-rose-500', title: '結果を見よう',
    menu: { label: '分析一覧', icon: ListChecks },
    lines: [
      '「分析一覧」に、これまでの結果がならびます。カードを押すと くわしく見られます。',
      '総合スコアと、心・技・体、AIコーチのコメントが出ます。',
      '何回もやると、前より伸びたところが グラフでわかります。',
    ],
    go: { to: '/analyses', label: '分析一覧を開く' },
  },
  {
    key: 'reference', icon: Video, color: 'bg-indigo-500', title: 'お手本を見よう',
    menu: { label: 'お手本動画/スライド資料', icon: Video },
    lines: [
      '先生や強い選手のお手本動画と、スライド資料が見られます。',
      'タブで「お手本動画」「強豪校・監督」「スライド資料」などを切りかえます。',
    ],
    go: { to: '/reference-videos', label: 'お手本を開く' },
  },
  {
    key: 'chat', icon: MessageCircle, color: 'bg-teal-500', title: 'AIに 聞いてみよう',
    menu: { label: 'AIチャット', icon: MessageCircle },
    lines: [
      '剣道のことを、AIコーチに質問できます。',
      '例:「面打ちを速くするには？」「試合の前にきんちょうしない方法は？」',
      '1日に聞ける回数には かぎりがあります。',
    ],
    go: { to: '/chat', label: 'AIチャットを開く' },
  },
  {
    key: 'learn', icon: BookOpen, color: 'bg-yellow-600', title: '剣道を もっと知ろう',
    lines: [
      '「剣豪・古文書」… 宮本武蔵など、むかしの名人の話と教え。',
      '「イラストでわかる年代別剣道」… 年れいごとの 練習のポイントを絵で。',
      '「豆知識」… 剣道の ちょっとした知識。',
    ],
    go: { to: '/by-age', label: '年代別剣道を開く' },
  },
  {
    key: 'proposal', icon: ClipboardList, color: 'bg-stone-500', title: '気づいたことを 書こう',
    menu: { label: '提案', icon: ClipboardList },
    lines: [
      '「こうなったら使いやすい」と思ったら、「提案」に書いてください。',
      'みんなで コメントしたり、進みぐあいを見たりできます。',
    ],
    go: { to: '/proposals', label: '提案を開く' },
  },
  {
    key: 'safe', icon: ShieldCheck, color: 'bg-slate-600', title: '安心して使うために',
    lines: [
      'パスワードは、ほかの人に教えないでください。',
      '使い終わったら、右上の ログアウト ボタンで終われます。',
      'パスワードを忘れたら、ログイン画面の「パスワードを忘れた」か、管理者に聞いてください。',
    ],
  },
  {
    key: 'done', icon: PartyPopper, color: 'bg-amber-500', title: 'じゅんび OK！',
    lines: [
      'やることは「動画をとる → 入れる → 結果を見る」のくり返しです。',
      '続けるほど、うまくなったところが 見えてきます。',
      'このチュートリアルは、左の「チュートリアル」からいつでも見られます。',
    ],
    go: { to: '/upload', label: 'さっそく動画を入れる' },
  },
];

export default function Tutorial() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const steps = STEPS.filter((s) => !s.roles || (user && s.roles.includes(user.role)));
  const [i, setI] = useState(0);
  const s = steps[Math.min(i, steps.length - 1)];
  const last = i >= steps.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') setI((v) => Math.min(v + 1, steps.length - 1));
      if (e.key === 'ArrowLeft') setI((v) => Math.max(v - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steps.length]);

  const Icon = s.icon;
  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-stone-900">チュートリアル</h1>
        <p className="text-sm text-stone-500">剣道AIコーチ ver10.15 の使い方。「つぎへ」で進みます。</p>
      </div>

      {/* どこまで進んだか（押すとそのステップへ） */}
      <div className="flex flex-wrap gap-1.5">
        {steps.map((t, n) => (
          <button key={t.key} onClick={() => setI(n)} aria-label={`${n + 1}. ${t.title}`}
            className={`h-8 min-w-8 px-2 rounded-full text-sm font-bold border transition-colors ${
              n === i ? 'bg-stone-900 border-stone-900 text-white' : n < i ? 'bg-brand-100 border-brand-200 text-brand-800' : 'bg-white border-[#ddd2bf] text-stone-500'}`}>
            {n + 1}
          </button>
        ))}
      </div>

      <section key={s.key} className="bg-white rounded-3xl border border-[#e3dac7] shadow-sm p-6 sm:p-8">
        <div className="flex items-center gap-4">
          <div className={`w-16 h-16 shrink-0 rounded-2xl ${s.color} flex items-center justify-center shadow`}>
            <Icon className="w-8 h-8 text-white" />
          </div>
          <div>
            <div className="text-sm font-semibold text-stone-400">ステップ {i + 1} / {steps.length}</div>
            <h2 className="text-2xl sm:text-3xl font-bold text-stone-900 leading-tight">{s.title}</h2>
          </div>
        </div>

        {s.menu && (
          <div className="mt-5 flex flex-wrap items-center gap-2 text-base text-stone-700">
            左のメニューの
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-stone-800 text-white px-3 py-1.5 font-semibold">
              <s.menu.icon className="w-4 h-4" />{s.menu.label}
            </span>
            を押します。
          </div>
        )}

        <ol className="mt-5 space-y-3">
          {s.lines.map((l, n) => (
            <li key={n} className="flex gap-3 text-lg leading-relaxed text-stone-800">
              <span className="mt-1 w-7 h-7 shrink-0 rounded-full bg-[#f3ead8] text-brand-800 text-sm font-bold flex items-center justify-center">{n + 1}</span>
              <span>{l}</span>
            </li>
          ))}
        </ol>

        {s.parent && (
          <div className="mt-5 rounded-xl bg-[#f7f2e8] border border-[#e9dfc9] p-4 text-sm text-stone-700">
            <span className="font-bold text-stone-900">おうちの方へ：</span>{s.parent}
          </div>
        )}

        {s.key === 'safe' && (
          <div className="mt-4 inline-flex items-center gap-2 text-sm text-stone-500">
            <LogOut className="w-4 h-4" />右上のこのマークがログアウトです
          </div>
        )}

        {s.go && (
          <div className="mt-6">
            <button onClick={() => navigate(s.go!.to)}
              className="rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold px-5 py-3 text-base shadow-sm">
              {s.go.label} →
            </button>
          </div>
        )}
      </section>

      <div className="flex items-center justify-between gap-3">
        <button onClick={() => setI((v) => Math.max(v - 1, 0))} disabled={i === 0}
          className="inline-flex items-center gap-1 rounded-xl border border-[#ddd2bf] bg-white px-5 py-3 font-semibold text-stone-700 disabled:opacity-40">
          <ChevronLeft className="w-5 h-5" />もどる
        </button>
        {last ? (
          <button onClick={() => setI(0)}
            className="inline-flex items-center gap-1 rounded-xl border border-[#ddd2bf] bg-white px-5 py-3 font-semibold text-stone-700">
            はじめから見る
          </button>
        ) : (
          <button onClick={() => setI((v) => Math.min(v + 1, steps.length - 1))}
            className="inline-flex items-center gap-1 rounded-xl bg-stone-900 px-6 py-3 font-bold text-white">
            つぎへ<ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
}
