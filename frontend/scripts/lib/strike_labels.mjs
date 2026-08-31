// 打突の印（正解データ）を読み、検出と突き合わせる部分。
// eval_strikes.mjs（測る）と tune_strikes.mjs（しきい値を調整する）で共有する。
//
// 印は「画面の左の選手／右の選手」で付けていただく。追跡の番号（選手①②）は
// 12〜25%のコマで別人に飛ぶため、番号で付けると正解データ自体が壊れる。
// ここで、その時刻にどちらの追跡が左にいたかを見て対応づける。
//
// 印を付ける道具: backend/tools/label_strikes.py

import { build } from 'esbuild';
import { readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

export const WORK = process.env.KENDO_WORK
  || (process.platform === 'win32' ? 'C:\\kendo-temp' : path.join(os.homedir(), 'kendo-temp'));

/** 印のファイルを決める。指定が無ければ <KENDO_WORK>/strike_labels/ を探す。 */
export function findLabelsPath(given) {
  if (given) return given;
  const dir = path.join(WORK, 'strike_labels');
  const found = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
  if (found.length === 0) {
    throw new Error(`印がありません。先に backend/tools/label_strikes.py で打突に印を付けてください（探した場所: ${dir}）`);
  }
  if (found.length > 1) {
    throw new Error(`印が複数あります。どれを使うか指定してください:\n  ${found.map((f) => path.join(dir, f)).join('\n  ')}`);
  }
  return path.join(dir, found[0]);
}

/**
 * 印と、それに対応する骨格を読む。
 *
 * 骨格の場所は印に記録してある。別の動画の骨格に印を当てると精度が0%と
 * 出る（竹刀で実際にやらかした）ので、勝手に既定のファイルを使わない。
 */
export function loadLabelsAndFrames(labelsPath, root) {
  const labels = JSON.parse(readFileSync(labelsPath, 'utf8'));
  const name = labels.frames_file || 'try_frames.json';
  const candidates = [
    labels.frames_path,
    path.join(WORK, 'frames', name),
    path.resolve(root, '../backend/shinai', name),
  ].filter(Boolean);
  const framesPath = candidates.find((p) => existsSync(p));
  if (!framesPath) {
    throw new Error(`骨格データがありません（印を付けたときの ${name} が要ります）。探した場所:\n  ${candidates.join('\n  ')}`);
  }
  const frames = JSON.parse(readFileSync(framesPath, 'utf8')).frames;
  return { labels, frames, framesPath };
}

/** matchAnalysis.ts を node から呼べる形に固めて読み込む。 */
export async function loadAnalysis(root) {
  const entry = path.join(os.tmpdir(), 'kendo_strike_entry.ts');
  const outfile = path.join(os.tmpdir(), 'kendo_strike_bundle.mjs');
  writeFileSync(entry, `export { analyzeMatch, STRIKE_TUNING } from '@/lib/matchAnalysis';\n`);
  await build({
    entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', outfile,
    alias: { '@': path.join(root, 'src') }, logLevel: 'error',
  });
  return import(pathToFileURL(outfile).href);
}

/** 印がどちら側か。古い形式（player）の印もそのまま読めるようにする。 */
export const markSide = (m) => (m.side ? m.side : (m.player === 0 ? 'L' : 'R'));

const hipX = (pose) => {
  const l = pose?.left_hip, r = pose?.right_hip;
  if (l && r) return (l.x + r.x) / 2;
  return l?.x ?? r?.x ?? null;
};

/**
 * その検出が、その瞬間に画面の左右どちらの選手のものだったか。
 * 相手が写っていないコマでは決められないので null（どちらとも突き合わせる）。
 */
export function sideOfDetection(frames, frameIdx, playerIdx) {
  const f = frames[frameIdx];
  const poses = f?.poses || [];
  const me = hipX(poses[playerIdx]);
  const other = hipX(poses[1 - playerIdx]);
  if (me == null || other == null) return null;
  return me < other ? 'L' : 'R';
}

/** 正解と検出を、近い順に1対1で組にする。左右が食い違うものは組にしない。 */
export function matchStrikes(truth, detected, tol) {
  const pairs = [];
  for (const g of truth) {
    for (const d of detected) {
      if (d.side && g.side && d.side !== g.side) continue;
      pairs.push([Math.abs(g.t - d.t), g, d]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const usedG = new Set(), usedD = new Set();
  const hits = [];
  for (const [dt, g, d] of pairs) {
    if (dt > tol || usedG.has(g) || usedD.has(d)) continue;
    usedG.add(g); usedD.add(d);
    hits.push({ dt, g, d });
  }
  return {
    hits,
    missed: truth.filter((g) => !usedG.has(g)),
    extra: detected.filter((d) => !usedD.has(d)),
  };
}

export const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : null);

/**
 * 検出を正解と突き合わせて数える。
 *
 * 誤検出は「人が見た範囲」の中でしか数えない。見ていない所に印が無いのは
 * 「打突が無かった」ではなく「まだ見ていない」だけなので、そこを誤検出に
 * 数えると精度を実際より低く見せてしまう。
 */
export function evaluate(M, frames, labels, tol) {
  const poseFps = labels.pose_fps || 10;
  const reviewed = labels.reviewed || [];
  const inReviewed = (t) => reviewed.some(([a, b]) => t >= a - tol && t <= b + tol);

  const truth = (labels.marks || []).map((m) => ({ t: m.t, side: markSide(m) }));

  // 追跡の番号ごとに検出し、その瞬間の左右に置き換える
  const all = [];
  for (const playerIdx of [0, 1]) {
    for (const s of M.analyzeMatch(frames, poseFps, playerIdx).strikes) {
      all.push({ ...s, playerIdx, side: sideOfDetection(frames, s.frame, playerIdx) });
    }
  }
  all.sort((a, b) => a.t - b.t);

  const detected = all.filter((s) => inReviewed(s.t));
  const outside = all.length - detected.length;
  const r = matchStrikes(truth, detected, tol);

  const bySide = {};
  for (const sd of ['L', 'R']) {
    const t2 = truth.filter((x) => x.side === sd);
    const d2 = detected.filter((x) => x.side === sd);
    const r2 = matchStrikes(t2, d2, tol);
    bySide[sd] = {
      truth: t2.length, detected: d2.length, hit: r2.hits.length,
      missed: r2.missed.length, extra: r2.extra.length,
      recall: t2.length ? r2.hits.length / t2.length : null,
      precision: d2.length ? r2.hits.length / d2.length : null,
    };
  }

  const hit = r.hits.length;
  const recall = truth.length ? hit / truth.length : null;
  const precision = detected.length ? hit / detected.length : null;
  return {
    all, detected, truth, inReviewed, outside, bySide,
    hits: r.hits, missedList: r.missed, extraList: r.extra,
    hit, missed: r.missed.length, extra: r.extra.length,
    nTruth: truth.length, nDet: detected.length,
    recall, precision,
    f1: recall != null && precision != null && recall + precision > 0
      ? (2 * recall * precision) / (recall + precision) : 0,
    dt: median(r.hits.map((h) => h.dt)),
    unknownSide: detected.filter((d) => !d.side).length,
    seenTotal: reviewed.reduce((s, [a, b]) => s + (b - a), 0),
    reviewedCount: reviewed.length,
  };
}

export const pct = (v) => (v == null ? '—' : (v * 100).toFixed(0) + '%');
