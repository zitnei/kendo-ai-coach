// 基本技のお手本（src/data/kihonTemplate.json）と比べる仕組みを確かめる。
//   1) お手本の形そのものと比べると、近さは 100 になる
//   2) 形をわざとずらすと（振りかぶりを小さく）、近さが下がり「振りかぶりが小さい」が出る
//   3) 骨格のコマ（10コマ/秒）から打突を見つけて比べる流れが、エラーなく結果を返す
// 使い方: node scripts/check_kihon_template.mjs
import path from 'node:path';
import os from 'node:os';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(os.tmpdir(), 'kendo_kihon_entry.ts');
const outfile = path.join(os.tmpdir(), 'kendo_kihon_bundle.mjs');
writeFileSync(entry, `export { compareWithKihonStrike, kihonStats } from '@/lib/kihonTemplate';\nexport { compareStrike, LEN } from '@/lib/masterCompare';\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile, alias: { '@': path.join(root, 'src') }, logLevel: 'error' });
const M = await import(pathToFileURL(outfile).href);
const tpl = JSON.parse(readFileSync(path.join(root, 'src/data/kihonTemplate.json'), 'utf8'));

let fail = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'OK ' : 'NG '} ${msg}`); if (!cond) fail++; };

ok(tpl.strikes.length >= 9, `お手本の打突 ${tpl.strikes.length} 本`);
for (const s of tpl.strikes) {
  ok(s.form.length === M.LEN && s.form.every((r) => r.length === 6), `${s.id}: 形の流れが ${M.LEN}×6`);
  const r = M.compareStrike(s.form, M.kihonStats(s), 0, null);
  ok(r.score === 100 && r.issues.length === 0, `${s.id}: お手本どうしの近さ ${r.score}`);
}
const men = tpl.strikes.find((s) => s.part === 'men');
const small = men.form.map((row, i) => row.map((v, k) => (k === 0 && v != null && i >= 5 && i <= 9 ? v - 0.6 : v)));
const r2 = M.compareStrike(small, M.kihonStats(men), 0, null);
ok(r2.score < 100 && r2.issues.some((x) => x.key === 'small_furikaburi'), `振りかぶりを小さくした面: 近さ ${r2.score}、直し所 ${r2.issues.map((x) => x.key).join(',')}`);

// 骨格のコマ: 2人が構えて、右の人が面を打つ（大きく振りかぶって前へ出る）
const J = (x, y) => ({ x, y, z: 0, visibility: 0.99 });
function person(cx, up, lunge, face) {
  const hip = cx + lunge * face;
  return {
    nose: J(hip + 0.01 * face, 0.30), left_shoulder: J(hip, 0.36), right_shoulder: J(hip, 0.36),
    left_elbow: J(hip + 0.05 * face, 0.42 - up * 0.12), right_elbow: J(hip + 0.05 * face, 0.42 - up * 0.12),
    left_wrist: J(hip + 0.09 * face, 0.47 - up * 0.25), right_wrist: J(hip + 0.09 * face, 0.47 - up * 0.25),
    left_hip: J(hip, 0.55), right_hip: J(hip, 0.55), left_knee: J(hip, 0.68), right_knee: J(hip, 0.68),
    left_ankle: J(hip - 0.04 * face, 0.80), right_ankle: J(hip + 0.04 * face, 0.80),
  };
}
const frames = [];
for (let t = 0; t < 60; t++) {
  const k = t - 30;
  const up = k < -6 ? 0 : k < 0 ? (k + 6) / 6 : k < 3 ? 1 - k / 3 : 0;
  const lunge = k < -4 ? 0 : k < 2 ? (k + 4) / 6 * 0.08 : 0.08;
  const a = person(0.35, 0, 0, 1), b = person(0.65, up, lunge, -1);
  frames.push({ ...a, poses: [a, b] });
}
const res = M.compareWithKihonStrike(frames, 1, men);
ok(res === null || (typeof res.overall === 'number' && res.strikes.length >= 1), `骨格から比べる流れ: ${res ? `${res.strikes.length}本、近さ ${res.overall}` : '打突なし（エラーではない）'}`);
console.log(fail ? `\n${fail} 件だめ` : '\nすべてOK');
process.exit(fail ? 1 : 0);
