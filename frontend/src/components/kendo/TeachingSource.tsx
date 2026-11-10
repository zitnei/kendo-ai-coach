// 古文書の教えが「何の古文書の、どの巻の、誰の言葉か」をはっきり出す見出し。
// 暗い色の古文書の欄の中で使う（文字色は明るい色）。
import React from 'react';
import { BookOpen, ExternalLink } from 'lucide-react';
import { teachingSource } from '@/lib/kengoData';

export default function TeachingSource({ teaching, reason, compact = false }: {
  teaching: { text?: string; source?: string } | null | undefined;
  /** この教えを選んだ理由（例: 構えがお手本といちばん違ったため） */
  reason?: string | null;
  compact?: boolean;
}) {
  const s = teachingSource(teaching);
  if (!s) return null;
  return (
    <div className="space-y-0.5 rounded-md border border-[#e9c87a]/40 bg-white/5 p-2">
      <p className={`flex flex-wrap items-baseline gap-x-1.5 font-heading text-[#f3dfa8] ${compact ? 'text-sm' : 'text-base'}`}>
        <BookOpen className="h-3.5 w-3.5 shrink-0 self-center" />
        <span className="text-[10px] tracking-wider text-[#e9c87a]">{s.kind === '書物' ? '古文書' : '流派の教え'}</span>
        <b>『{s.book}』</b>
        {s.part && <span>{s.part}</span>}
        {s.reading && <span className="text-[10px] text-stone-400">（{s.reading}）</span>}
      </p>
      {s.author && <p className="text-[11px] text-[#c2cad8]">{s.kind === '書物' ? '書いた人' : '始めた人'}: {s.author}{s.years ? `（${s.years}）` : ''}</p>}
      {!compact && s.about && <p className="text-[11px] leading-relaxed text-stone-400">{s.about}</p>}
      {reason && <p className="text-[11px] text-[#c2cad8]">選んだ理由: {reason}</p>}
      {s.link && (
        <a href={s.link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 text-[11px] text-[#9db4d8] hover:text-white hover:underline">
          {s.link.label}<ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}
