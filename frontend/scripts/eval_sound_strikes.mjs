// 試合ビューアの打突（音で確かめた候補）が、正解とどのくらい合うかを測る。
// node scripts/eval_sound_strikes.mjs <打突の印.json> <骨格フォルダ> <動画フォルダ>
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const [LAB, SKD, VID] = process.argv.slice(2);
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-snd-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};\nexport { audioOnsets } from ${JSON.stringify(path.resolve('src/lib/strikeCandidates.ts'))};\nexport { soundStrikeFrames, SOUND_STRIKE_RISE_DB } from ${JSON.stringify(path.resolve('src/lib/soundStrikes.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { analyzeMatch, audioOnsets, soundStrikeFrames, SOUND_STRIKE_RISE_DB } = await import(pathToFileURL(out));
const sets = JSON.parse(readFileSync(LAB, 'utf8').replace(/^﻿/, ''));
const by = new Map(); for (const s of sets) { const k = s.video_name.replace(/\.[^.]+$/, ''); if (!by.has(k) || by.get(k).marks.length < s.marks.length) by.set(k, s); }
function levels(file) {
  const SR = 8000, raw = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { maxBuffer: 1 << 30 });
  const pcm = new Int16Array(raw.buffer, raw.byteOffset, raw.length / 2), step = SR / 100;
  const db = new Float32Array(Math.floor(pcm.length / step));
  for (let i = 0; i < db.length; i++) { let s = 0; for (let j = i * step; j < (i + 1) * step; j++) s += (pcm[j] / 32768) ** 2; db[i] = 20 * Math.log10(Math.sqrt(s / step) * 32768 + 1); }
  return db;
}
const hipX = (p) => (p?.left_hip && p?.right_hip ? (p.left_hip.x + p.right_hip.x) / 2 : null);
const sideOf = (fr, f, r) => { for (let k = 0; k <= 5; k++) for (const g of [f - k, f + k]) { const a = hipX(fr[g]?.poses?.[0]), b = hipX(fr[g]?.poses?.[1]); if (a != null && b != null && a !== b) return (a < b) === (r === 0) ? 'L' : 'R'; } return null; };
const T = {}; const add = (k, v) => { T[k] = (T[k] || [0, 0, 0, 0, 0]).map((x, i) => x + v[i]); };
for (const [stem, set] of by) {
  const sk = JSON.parse(readFileSync(path.join(SKD, stem + '.json'), 'utf8')); const fps = sk.fps || 10, fr = sk.frames;
  const truth = [...set.marks].sort((a, b) => a.t - b.t); const until = truth[truth.length - 1].t + 2;
  const db = levels(path.join(VID, readdirSync(VID).find((f) => f.startsWith(stem))));
  const run = (name, list) => {
    const c = list.filter((s) => s.t <= until); const used = new Set(); let hit = 0, sideOk = 0, sideN = 0;
    for (const g of truth) {
      let b = -1, bd = 1e9; c.forEach((s, i) => { const d = Math.abs(s.t - g.t); if (d <= 0.4 && d < bd && !used.has(i)) { bd = d; b = i; } });
      if (b < 0) continue; used.add(b); hit++;
      const sd = sideOf(fr, c[b].frame, c[b].r); if (sd) { sideN++; if (sd === g.side) sideOk++; }
    }
    add(name, [hit, c.length, truth.length, sideOk, sideN]);
  };
  const old9 = audioOnsets(db, 9, 0.5);
  const sk0 = [0, 1].flatMap((r) => analyzeMatch(fr, fps, r).strikes.map((s) => ({ ...s, r })));
  run('今まで（骨格＋音9dB）', sk0.filter((s) => old9.some((o) => Math.abs(o - s.t) <= 0.3)));
  const ons = audioOnsets(db, SOUND_STRIKE_RISE_DB, 0.5); const sf = soundStrikeFrames(fr, fps, ons);
  const neu = [0, 1].flatMap((r) => analyzeMatch(fr, fps, r, null, sf.filter((x) => x.player === r).map((x) => x.frame), true).strikes.map((s) => ({ ...s, r })));
  run('新しい（音12dB＋打てる距離）', neu);
}
for (const [k, [h, n, t, so, sn]] of Object.entries(T)) console.log(`${k.padEnd(20)} 候補${String(n).padStart(4)} 当たり${String(h).padStart(4)} 正確さ ${(100 * h / n).toFixed(0)}% 拾えた ${(100 * h / t).toFixed(0)}%（正解 ${t}） どちらが打ったかの正しさ ${sn ? (100 * so / sn).toFixed(0) : '—'}%（${so}/${sn}）`);
