// 画面の色（テーマ）。「金色」と「元の色」を切り替える。
// <html data-theme="gold"> を付け外しし、色の中身は index.css の [data-theme="gold"] に書いてある。
// 選んだテーマはこの端末に覚えておく（次に開いたときも同じ色）。
import { useEffect, useState } from 'react';

export type Theme = 'default' | 'gold';
const KEY = 'kendo_theme';

function read(): Theme {
  try { return localStorage.getItem(KEY) === 'gold' ? 'gold' : 'default'; } catch { return 'default'; }
}

export function applyTheme(t: Theme): void {
  if (t === 'gold') document.documentElement.dataset.theme = 'gold';
  else delete document.documentElement.dataset.theme;
}

// 読み込んだ時点で一度当てる（画面が一瞬元の色で出るのを防ぐ）
applyTheme(read());

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(read);
  useEffect(() => {
    applyTheme(theme);
    try { localStorage.setItem(KEY, theme); } catch { /* 覚えられなくても、いまの画面は切り替わる */ }
  }, [theme]);
  return [theme, () => setTheme((t) => (t === 'gold' ? 'default' : 'gold'))];
}
