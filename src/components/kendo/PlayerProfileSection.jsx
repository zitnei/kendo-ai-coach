import React from 'react';
import { Ruler, Weight, Calendar, Award, Swords, Heart, AlertTriangle, Dumbbell } from 'lucide-react';

function ProfileRow({ icon: Icon, label, value, unit }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-2 text-sm">
      <Icon className="h-4 w-4 text-stone-400 shrink-0" />
      <span className="text-stone-500">{label}</span>
      <span className="font-medium text-stone-700">{value}{unit}</span>
    </div>
  );
}

export default function PlayerProfileSection({ player }) {
  if (!player) return null;

  return (
    <div className="bg-white rounded-2xl border border-stone-100 overflow-hidden">
      <div className="bg-gradient-to-r from-stone-700 to-stone-800 px-5 py-4">
        <div className="flex items-center justify-between text-white">
          <div>
            <h3 className="font-bold text-lg">{player.name}</h3>
            <p className="text-xs opacity-70">選手プロフィール</p>
          </div>
          {player.kendo_grade && (
            <span className="flex items-center gap-1 bg-white/10 px-3 py-1 rounded-full text-xs font-medium">
              <Award className="h-3.5 w-3.5" /> {player.kendo_grade}
            </span>
          )}
        </div>
      </div>
      <div className="p-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
          {player.height_cm && (
            <div className="bg-stone-50 rounded-lg p-3 text-center">
              <Ruler className="h-4 w-4 text-stone-400 mx-auto mb-1" />
              <p className="text-xs text-stone-400">身長</p>
              <p className="text-lg font-bold text-stone-700">{player.height_cm}<span className="text-xs text-stone-400">cm</span></p>
            </div>
          )}
          {player.weight_kg && (
            <div className="bg-stone-50 rounded-lg p-3 text-center">
              <Weight className="h-4 w-4 text-stone-400 mx-auto mb-1" />
              <p className="text-xs text-stone-400">体重</p>
              <p className="text-lg font-bold text-stone-700">{player.weight_kg}<span className="text-xs text-stone-400">kg</span></p>
            </div>
          )}
          {player.age && (
            <div className="bg-stone-50 rounded-lg p-3 text-center">
              <Calendar className="h-4 w-4 text-stone-400 mx-auto mb-1" />
              <p className="text-xs text-stone-400">年齢</p>
              <p className="text-lg font-bold text-stone-700">{player.age}<span className="text-xs text-stone-400">歳</span></p>
            </div>
          )}
          {player.bmi && (
            <div className="bg-stone-50 rounded-lg p-3 text-center">
              <Heart className="h-4 w-4 text-stone-400 mx-auto mb-1" />
              <p className="text-xs text-stone-400">BMI</p>
              <p className="text-lg font-bold text-stone-700">{player.bmi}</p>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {player.experience_years != null && <ProfileRow icon={Swords} label="経験年数" value={player.experience_years} unit="年" />}
          {player.dominant_hand && <ProfileRow icon={Swords} label="利き手" value={player.dominant_hand === 'right' ? '右' : '左'} />}
          {player.gender && <ProfileRow icon={Heart} label="性別" value={player.gender === 'male' ? '男性' : '女性'} />}
        </div>

        {player.strengths && (
          <div className="mt-3 bg-emerald-50 rounded-lg p-3">
            <p className="text-xs font-semibold text-emerald-700 mb-0.5">得意な技・強み</p>
            <p className="text-sm text-stone-600">{player.strengths}</p>
          </div>
        )}
        {player.weaknesses && (
          <div className="mt-2 bg-amber-50 rounded-lg p-3">
            <p className="text-xs font-semibold text-amber-700 mb-0.5">課題・弱み</p>
            <p className="text-sm text-stone-600">{player.weaknesses}</p>
          </div>
        )}
        {player.injury_history && (
          <div className="mt-2 bg-red-50 rounded-lg p-3">
            <p className="text-xs font-semibold text-red-700 mb-0.5 flex items-center gap-1"><AlertTriangle className="h-3 w-3" /> 怪我の履歴</p>
            <p className="text-sm text-stone-600">{player.injury_history}</p>
          </div>
        )}
      </div>
    </div>
  );
}