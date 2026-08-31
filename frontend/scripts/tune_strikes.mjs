// 打突のしきい値を、人が付けた印に合わせて総当たりで調整する。
// 竹刀の tune_threshold.py と同じ考え方。
//
// 使い方:
//   node scripts/tune_strikes.mjs [印のjson] [--tol 0.4] [--top 15] [--holdout]
//
//   --holdout … 印を前半（調整用）と後半（採点用）に分け、調整に使っていない
//               後半だけで採点する。過学習していないかを見るためのもの。
//
// 【大事】ここで出た値をそのまま matchAnalysis.ts に写さないこと。
// 印が少ないうちは、たまたま当たっただけの値が1位に来る。--holdout で
// 「調整に使っていない印」でも良くなっていることを確かめてから写す。

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findLabelsPath, loadLabelsAndFrames, loadAnalysis, evaluate, pct,
} from './lib/strike_labels.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const argv = process.argv.slice(2);
const num = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 ? Number(argv[i + 1]) : def;
};
const TOL = num('--tol', 0.4);
const TOP = num('--top', 15);
const HOLDOUT = argv.includes('--holdout');
const flagVals = new Set(['--tol', '--top'].map((f) => argv.indexOf(f) + 1).filter((i) => i > 0));
const given = argv.find((a, i) => !a.startsWith('--') && !flagVals.has(i));

let labelsPath, labels, frames;
try {
  labelsPath = findLabelsPath(given);
  ({ labels, frames } = loadLabelsAndFrames(labelsPath, root));
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

const M = await loadAnalysis(root);
const BASE = { ...M.STRIKE_TUNING };

// 試す値。既定値を必ず含める（既定より良くなったのかが分からなくなるため）
const GRID = {
  velocity: [0.06, 0.08, 0.10, 0.12, 0.15, 0.18, 0.22],
  raise: [0.15, 0.20, 0.25, 0.30, 0.40, 0.50],
  minSepSec: [0.45, 0.6, 0.8],
  rangeBody: [4.0, 5.0, 6.0, 7.0],
};

/** 印を時刻で2つに分ける（前半＝調整用 / 後半＝採点用）。 */
function splitLabels(src) {
  const marks = [...(src.marks || [])].sort((a, b) => a.t - b.t);
  const reviewed = src.reviewed || [];
  const seen = reviewed.reduce((s, [a, b]) => s + (b - a), 0);
  let acc = 0, cut = null;
  for (const [a, b] of reviewed) {
    if (acc + (b - a) >= seen / 2) { cut = a + (seen / 2 - acc); break; }
    acc += b - a;
  }
  if (cut == null) return null;
  const part = (keep) => ({
    ...src,
    marks: marks.filter((m) => (m.t < cut) === keep),
    reviewed: reviewed.map(([a, b]) => (keep ? [a, Math.min(b, cut)] : [Math.max(a, cut), b]))
      .filter(([a, b]) => b > a),
  });
  return { cut, train: part(true), test: part(false) };
}

function run(target) {
  const rows = [];
  for (const velocity of GRID.velocity) {
    for (const raise of GRID.raise) {
      for (const minSepSec of GRID.minSepSec) {
        for (const rangeBody of GRID.rangeBody) {
          Object.assign(M.STRIKE_TUNING, BASE, { velocity, raise, minSepSec, rangeBody });
          const r = evaluate(M, frames, target, TOL);
          rows.push({ velocity, raise, minSepSec, rangeBody, r });
        }
      }
    }
  }
  Object.assign(M.STRIKE_TUNING, BASE);
  return rows;
}

const fmt = (row) => `v=${row.velocity.toFixed(2)} raise=${row.raise.toFixed(2)} `
  + `sep=${row.minSepSec.toFixed(2)} range=${row.rangeBody.toFixed(1)}`;
const line = (row) => `  ${fmt(row).padEnd(46)} 正しさ ${pct(row.r.precision).padStart(4)}`
  + `  取りこぼしの無さ ${pct(row.r.recall).padStart(4)}`
  + `  一致${String(row.r.hit).padStart(3)} 誤検出${String(row.r.extra).padStart(3)} 見逃し${String(row.r.missed).padStart(3)}`;

const KEYS = ['velocity', 'raise', 'minSepSec', 'rangeBody'];
const pick = (row) => Object.fromEntries(KEYS.map((k) => [k, row[k]]));

const isBase = (row) => KEYS.every((k) => Math.abs(row[k] - BASE[k]) < 1e-9);

const target = HOLDOUT ? splitLabels(labels) : null;
if (HOLDOUT && !target) {
  console.error('見た範囲が記録されていないので、前半・後半に分けられません。');
  process.exit(1);
}

console.log(`印: ${labelsPath}`);
console.log(`動画: ${labels.video_name}  /  印 ${labels.marks.length} 本  ずれの許容: ±${TOL}秒`);
if (HOLDOUT) {
  console.log(`前半（調整用） ${target.train.marks.length} 本 / 後半（採点用） ${target.test.marks.length} 本  区切り ${target.cut.toFixed(1)}秒`);
}
console.log(`試す組み合わせ ${GRID.velocity.length * GRID.raise.length * GRID.minSepSec.length * GRID.rangeBody.length} 通り\n`);

const tuneOn = HOLDOUT ? target.train : labels;
const rows = run(tuneOn);

// 剣道の指導者が見るものなので、取りこぼしより「間違ったものを見せない」を優先する。
// 正しさの順に並べ、同じなら取りこぼしの少ない方を上にする。
const ranked = [...rows].sort((a, b) => (b.r.precision ?? 0) - (a.r.precision ?? 0)
  || (b.r.recall ?? 0) - (a.r.recall ?? 0));
const byF1 = [...rows].sort((a, b) => b.r.f1 - a.r.f1);
const base = rows.find(isBase);

console.log(`いまの値（既定）:\n${line(base)}\n`);
console.log(`正しさの順（上位${TOP}）:`);
ranked.slice(0, TOP).forEach((row) => console.log(line(row) + (isBase(row) ? '   ← いまの値' : '')));
console.log(`\n釣り合い（F値）の順（上位${TOP}）:`);
byF1.slice(0, TOP).forEach((row) => console.log(line(row) + (isBase(row) ? '   ← いまの値' : '')));

if (HOLDOUT) {
  console.log('\n=== 調整に使っていない後半で採点 ===');
  const check = (row, name) => {
    Object.assign(M.STRIKE_TUNING, BASE, pick(row));
    const r = evaluate(M, frames, target.test, TOL);
    Object.assign(M.STRIKE_TUNING, BASE);
    console.log(`  ${name.padEnd(12)} ${fmt(row).padEnd(46)} 正しさ ${pct(r.precision)}  取りこぼしの無さ ${pct(r.recall)}  （一致${r.hit} 誤検出${r.extra} 見逃し${r.missed}）`);
  };
  check(base, 'いまの値');
  check(ranked[0], '正しさ1位');
  check(byF1[0], 'F値1位');
  console.log('\n  ここで「いまの値」を上回っていなければ、しきい値は変えないこと。');
}
