// 打突の検出を、人が付けた印（正解）と突き合わせて数字で測る。
//
// 竹刀の eval_vs_labels.py と同じ考え方。
//   見逃し … 人が打突と言ったのに検出できなかった
//   誤検出 … 検出したのに人は打突と言っていない
//
// 使い方:
//   node scripts/eval_strikes.mjs [印のjson] [--tol 0.4] [--list]
//
//   印のjsonを省くと <KENDO_WORK>/strike_labels/ の中を探す（1本だけならそれを使う）。
//   --list を付けると、検出1本ずつが当たったか外れたかを並べる。
//
// 印を付ける道具: backend/tools/label_strikes.py

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findLabelsPath, loadLabelsAndFrames, loadAnalysis, evaluate, median, pct,
} from './lib/strike_labels.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const argv = process.argv.slice(2);
const tolIdx = argv.indexOf('--tol');
const TOL = tolIdx >= 0 ? Number(argv[tolIdx + 1]) : 0.4;   // 何秒ずれるまでを「同じ打突」とみなすか
const LIST = argv.includes('--list');
const given = argv.find((a, i) => !a.startsWith('--') && i !== (tolIdx >= 0 ? tolIdx + 1 : -1));

let labelsPath, labels, frames, framesPath;
try {
  labelsPath = findLabelsPath(given);
  ({ labels, frames, framesPath } = loadLabelsAndFrames(labelsPath, root));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const M = await loadAnalysis(root);
const r = evaluate(M, frames, labels, TOL);

console.log(`印: ${labelsPath}`);
console.log(`動画: ${labels.video_name}  /  骨格: ${path.basename(framesPath)} (${frames.length}コマ)`);
console.log(`人が見た範囲: ${r.seenTotal.toFixed(1)}秒（${r.reviewedCount}区間）  ずれの許容: ±${TOL}秒\n`);
if (!r.seenTotal) console.log('！ 見た範囲が記録されていません。誤検出は数えられません。\n');

const times = (list) => list.slice(0, 12).map((m) => m.t.toFixed(1) + '秒').join(' / ') + (list.length > 12 ? ' …' : '');

for (const p of r.players) {
  console.log(`=== 選手${p.playerIdx + 1} ===`);
  console.log(`  人が付けた印        ${p.truth.length} 本`);
  console.log(`  検出（見た範囲内）  ${p.detected.length} 本  （見ていない所にさらに ${p.outside} 本）`);
  console.log(`  一致                ${p.hits.length} 本`);
  console.log(`  見逃し              ${p.missed.length} 本` + (p.missed.length ? `  ${times(p.missed)}` : ''));
  console.log(`  誤検出              ${p.extra.length} 本` + (p.extra.length ? `  ${times(p.extra)}` : ''));
  console.log(`  取りこぼしの無さ    ${pct(p.recall)}  （印のうち検出できた割合）`);
  console.log(`  出したものの正しさ  ${pct(p.precision)}  （検出のうち本当に打突だった割合）`);
  const md = median(p.hits.map((h) => h.dt));
  console.log(`  時刻のずれ          ${md == null ? '—' : '中央 ' + md.toFixed(2) + '秒'}\n`);

  if (LIST) {
    const tag = new Map(p.hits.map((h) => [h.d, h.dt]));
    for (const d of p.all) {
      const state = !p.inReviewed(d.t) ? '見ていない範囲'
        : tag.has(d) ? `○ 一致 (ずれ${tag.get(d).toFixed(2)}秒)` : '× 誤検出';
      console.log(`    ${d.t.toFixed(1)}秒  ${state}  部位=${d.tech ?? '不明'} 分類=${d.cat} 好機=${d.chance ?? '—'}`);
    }
    console.log('');
  }
}

console.log('=== 2人あわせて ===');
console.log(`  印 ${r.nTruth} 本 / 検出 ${r.nDet} 本（見ていない所にさらに ${r.outside} 本）`);
console.log(`  一致 ${r.hit} / 見逃し ${r.missed} / 誤検出 ${r.extra}`);
console.log(`  取りこぼしの無さ  ${pct(r.recall)}`);
console.log(`  出したものの正しさ ${pct(r.precision)}`);
console.log(`  時刻のずれ 中央 ${r.dt == null ? '—' : r.dt.toFixed(2) + '秒'}`);
