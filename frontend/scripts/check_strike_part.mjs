// 部位の判定（src/lib/strikePart.ts）の確かめ。node scripts/check_strike_part.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-part-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/strikePart.ts'))};\nexport { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));
let bad = 0; const ok = (c, name) => { console.log(`${c ? '  ok ' : '  NG '} ${name}`); if (!c) bad++; };

const J = (x, y) => ({ x, y, visibility: 1 });
// 相手（右に立つ）: 鼻0.30 肩0.38 腰0.58、手首は体の前 0.50 の高さ
const def = () => ({ nose: J(0.7, 0.30), left_shoulder: J(0.73, 0.38), right_shoulder: J(0.67, 0.38), left_hip: J(0.72, 0.58), right_hip: J(0.68, 0.58),
  left_elbow: J(0.66, 0.46), right_elbow: J(0.64, 0.46), left_wrist: J(0.62, 0.50), right_wrist: J(0.60, 0.50) });
const me = () => ({ nose: J(0.4, 0.30), left_shoulder: J(0.43, 0.38), right_shoulder: J(0.37, 0.38), left_hip: J(0.42, 0.58), right_hip: J(0.38, 0.58),
  left_wrist: J(0.46, 0.42), right_wrist: J(0.48, 0.40) });
/** tips: コマごとの剣先（null=取れない）。打つ人=0 */
const mk = (tips, opts = {}) => tips.map((tip) => ({ poses: [me(), opts.noDef ? null : def()], shinai: [tip ? { tip, grip: { x: 0.47, y: 0.41 } } : null, null] }));
const z = m.targetZones(def(), 0.4);
ok(['men', 'kote', 'do', 'tsuki'].every((p) => z.some((q) => q.part === p)), '相手の骨格から 面・小手・胴・突き垂れ の的ができる');
ok(m.targetZones({ nose: J(0.5, 0.3) }, null) === null, '肩・腰が無ければ的を作らない');

const swing = (end) => [null, { x: 0.5, y: 0.1 }, { x: 0.58, y: 0.15 }, end, end, null, null];
let j = m.judgePart(mk(swing({ x: 0.70, y: 0.24 })), 10, 0, 3);
ok(j.status === 'confirmed' && j.top === 'men', `面の上で止まる → 面で確定（${j.status} ${j.top} ${JSON.stringify(j.scores)}）`);
j = m.judgePart(mk(swing({ x: 0.61, y: 0.50 })), 10, 0, 3);
ok(j.top === 'kote' && j.status !== 'unknown', `相手の手首で止まる → 小手（${j.status} ${j.top} ${JSON.stringify(j.scores)}）`);
j = m.judgePart(mk([null, { x: 0.5, y: 0.2 }, { x: 0.58, y: 0.4 }, { x: 0.66, y: 0.52 }, { x: 0.66, y: 0.52 }, null, null].map((t) => t)), 10, 0, 3);
ok(j.top === 'do' || j.top === 'kote', `胴の横で止まる → 胴か小手の候補（${j.status} ${j.top} ${JSON.stringify(j.scores)}）`);
j = m.judgePart(mk(swing({ x: 0.55, y: 0.85 })), 10, 0, 3);
ok(j.status === 'unknown' && j.unknownReason === 'far' && j.top === null, 'どの的からも遠い → 不明（理由: 遠い）。無理に割り当てない');
j = m.judgePart(mk([null, null, null, null, null, null, null]), 10, 0, 3);
ok(j.status === 'unknown' && j.unknownReason === 'shinai_off' && j.shinaiConfidence === 0, '竹刀の先が無い → 不明（理由: 竹刀を見つける機能が動いていない）');
j = m.judgePart(mk([null, null, null, { x: 0.7, y: 0.24 }, null, null, null]), 10, 0, 3);
ok(j.status === 'unknown' && j.unknownReason === 'few_shinai', '竹刀の先が1コマだけ → 不明（1コマでは決めない）');
j = m.judgePart(mk(swing({ x: 0.70, y: 0.24 }), { noDef: true }), 10, 0, 3);
ok(j.status === 'unknown' && j.unknownReason === 'no_defender', '相手の骨格が無い → 不明（理由: 相手が取れていない）');
j = m.judgePart(mk(swing({ x: 0.70, y: 0.24 })), 10, 0, 3, { jumped: true });
ok(j.unknownReason === 'tracking_jump', '追跡の乗り換え前後 → 不明');
j = m.judgePart(mk([null, null, null, null, null, null, null]), 10, 0, 3, { hints: [{ t: 0.3, player: 0, scores: { men: 0.9, kote: 0.2 } }] });
ok(j.status === 'confirmed' && j.top === 'men' && j.second === 'kote' && j.source === 'image', '画像から読んだ点が渡されたら、それで決める');
j = m.judgePart(mk([null, null, null, null, null, null, null]), 10, 0, 3, { hints: [{ t: 0.3, player: 0, scores: { men: 0.55, kote: 0.5 } }] });
ok(j.status === 'estimated' && j.top === 'men' && j.unknownReason === 'ambiguous', '差が小さい → 推定候補（確定と区別）');
ok(j.attacker === 0 && j.defender === 1 && typeof j.t === 'number' && Array.isArray(j.evidence), '打つ人・相手・時刻・根拠が入っている');
// analyzeMatch: 竹刀が無い骨格では、打突は出ても tech は null・理由つき
const fr = []; for (let i = 0; i < 40; i++) { const a = me(), b = def(); const up = i >= 18 && i <= 20 ? 0.18 : 0.42; a.left_wrist.y = up; a.right_wrist.y = up; if (i === 21) { a.left_wrist.y = 0.3; a.right_wrist.y = 0.3; } fr.push({ poses: [a, b] }); }
const r = m.analyzeMatch(fr, 10, 0);
ok(r.strikes.length >= 1 && r.strikes.every((s) => s.tech === null && s.part?.unknownReason === 'shinai_off'), `竹刀なしの打突は 部位不明・理由つき（${r.strikes.length}本）`);
ok(r.bySimple.unknown === r.strikes.length && r.bySimple.do === 0, '拳の高さだけで「胴」とはしない');
console.log(bad ? `\n${bad} 件 NG` : '\nすべて ok'); process.exit(bad ? 1 : 0);
