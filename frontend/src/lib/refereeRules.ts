// 審判の規則の短い説明（試合ビューアで、出来事ごとに添える）。
// 出典: 全日本剣道連盟「剣道試合・審判規則」「剣道試合・審判細則」。条文はそのまま長く写さず、要点だけを書く。
// ここは説明だけ。AIが一本・旗を決めることはしない。
import type { Tech } from '@/lib/matchAnalysis';

/** 有効打突（一本）の条件（規則 第12条の要点） */
export const YUKO_DATOTSU = '充実した気勢・適正な姿勢で、竹刀の打突部（物打ちを中心とした刃部）で打突部位を刃筋正しく打ち、残心のあるもの。';

/** 審判が見ること。video … 動画から目安が出せるもの */
export const REFEREE_CHECKS: { key: 'kisei' | 'shisei' | 'datotsubu' | 'hasuji' | 'part' | 'zanshin'; label: string; video: boolean }[] = [
  { key: 'part', label: '打突部位（面・小手・胴・突き）を打ったか', video: true },
  { key: 'kisei', label: '充実した気勢（発声）', video: false },
  { key: 'shisei', label: '適正な姿勢', video: false },
  { key: 'datotsubu', label: '竹刀の打突部（物打ち）で打ったか', video: false },
  { key: 'hasuji', label: '刃筋が正しいか', video: false },
  { key: 'zanshin', label: '残心があるか', video: true },
];

export const FLAG_RULE = '有効打突と認めた審判は、打った選手の側の旗（赤か白）を上げます。3人の審判のうち2人以上が旗を上げると一本です。';

export const TECH_RULE: Record<Tech, string> = {
  面: '面: 正面と左右面が打突部位です。',
  小手: '小手: 中段の相手には右小手、上段などでは左小手も打突部位になります。',
  胴: '胴: 右胴と左胴（逆胴）が打突部位です。',
};

export const CAT_RULE: Record<'shikake' | 'oji' | 'hiki', string> = {
  shikake: '仕掛け技: 自分から攻めて、相手を崩して打つ技です。',
  oji: '応じ技: 相手の打ちに応じて（すり上げ・返し・抜き・打ち落としなど）打つ技です。',
  hiki: '引き技: つばぜり合いなど近い間合いから、下がりながら打つ技です。下がるときも残心が要ります。',
};

export const RENZOKU_RULE = '連続技（小手面など）: 一本目が決まらなくても、続けて打った二本目で一本になることがあります。';

export const TSUBA_RULE = 'つばぜり合い: 打つ機会をうかがう近い間合いです。こう着が続くと審判が「分かれ」をかけ、元の位置からやり直します。相手を押さえつける・時間をかせぐなどは反則になることがあります。';

export const DISCLAIMER = '旗・一本は審判が決めます。ここは、動画から分かる目安だけを並べたAIの見立て（参考）です。';
