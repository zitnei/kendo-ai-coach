import React from 'react';
import { Lightbulb } from 'lucide-react';
import { TRIVIA } from '@/lib/kendoTrivia';

export default function Trivia() {
  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 shrink-0 w-10 h-10 rounded-xl bg-gradient-to-br from-[#1a2c47] to-[#0f1b30] flex items-center justify-center">
          <Lightbulb className="h-5 w-5 text-[#e9c87a]" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-stone-900 mb-1">豆知識</h1>
          <p className="text-stone-500 text-sm">
            剣道の道具・ルール・作法にまつわる、知っておくと稽古が面白くなる豆知識を集めました。
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {TRIVIA.map((t) => (
          <div key={t.id} className="bg-white rounded-2xl border border-stone-100 p-5 shadow-sm">
            <p className="font-display text-base font-bold text-stone-800 mb-1.5">{t.title}</p>
            <p className="text-sm text-stone-600 leading-relaxed">{t.body}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
