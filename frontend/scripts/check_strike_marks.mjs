// 人が押した部位の印（src/lib/strikeMarks.ts）と、音からの打突の候補の確かめ。node scripts/check_strike_marks.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-marks-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/strikeMarks.ts'))};\nexport { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};\nexport { soundStrikeFrames } from ${JSON.stringify(path.resolve('src/lib/soundStrikes.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));
let bad = 0; const ok = (c, name) => { console.log(`${c ? '  ok ' : '  NG '} ${name}`); if (!c) bad++; };
const st = (t, player, cat = 'shikake') => ({ kind: 'strike', id: `s${player}-${t * 10}`, t, frame: t * 10, player, tech: null, name: '打突（部位は分からない）', cat, chance: null, renzoku: false, checks: { part: 'unknown', sound: 'ok', stop: 'no' } });
const ev = [st(3, 0), st(5, 1, 'hiki'), st(8, 0), { kind: 'tsuba', id: 't0', t: 6, end: 7.5 }];
let k = m.emptyMarks();
ok(m.applyMarks(ev, k).length === 4, '印が無ければそのまま');
k = m.setMark(k, ev[0], 'men');
let r = m.applyMarks(ev, k);
ok(r[0].userPart === 'men' && r[0].tech === '面' && r[0].name === '面' && r[0].checks.part === 'ok', '面と押したら、面になる');
k = m.setMark(k, ev[1], 'kote'); r = m.applyMarks(ev, k);
ok(r.find((e) => e.t === 5).name === '引き小手', '引き技は「引き小手」');
k = m.setMark(k, ev[2], 'none'); r = m.applyMarks(ev, k);
ok(!r.some((e) => e.t === 8) && r.length === 3, '「打っていない」は一覧から外れる');
ok(m.applyMarks(ev, k, 10, true).some((e) => e.t === 8 && e.userPart === 'none'), '外したものも、求めれば見られる');
k = m.setMark(k, { t: 3.1, player: 0 }, 'tsuki'); r = m.applyMarks(ev, k);
ok(r[0].userPart === 'tsuki' && r[0].name === '突き' && r[0].tech === null && k.marks.length === 3, '少しずれた時刻でも同じ打突として上書き（突きも選べる）');
k = m.setMark(k, ev[0], null);
ok(m.applyMarks(ev, k)[0].userPart === undefined, 'もう一度押すと取り消し');
k = m.addStrike(k, 12.34, 1, null); r = m.applyMarks(ev, k);
const a = r.find((e) => e.added);
ok(a && a.t === 12.3 && a.player === 1 && a.tech === null, '見逃した打突を足せる');
k = m.setAddedPart(k, a.id, 'do');
ok(m.applyMarks(ev, k).find((e) => e.added).name === '胴', '足した打突にも部位を付けられる');
k = m.setBy(k, ev[1], 0); r = m.applyMarks(ev, k);
const sw = r.find((e) => e.t === 5);
ok(sw.player === 0 && sw.autoPlayer === 1 && sw.userPart === 'kote', '打った選手を直しても、部位の印は残る');
k = m.setMark(k, { t: 5, player: 1 }, 'men');
ok(m.applyMarks(ev, k).find((e) => e.t === 5).player === 0 && m.applyMarks(ev, k).find((e) => e.t === 5).userPart === 'men', '選手を直したあとに部位を変えても、選手はそのまま');
const c = m.countMarks(k);
ok(c.decided === 2 && c.rejected === 1 && c.added === 1, `数（決めた${c.decided}・外した${c.rejected}・足した${c.added}）`);
ok(m.parseMarks(JSON.parse(JSON.stringify(k))).marks.length === k.marks.length && m.parseMarks(null).marks.length === 0, '保存して読み直せる・壊れていれば空');
k = m.removeAdded(k, a.id); ok(k.added.length === 0, '足した打突を消せる');

