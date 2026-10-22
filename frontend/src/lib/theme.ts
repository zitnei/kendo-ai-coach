// 画面のデザイン（テーマ）。元の色・金・黒・加賀五彩 から選ぶ。
// <html data-theme="..."> を付け外しし、色の中身は index.css の [data-theme="..."] に書いてある。
// 選んだテーマはこの端末に覚えておく（次に開いたときも同じ）。
import { useEffect, useState } from 'react';

export type Theme = 'default' | 'gold' | 'black' | 'kaga';

export const THEMES: { key: Theme; label: string; swatch: string }[] = [
  { key: 'default', label: '元の色', swatch: 'linear-gradient(135deg,#f7f2e8,#efe6d4)' },
  { key: 'gold', label: '金', swatch: 'linear-gradient(135deg,#f4dc96,#d2a548)' },
  { key: 'black', label: '黒', swatch: 'linear-gradient(135deg,#2a2622,#0e0d0c)' },
  // 加賀五彩: 臙脂・藍・黄土・草・古代紫
  { key: 'kaga', label: '加賀五彩', swatch: 'linear-gradient(90deg,#9e2a2b 0 20%,#2b4b7e 20% 40%,#c08a2b 40% 60%,#5b7a3a 60% 80%,#6c4675 80%)' },
];

const KEY = 'kendo_theme';

function read(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.some((t) => t.key === v) ? (v as Theme) : 'default';
  } catch {
    return 'default';
  }
}

export function applyTheme(t: Theme): void {
  // 子どもモードの間は色のテーマを当てない（「おとな」に戻したときに当てなおす。lib/kids.ts）
  if (t === 'default' || document.documentElement.dataset.kids) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

// 読み込んだ時点で一度当てる（画面が一瞬元の色で出るのを防ぐ）
applyTheme(read());

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(read);
  useEffect(() => {
    applyTheme(theme);
    try { localStorage.setItem(KEY, theme); } catch { /* 覚えられなくても、いまの画面は切り替わる */ }
  }, [theme]);
  return [theme, setTheme];
}
