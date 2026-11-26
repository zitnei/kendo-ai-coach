// 打突の候補とその特徴（src/lib/strikeScore.ts と同じ計算）を書き出す。学習（strike_detect.py）に使う。
//
//   node scripts/dump_strike_candidates.mjs <骨格フォルダ> <出力.json> [CGの場面.json ...]
//
// 骨格フォルダ: アプリと同じ形の <動画名>.json（{frames}）。CGの場面: scene_pose.py の出力。
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const [SKD, OUT, ...CG] = process.argv.slice(2);
if (!SKD || !OUT) { console.error('使い方: node scripts/dump_strike_candidates.mjs <骨格フォルダ> <出力.json> [CG.json ...]'); process.exit(1); }
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-dumpc-'));
const entry = path.join(dir, 'e.ts'), bundle = path.join(dir, 'b.mjs');
await writeFile(entry, `export { strikeCandidates, STRIKE_FEATURE_NAMES_V2 } from ${JSON.stringify(path.resolve('src/lib/strikeScore.ts'))};`);
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { strikeCandidates, STRIKE_FEATURE_NAMES_V2 } = await import(pathToFileURL(bundle));

const real = [];
for (const fn of readdirSync(SKD).filter((f) => f.endsWith('.json'))) {
  const frames = JSON.parse(readFileSync(path.join(SKD, fn), 'utf8')).frames;
  for (const r of [0, 1]) for (const c of strikeCandidates(frames, r)) real.push({ video: fn.slice(0, -5), r, frame: c.frame, x: c.x });
}
const cg = [];
for (const p of CG) {
  for (const c of JSON.parse(readFileSync(p, 'utf8'))) {
    for (const r of [0, 1]) for (const k of strikeCandidates(c.frames, r)) cg.push({ clip: c.clip, kind: c.kind, who: r, x: k.x });
    if (c.ref_frames) for (const k of strikeCandidates(c.ref_frames, 0)) cg.push({ clip: c.clip, kind: c.kind, who: 'ref', x: k.x });
  }
}
writeFileSync(OUT, JSON.stringify({ names: STRIKE_FEATURE_NAMES_V2, real, cg }));
console.log('実データの候補', real.length, 'CGの候補', cg.length);
