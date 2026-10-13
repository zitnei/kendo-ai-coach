import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Upload, Video, ListChecks, ArrowRight, Brain, Target, BarChart3, Users, Scroll, Quote, MessageCircle, Lightbulb, ExternalLink } from 'lucide-react';
import logo from '@/assets/logo1.png';
import { KENGO_TEACHINGS } from '@/lib/kengoData';
import { TRIVIA } from '@/lib/kendoTrivia';

// hex色を暗くして立体感のあるグラデーションを作る
function darken(hex, amount = 0.18) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amount));
  const g = Math.round(((n >> 8) & 255) * (1 - amount));
  const b = Math.round((n & 255) * (1 - amount));
  return `rgb(${r}, ${g}, ${b})`;
}

const ACTIONS = [
{ path: '/upload', label: '動画アップロード', desc: '練習動画を分析', icon: Upload, color: '#477CB0' },
{ path: '/players', label: '選手管理', desc: 'プロフィール登録', icon: Users, color: '#DABA1F' },
{ path: '/analyses', label: '分析一覧', desc: '結果とスコア推移', icon: ListChecks, color: '#B91D23' },
{ path: '/reference-videos', label: 'お手本動画/スライド資料', desc: 'お手本を管理', icon: Video, color: '#8BBB8F' },
{ path: '/chat', label: 'AIチャット', desc: '剣道の相談・コツ', icon: MessageCircle, color: '#A3558F' }];


const FEATURES = [
{ icon: Target, label: '八段のお手本と比較' },
{ icon: Brain, label: 'AIコーチのコメント' },
{ icon: BarChart3, label: '練習メニュー提案' },
{ icon: Users, label: '選手ごとに記録' }];

// キャッチコピーの下に並べる「何が分かるか」。中身はアプリで実際にしていること
const PILLARS = [
{ kanji: '技', text: '稽古・試合の動画から骨格を読み取り、八段のお手本と比べる' },
{ kanji: '心', text: '52問の自己チェックで、強みと伸びしろが分かる' },
{ kanji: '体', text: '新体力テストの記録を、全国平均と比べる' }];

// ホームでは剣豪の教えを毎回ランダムで3つ表示する（入る度に変わる）
function pickRandomTeachings(all, n) {
  const arr = [...all];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, n);
}


