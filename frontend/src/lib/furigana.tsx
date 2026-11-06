import React, { useEffect, useState } from 'react';
import { useIsKids } from '@/lib/kids';

// 「ふりがなモード」。画面のAIの文章（コメント・チャット）に、むずかしい言葉のふりがなを付ける。
// 辞書の言葉だけに付く（全文の自動ふりがなではない）。辞書に無い漢字は、AIがやさしく書くよう指示している。
const KEY = 'kendo_furigana';
const EVT = 'kendo-furigana-change';

export function furiganaOn(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

export function setFurigana(on: boolean) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* 保存できなくても今回は切り替わる */ }
  window.dispatchEvent(new Event(EVT));
}

/** ふりがなを付けるか。「こども」の見た目にしているときは、いつも付ける（別のスイッチを探さなくてよいように） */
export function useFurigana(): boolean {
  const kids = useIsKids();
  const [on, setOn] = useState(furiganaOn());
  useEffect(() => {
    const f = () => setOn(furiganaOn());
    window.addEventListener(EVT, f);
    return () => window.removeEventListener(EVT, f);
  }, []);
  return on || kids;
}

// 長い言葉を先に。
const RAW: [string, string][] = [
  ['有効打突', 'ゆうこうだとつ'], ['打突', 'だとつ'], ['気剣体一致', 'きけんたいいっち'], ['気剣体', 'きけんたい'],
  ['間合い', 'まあい'], ['面打ち', 'めんうち'], ['小手', 'こて'], ['残心', 'ざんしん'], ['構え', 'かまえ'],
  ['足さばき', 'あしさばき'], ['送り足', 'おくりあし'], ['踏み込み', 'ふみこみ'], ['振りかぶり', 'ふりかぶり'],
  ['竹刀', 'しない'], ['稽古', 'けいこ'], ['練習', 'れんしゅう'], ['試合', 'しあい'], ['審査', 'しんさ'],
  ['段位', 'だんい'], ['八段', 'はちだん'], ['先生', 'せんせい'], ['姿勢', 'しせい'], ['体幹', 'たいかん'],
  ['重心', 'じゅうしん'], ['左足', 'ひだりあし'], ['右足', 'みぎあし'], ['肩', 'かた'], ['腰', 'こし'],
  ['膝', 'ひざ'], ['手首', 'てくび'], ['集中', 'しゅうちゅう'], ['緊張', 'きんちょう'], ['自信', 'じしん'],
  ['心技体', 'しんぎたい'], ['体力', 'たいりょく'], ['技術', 'ぎじゅつ'], ['全国平均', 'ぜんこくへいきん'],
  ['平均', 'へいきん'], ['総合', 'そうごう'], ['課題', 'かだい'], ['目標', 'もくひょう'], ['安定', 'あんてい'],
  ['速さ', 'はやさ'], ['動き', 'うごき'], ['打つ', 'うつ'], ['相手', 'あいて'], ['気持ち', 'きもち'],
  ['大切', 'たいせつ'], ['大事', 'だいじ'], ['意識', 'いしき'], ['記録', 'きろく'], ['点数', 'てんすう'],
  ['良い', 'よい'], ['動画', 'どうが'], ['分析', 'ぶんせき'], ['成長', 'せいちょう'],
  ['病院', 'びょういん'], ['医師', 'いし'], ['保護者', 'ほごしゃ'],
];
const DICT = [...RAW].sort((a, b) => b[0].length - a[0].length);

// 辞書の言葉は漢字とかなだけなので、正規表現の記号を逃がす必要はない
const RE = new RegExp(DICT.map(([k]) => k).join('|'), 'g');
const MAP = new Map(DICT);

/** 文字列にふりがなを付けた React の部品にする（付けないときはそのまま返す） */
export function furi(text: string, on: boolean): React.ReactNode {
  if (!on || !text) return text;
  const out: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  RE.lastIndex = 0;
  while ((m = RE.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<ruby key={m.index}>{m[0]}<rt>{MAP.get(m[0])}</rt></ruby>);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** children の中の文字列だけにふりがなを付ける */
export function furiChildren(children: React.ReactNode, on: boolean): React.ReactNode {
  if (!on) return children;
  return React.Children.map(children, (c) => (typeof c === 'string' ? furi(c, true) : c));
}

export function Furi({ children }: { children: string }) {
  const on = useFurigana();
  return <>{furi(children, on)}</>;
}
