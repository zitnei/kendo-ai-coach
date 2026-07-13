import React from 'react';
import { Radar, RadarChart as ReRadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer } from 'recharts';

export default function RadarChart({ scores }) {
  const data = [
    { subject: '①構え', score: scores.kamae_score || 0, fullMark: 100 },
    { subject: '②足構え', score: scores.ashi_gamae_score || 0, fullMark: 100 },
    { subject: '③攻め', score: scores.seme_score || 0, fullMark: 100 },
    { subject: '④打突準備', score: scores.datotsu_prep_score || 0, fullMark: 100 },
    { subject: '⑤踏み込み', score: scores.fumikomi_score || 0, fullMark: 100 },
    { subject: '⑥打突', score: scores.datotsu_score || 0, fullMark: 100 },
    { subject: '⑦打突後', score: scores.zanshin_score || 0, fullMark: 100 },
  ];

  return (
    <ResponsiveContainer width="100%" height={320}>
      <ReRadarChart cx="50%" cy="50%" outerRadius="65%" data={data}>
        <PolarGrid stroke="#e3dac7" />
        <PolarAngleAxis dataKey="subject" tick={{ fill: '#6f6757', fontSize: 11 }} />
        <PolarRadiusAxis angle={90} domain={[0, 100]} tick={{ fill: '#a89f8c', fontSize: 10 }} />
        <Radar name="スコア" dataKey="score" stroke="#a87c38" fill="#b98f42" fillOpacity={0.28} strokeWidth={2} />
      </ReRadarChart>
    </ResponsiveContainer>
  );
}