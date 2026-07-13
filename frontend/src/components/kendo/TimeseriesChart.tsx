import React from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

export default function TimeseriesChart({ data, title }) {
  if (!data || !data.length) return null;

  return (
    <div>
      <h4 className="text-sm font-medium text-stone-600 mb-2">{title}</h4>
      <ResponsiveContainer width="100%" height={200}>
        <LineChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="#ece5d6" />
          <XAxis dataKey="frame" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} domain={['auto', 'auto']} />
          <Tooltip />
          <Legend />
          <Line type="monotone" dataKey="user_left_wrist_y" stroke="#a87c38" name="選手・左手首" dot={false} strokeWidth={2} />
          <Line type="monotone" dataKey="ref_left_wrist_y" stroke="#6f7d4a" name="お手本・左手首" dot={false} strokeWidth={2} strokeDasharray="5 5" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}