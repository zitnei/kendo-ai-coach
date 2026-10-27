import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Upload, Video, ListChecks, ArrowRight, Brain, Target, BarChart3, Users, Scroll, Quote, MessageCircle, Lightbulb, ExternalLink, Camera, Swords, Activity, FileText } from 'lucide-react';
import logo from '@/assets/logo1.png';
import kendokaLeft from '@/assets/kendoka-left.webp';
import kendokaRight from '@/assets/kendoka-right.webp';
import kendokaKids from '@/assets/kendoka-kids.webp';
import kendokaKidsMen from '@/assets/kendoka-kids-men.webp';
import { KENGO_TEACHINGS } from '@/lib/kengoData';
import { TRIVIA } from '@/lib/kendoTrivia';
import { analysisDate, listAnalyses } from '@/lib/store';
import { isDemoId } from '@/lib/demoSeed';
import type { Analysis } from '@/lib/types';
import { KOKORO_GAS_URL } from '@/lib/kokoro52';
import { FITNESS_GAS_URL } from '@/lib/fitnessStore';
import { useIsKids } from '@/lib/kids';
import ShootingTipsSheet from '@/components/kendo/ShootingTipsSheet';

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
  const kids = useIsKids();
  const [tipsOpen, setTipsOpen] = useState(false);
  const [latestAnalyses, setLatestAnalyses] = useState<Analysis[]>([]);
  useEffect(() => {
    let active = true;
    listAnalyses().then((rows) => {
      if (active) setLatestAnalyses(rows.filter((row) => !isDemoId(row.id)).slice(0, 2));
    }).catch(console.error);
    return () => { active = false; };
  }, []);
  // 入る度（マウント毎）にランダムで3つ選ぶ
  const [homeTeachings] = useState(() => pickRandomTeachings(KENGO_TEACHINGS, 3));
  // こどもモードの剣道の子: 面あり（顔がかくれる）／面なし（顔が見える）。この端末に覚える
  const [men, setMen] = useState<boolean>(() => { try { return localStorage.getItem('kendo_kids_men') === '1'; } catch { return false; } });
  const pickMen = (on: boolean) => { setMen(on); try { localStorage.setItem('kendo_kids_men', on ? '1' : '0'); } catch { /* 覚えられなくてもよい */ } };
  // 豆知識も入る度にランダム。ボタンで次の豆知識に切り替えられる
  const [triviaIdx, setTriviaIdx] = useState(() => Math.floor(Math.random() * TRIVIA.length));

  return (<>
    <div className="phone-mobile-only space-y-6 pb-3 md:hidden">
      <section className="relative overflow-hidden rounded-2xl border border-[#ded3c1] bg-white px-5 pb-5 pt-6 shadow-sm">
        <div className="relative z-10 max-w-[68%]">
          <h1 className="font-display text-[28px] font-bold leading-tight text-[#1b2d4f]">今日の一歩を、<br />上達へ。</h1>
          <p className="mt-2 text-sm text-stone-600">動画でフォームを振り返ろう</p>
        </div>
        <img src={kendokaRight} alt="" aria-hidden className="adult-only pointer-events-none absolute -right-8 top-3 h-36 w-auto object-contain" />
        <img src={men ? kendokaKidsMen : kendokaKids} alt="" aria-hidden className="kids-only pointer-events-none absolute -right-3 top-4 h-32 w-auto object-contain" />
        <Link to="/upload" className="relative z-10 mt-7 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#1b2d4f] px-4 text-sm font-bold text-white"><Camera className="h-5 w-5" />動画を選んで分析 <span aria-hidden>›</span></Link>
        <button type="button" onClick={() => setTipsOpen(true)} className="relative z-10 mt-2 min-h-11 w-full text-sm font-semibold text-[#76591f]">撮影のポイントを見る <span aria-hidden>›</span></button>
      </section>

      <section>
        <div className="mb-3 flex items-center gap-3"><span className="h-px flex-1 bg-[#b8913a]" /><h2 className="font-display text-base font-bold text-[#1b2d4f]">心・技・体をチェック</h2><span className="h-px flex-1 bg-[#b8913a]" /></div>
        <div className="grid grid-cols-3 gap-2">
          <a href={KOKORO_GAS_URL} target="_blank" rel="noreferrer" className="relative rounded-xl border border-[#ded3c1] bg-white px-2 py-4 text-center shadow-sm">
            <span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-[#1b2d4f] font-display font-bold text-white">心</span><h3 className="mt-2 text-sm font-bold text-stone-900">自己チェック</h3><p className="mt-1 text-[12px] leading-snug text-stone-500">52問の質問で<br />強みを知る</p><span className="absolute right-2 top-1/2 text-[#b8913a]">›</span>
          </a>
          <Link to="/upload" className="relative rounded-xl border border-[#ded3c1] bg-white px-2 py-4 text-center shadow-sm">
            <span className="mx-auto flex h-10 w-10 items-center justify-center gap-0.5 rounded-full bg-[#1b2d4f] text-white"><Swords className="h-4 w-4" /><b className="font-display text-xs">技</b></span><h3 className="mt-2 text-sm font-bold text-stone-900">フォーム分析</h3><p className="mt-1 text-[12px] leading-snug text-stone-500">動画から課題を<br />見つける</p><span className="absolute right-2 top-1/2 text-[#b8913a]">›</span>
          </Link>
          <a href={FITNESS_GAS_URL} target="_blank" rel="noreferrer" className="relative rounded-xl border border-[#ded3c1] bg-white px-2 py-4 text-center shadow-sm">
            <span className="mx-auto flex h-10 w-10 items-center justify-center gap-0.5 rounded-full bg-[#1b2d4f] text-white"><Activity className="h-4 w-4" /><b className="font-display text-xs">体</b></span><h3 className="mt-2 text-sm font-bold text-stone-900">体力記録</h3><p className="mt-1 text-[12px] leading-snug text-stone-500">稽古の記録で<br />成長を実感</p><span className="absolute right-2 top-1/2 text-[#b8913a]">›</span>
          </a>
        </div>
      </section>

      <Link to="/analyses" className="block rounded-xl border border-[#ded3c1] bg-white p-4 shadow-sm">
        <div className="flex items-center gap-2 border-b border-[#eadfce] pb-3"><BarChart3 className="h-5 w-5 text-[#b8913a]" /><h2 className="font-display text-lg font-bold text-[#1b2d4f]">成長の記録</h2><span className="ml-auto text-[#b8913a]">›</span></div>
        {latestAnalyses.length ? <div className="divide-y divide-stone-100">{latestAnalyses.map((row) => <div key={row.id} className="flex items-center justify-between py-3 text-sm"><span className="text-stone-600">{new Date(analysisDate(row)).toLocaleDateString('ja-JP')}</span><span className="font-bold text-[#1b2d4f]">総合 {row.total_score ?? '—'}点</span></div>)}</div> : <div className="flex items-center gap-3 py-4"><span className="grid h-11 w-11 place-items-center rounded-full bg-[#f1eadc] text-[#8a6a28]"><FileText className="h-5 w-5" /></span><span><b className="block text-sm text-stone-800">最初の記録を残してみよう</b><span className="text-sm text-stone-500">分析結果をここで振り返れます</span></span></div>}
      </Link>

      <Link to="/chat" className="flex items-center gap-3 rounded-xl border border-[#ded3c1] bg-white p-4 shadow-sm"><span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#1b2d4f] text-white"><MessageCircle className="h-5 w-5" /></span><span className="min-w-0"><b className="block font-display text-base text-[#1b2d4f]">{kids ? 'けんたくんに相談' : 'AIコーチに相談'}</b><span className="text-sm leading-snug text-stone-500">稽古・試合・お悩みなど、気軽に質問できます</span></span><span className="ml-auto text-[#b8913a]">›</span></Link>
      <ShootingTipsSheet open={tipsOpen} onClose={() => setTipsOpen(false)} />
    </div>

    <div className="phone-desktop-only hidden flex-col md:flex" style={{ minHeight: 'calc(100vh - 120px)' }}>
      {/* Hero — compact */}
      <div className="flex-1 flex flex-col items-center justify-center text-center py-6 sm:py-8 gap-5 md:gap-6">
        {/* ロゴとキャッチコピーを、金の縁の額にまとめる。
            広い画面では、額の左右の空いたところに剣士を向かい合わせに置く（竹刀の先は額の後ろに隠れる） */}
        {/* 剣士は画面に固定し、下にスクロールしても左右に残る（上下は画面の真ん中）。
            横の位置は額のふちを基準にする: 内容の中心＝サイドバー(240px)の右の真ん中＝50%+120px、額の幅の半分＝384px。
            左の剣士の右端＝中心−384+60、右の剣士の左端＝中心+384−60（竹刀の先が額のふちから60px入る）。
            剣士は額のふちを基準に置く。竹刀の先は額のふちから少し（60px）入ったところで止まり、文字にかからない。
            剣士は額の手前に重ねる（額を白くしても竹刀がはっきり見えるように）。
            大きさは、画面の端からはみ出さないよう画面の幅に合わせて変える */}
        <div className="relative w-full max-w-md sm:max-w-2xl md:max-w-3xl">
        <img src={kendokaLeft} alt="" aria-hidden loading="lazy" decoding="async"
          className="adult-only pointer-events-none select-none hidden xl:block fixed right-[calc(50%+204px)] top-1/2 -translate-y-1/2 z-20 h-[130px] min-[1400px]:h-[170px] 2xl:h-[230px] min-[1800px]:h-[330px] min-[1900px]:h-[370px] w-auto max-w-none drop-shadow-[0_10px_18px_rgba(80,55,10,0.35)]" />
        {/* こどもモードのときだけ、かわいい剣道の子に変える（面あり／面なしで絵を切りかえ。向かい合うように片方は反転。出し分けは index.css の kids-only / adult-only） */}
        <img src={men ? kendokaKidsMen : kendokaKids} alt="" aria-hidden loading="lazy" decoding="async"
          className={`kids-only ${men ? '-scale-x-100' : ''} pointer-events-none select-none hidden xl:block fixed right-[calc(50%+204px)] top-1/2 -translate-y-1/2 z-20 h-[130px] min-[1400px]:h-[170px] 2xl:h-[230px] min-[1800px]:h-[330px] min-[1900px]:h-[370px] w-auto max-w-none drop-shadow-[0_10px_18px_rgba(80,55,10,0.35)]`} />
        <img src={kendokaRight} alt="" aria-hidden loading="lazy" decoding="async"
          className="adult-only pointer-events-none select-none hidden xl:block fixed left-[calc(50%+444px)] top-1/2 -translate-y-1/2 z-20 h-[130px] min-[1400px]:h-[170px] 2xl:h-[230px] min-[1800px]:h-[330px] min-[1900px]:h-[370px] w-auto max-w-none drop-shadow-[0_10px_18px_rgba(80,55,10,0.35)]" />
        <img src={men ? kendokaKidsMen : kendokaKids} alt="" aria-hidden loading="lazy" decoding="async"
          className={`kids-only ${men ? '' : '-scale-x-100'} pointer-events-none select-none hidden xl:block fixed left-[calc(50%+444px)] top-1/2 -translate-y-1/2 z-20 h-[130px] min-[1400px]:h-[170px] 2xl:h-[230px] min-[1800px]:h-[330px] min-[1900px]:h-[370px] w-auto max-w-none drop-shadow-[0_10px_18px_rgba(80,55,10,0.35)]`} />
        {/* こどもモードのときだけ: 剣道の子の「面あり／面なし」の切りかえ（剣道の子が出る広い画面だけ） */}
        <div className="kids-only hidden xl:flex absolute -top-11 right-0 z-30 rounded-full border-2 border-[#ffd0e0] bg-white p-0.5 text-xs font-bold shadow-sm" role="group" aria-label="剣道の子の面">
          <button type="button" onClick={() => pickMen(true)} aria-pressed={men}
            className={`rounded-full px-3 py-1 ${men ? 'kids-on' : 'text-stone-500 hover:text-stone-800'}`}>面あり</button>
          <button type="button" onClick={() => pickMen(false)} aria-pressed={!men}
            className={`rounded-full px-3 py-1 ${!men ? 'kids-on' : 'text-stone-500 hover:text-stone-800'}`}>面なし</button>
        </div>
        <section className="hero-panel relative z-10 w-full max-w-md sm:max-w-2xl md:max-w-3xl overflow-hidden rounded-2xl border border-[#c9a24a]/70 bg-gradient-to-br from-white/45 via-white/30 to-white/25 px-4 py-7 sm:px-10 sm:py-9 shadow-[0_14px_36px_-16px_rgba(110,80,20,0.55)]">
          {/* 内側の細い金の線と、上の金の帯（飾り） */}
          <span aria-hidden className="pointer-events-none absolute inset-2 rounded-xl border border-[#c9a24a]/35" />
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-[#c9a24a] to-transparent" />
          <span aria-hidden className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-[#e9c87a]/25 blur-2xl" />
          <span aria-hidden className="pointer-events-none absolute -left-20 -bottom-20 h-56 w-56 rounded-full bg-[#c9a24a]/15 blur-2xl" />

          <div className="relative flex flex-col items-center gap-3 sm:gap-4">
            <div className="inline-flex items-center gap-2 border border-[#c9a24a]/60 text-[#8a6418] text-[11px] sm:text-xs font-semibold tracking-[0.22em] py-1 rounded-full px-4 bg-white/70">
              <span className="w-1.5 h-1.5 rounded-full bg-[#c9a24a] animate-pulse" />
              AI剣道フォーム分析
            </div>
            <img src={logo} alt="剣道コミュニティ 彩士館" className="h-20 sm:h-28 w-auto drop-shadow-[0_4px_10px_rgba(110,80,20,0.25)]" />
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-[0.12em] text-stone-900">
              剣道AIコーチ
              <span className="ml-2 text-xs sm:text-sm font-normal tracking-normal text-[#a07a2a] align-middle">ver10.26</span>
            </h1>
            {/* 金の飾り線 */}
            <div aria-hidden className="flex items-center gap-2 text-[#c9a24a]">
              <span className="h-px w-10 sm:w-16 bg-gradient-to-r from-transparent to-[#c9a24a]" />
              <span className="text-[10px]">◆</span>
              <span className="h-px w-10 sm:w-16 bg-gradient-to-l from-transparent to-[#c9a24a]" />
            </div>
            {/* キャッチコピー: 何ができるかを一目で（変なところで折り返さないよう、まとまりごとに区切る） */}
            <p className="font-display text-[26px] sm:text-4xl font-bold text-stone-900 leading-snug">
              <span className="inline-block whitespace-nowrap">撮るだけで、</span>
              <span className="inline-block whitespace-nowrap">剣道の<span className="bg-gradient-to-b from-[#d4a63c] to-[#8a6418] bg-clip-text text-transparent">「心・技・体」</span></span>
              <span className="inline-block whitespace-nowrap">が見える。</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 w-full mt-1">
              {PILLARS.map((p) => (
                <div key={p.kanji} className="flex items-center gap-2.5 rounded-lg bg-white/80 border border-[#e2cf9f] px-3 py-2 text-left">
                  <span className="h-9 w-9 shrink-0 rounded-full bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] text-[#e9c87a] flex items-center justify-center font-display font-bold">{p.kanji}</span>
                  <span className="text-xs md:text-sm text-stone-700 leading-snug">{p.text}</span>
                </div>
              ))}
            </div>
            <p className="text-sm text-stone-700">
              そのうえで<b className="text-stone-900">AIコーチ</b>が、あなただけのアドバイスと練習メニューを出します。
            </p>
          </div>
        </section>
        </div>

        {/* Action buttons — main focus（PCはホバーでひし形に変化。スマホは2列で見やすく） */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3 sm:gap-4 md:gap-5 w-full max-w-md sm:max-w-2xl md:max-w-3xl">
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
          className="group w-full max-w-md sm:max-w-2xl md:max-w-3xl flex items-center gap-3 sm:gap-4 rounded-xl border border-[#ddd2bf] bg-white/80 px-4 py-3 text-left shadow-sm transition-all hover:bg-white hover:border-brand-400 hover:shadow"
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
    </div>
  </>);

}
