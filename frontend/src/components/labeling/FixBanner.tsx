// 「正解データまとめ」から直しに来たときに、何をすればよいかを上に出す
import React from 'react';
import { Link } from 'react-router-dom';
import { Wrench } from 'lucide-react';
import type { FixRequest } from '@/lib/gtDataset';

export default function FixBanner({ fix, setup }: { fix: FixRequest | null; setup?: boolean }) {
  if (!fix) return null;
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border-2 border-amber-500 bg-amber-50 p-3 text-sm text-amber-950">
    <Wrench className="h-4 w-4 shrink-0" />
    <b>まとめから直し: {fix.title}</b>
    <span className="min-w-0 flex-1">{fix.text}{setup ? '　→ この動画を選んでください。' : '　→ ここだけ直せば大丈夫です。直した分は自動で「まとめ」に戻ります。'}</span>
    <Link to="/ground-truth/all" className="rounded border border-amber-600 bg-white px-2 py-1 font-bold hover:bg-amber-100">まとめに戻る</Link>
  </div>;
}
