// 人が付けた「選手の位置」の正解（/label/positions）と、各コマの全員の骨格（candidates）から、
// 追跡の間違いの無い選手①②の骨格を作る（打突の判定を、追跡の乱れと切り分けて測るため）。
//
//   node scripts/skeleton_from_positions.mjs <candidates.json> <位置の正解.json> <出力の骨格.json>
//
// 位置の正解の各時刻で、枠の真ん中にいる人を起点（アンカー）にし、src/lib/retrack.ts で前後へ追いかけ直す。
// 出力は <KENDO_WORK>/frames/ と同じ形（poses と status）なので、strike_dataset.mjs などがそのまま読める。
import path from 'node:path';
import os from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [candPath, posPath, outPath] = process.argv.slice(2);
if (!outPath) { console.error('使い方: node scripts/skeleton_from_positions.mjs <candidates.json> <位置の正解.json> <出力.json>'); process.exit(1); }
const entry = path.join(os.tmpdir(), 'kendo_rt_entry.ts');
const outfile = path.join(os.tmpdir(), 'kendo_rt_bundle.mjs');
writeFileSync(entry, `export { parseCandidates, retrack, nearestCandidate } from '@/lib/retrack';\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, alias: { '@': path.join(root, 'src') }, logLevel: 'error' });
const R = await import(pathToFileURL(outfile).href);

const c = R.parseCandidates(readFileSync(candPath, 'utf8'));
const pos = JSON.parse(readFileSync(posPath, 'utf8'));
const anchors = [];
let missed = 0;
for (const [k, it] of Object.entries(pos.items || {})) {
  const t = Number(k);
  const frame = Math.round(t * c.pose_fps);
  if (frame < 0 || frame >= c.frames.length) continue;
  for (const [role, key] of [[0, 'p1'], [1, 'p2']]) {
    const p = it[key];
    if (p?.status !== 'visible' || !p.box) continue;
    const idx = R.nearestCandidate(c, frame, p.box.x + p.box.w / 2, p.box.y + p.box.h / 2);
    if (idx == null) { missed++; continue; }
    anchors.push({ frame, role, idx });
  }
}
const { skel, info } = R.retrack(c, anchors);
const name = path.basename(outPath, '.json');
writeFileSync(outPath, JSON.stringify({ video: name, video_name: name, pose_fps: c.pose_fps, frames: skel.frames, source: 'positions+candidates' }));
const tracked = [0, 1].map((r) => skel.frames.filter((f) => f.status?.[r] === 'tracked').length);
console.log(`${name}: アンカー ${anchors.length}（枠に人がいなかった ${missed}）/ 骨格のあるコマ ①${tracked[0]} ②${tracked[1]} / 全 ${skel.frames.length}`, info);
