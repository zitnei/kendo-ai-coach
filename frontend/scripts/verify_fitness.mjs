// 新体力テストの採点（src/lib/fitnessTest.ts）が、文部科学省の表どおりかを確かめる。
//
//   node scripts/verify_fitness.mjs
//
// 1. 各列の数字が一方向に並んでいるか（写し間違いの検出）
// 2. すべての境目で点数が正しく切り替わるか（例: 5'16" は9点、5'17" は8点）
// 3. 総合評価・体力年齢の境目
// 4. 記録のまとめ方（握力の平均、切り上げ・切り捨て）
// 5. 表の数字を JSON に書き出す（PDF の文字と突き合わせるため）
import { build } from 'esbuild';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(mkdtempSync(join(tmpdir(), 'fitness-')), 'fitnessTest.mjs');
await build({
  entryPoints: [join(here, '..', 'src', 'lib', 'fitnessTest.ts')],
  outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'error',
});
const F = await import(pathToFileURL(out).href);

let fails = 0, checks = 0;
const ok = (cond, msg) => { checks++; if (!cond) { fails++; console.log('  NG', msg); } };

const STEP = { sprint50: 0.1 };           // 50m走だけ 0.1 秒刻み、他は整数刻み
const round1 = (x) => Math.round(x * 10) / 10;

// ---- 1・2. 項目別得点表 ----
for (const band of ['child', 'youth', 'adult']) {
  for (const sex of ['male', 'female']) {
    const table = F.SCORE_TABLES[band][sex];
    for (const [key, th] of Object.entries(table)) {
      const def = F.ITEM_DEFS[key];
      const lower = def.lowerIsBetter;
      const step = STEP[key] ?? 1;
      const where = `${band}/${sex}/${def.label}`;
      ok(th.length === 9, `${where}: 境目が9個ではない`);
      for (let i = 1; i < th.length; i++) {
        ok(lower ? th[i] > th[i - 1] : th[i] < th[i - 1], `${where}: ${10 - i}点の境目 ${th[i]} が並びに合わない（前 ${th[i - 1]}）`);
      }
      for (let i = 0; i < th.length; i++) {
        const s = 10 - i;
        const at = th[i];
        const beyond = lower ? round1(at + step) : round1(at - step);
        ok(F.scoreItem(band, sex, key, at) === s, `${where}: ${at} が ${s}点にならない（${F.scoreItem(band, sex, key, at)}）`);
        ok(F.scoreItem(band, sex, key, beyond) === s - 1, `${where}: ${beyond} が ${s - 1}点にならない（${F.scoreItem(band, sex, key, beyond)}）`);
      }
    }
  }
}

// ---- 3. 総合評価 ----
for (const band of ['child', 'youth', 'adult']) {
  for (const row of F.GRADE_TABLES[band]) {
    const [a, b, c, d] = row.mins;
    ok(a > b && b > c && c > d, `${band} ${row.from}〜${row.to}歳: A>B>C>D の並びでない`);
    for (const age of [row.from, row.to]) {
      const g = (tot) => F.gradeFor(band, age, tot);
      ok(g(a) === 'A' && g(a - 1) === 'B', `${band} ${age}歳: A/B の境目 ${a}`);
      ok(g(b) === 'B' && g(b - 1) === 'C', `${band} ${age}歳: B/C の境目 ${b}`);
      ok(g(c) === 'C' && g(c - 1) === 'D', `${band} ${age}歳: C/D の境目 ${c}`);
      ok(g(d) === 'D' && g(d - 1) === 'E', `${band} ${age}歳: D/E の境目 ${d}`);
    }
  }
}
ok(F.fitnessAgeFor('adult', 46) === '20歳〜24歳' && F.fitnessAgeFor('adult', 45) === '25歳〜29歳', '体力年齢 46/45');
ok(F.fitnessAgeFor('adult', 25) === '60歳〜64歳' && F.fitnessAgeFor('adult', 24) === '65歳〜69歳', '体力年齢 25/24');
ok(F.fitnessAgeFor('adult', 20) === '70歳〜74歳' && F.fitnessAgeFor('adult', 19) === '75歳〜79歳', '体力年齢 20/19');
ok(F.fitnessAgeFor('youth', 60) === null, '12〜19歳に体力年齢は出さない');

// ---- 年齢の区分 ----
ok(F.bandForAge(5) === null && F.bandForAge(6) === 'child' && F.bandForAge(11) === 'child', '6〜11歳');
ok(F.bandForAge(12) === 'youth' && F.bandForAge(19) === 'youth', '12〜19歳');
ok(F.bandForAge(20) === 'adult' && F.bandForAge(64) === 'adult' && F.bandForAge(65) === null, '20〜64歳');

// ---- 4. 記録のまとめ方 ----
ok(F.gripRecord(40.9, 38, 35, 36.2) === 38, '握力: 右40（40.9切捨て）・左36 → 平均38');
ok(F.gripRecord(41, 0, 36, 0) === 39 && F.gripRecord(40, 0, 35, 0) === 38, '握力: 38.5 は四捨五入で39、37.5 は38');
ok(F.gripRecord(40, null, null, null) === null, '握力: 片手だけでは出さない');
ok(F.sprintRecord(7.51) === 7.6 && F.sprintRecord(7.5) === 7.5, '50m走: 1/10秒未満は切り上げ');
ok(F.timeRecord(5, 16.2) === 317 && F.timeRecord(5, 16) === 316, '持久走: 秒未満は切り上げ');
ok(F.scoreItem('youth', 'male', 'endurance', F.timeRecord(5, 16)) === 9, "持久走: 5'16\" は9点");
ok(F.scoreItem('youth', 'male', 'endurance', F.timeRecord(5, 16.2)) === 8, "持久走: 5'16\"2 は切り上げて 5'17\" → 8点");
ok(F.bestOfTwo(45.8, 44, true) === 45, '長座体前屈: 2回のよい方・cm未満切り捨て');

// ---- まとめて採点（例） ----
const ex = F.evaluateFitness({
  sex: 'male', age: 15, cardio: 'endurance',
  records: { grip: 38, situp: 25, sitreach: 44, sidestep: 49, endurance: t(6, 22), sprint50: 7.5, jump: 218, handball: 25 },
});
ok(ex && ex.complete && ex.total === 48 && ex.grade === 'C' && ex.score100 === 60, `例: 15歳男子 全項目6点 → 合計48・C・60点（${ex && [ex.total, ex.grade, ex.score100]}）`);
const part = F.evaluateFitness({ sex: 'female', age: 30, cardio: 'walk', records: { grip: 31 } });
ok(part && !part.complete && part.grade === null && part.score100 === null && part.missing.length === 5, '足りない項目があれば総合評価を出さない');
ok(F.evaluateFitness({ sex: 'male', age: 70, cardio: 'walk', records: {} }) === null, '65歳以上は対象外');
function t(m, s) { return m * 60 + s; }

// ---- 5. 表を書き出す（FITNESS_JSON に書き出し先を指定したときだけ）----
if (process.env.FITNESS_JSON) {
  writeFileSync(process.env.FITNESS_JSON,
    JSON.stringify({ score: F.SCORE_TABLES, grade: F.GRADE_TABLES, fitnessAge: F.FITNESS_AGE_TABLE.map((r) => ({ ...r, min: Number.isFinite(r.min) ? r.min : null })) }, null, 1));
  console.log('表を書き出しました:', process.env.FITNESS_JSON);
}

console.log(`\n確認 ${checks} 件 / 失敗 ${fails} 件`);
process.exit(fails ? 1 : 0);
