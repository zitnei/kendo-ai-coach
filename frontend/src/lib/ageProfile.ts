// 年代ごとの「言葉づかい」と「ものさし」を決める。
//   ・AIコメントの書き方（小学生はやさしく良いところ中心、大人はくわしく）
//   ・八段のお手本との比較を、そのまま見せてよい年代か
// 年がわからないときは 'general'（これまでどおり）にする。

export type AgeBand = 'elementary' | 'junior-high' | 'high-school' | 'adult' | 'general';

export function ageBandOf(age: number | string | null | undefined): AgeBand {
  const n = typeof age === 'string' ? parseFloat(age) : age;
  if (n == null || !Number.isFinite(n) || n <= 0) return 'general';
  if (n <= 12) return 'elementary';
  if (n <= 15) return 'junior-high';
  if (n <= 18) return 'high-school';
  return 'adult';
}

export const isChildBand = (b: AgeBand) => b === 'elementary' || b === 'junior-high';

// AIに渡す「書き方の指示」。数字は入れない（AIの文章の数字検査に影響させないため）。
const TONE: Record<AgeBand, string> = {
  elementary:
    '読む人は小学生。ひらがなを多めに、短い文で、やさしい言葉で書く。むずかしい漢字や専門用語は使わない（使うときは言いかえる）。' +
    '良いところを先に、具体的にほめる。次にやることは「ひとつだけ」を前向きに伝える。点数の低さを強調しない。ほかの子とくらべない。',
  'junior-high':
    '読む人は中学生。やさしい日本語で、専門用語には短い説明を付ける。良いところをほめてから、次の課題を1つか2つ、理由とあわせて書く。',
  'high-school':
    '読む人は高校生。具体的な技術の話（体の使い方・間合い・打突のタイミング）を中心に書く。励ましは短く、課題は根拠とあわせて率直に書く。',
  adult:
    '読む人は大人の剣道愛好家。分析を詳しく、具体的に書く。段審査や稽古の質を高める観点（姿勢・気剣体一致・間合い）も触れてよい。',
  general: '',
};

export function toneFor(band: AgeBand, hiragana: boolean): string {
  let t = TONE[band];
  if (hiragana && band !== 'elementary') {
    t += (t ? ' ' : '') + 'ひらがなを多めにして、漢字は中学生までに習うやさしいものだけにする。';
  }
  return t;
}

// 八段との比較は、子どもにはかけ離れすぎる。AIには数字を渡さず「あこがれのお手本」として扱わせる。
export const CHILD_EIGHT_DAN_NOTE =
  '八段の先生との一致度の数字は、子どもには使わない。「あこがれの先生の動きをまねしてみよう」という書き方にする。' +
  'くらべる相手は、ほかの人ではなく、前の自分にする。';
