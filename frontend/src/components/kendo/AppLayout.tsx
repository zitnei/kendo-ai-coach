import React from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Home, Upload, ListChecks, Video, LogOut, Users, Scroll, MessageCircle, Lightbulb, PersonStanding, Palette } from 'lucide-react';
import { useTheme } from '@/lib/theme';
import { Button } from '@/components/ui/button';
import logo from '@/assets/logo1.png';

const NAV_ITEMS = [
  { path: '/home', label: 'ホーム', icon: Home },
  { path: '/upload', label: '動画アップロード', icon: Upload },
  { path: '/players', label: '選手管理', icon: Users },
  { path: '/analyses', label: '分析一覧', icon: ListChecks },
  { path: '/reference-videos', label: 'お手本動画/スライド資料', icon: Video },
  { path: '/chat', label: 'AIチャット', icon: MessageCircle },
  { path: '/kengo', label: '剣豪・古文書', icon: Scroll },
  // 名前が長いので、区切りのよい所で2行にする
  { path: '/by-age', label: 'イラストでわかる年代別剣道', lines: ['イラストでわかる', '年代別剣道'], icon: PersonStanding },
  { path: '/trivia', label: '豆知識', icon: Lightbulb },
];

export default function AppLayout() {
  const location = useLocation();
  // 背景を金色にする／元に戻す（全ページ共通。この端末に覚えておく）
  const [theme, toggleTheme] = useTheme();

  const handleLogout = () => {
    base44.auth.logout('/login');
  };

  return (
    <div className="app-bg min-h-screen bg-gradient-to-b from-[#f7f2e8] via-[#f4efe4] to-[#efe6d4]">
      {/* Top bar */}
      <header className="app-header sticky top-0 z-50 bg-[#f6f1e7]/85 backdrop-blur-lg border-b border-[#e3dac7]">
        <div className="flex items-center justify-between h-14 px-3 sm:px-6">
          <Link to="/home" className="flex items-center gap-2 min-w-0">
            <img src={logo} alt="剣道AIコーチ" className="h-8 sm:h-9 w-auto shrink-0" />
            <span className="font-display font-bold text-base sm:text-lg tracking-wide text-stone-800 truncate">
              剣道AIコーチ
              <span className="ml-1 sm:ml-1.5 text-[10px] sm:text-xs font-normal text-brand-600/70 align-middle">ver1.0901</span>
            </span>
          </Link>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={toggleTheme}
              title={theme === 'gold' ? '元の色に戻す' : '背景を金色にする'}
              aria-pressed={theme === 'gold'}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 sm:px-3 py-1 text-xs font-semibold transition-colors ${
                theme === 'gold'
                  ? 'bg-white/80 border-[#a07a2a] text-[#7a5512] hover:bg-white'
                  : 'bg-gradient-to-r from-[#e9c87a] to-[#c9a24a] border-[#b8902f] text-white shadow-sm hover:brightness-105'}`}
            >
              <Palette className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{theme === 'gold' ? '元の色に戻す' : '金色にする'}</span>
              <span className="sm:hidden">{theme === 'gold' ? '戻す' : '金色'}</span>
            </button>
            <Button variant="ghost" size="sm" onClick={handleLogout} className="text-stone-400 hover:text-stone-600 shrink-0">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </header>

      {/* 左サイドバー — 常に表示。スマホはアイコンのみの細い列、PCはラベル付きの幅広 */}
      <aside className="fixed left-0 top-14 bottom-0 z-40 w-14 md:w-60 flex flex-col px-1.5 md:px-3 pt-3 md:pt-4 pb-4 bg-[#2b2926]/95 backdrop-blur-md border-r border-black/30 shadow-lg shadow-black/20">
        <nav className="flex-1 space-y-2">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                title={item.label}
                className={`flex items-center justify-center md:justify-start gap-3 min-h-11 md:py-1.5 rounded-lg px-0 md:px-3 text-sm font-semibold border shadow-sm transition-all active:translate-y-px
                  ${active
                    ? 'bg-brand-600 border-brand-500 text-white shadow-black/20'
                    : 'bg-white/10 border-white/10 text-stone-100 hover:bg-white/20 hover:border-brand-400/60 hover:text-white hover:shadow'}`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                {item.lines ? (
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
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