// 当たり／外れ
{
  let h = m.emptyMarks();
  h = m.setHit(h, ev[0], false);
  let q = m.applyMarks(ev, h);
  ok(q[0].hit === false && q[0].userPart === undefined && q.length === 4, '部位を決めなくても「外れ」を付けられる（一覧には残る）');
  h = m.setMark(h, ev[0], 'men'); q = m.applyMarks(ev, h);
  ok(q[0].hit === false && q[0].userPart === 'men', '部位を決めても「外れ」は残る');
  h = m.setHit(h, ev[0], true); ok(m.applyMarks(ev, h)[0].hit === true && h.marks.length === 1, '「当たり」に変えられる');
  h = m.setWho(h, ev[0], 'both'); q = m.applyMarks(ev, h);
  ok(q.filter((e) => e.t === 3).length === 2 && q.find((e) => e.t === 3 && !e.twin).hit === true && q.find((e) => e.twin).hit === undefined, '相打ちにしても印は残り、もう一方はまだ決めていない');
  h = m.setHit(h, ev[0], false, true); q = m.applyMarks(ev, h);
  ok(q.find((e) => e.twin).hit === false && q.find((e) => e.t === 3 && !e.twin).hit === true, '相打ちは選手ごとに当たり／外れを決められる');
  const c = m.countMarks(h); ok(c.hit === 1 && c.miss === 1, '当たり・外れの数');
  h = m.setBy(h, ev[0], 1); ok(h.marks[0].hit === true, '打った選手を直しても印は残る');
  h = m.setHit(h, ev[0], null); ok(m.applyMarks(ev, h).find((e) => e.t === 3 && !e.twin).hit === undefined, 'もう一度押すと取り消し');
  h = m.setHit(m.emptyMarks(), ev[2], true); h = m.setHit(h, ev[2], null); ok(h.marks.length === 0, '取り消したら印ごと消える');
  h = m.setHit(m.emptyMarks(), ev[2], true); h = m.setMark(h, ev[2], 'none'); ok(h.marks[0].hit === undefined && !m.applyMarks(ev, h).some((e) => e.t === 8), '「打っていない」にしたら当たりの印は消える');
  h = m.setHit(h, ev[2], false); ok(m.applyMarks(ev, h).some((e) => e.t === 8 && e.hit === false), '「打っていない」のあとに外れを付けたら一覧に戻る');
  h = m.addStrike(m.emptyMarks(), 4, 1, 'men'); h = m.setAddedHit(h, h.added[0].id, true);
  ok(m.applyMarks(ev, h).find((e) => e.added).hit === true, '足した打突にも付けられる');
  h = m.setAddedHit(h, h.added[0].id, null); ok(!('hit' in h.added[0]), '足した打突の印を取り消せる');
}

// 音からの候補: 二人が向かい合って立つだけ（骨格の動きでは打突0本）でも、音のコマを渡せば候補になる
const J = (x, y) => ({ x, y, visibility: 1 });
const P = (x) => ({ nose: J(x, 0.3), left_shoulder: J(x + 0.03, 0.38), right_shoulder: J(x - 0.03, 0.38), left_hip: J(x + 0.02, 0.58), right_hip: J(x - 0.02, 0.58), left_wrist: J(x + 0.05, 0.45), right_wrist: J(x + 0.06, 0.44) });
const fr = Array.from({ length: 60 }, (_, i) => { const a2 = P(0.4), b = P(0.6); if (i === 30) { b.left_wrist.x -= 0.06; b.right_wrist.x -= 0.06; } return { poses: [a2, b] }; });
ok(m.analyzeMatch(fr, 10, 1).strikes.length === 0, '骨格の動きだけでは打突0本');
const sf = m.soundStrikeFrames(fr, 10, [3.0]);
ok(sf.length === 1 && sf[0].player === 1 && sf[0].frame === 30, '音のコマで、手首が速く動いた方を打った選手の目安にする');
const s1 = m.analyzeMatch(fr, 10, 1, null, [30], true).strikes;
ok(s1.length === 1 && s1[0].frame === 30 && s1[0].tech === null, '音のコマを渡すと打突の候補になる（部位は不明のまま）');
const alone = fr.map((f) => ({ poses: [null, f.poses[1]] }));
ok(m.analyzeMatch(alone, 10, 1, null, [30], true).strikes.length === 0, '相手が写っていなければ、音がしても打突にしない');
ok(m.analyzeMatch(fr, 10, 1, null, null).strikes.length === 0, '音を渡さなければ今までと同じ');
console.log(bad ? `\n${bad} 件 NG` : '\nすべて ok'); process.exit(bad ? 1 : 0);
