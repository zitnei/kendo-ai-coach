import React from 'react';
import { Dumbbell, Target, Calendar, Lightbulb, ClipboardList } from 'lucide-react';

function getPriorityColor(priority) {
  if (priority === 'high') return 'border-red-200 bg-red-50';
  if (priority === 'medium') return 'border-amber-200 bg-amber-50';
  return 'border-emerald-200 bg-emerald-50';
}

function getPriorityLabel(priority) {
  if (priority === 'high') return '重要';
  if (priority === 'medium') return '推奨';
  return '補助';
}

function getFrequencyLabel(freq) {
  if (freq === 'daily') return '毎日';
  if (freq === '3x_week') return '週3回';
  if (freq === '2x_week') return '週2回';
  if (freq === 'weekly') return '週1回';
  return freq || '';
}

export default function PracticeMenuSection({ menu }) {
  if (!menu) return null;
  let data = menu;
  if (typeof menu === 'string') {
    try { data = JSON.parse(menu); } catch { return null; }
  }

  const drills = data.drills || [];
  const weeklySchedule = data.weekly_schedule || [];
  const focusAreas = data.focus_areas || [];
  const advice = data.advice || '';

  return (
    <div className="bg-white rounded-2xl border border-stone-100 overflow-hidden">
      <div className="bg-gradient-to-r from-brand-600 to-brand-700 px-5 py-4">
        <div className="flex items-center gap-2 text-white">
          <ClipboardList className="h-5 w-5" />
          <h3 className="font-bold text-lg">パーソナライズ練習メニュー</h3>
        </div>
      </div>
      <div className="p-5 space-y-5">
        {focusAreas.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-stone-900 mb-2 flex items-center gap-1.5">
              <Target className="h-4 w-4 text-brand-500" /> 重点改善エリア
            </h4>
            <div className="flex flex-wrap gap-2">
              {focusAreas.map((area, i) => (
                <span key={i} className="text-xs font-medium bg-brand-50 text-brand-700 px-3 py-1 rounded-full">{area}</span>
              ))}
            </div>
          </div>
        )}

        {drills.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-stone-900 mb-3 flex items-center gap-1.5">
              <Dumbbell className="h-4 w-4 text-brand-500" /> おすすめ練習ドリル
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {drills.map((drill, i) => (
                <div key={i} className={`rounded-xl border p-4 ${getPriorityColor(drill.priority)}`}>
                  <div className="flex items-start justify-between mb-1">
                    <h5 className="text-sm font-semibold text-stone-800">{drill.name}</h5>
                    <span className="text-xs font-medium text-stone-500 ml-2 shrink-0">{getPriorityLabel(drill.priority)}</span>
                  </div>
                  {drill.category && (
                    <span className="inline-block text-xs text-stone-400 mb-1">{drill.category}</span>
                  )}
                  <p className="text-xs text-stone-600 leading-relaxed mb-2">{drill.description}</p>
                  <div className="flex items-center gap-3 text-xs text-stone-400">
                    {drill.sets && <span>セット: {drill.sets}</span>}
                    {drill.frequency && <span>頻度: {getFrequencyLabel(drill.frequency)}</span>}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {weeklySchedule.length > 0 && (
          <div>
            <h4 className="text-sm font-semibold text-stone-900 mb-3 flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-brand-500" /> 週間スケジュール提案
            </h4>
            <div className="space-y-1.5">
              {weeklySchedule.map((day, i) => (
                <div key={i} className="flex items-start gap-3 bg-stone-50 rounded-lg px-3 py-2">
                  <span className="text-xs font-bold text-brand-600 min-w-[60px]">{day.day}</span>
                  <span className="text-xs text-stone-600">{day.activity}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {advice && (
          <div className="bg-gradient-to-br from-brand-50 to-brand-50 rounded-xl p-4">
            <h4 className="text-sm font-semibold text-brand-900 mb-2 flex items-center gap-1.5">
              <Lightbulb className="h-4 w-4 text-brand-500" /> コーチからのアドバイス
            </h4>
            <p className="text-sm text-stone-700 leading-relaxed whitespace-pre-wrap">{advice}</p>
          </div>
        )}
      </div>
    </div>
  );
}