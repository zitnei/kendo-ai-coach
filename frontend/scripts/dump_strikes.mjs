// 打突の候補を骨格から出して、JSONに書き出す。
//
// 人が印を付ける作業を「動画を最初から最後まで見る」から「候補に○×を押す」に
// 変えるためのもの。書き出した候補を backend/tools/review_strikes.py が読む。
//
// 使い方:
//   node scripts/dump_strikes.mjs <骨格json> <出力json> [--loose] [--count]
//
//   --loose … しきい値をゆるめて候補を増やす。厳しいままだと、AIが最初から
//             見つけられていない打突（取りこぼし）が候補に出てこず、
//             「取りこぼしの無さ」を測れないため。
//   --count … 書き出さず、本数だけ出す。

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAnalysis } from './lib/strike_labels.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const files = argv.filter((a) => !a.startsWith('--'));
const LOOSE = argv.includes('--loose');
const COUNT_ONLY = argv.includes('--count');

if (!files.length) {
  console.error('使い方: node scripts/dump_strikes.mjs <骨格json> <出力json> [--loose]');
  process.exit(1);
}
const [framesPath, outPath] = files;

// ゆるい候補の値。取りこぼしを候補に含めるためのもので、アプリの設定ではない。
// 相手との距離（rangeBody）は緩めない。相手のいない場所に打突は無いため、
// ここを緩めると入場中に一人で歩いている場面が大量に混ざる。
const LOOSE_TUNING = { velocity: 0.06, raise: 0.12, minSepSec: 0.40 };

const data = JSON.parse(readFileSync(framesPath, 'utf8'));
const frames = data.frames;
const poseFps = data.pose_fps || 10;

const M = await loadAnalysis(root);
if (LOOSE) Object.assign(M.STRIKE_TUNING, LOOSE_TUNING);

const candidates = [];
for (const playerIdx of [0, 1]) {
  for (const s of M.analyzeMatch(frames, poseFps, playerIdx).strikes) {
    candidates.push({ t: s.t, frame: s.frame, player: playerIdx, tech: s.tech, cat: s.cat, chance: s.chance });
  }
}
candidates.sort((a, b) => a.t - b.t || a.player - b.player);

const n1 = candidates.filter((c) => c.player === 0).length;
const dur = frames.length / poseFps;
console.log(`${path.basename(framesPath)}  ${LOOSE ? 'ゆるい候補' : '通常の候補'}  `
  + `${candidates.length}本（選手① ${n1} / 選手② ${candidates.length - n1}）  `
  + `${(candidates.length / dur * 60).toFixed(1)}本/分`);

if (!COUNT_ONLY) {
  if (!outPath) { console.error('出力先を指定してください'); process.exit(1); }
  writeFileSync(outPath, JSON.stringify({
    frames_file: path.basename(framesPath), frames_path: path.resolve(framesPath),
    video: data.video, video_name: data.video_name, pose_fps: poseFps,
    loose: LOOSE, tuning: { ...M.STRIKE_TUNING }, candidates,
  }, null, 1));
  console.log('保存:', outPath);
}
