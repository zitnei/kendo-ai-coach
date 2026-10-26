// 「心技体の結果」の別ページ。本文は分析一覧と同じ KarteView を使う。
import React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import KarteView from '@/components/kendo/KarteView';

export default function Karte() {
  const [params] = useSearchParams();
  const name = (params.get('name') || '').trim();
  const playerId = (params.get('player_id') || '').trim();

  return (
    <div className="app-bg min-h-screen bg-[#faf8f4] print:bg-white">
      <div className="app-content max-w-6xl mx-auto px-4 py-4 sm:py-6">
        <div className="flex items-center gap-2 mb-4 print:hidden">
          <Link to="/players" className="text-sm text-stone-500 hover:text-stone-800 flex items-center gap-1">
            <ArrowLeft className="h-4 w-4" /> 選手管理
          </Link>
          <Button size="sm" variant="outline" className="ml-auto gap-1.5" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> 印刷
          </Button>
        </div>
        <KarteView playerId={playerId || undefined} name={name} />
      </div>
    </div>
  );
}
