// 音と骨格の打突（サーバーがコマに付ける snd）の読み方を確かめる。 node scripts/check_sound_strikes.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-chks-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export { soundStrikePeaks, soundStrikeProb } from ${JSON.stringify(path.resolve('src/lib/strikeScore.ts'))};\nexport { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { soundStrikePeaks, soundStrikeProb, analyzeMatch } = await import(pathToFileURL(out));

const pose = (x) => ({ left_shoulder: { x, y: 0.4 }, right_shoulder: { x, y: 0.4 }, left_hip: { x, y: 0.6 }, right_hip: { x, y: 0.6 }, left_wrist: { x, y: 0.5 }, right_wrist: { x, y: 0.5 } });
const mk = () => Array.from({ length: 80 }, (_, i) => ({ poses: [pose(0.4), pose(0.6)], source_time_sec: i / 10 }));

// 印の無い分析は null（骨格だけの方法に戻る）
assert.equal(soundStrikePeaks(mk(), 0, 10), null);
assert.equal(soundStrikeProb(mk(), 0, 10), null);

const fr = mk();
fr[0].snd_model = 'test'; fr[0].snd_thr = 0.4;
fr[20].snd = [0.8, 0.1];      // 選手0の打突
fr[22].snd = [0.6, 0.1];      // 0.2秒後の弱い山は1つにまとめる
fr[40].snd = [0.3, 0.9];      // 選手1の打突（選手0はしきい値未満）
fr[60].snd = [0.25, 0.2];     // どちらもしきい値未満
assert.deepEqual(soundStrikePeaks(fr, 0, 10), [20]);
assert.deepEqual(soundStrikePeaks(fr, 1, 10), [40]);
assert.equal(soundStrikeProb(fr, 0, 21), 0.8);
assert.equal(soundStrikeProb(fr, 0, 70), 0);
// 試合の分析は、印があれば音の打突をそのまま使う
assert.deepEqual(analyzeMatch(fr, 10, 0).strikes.map((s) => s.frame), [20]);
assert.deepEqual(analyzeMatch(fr, 10, 1).strikes.map((s) => s.frame), [40]);
// 印はあるが打突なし → 0本（骨格の方法に戻らない）
const none = mk(); none[0].snd_model = 'test'; none[0].snd_thr = 0.4;
assert.equal(analyzeMatch(none, 10, 0).strikes.length, 0);
console.log('ok: sound strikes');
