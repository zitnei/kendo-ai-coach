// 打突の候補（src/lib/strikeFeatures.ts）を、人が付けた正解の印と突き合わせて、学習用の表にする。
//
// 使い方:
//   node scripts/strike_dataset.mjs [出力.jsonl]
//   <KENDO_WORK>/strike_labels/*.json（打突の印）と、組になる <KENDO_WORK>/frames/<動画名>.json（骨格）を全部読む。
//   出力の1行 = 候補1つ: video, frame, t, player, side, y（本物=1）, f（特徴）
//   「見た範囲」（reviewed）の外の候補は書かない（本物かどうか分からないため）。
//   本物の判定: 同じ側（L/R）の印と ±0.4秒以内（eval_strikes.mjs と同じ決まり）。1つの印には1つの候補だけ。
//
// 学習: py -3 backend/tools/train_strike_classifier.py <出力.jsonl>
import path from 'node:path';
import os from 'node:os';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = process.env.KENDO_WORK || (process.platform === 'win32' ? 'C:\\kendo-temp' : path.join(os.homedir(), 'kendo-temp'));
const out = process.argv[2] || path.join(WORK, 'strike_dataset.jsonl');
const TOL = 0.4;

const entry = path.join(os.tmpdir(), 'kendo_sf_entry.ts');
const outfile = path.join(os.tmpdir(), 'kendo_sf_bundle.mjs');
writeFileSync(entry, `export { strikeCandidates, FEATURE_NAMES } from '@/lib/strikeFeatures';\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, alias: { '@': path.join(root, 'src') }, logLevel: 'error' });
const M = await import(pathToFileURL(outfile).href);

const labDir = path.join(WORK, 'strike_labels');
const rows = [];
const labelCount = {};
let totalLabels = 0, totalHit = 0;
console.log('動画        印  候補(見た範囲)  印を拾えた候補  候補のうち本物');
for (const f of readdirSync(labDir).filter((x) => x.endsWith('.json')).sort()) {
  const L = JSON.parse(readFileSync(path.join(labDir, f), 'utf8'));
  const stem = path.basename(L.frames_file || L.video_name || f, '.json').replace(/\.(mp4|mov|MP4)$/, '');
  const fp = path.join(WORK, 'frames', stem + '.json');
  if (!existsSync(fp)) { console.log('骨格が無い:', fp); continue; }
  const F = JSON.parse(readFileSync(fp, 'utf8'));
  const fps = F.pose_fps || L.pose_fps || 10;
  const cands = M.strikeCandidates(F.frames, fps);
  const reviewed = L.reviewed || [];
  const inRev = (t) => reviewed.some(([a, b]) => t >= a && t <= b);
  const marks = (L.marks || []).filter((m) => inRev(m.t)).map((m) => ({ t: m.t, side: m.side || (m.player === 0 ? 'L' : 'R'), used: false }));
  const cs = cands.filter((c) => inRev(c.t));
  // 近い順に1対1で結ぶ
  const pairs = [];
  for (const [ci, c] of cs.entries()) for (const [mi, m] of marks.entries()) {
    const d = Math.abs(c.t - m.t);
    if (d <= TOL && (c.side == null || c.side === m.side)) pairs.push([d, ci, mi]);
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const y = new Array(cs.length).fill(0);
  for (const [, ci, mi] of pairs) if (!y[ci] && !marks[mi].used) { y[ci] = 1; marks[mi].used = true; }
  const hit = marks.filter((m) => m.used).length;
  labelCount[stem] = marks.length;
  totalLabels += marks.length; totalHit += hit;
  console.log(`${stem.slice(0, 10).padEnd(10)} ${String(marks.length).padStart(4)} ${String(cs.length).padStart(10)} ${String(hit).padStart(12)} (${Math.round(100 * hit / Math.max(1, marks.length))}%) ${String(Math.round(100 * y.filter(Boolean).length / Math.max(1, cs.length))).padStart(8)}%`);
  cs.forEach((c, i) => rows.push({ video: stem, frame: c.frame, t: +c.t.toFixed(2), player: c.player, side: c.side, y: y[i], f: c.f }));
  // 拾えなかった印（候補の出し方を見直す手がかり）
  const missed = marks.filter((m) => !m.used).map((m) => `${m.t.toFixed(1)}${m.side}`);
  if (missed.length) console.log('   拾えなかった印:', missed.slice(0, 20).join(' '), missed.length > 20 ? '…' : '');
}
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(out.replace(/\.jsonl$/, '') + '.features.json', JSON.stringify(M.FEATURE_NAMES));
writeFileSync(out.replace(/\.jsonl$/, '') + '.labels.json', JSON.stringify(labelCount));
console.log(`\n印 ${totalLabels} 本のうち、候補で拾えたもの ${totalHit} 本（${Math.round(100 * totalHit / Math.max(1, totalLabels))}%）。候補 ${rows.length} 個 → ${out}`);
