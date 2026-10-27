import { build } from 'esbuild';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';

const entry = path.resolve('scripts/.gt-scorer-entry.ts');
const outfile = path.resolve('../backend/gt_scorer.bundle.js');
await writeFile(entry, `
import { readFileSync } from 'node:fs';
import { analyzeMatchBoth, STRIKE_TUNING } from '../src/lib/matchAnalysis';
import { scoreStrikes } from '../src/lib/gtScore';
const frames = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const labels = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const tuning = process.argv[4] ? JSON.parse(readFileSync(process.argv[4], 'utf8')) : {};
Object.assign(STRIKE_TUNING, tuning);
const fps = Number(frames.pose_fps) || 10;
const found = analyzeMatchBoth(frames.frames, fps);
const detected = found.left.strikes.map(x => ({...x, player: 0})).concat((found.right?.strikes || []).map(x => ({...x, player: 1})));
process.stdout.write(JSON.stringify(scoreStrikes(labels, detected, frames)));
`);
try {
  await build({ entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', logLevel: 'info' });
} finally {
  await rm(entry, { force: true });
}
