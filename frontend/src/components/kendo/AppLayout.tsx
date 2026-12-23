import React, { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import BackgroundJobBar from '@/components/kendo/BackgroundJobBar';
import { useAuth } from '@/lib/AuthContext';
import { ROLE_LABEL } from '@/lib/api';
import { Home, Upload, ListChecks, Video, LogOut, Users, Scroll, MessageCircle, Lightbulb, PersonStanding, ClipboardList, ShieldCheck, House, BookOpen, ArrowLeft, MoreHorizontal, X, Settings, ChevronDown, ChevronRight } from 'lucide-react';
import ThemePicker from '@/components/kendo/ThemePicker';
import { useTheme } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import logo from '@/assets/logo1.png';
import Kenta from '@/components/kendo/Kenta';
import ChatWidget from '@/components/kendo/ChatWidget';
import { useKids } from '@/lib/kids';
import { isGuestMode, endGuestMode } from '@/lib/guestMode';

const NAV_ITEMS = [
  { path: '/home', label: 'ホーム', kid: 'はじめのページ', icon: Home },
  { path: '/tutorial', label: 'チュートリアル', kid: 'つかいかた', icon: BookOpen },
  { path: '/upload', label: '動画アップロード', kid: 'どうがを いれよう！', icon: Upload },
  { path: '/players', label: '選手管理', kid: 'せんしゅカード', icon: Users },
  { path: '/analyses', label: '分析一覧', kid: 'けっかを みよう！', icon: ListChecks },
  { path: '/reference-videos', label: 'お手本動画/スライド資料', kid: 'おてほんを みよう', icon: Video },
  { path: '/chat', label: 'AIチャット', kid: 'けんたくんAIに きいてみよう', kidLines: ['けんたくんAIに', 'きいてみよう'], icon: MessageCircle },
  { path: '/kengo', label: '剣豪・古文書', kid: 'むかしの めいじん', icon: Scroll },
  // 名前が長いので、区切りのよい所で2行にする
  { path: '/by-age', label: 'イラストでわかる年代別剣道', lines: ['イラストでわかる', '年代別剣道'], kid: 'えで わかる けんどう', icon: PersonStanding },
  { path: '/trivia', label: '豆知識', kid: 'けんどう まめちしき', icon: Lightbulb },
  { path: '/proposals', label: '提案', kid: 'アイデアを おくろう', icon: ClipboardList },
  { path: '/my-data', label: 'データの管理・削除', kid: 'データを けす', icon: ShieldCheck },
  // 親と子どもだけ: 家族コードと家族の人
  { path: '/family', label: '家族', kid: 'わたしの かぞく', icon: House, roles: ['parent', 'child'] },
  // 運営データ管理（PCの左のメニューでは1つにまとめ、マウスを近づけると3つが開く）
  // 管理者だけ: 利用者・家族・スタッフの担当
  { path: '/admin', label: '管理者', kid: 'かんりしゃ', icon: ShieldCheck, roles: ['admin'], group: 'ops' },
  { path: '/label', label: '正解データづくり', kid: 'せいかいデータづくり', icon: ClipboardList, roles: ['admin', 'staff'], group: 'ops' },
  { path: '/ground-truth', label: '正解データ', kid: 'せいかいデータ', icon: ClipboardList, roles: ['admin', 'staff'], group: 'ops' },
] as { path: string; label: string; kid: string; kidLines?: string[]; icon: any; lines?: string[]; roles?: string[]; group?: 'ops' }[];

const OPS_GROUP = { label: '運営データ管理', kid: 'うんえいの データ' };

// PCの左のメニューの見出し（ホームは見出しなしで一番上、運営データ管理は一番下）。スマホの下のメニューとは別
const NAV_SECTIONS: { key: string; label: string; kid: string; paths: string[] }[] = [
  { key: 'video', label: '動画・選手分析', kid: 'どうが・せんしゅの ぶんせき', paths: ['/upload', '/analyses', '/players'] },
  { key: 'howto', label: '使い方・稽古サポート', kid: 'つかいかた・けいこの おたすけ', paths: ['/tutorial', '/reference-videos', '/chat'] },
  { key: 'learn', label: '剣道を学ぶ', kid: 'けんどうを まなぶ', paths: ['/kengo', '/by-age', '/trivia'] },
  { key: 'data', label: '提案・データ管理', kid: 'アイデア・データ', paths: ['/proposals', '/my-data', '/family'] },
  // 運営データ管理（管理者・スタッフだけ）。マウスを近づけても開く
  { key: 'ops', label: OPS_GROUP.label, kid: OPS_GROUP.kid, paths: ['/admin', '/label', '/ground-truth'] },
];
// 最初に開いておく見出し（ほかは折りたたむ）。開け閉めはこの端末に覚えておく
const NAV_OPEN_DEFAULT = ['video'];
const NAV_OPEN_KEY = 'kendo_nav_open';
function loadNavOpen(): string[] {
  try { const v = JSON.parse(localStorage.getItem(NAV_OPEN_KEY) || 'null'); if (Array.isArray(v)) return v.filter((x) => typeof x === 'string'); } catch { /* 読めなければ最初の形 */ }
  return NAV_OPEN_DEFAULT;
}

export default function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreSettingsOnly, setMoreSettingsOnly] = useState(false);
  // 運営データ管理: マウスを近づけたとき・キーボードで入ったとき・押したときに開く
  const [opsHover, setOpsHover] = useState(false);
  const [navOpen, setNavOpen] = useState<string[]>(loadNavOpen);
  const toggleNav = (key: string) => setNavOpen((cur) => {
    const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
    try { localStorage.setItem(NAV_OPEN_KEY, JSON.stringify(next)); } catch { /* 覚えられなくても使える */ }
    return next;
  });
  const opsRef = useRef<HTMLDivElement | null>(null);
  // 開いたとき、メニューの下のほうで3つ目が隠れないように、見える所まで動かす
  useEffect(() => {
    if (opsHover || navOpen.includes('ops')) opsRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [opsHover, navOpen]);
  // デザイン（元の色・金・黒・加賀五彩）。全ページ共通。この端末に覚えておく
  const [theme, setTheme] = useTheme();
  // こどもモード（小学生向けのかわいい見た目）。色のテーマとは別のスイッチで、こどもモードでも色を選べる
  const [kids, setKids] = useKids();

  const { user, logout } = useAuth();
  // ゲストモード（ログインせずに見ている）。終えるときは、ゲストで入れたデータをこの端末から消す
  const guest = !user && isGuestMode();
  const handleLogout = () => {
    if (guest) { void endGuestMode().finally(() => { window.location.href = '/login'; }); return; }
    logout(true);
  };
  // 立場で出し分ける項目は、その立場の人にだけ出す（中身の守りはサーバー側で行う）
  const navItems = NAV_ITEMS.filter((i) => !i.roles || (user && i.roles.includes(user.role)));
  const mobileMainPaths = new Set(['/home', '/upload', '/analyses', '/reference-videos']);
  const mobileMainOrder = ['/home', '/upload', '/analyses', '/reference-videos'];
  const mobileMainItems = mobileMainOrder.flatMap((path) => navItems.filter((item) => item.path === path));
  const mobileMoreItems = navItems.filter((item) => !mobileMainPaths.has(item.path));
  const isPathActive = (path: string) => location.pathname === path || (path !== '/home' && location.pathname.startsWith(`${path}/`));
  const goBack = () => {
    const historyIndex = window.history.state?.idx;
    if (typeof historyIndex === 'number' && historyIndex > 0) navigate(-1);
    else navigate('/home');
  };
  const openMore = (settingsOnly = false) => {
    if (moreOpen) return;
    setMoreSettingsOnly(settingsOnly);
    window.history.pushState({ ...window.history.state, mobileMoreSheet: true }, '');
    setMoreOpen(true);
  };
  const closeMore = () => {
    if (window.history.state?.mobileMoreSheet) window.history.back();
    else setMoreOpen(false);
  };
  const closeMoreForNavigation = () => {
    if (window.history.state?.mobileMoreSheet) {
      const nextState = { ...window.history.state };
      delete nextState.mobileMoreSheet;
      window.history.replaceState(nextState, '');
    }
    setMoreOpen(false);
  };

  useEffect(() => {
    const onPopState = () => setMoreOpen(false);
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const pageTitle = location.pathname === '/upload' ? '動画分析'
    : location.pathname === '/analyses' ? '成長の記録'
    : location.pathname.startsWith('/analysis/') ? '分析結果'
    : location.pathname === '/reference-videos' ? '教材'
    : navItems.find((item) => isPathActive(item.path))?.label || '剣道AIコーチ';

  // こどもモードの色分け（にじ色）は、上から何番目かで決める。見出しで包んでも順番がそろうように番号を付ける
  const sideOrder = [
    ...navItems.filter((i) => i.path === '/home').map((i) => i.path),
    ...NAV_SECTIONS.flatMap((sec) => sec.paths.filter((path) => navItems.some((i) => i.path === path))),
  ];
  const kc = (key: string) => {
    const n = sideOrder.indexOf(key);
    return n < 0 ? {} : { 'data-k7': String((n % 7) + 1), 'data-k5': String((n % 5) + 1) };
  };
  // 左のメニューの1項目（運営データ管理の中の3つは別に描く）
  const renderNavItem = (item: (typeof NAV_ITEMS)[number]) => {
    const Icon = item.icon;
    const active = location.pathname === item.path;
    return (
      <Link
        key={item.path}
        to={item.path}
        {...kc(item.path)}
        title={kids ? item.kid : item.label}
        className={`app-nav ${active ? 'is-active' : ''} flex items-center justify-center md:justify-start gap-3 min-h-11 md:py-1.5 rounded-lg px-0 md:px-3 text-sm font-semibold border shadow-sm transition-all active:translate-y-px
          ${active
            ? 'bg-brand-600 border-brand-500 text-white shadow-black/20'
            : 'bg-white/10 border-white/10 text-stone-100 hover:bg-white/20 hover:border-brand-400/60 hover:text-white hover:shadow'}`}
      >
        <Icon className="h-5 w-5 shrink-0" />
        {kids ? (
          item.kidLines ? (
            <span className="hidden md:inline leading-snug">
              {item.kidLines.map((l, i) => <span key={i} className="block whitespace-nowrap">{l}</span>)}
            </span>
          ) : <span className="hidden md:inline whitespace-nowrap">{item.kid}</span>
        ) : item.lines ? (
          <span className="hidden md:inline leading-snug">
            {item.lines.map((l, i) => <span key={i} className="block whitespace-nowrap">{l}</span>)}
          </span>
        ) : (
          <span className="hidden md:inline whitespace-nowrap">{item.label}</span>
        )}
      </Link>
    );
  };

  return (
    <div className="app-bg min-h-screen bg-gradient-to-b from-[#f7f2e8] via-[#f4efe4] to-[#efe6d4]">
      {/* Top bar */}
      <header className="app-header sticky top-0 z-50 bg-[#f6f1e7]/85 backdrop-blur-lg border-b border-[#e3dac7] pt-[env(safe-area-inset-top)] md:pt-0">
        <div className="mobile-header md:hidden">
          <div className="relative flex h-14 items-center justify-between px-3">
            {location.pathname === '/home' ? (
              <Link to="/home" className="flex min-w-0 items-center gap-2"><img src={logo} alt="" className="h-8 w-auto" /><span className="truncate font-display text-base font-bold text-[#1b2d4f]">剣道AIコーチ</span></Link>
            ) : (
              <><button type="button" onClick={goBack} className="grid h-11 w-11 place-items-center text-[#1b2d4f]" aria-label="前の画面に戻る"><ArrowLeft className="h-6 w-6" /></button><h1 className="pointer-events-none absolute inset-x-14 text-center font-display text-base font-bold text-[#1b2d4f]">{pageTitle}</h1></>
            )}
            <button type="button" onClick={() => openMore(true)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-[#1b2d4f]" aria-label="設定を開く"><Settings className="h-5 w-5" /></button>
          </div>
          {location.pathname === '/home' && <div className="px-3 pb-3"><div role="group" aria-label="表示モード" className="grid grid-cols-2 rounded-lg bg-[#e9e1d2] p-1 text-sm font-bold"><button type="button" onClick={() => setKids(false)} aria-pressed={!kids} className={`min-h-11 rounded-md ${!kids ? 'bg-[#1b2d4f] text-white shadow-sm' : 'text-stone-600'}`}>おとな</button><button type="button" onClick={() => setKids(true)} aria-pressed={kids} className={`min-h-11 rounded-md ${kids ? 'bg-[#1b2d4f] text-white shadow-sm' : 'text-stone-600'}`}>こども</button></div></div>}
        </div>
        <div className="desktop-header hidden h-14 items-center justify-between px-6 md:flex">
          <Link to="/home" className="flex items-center gap-2 min-w-0">
            {kids && <Kenta className="kids-mascot h-11 w-11 shrink-0" />}
            <img src={logo} alt="剣道AIコーチ" className="h-9 w-auto shrink-0" />
            <span className="font-display font-bold text-lg tracking-wide text-stone-800 truncate">
              <span>剣道AIコーチ</span>
              <span className="ml-1 sm:ml-1.5 text-[10px] sm:text-xs font-normal text-brand-600/70 align-middle">ver10.26</span>
            </span>
          </Link>

          <div className="flex items-center gap-1 shrink-0">
            {guest && <span className="hidden sm:inline text-xs font-bold text-[#76591f] mr-1">ゲストで見ています</span>}
            {user && (
              <span className="hidden sm:inline text-xs text-stone-500 mr-1" title={user.email}>
                {user.name || user.email}（{ROLE_LABEL[user.role]}）
              </span>
            )}
            <div role="group" aria-label="見た目" className="kids-toggle flex rounded-full border border-[#ddd2bf] bg-white/70 p-0.5 text-xs font-bold">
              <button type="button" onClick={() => setKids(false)} aria-pressed={!kids}
                className={`rounded-full px-2.5 py-1 ${!kids ? 'bg-stone-800 text-white' : 'text-stone-500 hover:text-stone-800'}`}>おとな</button>
              <button type="button" onClick={() => setKids(true)} aria-pressed={kids}
                className={`rounded-full px-2.5 py-1 ${kids ? 'kids-on' : 'text-stone-500 hover:text-stone-800'}`}>こども</button>
            </div>
            <ThemePicker theme={theme} onChange={setTheme} />
            <Button variant="ghost" size="sm" onClick={handleLogout} title={guest ? 'ゲストを終わる' : 'ログアウト'} aria-label={guest ? 'ゲストを終わる' : 'ログアウト'} className="text-stone-400 hover:text-stone-600 shrink-0">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* 左サイドバー — 常に表示。スマホはアイコンのみの細い列、PCはラベル付きの幅広 */}
      <aside className="app-side fixed left-0 top-14 bottom-0 z-40 hidden md:flex w-60 flex-col overflow-y-auto overscroll-contain px-3 pt-4 pb-4 bg-[#2b2926]/95 backdrop-blur-md border-r border-black/30 shadow-lg shadow-black/20">
        <nav className="flex-1">
          {/* ホームはいつも出す。そのあとは見出しごとに折りたためる（今いるページの見出しは開いておく） */}
          {navItems.filter((i) => i.path === '/home').map(renderNavItem)}
          {NAV_SECTIONS.map((sec) => {
            const items = sec.paths.flatMap((path) => navItems.filter((i) => i.path === path));
            if (!items.length) return null;
            const here = items.some((i) => isPathActive(i.path));
            const open = navOpen.includes(sec.key) || here || (sec.key === 'ops' && opsHover);
            const isOps = sec.key === 'ops';
            return (
              <section key={sec.key} aria-label={sec.label} data-testid={`nav-sec-${sec.key}`} ref={isOps ? opsRef : undefined}
                className={isOps ? 'mt-5 border-t border-white/10 pt-3' : 'mt-3'}
                {...(isOps ? {
                  onMouseEnter: () => setOpsHover(true), onMouseLeave: () => setOpsHover(false),
                  onFocus: () => setOpsHover(true),
                  onBlur: (e: React.FocusEvent<HTMLElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpsHover(false); },
                } : {})}>
                <h2 className="m-0">
                  <button type="button" onClick={() => toggleNav(sec.key)} aria-expanded={open} aria-controls={`nav-sec-list-${sec.key}`}
                    className="app-side-head flex min-h-9 w-full items-center gap-1.5 rounded-md px-1 text-left text-[13px] font-bold tracking-wide text-[#d9b46a] hover:bg-white/5">
                    {open ? <ChevronDown className="h-4 w-4 shrink-0" /> : <ChevronRight className="h-4 w-4 shrink-0" />}
                    {isOps && <Settings className="h-4 w-4 shrink-0" />}
                    <span>{kids ? sec.kid : sec.label}</span>
                  </button>
                </h2>
                <div id={`nav-sec-list-${sec.key}`} hidden={!open} className="mt-1 space-y-2">{items.map(renderNavItem)}</div>
              </section>
            );
          })}
        </nav>
      </aside>

      {/* コンテンツ — サイドバー分だけ左に余白（スマホは細い列分、PCは幅広分） */}
      <main className="md:pl-60">
        <div className="app-content max-w-7xl mx-auto px-3 sm:px-6 py-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] md:pb-6">
          {guest && (
            <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#d9c38d] bg-[#fffaf0] px-4 py-3 text-sm text-stone-700" data-testid="guest-banner">
              <p className="min-w-0 flex-1"><b className="text-[#76591f]">ゲストで見ています。</b>入れた動画や結果はこの端末の中だけに保存され、ゲストを終えると消えます。</p>
              <div className="flex shrink-0 gap-2">
                <button type="button" onClick={() => { void endGuestMode().finally(() => { window.location.href = '/login'; }); }} className="min-h-10 rounded-lg bg-[#1b2d4f] px-3 text-xs font-bold text-white">ログイン・新規登録</button>
                <button type="button" onClick={handleLogout} className="min-h-10 rounded-lg border border-stone-300 bg-white px-3 text-xs font-semibold text-stone-700">ゲストを終わる</button>
              </div>
            </div>
          )}
          {/* ページは開いたときに読みこむ。その間もメニューは出したまま、中だけくるくるを出す */}
          <Suspense fallback={<div className="flex justify-center py-16" aria-label="読みこみ中"><div className="w-7 h-7 border-4 border-stone-200 border-t-stone-700 rounded-full animate-spin"></div></div>}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <BackgroundJobBar />

      {createPortal(<><nav aria-label="メインメニュー" className="mobile-tab-bar fixed inset-x-0 bottom-0 z-[100] grid grid-cols-5 border-t border-stone-200 bg-white/95 px-1 pb-[var(--mobile-safe-bottom)] shadow-[0_-4px_18px_rgba(0,0,0,0.08)] backdrop-blur-md md:hidden">
        {mobileMainItems.map((item) => {
          const Icon = item.icon;
          const active = isPathActive(item.path) || (item.path === '/upload' && location.pathname.startsWith('/analysis/'));
          const shortLabel = item.path === '/upload' ? '分析' : item.path === '/analyses' ? '記録' : item.path === '/reference-videos' ? '教材' : 'ホーム';
          return <Link key={item.path} to={item.path} onClick={moreOpen ? closeMoreForNavigation : undefined} className="flex min-h-[var(--mobile-tab-height)] items-center justify-center px-1 text-[12px] font-semibold" aria-current={active ? 'page' : undefined}><span className={`mobile-tab-pill flex min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 ${active ? 'is-active bg-[#efe3c9] text-[#684d1c]' : 'text-stone-500'}`}><Icon className="h-5 w-5" /><span>{shortLabel}</span></span></Link>;
        })}
        <button type="button" onClick={() => moreOpen ? closeMore() : openMore(false)} className="flex min-h-[var(--mobile-tab-height)] items-center justify-center px-1 text-[12px] font-semibold" aria-expanded={moreOpen} aria-controls="mobile-more-sheet"><span className={`mobile-tab-pill flex min-w-[54px] flex-col items-center justify-center gap-0.5 rounded-xl px-2 py-1.5 ${moreOpen || mobileMoreItems.some((item) => isPathActive(item.path)) ? 'is-active bg-[#efe3c9] text-[#684d1c]' : 'text-stone-500'}`}><MoreHorizontal className="h-5 w-5" /><span>その他</span></span></button>
      </nav>

      {moreOpen && (
        <div
          className="mobile-sheet-layer fixed inset-x-0 top-0 z-[90] md:hidden"
          style={{ bottom: 'calc(var(--mobile-tab-height) + var(--mobile-safe-bottom))' }}
          role="presentation">
          <button type="button" className="absolute inset-0 bg-black/40" onClick={closeMore} aria-label="その他メニューを閉じる" />
          <section
            id="mobile-more-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="その他のメニュー"
            style={{ maxHeight: `calc(100dvh - ${location.pathname === '/home' ? '120px' : '56px'} - env(safe-area-inset-top) - var(--mobile-tab-height) - var(--mobile-safe-bottom))` }}
            className="mobile-more-sheet absolute inset-x-0 bottom-0 overflow-y-auto overscroll-contain rounded-t-2xl bg-[#fbf8f2] px-4 pb-4 pt-3 shadow-2xl">
            <div className="mb-3 flex items-center justify-between"><h2 className="text-lg font-bold text-stone-900">{moreSettingsOnly ? '設定' : kids ? 'そのほかの メニュー' : 'その他'}</h2><button type="button" onClick={closeMore} className="grid h-11 w-11 place-items-center rounded-lg text-stone-600" aria-label="閉じる"><X className="h-5 w-5" /></button></div>
            {!moreSettingsOnly && <nav className="grid grid-cols-2 gap-2">
              {mobileMoreItems.map((item) => { const Icon = item.icon; const active = isPathActive(item.path); return <Link key={item.path} to={item.path} onClick={closeMoreForNavigation} aria-current={active ? 'page' : undefined} className={`mobile-more-item flex min-h-12 items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${active ? 'border-brand-400 bg-brand-50 text-brand-800' : 'border-stone-200 bg-white text-stone-700'}`}><Icon className="h-5 w-5 shrink-0" /><span className="leading-snug">{kids ? item.kid : item.label}</span></Link>; })}
            </nav>}
            <div className="mt-5 space-y-4 border-t border-stone-200 pt-4">
              <div><p className="mb-2 text-sm font-semibold text-stone-700">表示モード</p><div role="group" aria-label="表示モード" className="kids-toggle flex w-full rounded-lg border border-[#ddd2bf] bg-white p-1 text-sm font-bold"><button type="button" onClick={() => setKids(false)} aria-pressed={!kids} className={`min-h-11 flex-1 rounded-md ${!kids ? 'bg-stone-800 text-white' : 'text-stone-600'}`}>おとな</button><button type="button" onClick={() => setKids(true)} aria-pressed={kids} className={`min-h-11 flex-1 rounded-md ${kids ? 'kids-on' : 'text-stone-600'}`}>こども</button></div></div>
              <div className="flex min-h-11 items-center justify-between gap-3"><span className="text-sm font-semibold text-stone-700">デザイン</span><ThemePicker theme={theme} onChange={setTheme} /></div>
              <button type="button" onClick={() => { closeMoreForNavigation(); handleLogout(); }} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-stone-300 bg-white text-sm font-semibold text-stone-700"><LogOut className="h-4 w-4" />{guest ? 'ゲストを終わる' : 'ログアウト'}</button>
            </div>
          </section>
        </div>
      )}</>, document.body)}

      {/* 右下にいつもいるチャット（開く・閉じる） */}
      <ChatWidget />
    </div>
  );
}
