import React from 'react';
import { Scroll } from 'lucide-react';
import { KENGO } from '@/lib/kengoData';
import { KengoGrid } from '@/components/kendo/KengoCard';

export default function Kengo() {
  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] flex items-center justify-center">
          <Scroll className="h-5 w-5 text-[#e9c87a]" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">剣豪・古文書</h1>
          <p className="text-stone-500 text-sm">
            実在する剣豪のエピソードと心得、残された古文書・兵法書を紹介します。原典・関連サイトへのリンクから深く学べます。
          </p>
        </div>
      </div>

      <KengoGrid items={KENGO} />
    </div>
  );
}
