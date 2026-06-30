import React from 'react';
import { Link } from 'react-router-dom';
import { Upload, Video, ListChecks, ArrowRight, Brain, Target, BarChart3, Users, TrendingUp } from 'lucide-react';
import { Button } from '@/components/ui/button';
import logo from '@/assets/logo1.png';

const ACTIONS = [
{ path: '/upload', label: '動画アップロード', desc: '練習動画を分析', icon: Upload, color: 'from-[#c8a259] to-[#a87c38]' },
{ path: '/players', label: '選手管理', desc: 'プロフィール登録', icon: Users, color: 'from-[#9aa06a] to-[#6f7d4a]' },
{ path: '/analyses', label: '分析一覧', desc: '結果を確認', icon: ListChecks, color: 'from-[#c48f5f] to-[#a8693c]' },
{ path: '/progress', label: '成長推移', desc: 'スコア変化を比較', icon: TrendingUp, color: 'from-[#b3906e] to-[#856044]' }];


const FEATURES = [
{ icon: Brain, label: '心技体25指標' },
{ icon: Target, label: 'プロフィール連携' },
{ icon: BarChart3, label: '練習メニュー提案' },
{ icon: Users, label: '選手別管理' }];


export default function Home() {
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
            <span className="ml-1 text-base font-normal text-brand-600/70 align-middle">(仮)</span>
          </span>
        </h1>
        <span className="block h-px w-12 bg-brand-400/70 md:mb-4" />
        <p className="text-sm text-stone-500 max-w-md mx-auto">練習動画をアップロードするだけで、AIが心技体を多角的に分析。</p>
        <p className="text-sm text-stone-500 max-w-md mx-auto md:mb-6">
          選手のプロフィールを踏まえ、技術・体力・メンタル12項目を評価し、パーソナライズされた練習メニューを提案します。
        </p>

        {/* Action buttons — main focus */}
        <div className="grid grid-cols-4 gap-3 sm:gap-4 w-full max-w-2xl md:mb-6">
          {ACTIONS.map((action) => {
            const Icon = action.icon;
            return (
              <Link key={action.path} to={action.path}>
                <div className={`group relative overflow-hidden rounded-xl bg-gradient-to-br ${action.color} p-4 sm:p-5 text-white hover:shadow-lg transition-all hover:-translate-y-0.5 cursor-pointer h-full`}>
                  <Icon className="h-6 w-6 sm:h-7 sm:w-7 mb-2 opacity-90" />
                  <p className="font-semibold text-sm sm:text-base leading-tight">{action.label}</p>
                  <p className="text-xs opacity-75 mt-0.5 hidden sm:block">{action.desc}</p>
                </div>
              </Link>);

          })}
        </div>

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
    </div>);

}