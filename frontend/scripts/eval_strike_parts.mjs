// 打突の「部位（面・小手・胴・突き）」が、人の付けた正解とどのくらい合うかを測る。
//
//   node scripts/eval_strike_parts.mjs <打突の印.json か そのフォルダ> <骨格フォルダ> [--out 結果.json] [--holdout 動画名の先頭,…]
//
// 骨格フォルダには、アプリと同じ形の <動画名>.json（{frames, fps}）を置く。
// 印は /label/strikes（② 打突）の書き出し。1つのファイルに配列でまとめてあってもよい。
//
// 出すもの（実測だけ。推定で埋めない）:
//   見つける力   … 見逃し（未検出）・誤検出
//   部位         … 確定した答えの正しさ・誤分類・部位不明・混同行列・部位ごとの Precision / Recall / F1
//   推定候補     … 「確定」と分けて、候補を出した数とその正しさ
//   部位不明の理由 … 理由ごとの本数
//   選手の取り違え … 正解と同じ時刻に、反対側の選手の打突として出た数
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const outFile = opt('--out'); const holdout = (opt('--holdout') || '').split(',').filter(Boolean);
const [LABELS, SKD] = args;
if (!LABELS || !SKD) { console.error('使い方: node scripts/eval_strike_parts.mjs <打突の印> <骨格フォルダ> [--out 結果.json] [--holdout 動画名,…]'); process.exit(1); }

const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-evalp-'));
const entry = path.join(dir, 'e.ts'), bundle = path.join(dir, 'b.mjs');
await writeFile(entry, `export { analyzeMatch } from ${JSON.stringify(path.resolve('src/lib/matchAnalysis.ts'))};`);
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { analyzeMatch } = await import(pathToFileURL(bundle));

const readJson = (f) => JSON.parse(readFileSync(f, 'utf8').replace(/^﻿/, ''));
const files = statSync(LABELS).isDirectory() ? readdirSync(LABELS).filter((f) => f.endsWith('.json')).map((f) => path.join(LABELS, f)) : [LABELS];
const sets = files.flatMap((f) => { const j = readJson(f); return Array.isArray(j) ? j : [j]; }).filter((s) => Array.isArray(s.marks));
// 同じ動画の印が複数あれば、印の多いものを使う（付け直しの途中のものを外す）
const byVideo = new Map();
for (const s of sets) {
  const stem = String(s.video_name || '').replace(/\.[^.]+$/, '');
  if (!byVideo.has(stem) || byVideo.get(stem).marks.length < s.marks.length) byVideo.set(stem, s);
}

const PARTS = ['men', 'kote', 'do', 'tsuki'];
const JP = { men: '面', kote: '小手', do: '胴', tsuki: '突き' };
const toKey = (t) => (t === '面' ? 'men' : t === '小手' ? 'kote' : t === '胴' ? 'do' : t === '突き' ? 'tsuki' : null);
const hipX = (p) => (p?.left_hip && p?.right_hip ? (p.left_hip.x + p.right_hip.x) / 2 : null);
/** その時刻に、画面の左にいる選手の番号（分からなければ null） */
function leftIndex(frames, fi) {
  for (let k = 0; k <= 5; k++) for (const g of [fi - k, fi + k]) {
    const ps = frames[g]?.poses; const a = hipX(ps?.[0]), b = hipX(ps?.[1]);
    if (a != null && b != null && a !== b) return a < b ? 0 : 1;
  }
  return null;
}

const TOL = 0.4;
const tot = () => ({ truth: 0, hit: 0, found: 0, swapped: 0, noSide: 0, confirmedOk: 0, confirmedNg: 0, unknown: 0, estOk: 0, estNg: 0,
  cm: {}, reasons: {}, estCm: {} });
const add = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const all = tot(); const perVideo = {};

for (const [stem, set] of byVideo) {
  const fp = path.join(SKD, stem + '.json');
  if (!existsSync(fp)) { console.log(`（骨格が無いので飛ばす: ${stem}）`); continue; }
  const sk = readJson(fp); const frames = sk.frames; const fps = sk.pose_fps || sk.fps || 10;
  const marks = set.marks.filter((m) => PARTS.includes(m.tech) || m.tech === 'kotemen');
  const until = Math.max(...set.marks.map((m) => m.t)) + 2;     // 印を付け終わった所まで
  const found = [0, 1].flatMap((r) => analyzeMatch(frames, fps, r).strikes.map((s) => ({ ...s, r, used: false }))).filter((s) => s.t <= until);
  const v = (perVideo[stem] = tot());
  for (const T of [all, v]) { T.truth += marks.length; T.found += found.length; }
  for (const m of marks) {
    const gts = m.tech === 'kotemen' ? ['kote', 'men'] : [m.tech];
    const li = leftIndex(frames, Math.round(m.t * fps));
    const r = li == null ? null : (m.side === 'L' ? li : 1 - li);
    if (r == null) for (const T of [all, v]) T.noSide++;
    const near = found.filter((s) => !s.used && Math.abs(s.t - m.t) <= TOL);
    const mine = near.filter((s) => r == null || s.r === r).sort((a, b) => Math.abs(a.t - m.t) - Math.abs(b.t - m.t))[0];
    if (!mine) {
      if (near.length) for (const T of [all, v]) T.swapped++;     // 同じ時刻に、反対の選手の打突として出ている
      for (const T of [all, v]) add(T.cm, `${gts[0]}>未検出`);
      continue;
    }
    mine.used = true;
    const j = mine.part || null;                                  // 新しい判定（無ければ古い形）
    const confirmed = j ? (j.status === 'confirmed' ? j.top : null) : toKey(mine.tech);
    const est = j && j.status === 'estimated' ? j.top : null;
    for (const T of [all, v]) {
      T.hit++;
      if (confirmed) {
        if (gts.includes(confirmed)) T.confirmedOk++; else T.confirmedNg++;
        add(T.cm, `${gts[0]}>${confirmed}`);
      } else {
        T.unknown++; add(T.cm, `${gts[0]}>不明`);
        add(T.reasons, j?.unknownReasonText || j?.unknownReason || (mine.part ? '理由なし' : '竹刀の先が取れていない（古い判定）'));
        if (est) { if (gts.includes(est)) T.estOk++; else T.estNg++; add(T.estCm, `${gts[0]}>${est}`); }
      }
    }
  }
}

