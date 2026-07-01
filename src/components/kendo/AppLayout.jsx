import React from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Home, Upload, ListChecks, Video, LogOut, Users, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import logo from '@/assets/logo1.png';

const NAV_ITEMS = [
  { path: '/', label: 'ホーム', icon: Home },
  { path: '/upload', label: '動画アップロード', icon: Upload },
  { path: '/players', label: '選手管理', icon: Users },
  { path: '/analyses', label: '分析一覧', icon: ListChecks },
  { path: '/progress', label: '成長推移', icon: TrendingUp },
  { path: '/reference-videos', label: 'お手本動画', icon: Video },
];

export default function AppLayout() {
  const location = useLocation();

  const handleLogout = () => {
    base44.auth.logout('/login');
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#f7f2e8] via-[#f4efe4] to-[#efe6d4]">
      {/* Top bar */}
      <header className="sticky top-0 z-50 bg-[#f6f1e6]/85 backdrop-blur-lg border-b border-[#e3dac7]">
        <div className="flex items-center justify-between h-14 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <img src={logo} alt="剣道AIコーチ" className="h-9 w-auto" />
            <span className="font-display font-bold text-lg tracking-wide text-stone-800">
              剣道AIコーチ
              <span className="ml-1.5 text-xs font-normal text-brand-600/70 align-middle">ver1.07.09</span>
            </span>
          </Link>

          <Button variant="ghost" size="sm" onClick={handleLogout} className="text-stone-400 hover:text-stone-600">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* 左サイドバー — 常に開いた状態で固定 */}
      <aside className="fixed left-0 top-14 bottom-0 z-40 w-60 flex flex-col px-3 pt-4 pb-4 bg-[#2b2926]/95 backdrop-blur-md border-r border-black/30 shadow-xl shadow-black/20">
        <nav className="flex-1 space-y-2">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex items-center gap-3 h-11 rounded-lg px-3 text-sm font-semibold border shadow-sm transition-all active:translate-y-px
                  ${active
                    ? 'bg-brand-600 border-brand-500 text-white shadow-black/20'
                    : 'bg-white/10 border-white/10 text-stone-100 hover:bg-white/20 hover:border-brand-400/60 hover:text-white hover:shadow'}`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className="whitespace-nowrap">{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* コンテンツ — サイドバー分だけ左に余白 */}
      <main className="pl-60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
