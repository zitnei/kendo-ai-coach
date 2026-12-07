// 骨格フォルダの全部の骨格に、試合ビューアの表示の補正（assignTracks → displayPoses）をかけて、別のフォルダに書く。
// 「サーバーが出した骨格」と「画面に描かれる骨格」を正解データで比べるため（backend/tools/score_display_stages.py）。
//   node scripts/apply_guard_display.mjs <骨格フォルダ> <出力フォルダ>
// 各コマに shown（画面に描く①②の骨格）と shown_src（その出どころ）を足す:
//   same=そのまま / swap=①②を入れ替えて描く / fill=前後をつないだ（表示の推定） / hidden=データはあるが描かない / none=データが無い
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const [SRC, OUT] = process.argv.slice(2);
if (!SRC || !OUT) { console.error('使い方: node scripts/apply_guard_display.mjs <骨格フォルダ> <出力フォルダ>'); process.exit(1); }
const opts = process.env.DISPLAY_OPTS ? JSON.parse(process.env.DISPLAY_OPTS) : {};
const aopts = process.env.ASSIGN_OPTS ? JSON.parse(process.env.ASSIGN_OPTS) : {};
const RAW = process.env.RAW === '1';   // 補正なし（サーバーの骨格をそのまま描く）
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-disp-'));
const entry = path.join(dir, 'e.ts'), bundle = path.join(dir, 'b.mjs');
await writeFile(entry, `export { assignTracks, displayPoses } from ${JSON.stringify(path.resolve('src/lib/guardTracks.ts'))};`);
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { assignTracks, displayPoses } = await import(pathToFileURL(bundle));
mkdirSync(OUT, { recursive: true });
for (const fn of readdirSync(SRC).filter((f) => f.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(path.join(SRC, fn), 'utf8'));
  const assign = RAW ? d.frames.map((f) => [f.poses?.[0] ? 0 : null, f.poses?.[1] ? 1 : null]) : assignTracks(d.frames, aopts);
  const shown = RAW ? d.frames.map((f) => [f.poses?.[0] ?? null, f.poses?.[1] ?? null]) : displayPoses(d.frames, assign, opts);
  d.frames = d.frames.map((f, i) => {
    const ps = Array.isArray(f.poses) ? f.poses : [];
    const src = [0, 1].map((k) => {
      const a = assign[i]?.[k] ?? null;
      if (a === k) return 'same';
      if (a != null) return 'swap';
      if (shown[i][k]) return 'fill';
      return ps[k] ? 'hidden' : 'none';
    });
    // 正解と比べるのに要るものだけ残す（ファイルを小さく）
    return { source_time_sec: f.source_time_sec, poses: ps, status: f.status, shown: shown[i], shown_src: src };
  });
  writeFileSync(path.join(OUT, fn), JSON.stringify(d));
}
console.log('できた');
