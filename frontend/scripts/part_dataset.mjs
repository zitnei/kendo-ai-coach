// 打突の印（部位つき）ごとに、部位を見分けるための数字（src/lib/strikeFeatures.ts の partFeatures）を作る。
//   node scripts/part_dataset.mjs [出力.jsonl]
//   <KENDO_WORK>/strike_labels/*.json と <KENDO_WORK>/frames/<動画名>.json を読む。
//   打った人は、印の側（L/R）と、そのコマの二人の腰の左右から決める。部位: men / kote / dou（do も dou に）/ tsuki
// 学習と採点: py -3 backend/tools/cg_part_eval.py
import path from 'node:path';
import os from 'node:os';
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORK = process.env.KENDO_WORK || (process.platform === 'win32' ? 'C:\\kendo-temp' : path.join(os.homedir(), 'kendo-temp'));
const out = process.argv[2] || path.join(WORK, 'part_dataset.jsonl');
const entry = path.join(os.tmpdir(), 'kendo_pf_entry.ts');
const outfile = path.join(os.tmpdir(), 'kendo_pf_bundle.mjs');
writeFileSync(entry, `export { partFeatures, buildTrack, PART_FEATURE_NAMES } from '@/lib/strikeFeatures';\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, alias: { '@': path.join(root, 'src') }, logLevel: 'error' });
const M = await import(pathToFileURL(outfile).href);
const PART = { men: 'men', kote: 'kote', do: 'dou', dou: 'dou', tsuki: 'tsuki' };
const rows = [];
for (const f of readdirSync(path.join(WORK, 'strike_labels')).filter((x) => x.endsWith('.json')).sort()) {
  const L = JSON.parse(readFileSync(path.join(WORK, 'strike_labels', f), 'utf8'));
  const stem = path.basename(L.frames_file || L.video_name || f, '.json').replace(/\.(mp4|mov|MP4)$/, '');
  const fp = path.join(WORK, 'frames', stem + '.json');
  if (!existsSync(fp)) continue;
  const F = JSON.parse(readFileSync(fp, 'utf8'));
  const fps = F.pose_fps || L.pose_fps || 10;
  const T = [M.buildTrack(F.frames, 0, fps), M.buildTrack(F.frames, 1, fps)];
  let n = 0;
  for (const m of L.marks || []) {
    const part = PART[m.tech];
    if (!part) continue;
    const fr = Math.round(m.t * fps);
    if (fr < 0 || fr >= F.frames.length) continue;
    if (!T[0].present[fr] || !T[1].present[fr]) continue;          // 二人そろって写っているものだけ
    const left = T[0].hipX[fr] < T[1].hipX[fr] ? 0 : 1;
    const player = m.side === 'L' ? left : 1 - left;
    rows.push({ video: stem, t: m.t, part, kihon: m.kihon || null, f: M.partFeatures(F.frames, fps, player, fr, T) });
    n++;
  }
  console.log(`${stem.slice(0, 14).padEnd(14)} 部位つきの印 ${n}`);
}
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(out.replace(/\.jsonl$/, '') + '.features.json', JSON.stringify(M.PART_FEATURE_NAMES));
console.log(`→ ${out}（${rows.length}本）`);
