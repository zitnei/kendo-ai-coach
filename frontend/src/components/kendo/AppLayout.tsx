import React, { Suspense } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { ROLE_LABEL } from '@/lib/api';
import { Home, Upload, ListChecks, Video, LogOut, Users, Scroll, MessageCircle, Lightbulb, PersonStanding, ClipboardList, ShieldCheck, House, BookOpen } from 'lucide-react';
import ThemePicker from '@/components/kendo/ThemePicker';
import { useTheme } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import logo from '@/assets/logo1.png';
import Kenta from '@/components/kendo/Kenta';
import ChatWidget from '@/components/kendo/ChatWidget';
import { useKids } from '@/lib/kids';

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
  // 親と子どもだけ: 家族コードと家族の人
  { path: '/family', label: '家族', kid: 'わたしの かぞく', icon: House, roles: ['parent', 'child'] },
  // 管理者だけ: 利用者・家族・スタッフの担当
  { path: '/admin', label: '管理者', kid: 'かんりしゃ', icon: ShieldCheck, roles: ['admin'] },
  { path: '/label', label: '正解データづくり', kid: 'せいかいデータづくり', icon: ClipboardList, roles: ['admin', 'staff'] },
  { path: '/ground-truth', label: '正解データ', kid: 'せいかいデータ', icon: ClipboardList, roles: ['admin', 'staff'] },
] as { path: string; label: string; kid: string; kidLines?: string[]; icon: any; lines?: string[]; roles?: string[] }[];

export default function AppLayout() {
  const location = useLocation();
  // デザイン（元の色・金・黒・加賀五彩）。全ページ共通。この端末に覚えておく
  const [theme, setTheme] = useTheme();
  // こどもモード（小学生向けのかわいい見た目）。色のテーマとは別のスイッチで、こどもモードでも色を選べる
  const [kids, setKids] = useKids();

  const { user, logout } = useAuth();
  const handleLogout = () => logout(true);
  // 立場で出し分ける項目は、その立場の人にだけ出す（中身の守りはサーバー側で行う）
  const navItems = NAV_ITEMS.filter((i) => !i.roles || (user && i.roles.includes(user.role)));

  return (
    <div className="app-bg min-h-screen bg-gradient-to-b from-[#f7f2e8] via-[#f4efe4] to-[#efe6d4]">
      {/* Top bar */}
      <header className="app-header sticky top-0 z-50 bg-[#f6f1e7]/85 backdrop-blur-lg border-b border-[#e3dac7]">
        <div className="flex items-center justify-between h-14 px-3 sm:px-6">
          <Link to="/home" className="flex items-center gap-2 min-w-0">
            {kids && <Kenta className="kids-mascot h-10 w-10 sm:h-11 sm:w-11 shrink-0" />}
            <img src={logo} alt="剣道AIコーチ" className="h-8 sm:h-9 w-auto shrink-0" />
            <span className="font-display font-bold text-base sm:text-lg tracking-wide text-stone-800 truncate">
              剣道AIコーチ
              <span className="ml-1 sm:ml-1.5 text-[10px] sm:text-xs font-normal text-brand-600/70 align-middle">ver10.26</span>
            </span>
          </Link>

          <div className="flex items-center gap-1 shrink-0">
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
            <Button variant="ghost" size="sm" onClick={handleLogout} className="text-stone-400 hover:text-stone-600 shrink-0">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* 左サイドバー — 常に表示。スマホはアイコンのみの細い列、PCはラベル付きの幅広 */}
      <aside className="app-side fixed left-0 top-14 bottom-0 z-40 w-14 md:w-60 flex flex-col px-1.5 md:px-3 pt-3 md:pt-4 pb-4 bg-[#2b2926]/95 backdrop-blur-md border-r border-black/30 shadow-lg shadow-black/20">
        <nav className="flex-1 space-y-2">
          {navItems.map(item => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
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
          })}
        </nav>
      </aside>

      {/* コンテンツ — サイドバー分だけ左に余白（スマホは細い列分、PCは幅広分） */}
      <main className="pl-14 md:pl-60">
        <div className="app-content max-w-7xl mx-auto px-3 sm:px-6 py-6">
          {/* ページは開いたときに読みこむ。その間もメニューは出したまま、中だけくるくるを出す */}
          <Suspense fallback={<div className="flex justify-center py-16" aria-label="読みこみ中"><div className="w-7 h-7 border-4 border-stone-200 border-t-stone-700 rounded-full animate-spin"></div></div>}>
            <Outlet />
          </Suspense>
        </div>
      </main>

      {/* 右下にいつもいるチャット（開く・閉じる） */}
      <ChatWidget />
    </div>
  );
}
