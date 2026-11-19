// 古文書の教えが「何の古文書の、どの巻の、誰の言葉か」をはっきり出す見出し。
// tone='dark' は暗い色の欄の中（文字は明るい色）、tone='light' は明るい色の欄の中で使う。
import React from 'react';
import { BookOpen, ExternalLink } from 'lucide-react';
import { teachingSource } from '@/lib/kengoData';

export default function TeachingSource({ teaching, reason, compact = false, tone = 'dark' }: {
  teaching: { text?: string; source?: string } | null | undefined;
  /** この教えを選んだ理由（例: 構えがお手本といちばん違ったため） */
  reason?: string | null;
  compact?: boolean;
  tone?: 'dark' | 'light';
}) {
  const s = teachingSource(teaching);
  if (!s) return null;
  const c = tone === 'light'
    ? { box: 'border-[#e3d3ad] bg-white/70', head: 'text-[#5c4515]', tag: 'text-[#8a6a2a]', sub: 'text-stone-600', note: 'text-stone-500', link: 'text-[#76591f] hover:text-[#4a3812]' }
    : { box: 'border-[#e9c87a]/40 bg-white/5', head: 'text-[#f3dfa8]', tag: 'text-[#e9c87a]', sub: 'text-[#c2cad8]', note: 'text-stone-400', link: 'text-[#9db4d8] hover:text-white' };
  return (
    <div className={`space-y-0.5 rounded-md border ${c.box} p-2`}>
      <p className={`flex flex-wrap items-baseline gap-x-1.5 font-heading ${c.head} ${compact ? 'text-sm' : 'text-base'}`}>
        <BookOpen className="h-3.5 w-3.5 shrink-0 self-center" />
        <span className={`text-[10px] tracking-wider ${c.tag}`}>{s.kind === '書物' ? '古文書' : '流派の教え'}</span>
        <b>『{s.book}』</b>
        {s.part && <span>{s.part}</span>}
        {s.reading && <span className={`text-[10px] ${c.note}`}>（{s.reading}）</span>}
      </p>
      {s.author && <p className={`text-[11px] ${c.sub}`}>{s.kind === '書物' ? '書いた人' : '始めた人'}: {s.author}{s.years ? `（${s.years}）` : ''}</p>}
      {!compact && s.about && <p className={`text-[11px] leading-relaxed ${c.note}`}>{s.about}</p>}
      {reason && <p className={`text-[11px] ${c.sub}`}>選んだ理由: {reason}</p>}
      {s.link && (
        <a href={s.link.url} target="_blank" rel="noopener noreferrer" className={`inline-flex items-center gap-0.5 text-[11px] ${c.link} hover:underline`}>
          {s.link.label}<ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  );
}
