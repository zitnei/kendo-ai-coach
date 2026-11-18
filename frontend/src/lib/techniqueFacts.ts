// 技（骨格分析）のAIコメントに渡す「事実」を、1件の分析からまとめる部分。
//
// 渡すもの（どれも分析のときにアプリが出した値。ここで新しく点は作らない）:
//   ・骨格の項目の点（高い項目・低い項目）
//   ・八段のお手本との比較（構え・振りかぶり・打突の一致度と、差の大きいところ）
//   ・古文書（剣豪の教え）の一節
//   ・試合分析（打突の回数・技の種類・3分類・好機・5つの力・4つの争い）… すべて動画からの推定
//   ・選手別カウント（相手が写っているときの、選手①と選手②の比べ）
// AIは動画そのものを見ていない。骨格から出した数字を読んで書く。そのことも事実に書いておく。
import { computeElements, type MatchAnalysis } from './matchAnalysis';

function parse(v: unknown): any {
  if (!v) return null;
  if (typeof v === 'object') return v;
  try { return JSON.parse(String(v)); } catch { return null; }
}

/** 骨格の項目名 → 点 */
export function namedScores(sd: any): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of sd?.categories || []) {
    for (const i of c.items || []) if (i && Number.isFinite(i.score)) out[String(i.name)] = Math.round(i.score);
  }
  return out;
}

/**
 * 試合分析に「4つの争い（中心・距離・タイミング・心）」を添える。
 * 分析のときに保存していなかったので、画面の棒が0のままだった。骨格の項目の点から同じ式で出す。
 */
export function withElements(match: any, sd: any): any {
  if (!match || !match.chances || match.elements) return match;
  try {
    return { ...match, elements: computeElements(namedScores(sd), match as MatchAnalysis) };
  } catch {
    return match;
  }
}

const sumTech = (t: any) => (t ? (t.men || 0) + (t.kote || 0) + (t.do || 0) + (t.unknown || 0) : 0);

function matchFacts(m: any) {
  if (!m || !m.bySimple) return null;
  const el = m.elements || {};
  const ab = m.abilities || {};
  // 技の種類までは分からなかった打突も「種類不明」として数える（選手別カウントの合計と合わせるため）
  const cat = (t: any) => ({ 面: t?.men ?? 0, 小手: t?.kote ?? 0, 胴: t?.do ?? 0, 種類不明: t?.unknown ?? 0 });
  return {
    解析した秒数: m.durationSec,
    相手が写っているか: m.hasOpponent ? 'はい' : 'いいえ（好機・応じ技・間合は参考程度）',
    総打突数: m.strikeCount,
    技の種類: { 面: m.bySimple.men, 小手: m.bySimple.kote, 胴: m.bySimple.do, 小手面: m.bySimple.kotemen, 種類不明: m.bySimple.unknown },
    三つの分類: { 仕掛け技: cat(m.byCategory?.shikake), 応じ技: cat(m.byCategory?.oji), 引き技: cat(m.byCategory?.hiki) },
    打突の好機: {
      出頭: m.chances?.debana, 居付いたところ: m.chances?.itsuki, 受けたところ: m.chances?.uke,
      打った後: m.chances?.ato, 下がったところ: m.chances?.sagari,
    },
    残心できた回数: m.zanshinCount,
    五つの力: { 観る力: ab.miru, 攻める力: ab.semeru, 打つ力: ab.utsu, 決める力: ab.kimeru, 守る力: ab.mamoru },
    四つの争い: {
      中心: el.center?.score ?? null,
      距離: el.distance?.zone ? `${el.distance.zone}（安定度 ${el.distance.stabilityScore}）` : '相手が写っていないため出していない',
      タイミング: el.timing?.score ?? null,
      心: el.mental?.score ?? null,
    },
    注意: '試合分析の数字は、すべて骨格の動きからの推定。中心は剣先まで見えないため、構えと姿勢からの目安',
  };
}

