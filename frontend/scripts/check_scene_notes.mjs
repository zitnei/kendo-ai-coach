// 骨格が見えない場面に人が入れる「何が起きていたか」（src/lib/sceneNotes.ts）の確かめ。node scripts/check_scene_notes.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-scenes-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/sceneNotes.ts'))};\nexport * from ${JSON.stringify(path.resolve('src/lib/strikeMarks.ts'))};\nexport { labelsFromMarks } from ${JSON.stringify(path.resolve('src/lib/strikeLabelSync.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));
let bad = 0; const ok = (c, name) => { console.log(`${c ? '  ok ' : '  NG '} ${name}`); if (!c) bad++; };

// 骨格: 0〜1.9秒は2人とも見える、2.0〜3.9秒は重なり（clinch）、4.0秒〜は見える。①は 5.0〜5.1秒だけ一瞬見失う
const J = ['nose', 'left_shoulder', 'right_shoulder', 'left_elbow', 'right_elbow', 'left_wrist', 'right_wrist', 'left_hip', 'right_hip', 'left_knee', 'right_knee', 'left_ankle', 'right_ankle'];
const pose = (x) => Object.fromEntries(J.map((j, i) => [j, { x: x + i * 0.001, y: 0.3 + i * 0.03, visibility: 0.9 }]));
const frames = Array.from({ length: 70 }, (_, i) => {
  const t = i / 10;
  if (t >= 2 && t < 4) return { source_time_sec: t, poses: [null, null], status: ['clinch', 'clinch'] };
  if (t >= 5 && t < 5.2) return { source_time_sec: t, poses: [null, pose(0.6)], status: ['undetected', 'tracked'] };
  return { source_time_sec: t, poses: [pose(0.3), pose(0.6)], status: ['tracked', 'tracked'] };
});
const r = m.hiddenRunAt(frames, 0, 30, 10);
ok(r && r.from === 20 && r.to === 39, `重なりの場面をひとまとまりで取る（${JSON.stringify(r)}）`);
ok(m.hiddenRunAt(frames, 0, 10, 10) === null, '見えているコマでは場面にしない');
ok(m.hiddenRunAt(frames, 0, 50, 10) === null, '0.2秒の一瞬の見失いは場面にしない');
ok(Math.abs(m.frameSec(frames, 25, 10) - 2.5) < 1e-9, 'コマの秒は source_time_sec を使う');

let sc = m.setScene([], { player: 0, from: 2, to: 3.9, state: 'tsuba' });
ok(sc.length === 1 && sc[0].state === 'tsuba' && !sc[0].tech, 'つば競りを入れられる');
sc = m.setScene(sc, { player: 0, from: 2, to: 3.9, state: 'strike', tech: 'hiki_men', t: 3.47 });
ok(sc.length === 1 && sc[0].state === 'strike' && sc[0].tech === 'hiki_men' && sc[0].t === 3.5, '同じ場面に入れ直すと置きかわる（時刻は0.1秒にまるめる）');
ok(m.sceneLabel(sc[0]) === '打った・引き面', `説明（${m.sceneLabel(sc[0])}）`);
const out1 = m.setScene([], { player: 1, from: 2, to: 3.9, state: 'strike', tech: 'kote', t: 9 });
ok(out1[0].t === 3.9, '打った時刻が場面の外なら、場面の中に収める');
sc = m.setScene(sc, { player: 1, from: 2, to: 3.9, state: 'jogai', memo: '  押し出された  ' });
ok(sc.length === 2 && sc.find((x) => x.player === 1).memo === '押し出された', '選手ごとに別に入れられる・メモの前後の空白は消す');
ok(m.setScene([], { player: 0, from: 1, to: 2, state: 'other', memo: 'あ'.repeat(100) })[0].memo.length === m.MEMO_MAX, 'メモは60文字まで');
ok(m.noteFor(sc, 0, 2.5, 2.6)?.tech === 'hiki_men' && m.noteFor(sc, 0, 4.5, 5) === null, '場面の入力を探せる');

let mk = { ...m.emptyMarks(), scenes: sc };
const saved = m.parseMarks(JSON.parse(JSON.stringify(mk)));
ok(saved.scenes.length === 2 && saved.scenes[0].tech === 'hiki_men', '保存して読み直せる');
ok(m.parseMarks({ marks: [], added: [], scenes: [{ id: 'x', from: 1, to: 2, player: 3, state: 'tsuba' }, { id: 'y', from: 1, to: 2, player: 0, state: 'fly' }, { id: 'z', from: 1, to: 2, player: 0, state: 'strike', tech: '<b>' }] }).scenes?.length === 1,
  '壊れた・知らない入力は捨てる（知らない技の名前は残さない）');
ok(m.parseMarks({ marks: [], added: [] }).scenes === undefined, '入力が無い古い記録はそのまま読める');

const ev = m.applyMarks([], mk, 10);
ok(ev.length === 1 && ev[0].fromScene && ev[0].name === '引き面' && ev[0].cat === 'hiki' && ev[0].userPart === 'men' && ev[0].player === 0 && ev[0].t === 3.5,
  '「打った」は打突の一覧に技の名前で出る（つば競り・場外は打突にしない）');
const unk = m.applyMarks([], { ...m.emptyMarks(), scenes: m.setScene([], { player: 1, from: 2, to: 3, state: 'strike', tech: 'unknown', t: 2.5 }) }, 10);
ok(unk[0].name === '打突（技は分からない）' && unk[0].userPart === undefined, '技が分からないときは部位なしの打突');
ok(m.countMarks(mk).scenes === 2, '入力の数を数える');

const labels = m.labelsFromMarks(mk, frames, 10);
ok(labels.length === 1 && labels[0].part === 'men' && labels[0].striker === 0 && labels[0].added === true && Array.isArray(labels[0].pose), '部位の分かる「打った」は正解データとして送る');
ok(m.labelsFromMarks({ ...m.emptyMarks(), scenes: m.setScene([], { player: 0, from: 2, to: 3, state: 'strike', tech: 'unknown' }) }, frames, 10).length === 0, '技が分からないものは送らない');

mk = { ...mk, scenes: m.removeScene(mk.scenes, mk.scenes[0].id) };
ok(mk.scenes.length === 1 && m.applyMarks([], mk, 10).length === 0, '入力を消せる');

console.log(bad ? `\nNG ${bad}件` : '\nすべて ok');
process.exit(bad ? 1 : 0);
