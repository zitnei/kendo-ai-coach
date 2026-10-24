// 子どもモード（小学生向けの、かわいい見た目）。右上の「こども／おとな」で切りかえる。
// <html data-kids="1"> を付け外しし、見た目は index.css の html[data-kids] に書いてある。
// 色のテーマ（元の色・金・黒・加賀五彩）とは別のスイッチ。子どもモードでも色を選べ、色ごとに子ども向けの色合いになる。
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

/** こどもモードかどうかを、どの画面からでも知る（右上の切りかえにすぐ合わせる） */
export function useIsKids(): boolean {
  const [on, setOn] = useState<boolean>(() => !!document.documentElement.dataset.kids);
  useEffect(() => {
    const ob = new MutationObserver(() => setOn(!!document.documentElement.dataset.kids));
    ob.observe(document.documentElement, { attributes: true, attributeFilter: ['data-kids'] });
    return () => ob.disconnect();
  }, []);
  return on;
}
