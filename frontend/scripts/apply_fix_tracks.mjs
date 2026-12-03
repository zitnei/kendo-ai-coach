// 骨格フォルダの全部の骨格に fixTracks（①②の入れ替わり直し）をかけて、別のフォルダに書く。効き目を測るため。
//   node scripts/apply_fix_tracks.mjs <骨格フォルダ> <出力フォルダ>
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const [SRC, OUT, OPT] = process.argv.slice(2);
const opts = process.env.FIX_OPTS ? JSON.parse(process.env.FIX_OPTS) : (OPT ? JSON.parse(OPT) : {});
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-fix-'));
const entry = path.join(dir, 'e.ts'), bundle = path.join(dir, 'b.mjs');
await writeFile(entry, `export { fixTracks } from ${JSON.stringify(path.resolve('src/lib/fixTracks.ts'))};`);
await build({ entryPoints: [entry], outfile: bundle, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const { fixTracks } = await import(pathToFileURL(bundle));
mkdirSync(OUT, { recursive: true });
for (const fn of readdirSync(SRC).filter((f) => f.endsWith('.json'))) {
  const d = JSON.parse(readFileSync(path.join(SRC, fn), 'utf8'));
  d.frames = fixTracks(d.frames, opts);
  writeFileSync(path.join(OUT, fn), JSON.stringify(d));
}
console.log('できた');
