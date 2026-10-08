// 「心技体の結果」ページ（pages/Karte.tsx）の部品。
// 手書きの設計図（2026-10-08）のとおり、左に 心・技・体、右に 総合評価 を並べる。
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Film } from 'lucide-react';
import { getAnalysisVideoUrl } from '@/lib/store';
import type { TechniqueRow } from '@/lib/karteData';
import type { FitnessBand } from '@/lib/fitnessTest';

const TECH_LABELS: Record<string, string> = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };

export function fmtDate(t: number | string | null | undefined): string {
  if (t == null) return '';
  const d = typeof t === 'number' ? new Date(t) : new Date(t);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}`;
}

/** 丸で囲んだ「心」「技」「体」の見出し */
export function SectionHead({ kanji, title, right }: { kanji: string; title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 mb-3">
      <span className="h-11 w-11 shrink-0 rounded-full border-2 border-stone-800 flex items-center justify-center text-2xl font-bold font-heading text-stone-900">
        {kanji}
      </span>
      <h2 className="font-bold text-stone-900">{title}</h2>
      {right && <div className="ml-auto text-xs text-stone-500">{right}</div>}
    </div>
  );
}

/** 「AIコーチ」の枠 */
export function CoachBox({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div className="mt-3 rounded-xl border-2 border-brand-100 bg-brand-50/50 p-4">
      <p className="flex items-center gap-1.5 text-sm font-bold text-brand-700 mb-2">
        <Bot className="h-4 w-4" /> AIコーチ
      </p>
      {children}
      {note && <p className="mt-2 text-[11px] text-stone-400">{note}</p>}
    </div>
  );
}

/** AIコーチの枠の中の小見出しつきの段（分析・課題・けいこ内容・トレーニング計画） */
export function CoachPart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-3 first:mt-0">
      <p className="text-xs font-bold text-stone-600 border-b border-stone-200 pb-0.5 mb-1.5">{title}</p>
      <div className="text-sm text-stone-800 leading-relaxed">{children}</div>
    </div>
  );
}

/** 動画の小さな見本（この端末に動画が残っていれば最初の場面、無ければ技と点だけ） */
export function VideoTile({ row }: { row: TechniqueRow }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getAnalysisVideoUrl(row.analysis).then((u) => { if (alive) setUrl(u); }).catch(() => {});
    return () => { alive = false; };
  }, [row.analysis]);
  const tech = TECH_LABELS[String(row.analysis.technique_type)] || '';
  return (
    <Link to={`/analysis/${row.analysis.id}`} className="block rounded-lg border border-stone-200 overflow-hidden hover:border-brand-400 bg-white">
      <div className="aspect-video bg-stone-100 flex items-center justify-center">
        {url
          ? <video src={`${url}#t=0.5`} muted playsInline preload="metadata" className="h-full w-full object-cover" />
          : <Film className="h-6 w-6 text-stone-300" />}
      </div>
      <div className="px-2 py-1.5 text-[11px] text-stone-600 flex justify-between gap-1">
        <span className="truncate">{fmtDate(row.date)}{tech ? `・${tech}` : ''}</span>
        {row.giScore != null && <b className="text-stone-900 shrink-0">技 {row.giScore}</b>}
      </div>
    </Link>
  );
}

const BANDS: { key: FitnessBand; label: string; ages: string }[] = [
  { key: 'child', label: '小学生', ages: '6〜11歳' },
  { key: 'youth', label: '中高生', ages: '12〜19歳' },
  { key: 'adult', label: '一般', ages: '20〜64歳' },
];

/** 新体力テストの3つの区分。その人の年齢の区分だけ色をつける */
export function BandTabs({ band }: { band: FitnessBand | null }) {
  return (
    <div className="grid grid-cols-3 gap-2 mb-3">
      {BANDS.map((b) => (
        <div key={b.key}
          className={`rounded-lg border-2 px-2 py-1.5 text-center ${b.key === band
            ? 'border-[#6f7d4a] bg-[#eef0e3] text-stone-900'
            : 'border-stone-200 text-stone-400'}`}>
          <p className="text-sm font-bold">{b.label}</p>
          <p className="text-[10px]">{b.ages}</p>
        </div>
      ))}
    </div>
  );
}
