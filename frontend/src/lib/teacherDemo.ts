// 師範の実演動画（PXL_20260728_020310023.mp4・14分22秒）の正解表の案。
// 音声を時刻つきで文字にし（Whisper）、師範の指示の言葉から「どの区間で何を実演したか」を拾ったもの。
// 時刻は区間（打った瞬間ではない）。人が /label/teacher で見て、合っているか確かめ、
// 打った瞬間・打った人・部位を付けて正解にする。
import type { StrikeDetail } from './labeling';

export const TEACHER_VIDEO = 'PXL_20260728_020310023';

export type DemoWindow = {
  id: string;
  group: string;          // 1回目の好機 / 2回目の好機 / 技の3種類 / まとめ
  start: number;          // 秒
  end: number;
  title: string;
  said: string;           // 師範の言葉（要点）
  expect: StrikeDetail;   // 案の答え（分かっている所だけ）
};

const w = (id: string, group: string, start: number, end: number, title: string, said: string, expect: StrikeDetail): DemoWindow =>
  ({ id, group, start, end, title, said, expect });

export const DEMO_WINDOWS: DemoWindow[] = [
  w('A1', '好機・1回目', 435, 445, '出頭', '「一歩出てください。出る瞬間打つ」', { chance: 'debana' }),
  w('A2', '好機・1回目', 445, 465, '居付き', '「出ようと思って、ちょっと迷ってください…迷った瞬間」', { chance: 'itsuki' }),
  w('A3', '好機・1回目', 465, 494, '受けたところ', '「攻めたら受けてください…受ける逆を打つ」', { chance: 'uke' }),
  w('A4', '好機・1回目', 494, 502, '打った後（小手のあと）', '「小手打ってください…打った後打つ」', { chance: 'ato' }),
  w('A5', '好機・1回目', 502, 509, '打った後（面のあと）', '「面を打ってください。面を打った後、ドーン」', { chance: 'ato' }),
  w('A6', '好機・1回目', 509, 518, '下がったところ', '「下がってください…下がった方を突っ込んで、バーン」', { chance: 'sagari' }),
  w('B1', '好機・2回目', 518, 525, '出頭', '「相手が出るところ。動いてください」', { chance: 'debana' }),
  w('B2', '好機・2回目', 525, 530, '居付き', '「迷ってください。迷った！」', { chance: 'itsuki' }),
  w('B3', '好機・2回目', 530, 534, '受けたところ', '「受けてください。受けた！」', { chance: 'uke' }),
  w('B4', '好機・2回目', 534, 539, '打った後', '「打ってください。パーン」', { chance: 'ato' }),
  w('B5', '好機・2回目', 539, 543, '下がったところ（面）', '「下がってください。下がったところを、面」', { chance: 'sagari', tech: 'men' }),
  w('C1', '技の3種類', 597, 613, '仕掛け技', '「自分から出ていく技…自分から打つ技」', { cat: 'shikake' }),
  w('C2', '技の3種類', 613, 646, '応じ技', '「打て！面来た！…受けて胴」「払って面」「返し面」', { cat: 'oji' }),
  w('C3', '技の3種類', 646, 664, '引き技', '「鍔迫り合いから…引き面」「引くところを胴」', { cat: 'hiki' }),
  w('D1', 'まとめ', 778, 785, '出頭', '「出てくる瞬間を」', { chance: 'debana' }),
  w('D2', 'まとめ', 785, 790, '居付き', '「迷わせ、居付かせて、打つ」', { chance: 'itsuki' }),
  w('D3', 'まとめ', 790, 795, '受けたところ（小手）', '「相手が受けるところを、小手」', { chance: 'uke', tech: 'kote' }),
  w('D4', 'まとめ', 795, 800, '打った後（面）', '「相手を打たせて、面を打ってきて、パン」', { chance: 'ato', tech: 'men' }),
  w('D5', 'まとめ', 800, 805, '下がったところ', '「相手を下げて、下がったところ」', { chance: 'sagari' }),
  w('D6', 'まとめ', 809, 820, '仕掛け技（面・小手・胴・小手面）', '「自分から行く面、小手、胴、小手面」', { cat: 'shikake' }),
  w('D7', 'まとめ', 820, 831, '応じ技', '「打たせて…面」「打たせて、払って、面」', { cat: 'oji' }),
  w('D8', 'まとめ', 831, 837, '引き技', '「引き技」', { cat: 'hiki' }),
];

/** 区間ごとに付ける答え */
export type WindowVerdict = 'as_draft' | 'fixed' | 'no_demo' | 'unsure';
export const VERDICT_LABEL: Record<WindowVerdict, string> = {
  as_draft: '案のとおり',
  fixed: '案と違う（印で直した）',
  no_demo: 'この区間に実演が無い',
  unsure: '分からない',
};

export const fmtTime = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
