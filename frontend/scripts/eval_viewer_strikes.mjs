// 試合ビューアに出す打突（骨格で見つけた打突）が、正解の打突とどのくらい合うかを測る。
// node scripts/eval_viewer_strikes.mjs <正解フォルダ> <動画フォルダ> <骨格フォルダ>
// 比べるもの: 骨格だけ / 骨格＋音（前後0.3秒に音の立ち上がり）/ 音だけ。0.4秒以内なら当たり。
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const [GT, VID, SKD] = process.argv.slice(2);
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-evalv-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};\nexport { audioOnsets } from ${JSON.stringify(path.resolve('src/lib/strikeCandidates.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { analyzeMatch, audioOnsets } = await import(pathToFileURL(out));

function levels(file) {
  const SR = 8000, raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { maxBuffer: 1 << 30 });
  const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2), step = SR / 100;
  const db = new Float32Array(Math.floor(pcm.length / step));
  for (let i = 0; i < db.length; i++) { let s = 0; for (let j = i * step; j < (i + 1) * step; j++) s += (pcm[j] / 32768) ** 2; db[i] = 20 * Math.log10(Math.sqrt(s / step) * 32768 + 1); }
  return db;
}
const match = (truth, cand, tol = 0.4) => {
  const used = new Set(); let hit = 0;
  for (const g of truth) {
    let best = -1, bd = 1e9;
    cand.forEach((c, i) => { const d = Math.abs(c - g); if (d <= tol && d < bd && !used.has(i)) { bd = d; best = i; } });
    if (best >= 0) { used.add(best); hit++; }
  }
  return { hit, n: cand.length, truth: truth.length, prec: cand.length ? hit / cand.length : 0, rec: truth.length ? hit / truth.length : 0 };
};
const pct = (x) => `${Math.round(x * 100)}%`;
const row = (name, r) => console.log(`  ${name.padEnd(10)} 候補 ${String(r.n).padStart(3)}  当たり ${String(r.hit).padStart(3)}  正確さ ${pct(r.prec).padStart(4)}  拾えた割合 ${pct(r.rec).padStart(4)}`);

const pairs = [['動画1', '03323a58-f721-46d4-b8b8-55a284a76c61'], ['動画3', '6b09e9c3-70d1-467c-a1ff-c2d31c4bb38e'], ['動画4', '929741f2-fa56-4ab4-bca2-24b587d51103']];
const tot = { sk: [0, 0, 0], both: [0, 0, 0], snd: [0, 0, 0] };
for (const [name, stem] of pairs) {
  const gtFile = readdirSync(GT).find((f) => f.startsWith(name + '_打突'));
  const gt = JSON.parse(readFileSync(path.join(GT, gtFile), 'utf8'));
  const truth = gt.marks.map((m) => m.t).sort((a, b) => a - b);
  const until = truth[truth.length - 1] + 2;   // 正解を付け終わった所まで
  const sk = JSON.parse(readFileSync(path.join(SKD, stem + '.json'), 'utf8'));
  const fps = sk.pose_fps || 10;
  const strikes = [0, 1].flatMap((k) => analyzeMatch(sk.frames, fps, k).strikes.map((s) => s.t)).filter((t) => t <= until).sort((a, b) => a - b);
  const ons = audioOnsets(levels(path.join(VID, stem + '.mp4')), 9, 0.5).filter((t) => t <= until);
  const both = strikes.filter((t) => ons.some((o) => Math.abs(o - t) <= 0.3));
  console.log(`${name}（正解の打突 ${truth.length}・${Math.round(until)}秒まで）`);
  const r1 = match(truth, strikes), r2 = match(truth, both), r3 = match(truth, ons);
  row('骨格だけ', r1); row('骨格＋音', r2); row('音だけ', r3);
  for (const [k, r] of [['sk', r1], ['both', r2], ['snd', r3]]) { tot[k][0] += r.hit; tot[k][1] += r.n; tot[k][2] += r.truth; }
}
console.log('合計');
for (const [k, name] of [['sk', '骨格だけ'], ['both', '骨格＋音'], ['snd', '音だけ']]) {
  const [h, n, t] = tot[k];
  row(name, { hit: h, n, prec: n ? h / n : 0, rec: t ? h / t : 0 });
}