export default function Home() {
  // 入る度（マウント毎）にランダムで3つ選ぶ
  const [homeTeachings] = useState(() => pickRandomTeachings(KENGO_TEACHINGS, 3));
  // 豆知識も入る度にランダム。ボタンで次の豆知識に切り替えられる
  const [triviaIdx, setTriviaIdx] = useState(() => Math.floor(Math.random() * TRIVIA.length));

  return (
    <div className="flex flex-col" style={{ minHeight: 'calc(100vh - 120px)' }}>
      {/* Hero — compact */}
      <div className="flex-1 flex flex-col items-center justify-center text-center py-8 gap-4 sm:gap-5 md:gap-0 md:py-8">
        <div className="inline-flex items-center gap-2 border border-brand-300/70 text-brand-700 text-xs font-medium tracking-[0.18em] py-1 rounded-full px-4 bg-brand-50/40">
          <span className="w-1.5 h-1.5 rounded-full bg-brand-500 animate-pulse" />
          AI剣道フォーム分析
        </div>
        <h1 className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
          <img src={logo} alt="剣道AIコーチ" className="h-16 sm:h-20 w-auto" />
          <span className="font-display text-3xl sm:text-4xl font-bold tracking-wide text-stone-800">
            剣道AIコーチ
            <span className="ml-2 text-sm sm:text-base font-normal text-brand-600/70 align-middle">ver1.0901</span>
          </span>
        </h1>
        <span className="block h-px w-12 bg-brand-400/70 md:mb-4" />
        {/* キャッチコピー: 何ができるかを一目で */}
        <p className="font-display text-2xl sm:text-3xl font-bold text-stone-800 leading-snug">
          {/* 変なところで折り返さないよう、まとまりごとに区切る */}
          <span className="inline-block whitespace-nowrap">撮るだけで、</span>
          <span className="inline-block whitespace-nowrap">剣道の<span className="text-brand-700">「心・技・体」</span></span>
          <span className="inline-block whitespace-nowrap">が見える。</span>
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full max-w-md sm:max-w-2xl md:max-w-3xl">
          {PILLARS.map((p) => (
            <div key={p.kanji} className="flex items-center gap-2.5 rounded-lg bg-white/70 border border-stone-200 px-3 py-2 text-left">
              <span className="h-8 w-8 shrink-0 rounded-full border-2 border-stone-800 flex items-center justify-center font-display font-bold text-stone-900">{p.kanji}</span>
              <span className="text-xs text-stone-600 leading-snug">{p.text}</span>
            </div>
          ))}
        </div>
        <p className="text-sm text-stone-600 max-w-xl mx-auto md:mb-6">
          そのうえで<b className="text-stone-800">AIコーチ</b>が、あなただけのアドバイスと練習メニューを出します。
        </p>

        {/* Action buttons — main focus（PCはホバーでひし形に変化。スマホは2列で見やすく） */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 sm:gap-4 md:gap-5 w-full max-w-md sm:max-w-2xl md:max-w-3xl md:mb-6">
          {ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Link key={action.path} to={action.path} className="group block">
                <div
                  className="relative aspect-square rounded-xl text-white shadow-md cursor-pointer transition-transform duration-300 ease-out md:group-hover:rotate-45 md:group-hover:z-20 md:group-hover:shadow-xl"
                  style={{ backgroundImage: `linear-gradient(to bottom right, ${action.color}, ${darken(action.color)})` }}
                >
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-1.5 transition-transform duration-300 ease-out md:group-hover:-rotate-45">
                    <Icon className="h-6 w-6 sm:h-7 sm:w-7 mb-1.5 opacity-90" />
                    <p className="font-semibold text-xs sm:text-sm leading-tight">{action.label}</p>
                  </div>
                </div>
              </Link>);

          })}
        </div>

        {/* 彩士館（剣道コミュニティ）の公式サイト。別のタブで開く */}
        <a
          href="https://saishikan.com/"
          target="_blank"
          rel="noopener noreferrer"
          className="group w-full max-w-md sm:max-w-2xl md:max-w-3xl flex items-center gap-3 sm:gap-4 rounded-xl border border-[#ddd2bf] bg-white/80 px-4 py-3 text-left shadow-sm transition-all hover:bg-white hover:border-brand-400 hover:shadow md:mb-6"
        >
          <img src={logo} alt="彩士館" className="h-10 sm:h-12 w-auto shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block text-[11px] tracking-[0.18em] text-brand-600">剣道コミュニティ</span>
            <span className="block font-display text-base sm:text-lg font-bold text-stone-800 leading-tight">彩士館 公式サイト</span>
            <span className="block text-xs text-stone-400 truncate">saishikan.com</span>
          </span>
          <ExternalLink className="h-4 w-4 text-stone-400 group-hover:text-brand-600 shrink-0" />
        </a>

        {/* Feature badges */}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <span key={f.label} className="inline-flex items-center gap-1.5 text-xs text-stone-400 bg-white border border-stone-100 px-2.5 py-1 rounded-full">
                <Icon className="h-3 w-3" />
                {f.label}
              </span>);

          })}
        </div>
      </div>

      {/* 剣豪の教え — 抜粋。詳しくは /kengo へ */}
      <section className="w-full max-w-3xl mx-auto mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-stone-800">
            <Scroll className="h-5 w-5 text-brand-600" /> 剣豪の教え
          </h2>
          <Link to="/kengo" className="inline-flex items-center gap-1 text-sm text-brand-700 font-medium hover:underline">
            剣豪・古文書をもっと見る <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {homeTeachings.map((tc, i) => (
            <Link
              key={`${tc.kengoId}-${i}`}
              to="/kengo"
              className="block bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] text-[#ece3d0] rounded-xl p-4 hover:shadow-lg transition-shadow"
            >
              <div className="flex items-center gap-1.5 mb-2">
                <Quote className="h-3.5 w-3.5 text-[#e9c87a]" />
                <span className="text-[10px] tracking-[0.18em] text-[#e9c87a]">{tc.master}</span>
              </div>
              <p className="font-display text-sm leading-relaxed text-white mb-1.5">「{tc.text}」</p>
              <p className="text-[11px] text-stone-400">{tc.source}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* 豆知識 */}
      <section className="w-full max-w-3xl mx-auto mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-stone-800">
            <Lightbulb className="h-5 w-5 text-brand-600" /> 豆知識
          </h2>
          <button
            onClick={() => setTriviaIdx((i) => (i + 1) % TRIVIA.length)}
            className="inline-flex items-center gap-1 text-sm text-brand-700 font-medium hover:underline">
            別の豆知識 <ArrowRight className="h-4 w-4" />
          </button>
        </div>
        <div className="bg-white rounded-xl border border-stone-100 p-4 sm:p-5">
          <p className="font-display text-base font-bold text-stone-800 mb-1.5">{TRIVIA[triviaIdx].title}</p>
          <p className="text-sm text-stone-600 leading-relaxed">{TRIVIA[triviaIdx].body}</p>
        </div>
      </section>
    </div>);

}