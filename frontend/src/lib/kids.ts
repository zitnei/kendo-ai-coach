// 子どもモード（小学生向けの、かわいい見た目）。右上の「こども／おとな」で切りかえる。
// <html data-kids="1"> を付け外しし、見た目は index.css の html[data-kids] に書いてある。
// 子どもモードの間は色のテーマ（金・黒など）をいったん外し、「おとな」に戻すと前のテーマに戻る。
// 選んだモードはこの端末に覚えておく。
import { useEffect, useState } from 'react';

const KEY = 'kendo_kids';
const FONT_ID = 'kids-font';

export function isKids(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

function loadFont(): void {
  if (document.getElementById(FONT_ID)) return;
  const link = document.createElement('link');
  link.id = FONT_ID;
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=M+PLUS+Rounded+1c:wght@500;700;800&display=swap';
  document.head.appendChild(link);
}

export function applyKids(on: boolean): void {
  const root = document.documentElement;
  if (on) {
    loadFont();
    root.dataset.kids = '1';
    delete root.dataset.theme;   // 色のテーマは子どもモードの間だけ外す（覚えている設定はそのまま）
  } else {
    delete root.dataset.kids;
  }
}

// 読み込んだ時点で一度当てる（大人の見た目が一瞬出るのを防ぐ）
applyKids(isKids());

export function useKids(onChange?: (on: boolean) => void): [boolean, (on: boolean) => void] {
  const [kids, setKids] = useState<boolean>(isKids);
  useEffect(() => {
    applyKids(kids);
    try { localStorage.setItem(KEY, kids ? '1' : '0'); } catch { /* 覚えられなくても、いまの画面は切り替わる */ }
    onChange?.(kids);
  }, [kids]);
  return [kids, setKids];
}
