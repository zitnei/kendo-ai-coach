// 選手管理の1人分のカード（ふつうの選手とサンプルで共通）。
import React from 'react';
import { Trash2, Pencil, Ruler, Weight, Calendar, Upload, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Player } from '@/lib/types';
import type { IntakePlayer } from '@/lib/intakePlayers';

interface Props {
  p: Player;
  ip: IntakePlayer | null;
  onEdit: (p: Player) => void;
  onDelete: (p: Player) => void;
  onUpload: (p: Player) => void;
  /** 「選んで削除」のとき: チェックを出し、カードを押すと選ぶ／外す */
  selectable?: boolean;
  selected?: boolean;
  onToggle?: (p: Player) => void;
}

export default function PlayerCard({ p, ip, onEdit, onDelete, onUpload, selectable, selected, onToggle }: Props) {
  return (
    <div
      className={`bg-white rounded-xl border p-4 transition-colors ${selectable ? 'cursor-pointer select-none [&_button]:pointer-events-none [&_a]:pointer-events-none' : ''} ${selected ? 'border-red-400 ring-2 ring-red-200 bg-red-50/40' : 'border-stone-100'}`}
      onClick={selectable ? () => onToggle?.(p) : undefined}
      role={selectable ? 'checkbox' : undefined}
      aria-checked={selectable ? !!selected : undefined}
      tabIndex={selectable ? 0 : undefined}
      onKeyDown={selectable ? (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); onToggle?.(p); } } : undefined}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-start gap-2">
          {selectable && (
            <span className={`mt-0.5 h-5 w-5 shrink-0 rounded border-2 flex items-center justify-center text-white text-xs font-bold ${selected ? 'bg-red-500 border-red-500' : 'border-stone-300 bg-white'}`}>
              {selected ? '✓' : ''}
            </span>
          )}
          <div>
            <h3 className="font-semibold text-stone-900">{p.name}</h3>
            <p className="text-xs text-stone-400">{p.kendo_grade || '段位未登録'}</p>
          </div>
        </div>
        <div className={`flex gap-1 ${selectable ? 'invisible' : ''}`}>
          <button onClick={() => onEdit(p)} className="text-stone-300 hover:text-brand-500 p-1"><Pencil className="h-4 w-4" /></button>
          <button onClick={() => onDelete(p)} className="text-stone-300 hover:text-red-500 p-1"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        {p.height_cm && (
          <div className="bg-stone-50 rounded-lg py-2">
            <Ruler className="h-3 w-3 text-stone-400 mx-auto mb-0.5" />
            <p className="text-xs text-stone-400">身長</p>
            <p className="text-sm font-semibold text-stone-700">{p.height_cm}cm</p>
          </div>
        )}
        {p.weight_kg && (
          <div className="bg-stone-50 rounded-lg py-2">
            <Weight className="h-3 w-3 text-stone-400 mx-auto mb-0.5" />
            <p className="text-xs text-stone-400">体重</p>
            <p className="text-sm font-semibold text-stone-700">{p.weight_kg}kg</p>
          </div>
        )}
        {p.age && (
          <div className="bg-stone-50 rounded-lg py-2">
            <Calendar className="h-3 w-3 text-stone-400 mx-auto mb-0.5" />
            <p className="text-xs text-stone-400">年齢</p>
            <p className="text-sm font-semibold text-stone-700">{p.age}歳</p>
          </div>
        )}
      </div>
      {p.bmi && (
        <p className="text-xs text-stone-400 mt-2 text-center">BMI: {p.bmi}</p>
      )}
      <IntakeBadges ip={ip} />
      <div className="grid grid-cols-2 gap-2 mt-3">
        <Button size="sm" className="gap-1.5" onClick={() => onUpload(p)}>
          <Upload className="h-4 w-4" /> アップロード（骨格分析）
        </Button>
        <Button size="sm" variant="outline" className="gap-1.5"
          onClick={() => window.open(`/karte?name=${encodeURIComponent(String(p.name || ''))}`, '_blank')}>
          <FileText className="h-4 w-4" /> 心技体の結果
        </Button>
      </div>
      {(p.strengths || p.weaknesses) && (
        <div className="mt-2 pt-2 border-t border-stone-50 space-y-1">
          {p.strengths && <p className="text-xs text-emerald-600">強み: {p.strengths}</p>}
          {p.weaknesses && <p className="text-xs text-amber-600">課題: {p.weaknesses}</p>}
        </div>
      )}
    </div>
  );
}

/** 心・体の結果が届いているかを、選手のカードに出す */
function IntakeBadges({ ip }: { ip: IntakePlayer | null }) {
  const md = ip?.mental?.data;
  const m = md && Array.isArray(md.areas) && typeof md.pct === 'number' ? md : null;
  const f = ip?.fitness?.data;
  const day = (at?: number) => (at ? new Date(at * 1000).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' }) : '');
  return (
    <div className="flex gap-2 mt-3 text-xs">
      <span className={`flex-1 rounded-lg px-2 py-1.5 text-center ${m ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-50 text-stone-400'}`}>
        心 {m ? `${m.pct}%（${day(ip?.mental?.at)}）` : '未回答'}
      </span>
      <span className={`flex-1 rounded-lg px-2 py-1.5 text-center ${f ? 'bg-emerald-50 text-emerald-700' : 'bg-stone-50 text-stone-400'}`}>
        体 {f ? `${f.total}点${f.grade ? `・${f.grade}` : ''}（${day(ip?.fitness?.at)}）` : '未回答'}
      </span>
    </div>
  );
}
