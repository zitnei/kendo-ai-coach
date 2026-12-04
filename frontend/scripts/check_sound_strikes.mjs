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

// ---- 左右なしの打突（snd_ev）と、人が押す「どちらが打ったか」 ----
{
  const e2 = path.join(dir, 'e2.ts'), o2 = path.join(dir, 'b2.mjs');
  await writeFile(e2, `export { soundEvents, soundEventThresholds } from ${JSON.stringify(path.resolve('src/lib/strikeScore.ts'))};\nexport { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};\nexport * from ${JSON.stringify(path.resolve('src/lib/strikeMarks.ts'))};\nexport { buildMatchEvents } from ${JSON.stringify(path.resolve('src/lib/matchEvents.ts'))};`);
  await build({ entryPoints: [e2], outfile: o2, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
  const m = await import(pathToFileURL(o2));
  assert.equal(m.soundEvents(mk(), 10), null);                 // 印が無ければ null
  assert.equal(m.soundEvents(fr, 10), null);                   // 左右ありの古い印だけでも null（今までの読み方）
  const f2 = mk();
  f2[0].snd_model = 'test'; f2[0].snd_thr = 0.4; f2[0].snd_ev_thr = 0.6;
  f2[20].snd_ev = 0.9; f2[20].snd = [0.2, 0.5];     // 見当は選手1
  f2[22].snd_ev = 0.7; f2[22].snd = [0.6, 0.1];     // 近いので1つにまとめる
  f2[40].snd_ev = 0.65; f2[40].snd = [0.3, 0.3];    // 同じなら選手0
  f2[60].snd_ev = 0.4; f2[60].snd = [0.4, 0.1];     // しきい値未満（候補を増やすと出る）
  assert.deepEqual(m.soundEvents(f2, 10).map((e) => [e.f, e.guess]), [[20, 1], [40, 0]]);
  assert.deepEqual(m.soundEventThresholds(f2), { normal: 0.6, more: 0.3 });
  // 1つの音は1本の打突。見当の付いた選手に入る
  assert.deepEqual(m.analyzeMatch(f2, 10, 0).strikes.map((s) => s.frame), [40]);
  assert.deepEqual(m.analyzeMatch(f2, 10, 1).strikes.map((s) => s.frame), [20]);
  assert.deepEqual(m.analyzeMatch(f2, 10, 0, null, null, false, { soundThr: 0.3 }).strikes.map((s) => s.frame), [40, 60]);

  const ev = m.buildMatchEvents({ left: m.analyzeMatch(f2, 10, 0), right: m.analyzeMatch(f2, 10, 1), frames: f2, fps: 10 }).filter((e) => e.kind === 'strike');
  const a = ev.find((e) => e.frame === 20), b = ev.find((e) => e.frame === 40);
  let k = m.emptyMarks();
  assert.ok(!m.applyMarks(ev, k).some((e) => e.sideSure));     // 押す前は未確認
  k = m.setWho(k, a, 0);                                       // 見当は②だが、人は①と押した
  let r = m.applyMarks(ev, k);
  assert.ok(r.find((e) => e.frame === 20).player === 0 && r.find((e) => e.frame === 20).sideSure);
  k = m.setWho(k, b, 0);                                       // 見当どおり①
  r = m.applyMarks(ev, k);
  assert.ok(r.find((e) => e.frame === 40).player === 0 && r.find((e) => e.frame === 40).sideSure);
  assert.equal(m.countMarks(k).sure, 2);
  k = m.setMark(k, a, 'men');                                  // 部位を押しても、確かめは残る
  r = m.applyMarks(ev, k);
  assert.ok(r.find((e) => e.frame === 20).sideSure && r.find((e) => e.frame === 20).userPart === 'men' && r.find((e) => e.frame === 20).player === 0);
  k = m.setWho(k, b, 'both');                                  // 相打ち → 2人ぶん出る
  r = m.applyMarks(ev, k).filter((e) => e.frame === 40);
  assert.deepEqual(r.map((e) => e.player).sort(), [0, 1]);
  assert.ok(r.every((e) => e.sideSure) && r.some((e) => e.twin));
  k = m.setWho(k, b, null);                                    // 取り消すと未確認に戻る
  assert.ok(!m.applyMarks(ev, k).find((e) => e.frame === 40).sideSure);
  k = m.setMark(k, b, 'none');                                 // 打っていない
  assert.ok(!m.applyMarks(ev, k).some((e) => e.frame === 40));
  console.log('ok: who struck');
}
