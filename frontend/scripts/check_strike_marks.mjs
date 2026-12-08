// 人が押した部位の印（src/lib/strikeMarks.ts）と、音からの打突の候補の確かめ。node scripts/check_strike_marks.mjs
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-marks-'));
const entry = path.join(dir, 'e.ts'), out = path.join(dir, 'b.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/strikeMarks.ts'))};\nexport { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};\nexport { soundStrikeFrames } from ${JSON.stringify(path.resolve('src/lib/soundStrikes.ts'))};
export * from ${JSON.stringify(path.resolve('src/lib/wazaKinds.ts'))};
export * from ${JSON.stringify(path.resolve('src/lib/wazaTrain.ts'))};
export { labelsFromMarks } from ${JSON.stringify(path.resolve('src/lib/strikeLabelSync.ts'))};`);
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

// 技: AI の見立て → 合ってる／ちがう → 選ぶ。外れのとき何が起きたか。つばぜり合いの確かめ
{
  ok(m.guessWaza({ cat: 'hiki', chance: null, renzoku: false, tech: null }).key === 'hiki', '下がりながら打った → 引き技');
  ok(m.guessWaza({ cat: 'shikake', chance: null, renzoku: true, tech: '面' }).key === 'nidan', '小手のすぐ後の面 → 二三段の技');
  ok(m.guessWaza({ cat: 'shikake', chance: 'debana', renzoku: false, tech: null }).key === 'debana', '相手の出頭 → 出ばな技');
  ok(m.guessWaza({ cat: 'oji', chance: null, renzoku: false, tech: '胴' }).key === 'kaeshi', '応じて胴 → 返し技');
  ok(m.guessWaza({ cat: 'shikake', chance: null, renzoku: false, tech: null, doubt: '鍔ぜり合いの最中で、引いて打っていない' }).key === 'tsuba', 'つばぜり合いの最中 → つばぜり合い');
  ok(m.guessWaza({ cat: 'shikake', chance: null, renzoku: false, tech: null }).key === 'ippon', 'それ以外 → 一本打ち');
  ok(m.WAZA.filter((w) => w.group === 'shikake').length === 7 && m.WAZA.filter((w) => w.group === 'oji').length === 5 && m.WAZA_BY_KEY.debana.group === 'oji', '仕掛け技7（一本打ちを足した）・応じ技5（出ばなは応じ技）');

  const k0 = { t: 3, player: 0 };
  let w = m.setWaza(m.emptyMarks(), k0, 'hiki', 'hiki');
  let q = m.applyMarks(ev, w);
  ok(q[0].waza === 'hiki' && q[0].wazaAi === 'hiki' && q.length === 4, '「合ってる」で技が付く（部位を決めなくてよい）');
  ok(m.countMarks(w).waza === 1 && m.countMarks(w).wazaAiOk === 1, '数: 確かめた1・AIのまま1');
  w = m.setWaza(w, k0, 'kaeshi', 'hiki'); q = m.applyMarks(ev, w);
  ok(q[0].waza === 'kaeshi' && q[0].wazaAi === 'hiki' && m.countMarks(w).wazaAiOk === 0, '「ちがう」で選び直すと AI の見立ても残る');
  w = m.setMark(w, k0, 'do'); ok(m.applyMarks(ev, w)[0].waza === 'kaeshi', '部位を決めても技は残る');
  w = m.setBy(w, k0, 1); ok(m.applyMarks(ev, w).find((e) => e.t === 3).waza === 'kaeshi', '打った選手を直しても技は残る');
  w = m.setWho(w, k0, 'both'); ok(m.applyMarks(ev, w).find((e) => e.t === 3 && !e.twin).waza === 'kaeshi', '相打ちにしても技は残る');
  w = m.setWho(w, k0, 0); ok(!('hit2' in w.marks[0]), '相打ちをやめたら、もう一方の当たりは消える');
  w = m.setWaza(w, k0, null, null); ok(!('waza' in w.marks[0]) && !('wazaAi' in w.marks[0]), 'もう一度押すと取り消し');
  w = m.setWaza(m.emptyMarks(), k0, 'ippon', 'ippon'); w = m.setWaza(w, k0, null, null); ok(w.marks.length === 0, '取り消したら印ごと消える');
  w = m.setWaza(m.emptyMarks(), k0, 'ippon', 'ippon'); w = m.setMark(w, k0, 'none'); ok(!('waza' in w.marks[0]), '「打っていない」にしたら技は消える');

  // 外れのとき
  let f = m.setFail(m.emptyMarks(), k0, 'blocked'); ok(f.marks.length === 0, '外れの印が無ければ、理由は付かない');
  f = m.setHit(m.emptyMarks(), k0, false); f = m.setFail(f, k0, 'blocked');
  ok(m.applyMarks(ev, f)[0].fail === 'blocked', '外れに理由を付けられる');
  f = m.setWaza(f, k0, 'hiki', 'hiki'); ok(m.applyMarks(ev, f)[0].fail === 'blocked', '技を決めても理由は残る');
  f = m.setHit(f, k0, true); ok(!('fail' in f.marks[0]) && m.applyMarks(ev, f)[0].fail === undefined, '当たりに変えたら理由は消える');
  let fa = m.addStrike(m.emptyMarks(), 4, 1, null); const id = fa.added[0].id;
  fa = m.setAddedHit(fa, id, false); fa = m.setAddedFail(fa, id, 'dodged'); fa = m.setAddedWaza(fa, id, 'nuki');
  let qa = m.applyMarks(ev, fa).find((e) => e.added);
  ok(qa.fail === 'dodged' && qa.waza === 'nuki', '足した打突にも技と理由を付けられる');
  fa = m.setAddedHit(fa, id, true); ok(!('fail' in fa.added[0]), '足した打突も、当たりにしたら理由は消える');

  // 正解データとして送る形
  const lab = m.labelsFromMarks(m.setFail(m.setWaza(m.setHit(m.emptyMarks(), k0, false), k0, 'kaeshi', 'hiki'), k0, 'beaten'), [], 10);
  ok(lab.length === 1 && lab[0].part === 'unknown' && lab[0].waza === 'kaeshi' && lab[0].wazaAi === 'hiki' && lab[0].fail === 'beaten' && lab[0].hit === false, '部位なしでも技を送る（部位は unknown）');
  ok(m.labelsFromMarks(m.setHit(m.emptyMarks(), k0, true), [], 10).length === 0, '技も部位も無ければ今までどおり送らない');

  // つばぜり合い
  let ts = m.setTsuba(m.emptyMarks(), 6, true);
  ok(m.tsubaMark(ts, 6.2) === true && m.countMarks(ts).tsuba === 1, 'つばぜり合いに「合ってる」');
  ts = m.setTsuba(ts, 6.1, false); ok(ts.tsuba.length === 1 && m.tsubaMark(ts, 6) === false, '「ちがう」に変えられる（同じ場面は1つ）');
  ts = m.setTsuba(ts, 6, null); ok(!('tsuba' in ts) && m.tsubaMark(ts, 6) === undefined, '取り消せる');
  ok(m.parseMarks(JSON.parse(JSON.stringify(m.setTsuba(m.emptyMarks(), 6, false)))).tsuba[0].ok === false, '保存して読み直せる');
}

// Colab へ書き出す・Colab の答えを読み込む
{
  const J = (x, y) => ({ x, y, visibility: 1 });
  const P = (x) => ({ nose: J(x, 0.3), left_shoulder: J(x + 0.03, 0.38), right_shoulder: J(x - 0.03, 0.38), left_hip: J(x + 0.02, 0.58), right_hip: J(x - 0.02, 0.58), left_wrist: J(x + 0.05, 0.45), right_wrist: J(x + 0.06, 0.44) });
  const fr = Array.from({ length: 100 }, () => ({ poses: [P(0.6), P(0.4)] }));   // ①が右・②が左
  let mk = m.setWaza(m.setHit(m.emptyMarks(), { t: 3, player: 0 }, false), { t: 3, player: 0 }, 'nuki', 'kaeshi');
  mk = m.setFail(mk, { t: 3, player: 0 }, 'dodged'); mk = m.setTsuba(mk, 6, true); mk = m.setMark(mk, { t: 8, player: 0 }, 'none');
  const evs = m.applyMarks(ev, mk, 10);
  const x = m.buildTrainExport({ title: '試合A', analysisId: 'a1', fps: 10, frames: fr, events: evs, marks: mk, guess: m.guessWaza, now: new Date(0) });
  ok(x.kind === 'kendo-waza-train' && x.video === '試合A' && x.strikes.length === 2, '書き出し: 「打っていない」は入れない（打突2本）');
  const s3 = x.strikes.find((q) => q.t === 3);
  ok(s3.waza === 'nuki' && s3.wazaAi === 'kaeshi' && s3.hit === false && s3.fail === 'dodged' && s3.striker === 0, '書き出し: 技・AIの見立て・外れ・理由・打った選手');
  ok(s3.strikerRight === true && s3.box && s3.box[0] < 0.4 && s3.box[2] > 0.6, '書き出し: 2人を囲む枠と、打った人が右にいること');
  const s5 = x.strikes.find((q) => q.t === 5);
  ok(s5.waza === null && s5.wazaAi === 'hiki', '書き出し: まだ確かめていない打突も、AIの見立てつきで入れる（Colab が答えを出すため）');
  ok(x.tsuba.length === 1 && x.tsuba[0].ok === true, '書き出し: つばぜり合いの確かめ');
  ok(m.buildTrainExport({ title: 'b', analysisId: 'b', fps: 10, frames: null, events: evs, marks: mk, guess: m.guessWaza }).strikes[0].box === null, '骨格が無ければ枠は null');
  ok(m.exportFileName('a/b:c') === 'a_b_c_技.json', 'ファイル名に使えない文字は _');

  ok(!m.parseWazaModel({ kind: 'x' }).ok && !m.parseWazaModel({ kind: 'kendo-waza-ai', preds: [{ t: 1, striker: 0, waza: 'zzz', prob: 1 }] }).ok, '形の違う答えは読まない');
  const r = m.parseWazaModel({ kind: 'kendo-waza-ai', video: '試合A', model: { name: '12-08', accuracy: 0.7, majority: 0.6 },
    preds: [{ t: 3.1, striker: 0, waza: 'debana', prob: 0.8 }, { t: 5, striker: 1, waza: 'harai', prob: 0.4 }] });
  ok(r.ok && r.model.preds.length === 2 && r.model.model.accuracy === 0.7, 'Colab の答えを読める');
  const q = m.applyMarks(ev, m.emptyMarks(), 10);
  const g3 = m.aiWaza(q.find((e) => e.t === 3), r.model), g5 = m.aiWaza(q.find((e) => e.t === 5), r.model), g8 = m.aiWaza(q.find((e) => e.t === 8), r.model);
  ok(g3.key === 'debana' && g3.src === 'model' && g3.sure === 'mid', '同じ打突（0.25秒以内・同じ選手）は学習したAIの答え');
  ok(g5.key === 'harai' && g5.sure === 'low', '自信が低ければ「低い」');
  ok(g8.key === 'ippon' && g8.src !== 'model', '答えが無い打突は決まりごとの見立て');
  const swapped = m.applyMarks(ev, m.setBy(m.emptyMarks(), { t: 3, player: 0 }, 1), 10).find((e) => e.t === 3);
  ok(m.aiWaza(swapped, r.model).src !== 'model', '打った選手を直したら、その選手の答えを使う（無ければ決まりごと）');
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