function playerCountsFacts(pc: any) {
  if (!pc?.left || !pc.hasRight || !pc.right) return null;
  const side = (m: any) => ({
    仕掛け技: sumTech(m.byCategory?.shikake), 応じ技: sumTech(m.byCategory?.oji), 引き技: sumTech(m.byCategory?.hiki),
    出頭: m.chances?.debana, 居付いたところ: m.chances?.itsuki, 受けたところ: m.chances?.uke,
    打った後: m.chances?.ato, 下がったところ: m.chances?.sagari,
  });
  return { 選手1_左: side(pc.left), 選手2_右: side(pc.right), 注意: 'あなたは選手1（左）。動画からの推定' };
}

/** 技のAIコメントに渡す事実（buildFacts の giDetail に入れる） */
export function techniqueFacts(analysis: { score_details?: unknown; technique_type?: string } | null) {
  const sd = parse(analysis?.score_details);
  if (!sd) return null;
  const items = Object.entries(namedScores(sd)).sort((a, b) => a[1] - b[1]);
  const tc = sd.templateComparison;
  const t = sd.teaching;
  const mc = sd.masterComparison;
  return {
    // いちばん大事: 自分の打突を八段の先生の打突と1本ずつ比べた結果（lib/masterCompare.ts）
    八段の先生と打突を1本ずつ比べた結果: mc && mc.strikes?.length ? {
      比べた先生: mc.master,
      比べた打突の数: mc.strikes.length,
      先生との近さ: mc.overall, 満点: 100,
      区切りごとの近さ: { 構え: mc.phaseScores?.kamae ?? null, 振りかぶり: mc.phaseScores?.furikaburi ?? null, 打つ瞬間: mc.phaseScores?.datotsu ?? null, 打った後の残心: mc.phaseScores?.zanshin ?? null },
      いちばん直したい所: mc.main ? { 内容: mc.main.title, 直し方: mc.main.advice, 何本で見られたか: `${mc.main.count}本/${mc.strikes.length}本` } : 'なし（目立つずれは無い）',
      ほかに見られたずれ: (mc.others || []).map((o: any) => `${o.title}（${o.count}本）`),
      注意: '骨格の数字（腕の高さ・肘の角度・体の傾き・腰の高さ・足幅・前に出た量）を、八段の先生の打突の平均と比べたもの。カメラの向きで多少変わる',
    } : 'なし（八段の先生と比べられる打突が見つからなかった）',
    高い項目: items.slice(-3).reverse().map(([k, v]) => ({ 項目: k, 点: v })),
    低い項目: items.slice(0, 3).map(([k, v]) => ({ 項目: k, 点: v })),
    八段のお手本との比較: tc && tc.overall != null ? {
      基準: [tc.source?.technique, tc.source?.master].filter(Boolean).join(' ') || '八段のお手本',
      一致度: tc.overall,
      構え: tc.poses?.kamae ?? null,
      振りかぶり: tc.poses?.furikaburi ?? null,
      打突: tc.poses?.uchi ?? null,
      差の大きいところ: (tc.tips || []).slice(0, 3),
      満点: 100,
      注意: '骨格の形（関節の角度）を八段のお手本と比べた一致度。動画そのものを比べたのではない',
    } : 'なし（技を選ばずに分析したため、お手本との比較はしていない）',
    古文書の教え: t?.text ? { 原文: t.text, 出典: t.source || '', 今のことばで: t.modern || '' } : 'なし',
    スライド資料の教え: sd.scienceRef?.text ? { 内容: sd.scienceRef.text, 資料: sd.scienceRef.deckTitle || '', 今のことばで: sd.scienceRef.modern || '' } : 'なし',
    試合分析_動画からの推定: matchFacts(withElements(sd.matchAnalysis, sd)) ?? 'なし（打突をとらえられなかった）',
    選手別カウント: playerCountsFacts(sd.playerCounts) ?? 'なし（相手が写っていない）',
  };
}
