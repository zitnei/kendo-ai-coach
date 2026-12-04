// アプリが出す打突（analyzeMatch）を、正解の打突（選手ごと）と比べる。
//   node scripts/eval_app_strikes.mjs <strike_labels.json> <骨格フォルダ> [骨格フォルダ2 …]
// 骨格フォルダ: アプリと同じ形の <動画名>.json（{frames}）。0.5秒以内・同じ選手なら当たり。
// 音と骨格の打突（strike_sound.py）を測るときは、tools/train_strike_sound.py --dump で
// 「その動画を外して学習した印」を付けた骨格フォルダを渡す（学習に使った動画で測らないため）。
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const [LAB, ...DIRS] = process.argv.slice(2);
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-evala-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { analyzeMatch } = await import(pathToFileURL(out));

const TECH = ['men', 'kote', 'do', 'kotemen', 'tsuki'];
const latest = {};
for (const l of JSON.parse(readFileSync(LAB, 'utf8').replace(/^\uFEFF/, ''))) if (!latest[l.video_name] || l.marks.length >= latest[l.video_name].marks.length) latest[l.video_name] = l;
const hipX = (p) => { const a = p?.left_hip, b = p?.right_hip; return a && b ? (a.x + b.x) / 2 : null; };
const timeOf = (frames, i) => frames[i]?.source_time_sec ?? i / 10;
function sideIndex(frames, t, side) {
  let i = 0, bd = 1e9; frames.forEach((f, k) => { const d = Math.abs(timeOf(frames, k) - t); if (d < bd) { bd = d; i = k; } });
  for (let k = 0; k < 6; k++) for (const j of [i - k, i + k]) {
    const ps = frames[j]?.poses; const a = hipX(ps?.[0]), b = hipX(ps?.[1]);
    if (a != null && b != null) { const left = a < b ? 0 : 1; return side === 'L' ? left : 1 - left; }
  }
  return null;
}
function match(truth, cand, tol = 0.5) {
  const used = new Set(); let hit = 0;
  for (const g of truth) { let best = -1, bd = 1e9; cand.forEach((c, i) => { const d = Math.abs(c - g); if (d <= tol && d < bd && !used.has(i)) { bd = d; best = i; } }); if (best >= 0) { used.add(best); hit++; } }
  return hit;
}
for (const D of DIRS) {
  let found = 0, outN = 0, total = 0, evFound = 0, evOut = 0;
  for (const [vn, l] of Object.entries(latest)) {
    const file = path.join(D, vn.replace(/\.[^.]+$/, '') + '.json');
    if (!existsSync(file)) continue;
    const sk = JSON.parse(readFileSync(file, 'utf8')), frames = sk.frames, fps = sk.pose_fps || 10;
    const marks = l.marks.filter((m) => TECH.includes(m.tech)); total += marks.length;
    const until = Math.max(...marks.map((m) => m.t)) + 2;
    const gts = [[], []];
    for (const m of marks) { const r = sideIndex(frames, m.t, m.side); if (r != null) gts[r].push(m.t); }
    let f = 0, o = 0; const allT = [];
    for (const r of [0, 1]) {
      const st = analyzeMatch(frames, fps, r).strikes.map((s) => timeOf(frames, s.frame ?? Math.round(s.t * fps))).filter((t) => t <= until);
      f += match(gts[r].sort((a, b) => a - b), st); o += st.length; allT.push(...st);
    }
    console.log(`  ${vn.slice(0, 12)}  見つけた ${String(f).padStart(2)}/${marks.length}  出した ${o}`);
    found += f; outN += o;
    // 左右を問わない（人が左右を押して決める形の数字）。0.4秒以内なら当たり
    evFound += match(marks.map((m) => m.t).sort((a, b) => a - b), allT.sort((a, b) => a - b), 0.4); evOut += allT.length;
  }
  console.log(`${path.basename(D)}: 見つけた ${found}/${total}（${Math.round(100 * found / total)}%）  出した ${outN}  そのうち正しい ${Math.round(100 * found / Math.max(1, outN))}%`);
  console.log(`${path.basename(D)}（左右を問わない）: 見つけた ${evFound}/${total}（${Math.round(100 * evFound / total)}%）  出した ${evOut}  そのうち正しい ${Math.round(100 * evFound / Math.max(1, evOut))}%`);
}
