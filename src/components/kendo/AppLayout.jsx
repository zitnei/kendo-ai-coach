import React from 'react';
import { Outlet, Link, useLocation } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { Home, Upload, ListChecks, Video, LogOut, Users, TrendingUp } from 'lucide-react';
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

  const handleLogout = () => {
    base44.auth.logout('/login');
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#f7f2e8] via-[#f4efe4] to-[#efe6d4]">
      {/* Header */}
      <header className="sticky top-0 z-50 bg-[#f6f1e6]/85 backdrop-blur-lg border-b border-[#e3dac7]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between h-14">
            <Link to="/" className="flex items-center gap-2.5">
              <img src={logo} alt="剣道AIコーチ" className="h-9 w-auto" />
              <span className="font-display font-bold text-lg tracking-wide text-stone-800">
                剣道AIコーチ
                <span className="ml-0.5 text-xs font-normal text-brand-600/70 align-middle">(仮)</span>
              </span>
            </Link>

            <nav className="hidden md:flex items-center gap-1">
              {NAV_ITEMS.map(item => {
                const Icon = item.icon;
                const active = location.pathname === item.path;
                return (
                  <Link
                    key={item.path}
                    to={item.path}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium transition-all
                      ${active 
                        ? 'bg-brand-50 text-brand-700' 
                        : 'text-stone-500 hover:text-stone-900 hover:bg-stone-50'
                      }`}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <Button variant="ghost" size="sm" onClick={handleLogout} className="text-stone-400 hover:text-stone-600">
              <LogOut className="h-4 w-4" />
            </Button>
          </div>

          {/* Mobile nav */}
          <div className="md:hidden flex gap-1 pb-2 overflow-x-auto">
            {NAV_ITEMS.map(item => {
              const Icon = item.icon;
              const active = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-all
                    ${active 
                      ? 'bg-brand-50 text-brand-700' 
                      : 'text-stone-400 hover:text-stone-600'
                    }`}
                >
                  <Icon className="h-3 w-3" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        <Outlet />
      </main>
    </div>
  );
}