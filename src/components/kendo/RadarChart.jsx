import React from 'react';
import { Radar, RadarChart as ReRadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, ResponsiveContainer, Legend } from 'recharts';

export default function RadarChart({ scores }) {
  const data = [
    { subject: '左手位置', score: scores.left_hand_score || 0, fullMark: 100 },
    { subject: '引き手速度', score: scores.right_hand_pull_score || 0, fullMark: 100 },
    { subject: '体幹安定', score: scores.core_stability_score || 0, fullMark: 100 },
    { subject: '左足溜め', score: scores.left_foot_power_score || 0, fullMark: 100 },
    { subject: 'タイミング', score: scores.timing_score || 0, fullMark: 100 },
    { subject: '残心', score: scores.zanshin_score || 0, fullMark: 100 },
  ];

  return (
    <ResponsiveContainer width="100%" height={300}>
      <ReRadarChart cx="50%" cy="50%" outerRadius="70%" data={data}>
        <PolarGrid stroke="#e5e7eb" />
        <PolarAngleAxis dataKey="subject" tick={{ fill: '#6b7280', fontSize: 12 }} />
        <PolarRadiusAxis angle={90} domain={[0, 100]} tick={{ fill: '#9ca3af', fontSize: 10 }} />
        <Radar name="スコア" dataKey="score" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.25} strokeWidth={2} />
      </ReRadarChart>
    </ResponsiveContainer>
  );
}