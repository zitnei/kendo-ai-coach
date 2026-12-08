// 技の種類（仕掛け技・応じ技）と、AI の見立て。
//
// 試合ビューアでは、打突ごとに AI が先に技を決めて出し、見た人が「合ってる／ちがう」を押す。
// ちがうときは一覧から選び直す。押した答えは正解データにもなる（AI の見立ても一緒に残すので、
// どれだけ当たっていたかを後から数えられる）。
//
// 分け方の元: 仕掛け技6・応じ技5（ユーザーから渡された一覧）。
// 出ばな技は、ふつうは仕掛け技に入れるが、元の一覧では応じ技に入れているので、そのとおりにして画面にも書く。
// 一覧に無い「一本打ち」（間合いから1本で打つ技）は、いちばん多い打ち方なので仕掛け技に足した。
import type { StrikeEvent } from '@/lib/matchEvents';

export type WazaKey =
  | 'ippon' | 'nidan' | 'harai' | 'maki' | 'katsugi' | 'hiki' | 'katate'
  | 'kaeshi' | 'suriage' | 'uchiotoshi' | 'nuki' | 'debana'
  | 'tsuba';
export type WazaGroup = 'shikake' | 'oji' | 'other';

export const WAZA_GROUP_LABEL: Record<WazaGroup, string> = {
  shikake: '仕掛け技（自分から先をとって打つ）',
  oji: '応じ技（相手の打ちに応じて打つ「後の先」）',
  other: '技ではない',
};

export const WAZA: { key: WazaKey; name: string; group: WazaGroup; desc: string }[] = [
  { key: 'ippon', name: '一本打ち', group: 'shikake', desc: '間合いから1本で打つ（面・小手・胴・突き）' },
  { key: 'nidan', name: '二三段の技', group: 'shikake', desc: '小手→面、小手→面→胴のように続けて打つ' },
  { key: 'harai', name: '払い技', group: 'shikake', desc: '相手の竹刀を表か裏から払い上げ、中心を崩して打つ' },
  { key: 'maki', name: '巻き技', group: 'shikake', desc: '竹刀を巻き絡めて崩してから打つ（巻き落とし・巻き上げ）' },
  { key: 'katsugi', name: 'かつぎ技', group: 'shikake', desc: '竹刀を左肩にかつぎ、相手がひるんだ隙に打つ' },
  { key: 'hiki', name: '引き技', group: 'shikake', desc: '鍔迫り合いから下がりながら打つ（引き面・引き小手・引き胴・引き逆胴）' },
  { key: 'katate', name: '片手技', group: 'shikake', desc: '主に左手だけで打つ片手面・片手突き（上段から打つときの基本）' },
  { key: 'kaeshi', name: '返し技', group: 'oji', desc: '相手の打ちを受けて返し、空いたところを打つ' },
  { key: 'suriage', name: 'すり上げ技', group: 'oji', desc: '鎬ですり上げ、その流れのまま打つ' },
  { key: 'uchiotoshi', name: '打ち落とし技', group: 'oji', desc: '相手の竹刀を打ち落としてから打つ' },
  { key: 'nuki', name: '抜き技', group: 'oji', desc: '相手の打ちをかわし、空振りしたところを打つ' },
  { key: 'debana', name: '出ばな技', group: 'oji', desc: '相手が打とうと動き出した瞬間を打つ（ふつうは仕掛け技に入れる。ここでは元の一覧どおり応じ技）' },
  { key: 'tsuba', name: 'つばぜり合い', group: 'other', desc: '打突ではなく、鍔と鍔で押し合っていた' },
];
export const WAZA_BY_KEY = Object.fromEntries(WAZA.map((w) => [w.key, w])) as Record<WazaKey, (typeof WAZA)[number]>;
export const isWazaKey = (x: unknown): x is WazaKey => typeof x === 'string' && x in WAZA_BY_KEY;

/** 打突がうまくいかなかったとき（外れ）に、何が起きたか */
export type FailKey = 'blocked' | 'dodged' | 'shallow' | 'offTarget' | 'beaten' | 'broken' | 'other';
export const FAILS: { key: FailKey; name: string }[] = [
  { key: 'blocked', name: '受けられた（竹刀・体で防がれた）' },
  { key: 'dodged', name: 'かわされた・空を打った' },
  { key: 'shallow', name: '浅い・弱い（刃筋・強さが足りない）' },
  { key: 'offTarget', name: '打つ所を外れた（肩・面金・小手の上など）' },
  { key: 'beaten', name: '相手に先に打たれた' },
  { key: 'broken', name: '打った後に崩れた（残心がない）' },
  { key: 'other', name: 'そのほか' },
];
export const isFailKey = (x: unknown): x is FailKey => typeof x === 'string' && FAILS.some((f) => f.key === x);

export interface WazaGuess {
  key: WazaKey; /** 見立ての自信。low は「たぶん」 */ sure: 'mid' | 'low'; why: string;
  /** model = Colab で学んだモデルの答え（無ければ決まりごとの見立て）。prob = その技らしさ（0〜1） */
  src?: 'rule' | 'model'; prob?: number;
}

/**
 * AI の見立て。骨格と音から分かること（下がりながら打った・相手の打ちの直後・相手の出頭・小手のすぐ後の面・
 * つばぜり合いの最中）だけで決める。払い・巻き・かつぎ・片手は竹刀の動きが見えないと分からないので、
 * AI からは出さない（人が選ぶ）。
 */
export function guessWaza(e: Pick<StrikeEvent, 'cat' | 'chance' | 'renzoku' | 'doubt' | 'tech'>): WazaGuess {
  if (e.renzoku) return { key: 'nidan', sure: 'mid', why: '小手のあと1秒以内に面を打った' };
  if (e.cat === 'hiki') return { key: 'hiki', sure: 'mid', why: '下がりながら打った' };
  if (e.doubt && e.doubt.includes('鍔')) return { key: 'tsuba', sure: 'low', why: 'つばぜり合いの最中で、下がって打っていない' };
  if (e.chance === 'debana') return { key: 'debana', sure: 'low', why: '相手が打ち始めた瞬間に打った' };
  if (e.cat === 'oji') {
    // どの応じ方かは今の動画では見分けられない。部位から、いちばんありそうなものにする
    if (e.tech === '胴') return { key: 'kaeshi', sure: 'low', why: '相手の打ちの直後に胴を打った（面返し胴が多い）' };
    if (e.tech === '面') return { key: 'suriage', sure: 'low', why: '相手の打ちの直後に面を打った（すり上げ面が多い）' };
    return { key: 'kaeshi', sure: 'low', why: '相手の打ちの直後に打った（どの応じ方かは動画では見分けにくい）' };
  }
  return { key: 'ippon', sure: 'low', why: '自分から1本で打った' };
}