const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : '—');
function report(name, T) {
  console.log(`\n■ ${name}`);
  console.log(`  正解の打突 ${T.truth}本 / アプリが出した打突 ${T.found}本`);
  console.log(`  見つけた ${T.hit}本（${pct(T.hit, T.truth)}） 見逃し（未検出） ${T.truth - T.hit}本（${pct(T.truth - T.hit, T.truth)}） 誤検出 ${T.found - T.hit}本（出した中の ${pct(T.found - T.hit, T.found)}）`);
  console.log(`  選手の取り違え ${T.swapped}本（正解の ${pct(T.swapped, T.truth)}）${T.noSide ? ` ／ 左右を決められなかった印 ${T.noSide}本` : ''}`);
  const c = T.confirmedOk + T.confirmedNg;
  console.log(`  部位（見つけた ${T.hit}本のうち）: 確定して正しい ${T.confirmedOk}（${pct(T.confirmedOk, T.hit)}） 誤分類 ${T.confirmedNg}（${pct(T.confirmedNg, T.hit)}） 部位不明 ${T.unknown}（${pct(T.unknown, T.hit)}）`);
  console.log(`  確定した答えの正しさ ${pct(T.confirmedOk, c)}（${T.confirmedOk}/${c}） ／ 正解の打突ぜんぶに対する正しさ ${pct(T.confirmedOk, T.truth)}`);
  if (T.estOk + T.estNg) console.log(`  推定候補（確定とは別）: 出した ${T.estOk + T.estNg}本 その正しさ ${pct(T.estOk, T.estOk + T.estNg)}`);
  const cols = [...PARTS, '不明', '未検出'];
  console.log('  混同行列（行=正解 列=アプリ）  ' + cols.map((x) => (JP[x] || x).padStart(4)).join(' '));
  for (const g of PARTS) {
    const row = cols.map((p) => T.cm[`${g}>${p}`] || 0);
    if (row.some(Boolean)) console.log(`    ${JP[g].padEnd(4)}                     ` + row.map((n) => String(n).padStart(5)).join(' '));
  }
  for (const p of PARTS) {
    const tp = T.cm[`${p}>${p}`] || 0;
    const ans = PARTS.reduce((s, g) => s + (T.cm[`${g}>${p}`] || 0), 0);
    const tru = cols.reduce((s, c2) => s + (T.cm[`${p}>${c2}`] || 0), 0);
    if (!tru && !ans) continue;
    const P = ans ? tp / ans : null, R = tru ? tp / tru : null, F = P && R ? 2 * P * R / (P + R) : (P === null || R === null ? null : 0);
    const f = (x) => (x == null ? '—' : (100 * x).toFixed(0) + '%');
    console.log(`    ${JP[p]}: Precision ${f(P)}（答えた ${ans}） Recall ${f(R)}（正解 ${tru}） F1 ${f(F)}`);
  }
  const rs = Object.entries(T.reasons).sort((a, b) => b[1] - a[1]);
  if (rs.length) { console.log('  部位不明の理由:'); for (const [k, n] of rs) console.log(`    ${String(n).padStart(3)}本  ${k}`); }
}
report('全部の動画', all);
if (holdout.length) {
  const pick = (yes) => { const T = tot(); for (const [k, v] of Object.entries(perVideo)) if (holdout.some((h) => k.startsWith(h)) === yes) for (const f of Object.keys(v)) { if (typeof v[f] === 'number') T[f] += v[f]; else for (const [a, b] of Object.entries(v[f])) add(T[f], a, b); } return T; };
  report('評価用に取り分けた動画（--holdout）', pick(true));
  report('それ以外', pick(false));
}
for (const [k, v] of Object.entries(perVideo)) console.log(`  ${k.slice(0, 12)}  正解${String(v.truth).padStart(3)} 見つけた${String(v.hit).padStart(3)} 確定○${String(v.confirmedOk).padStart(3)} 誤${String(v.confirmedNg).padStart(3)} 不明${String(v.unknown).padStart(3)}`);
if (outFile) { writeFileSync(outFile, JSON.stringify({ all, perVideo }, null, 1)); console.log(`\n保存: ${outFile}`); }
