import React, { useState } from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Home, Upload, ListChecks, Video, LogOut, Users, TrendingUp, ChevronRight, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import logo from '@/assets/logo1.png';

const NAV_ITEMS = [
  { path: '/', label: 'ホーム', icon: Home },
  { path: '/upload', label: '動画アップロード', icon: Upload },
  { path: '/analyses', label: '分析一覧', icon: ListChecks },
  { path: '/progress', label: '成長推移', icon: TrendingUp },
  { path: '/players', label: '選手管理', icon: Users },
  { path: '/reference-videos', label: 'お手本動画', icon: Video },
];

export default function AppLayout() {
  const location = useLocation();
  const [pinned, setPinned] = useState(false);

  const handleLogout = () => {
    base44.auth.logout('/login');
  };

  // ラベルの表示制御（固定時は常に表示、それ以外はホバー/フォーカスで「ひょっこり」表示）
  const labelCls = `whitespace-nowrap transition-opacity duration-200 ${
    pinned ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
  }`;

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#f7f2e8] via-[#f4efe4] to-[#efe6d4]">
      {/* Top bar */}
      <header className="sticky top-0 z-50 bg-[#f6f1e6]/85 backdrop-blur-lg border-b border-[#e3dac7]">
        <div className="flex items-center justify-between h-14 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <img src={logo} alt="剣道AIコーチ" className="h-9 w-auto" />
            <span className="font-display font-bold text-lg tracking-wide text-stone-800">
              剣道AIコーチ
              <span className="ml-0.5 text-xs font-normal text-brand-600/70 align-middle">(仮)</span>
            </span>
          </Link>

          <Button variant="ghost" size="sm" onClick={handleLogout} className="text-stone-400 hover:text-stone-600">
            <LogOut className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* 左サイドバー — 固定。普段はアイコンだけの細い状態で、ホバー/タップで横に広がる */}
      <aside
        className={`group fixed left-0 top-14 bottom-0 z-40 flex flex-col px-2 pt-3 pb-4 bg-[#f3eee3]/95 backdrop-blur-md border-r border-[#e3dac7] overflow-hidden transition-[width] duration-300 ease-out
          ${pinned
            ? 'w-60 shadow-xl shadow-black/5'
            : 'w-16 hover:w-60 focus-within:w-60 hover:shadow-xl hover:shadow-black/5'}`}
      >
        {/* 開閉トグル（タッチ操作用） */}
        <button
          type="button"
          onClick={() => setPinned(v => !v)}
          aria-label={pinned ? 'メニューを閉じる' : 'メニューを開く'}
          aria-pressed={pinned}
          className="flex items-center gap-3 h-10 px-3 mb-2 rounded-lg border border-[#ddd2bf] bg-white/60 text-stone-500 shadow-sm transition-all hover:bg-white hover:text-stone-800 hover:border-brand-300 active:translate-y-px"
        >
          {pinned
            ? <ChevronLeft className="h-5 w-5 shrink-0" />
            : <ChevronRight className="h-5 w-5 shrink-0" />}
          <span className={`text-xs font-medium tracking-wide ${labelCls}`}>メニュー</span>
        </button>

        <nav className="flex-1 space-y-2">
          {NAV_ITEMS.map(item => {
            const Icon = item.icon;
            const active = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                title={item.label}
                className={`flex items-center gap-3 h-11 rounded-lg px-3 text-sm font-semibold border shadow-sm transition-all active:translate-y-px
                  ${active
                    ? 'bg-brand-600 border-brand-700 text-white shadow-brand-700/20'
                    : 'bg-white/80 border-[#ddd2bf] text-stone-700 hover:bg-white hover:border-brand-400 hover:text-brand-700 hover:shadow'}`}
              >
                <Icon className="h-5 w-5 shrink-0" />
                <span className={labelCls}>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* コンテンツ — 細いレール分だけ左に余白 */}
      <main className="pl-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
