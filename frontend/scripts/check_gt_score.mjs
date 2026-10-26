import { build } from 'esbuild';
import { mkdtemp, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-gt-'));
const entry = path.join(dir, 'entry.ts'), out = path.join(dir, 'bundle.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/gtScore.ts'))}; export { IncrementalSha256 } from ${JSON.stringify(path.resolve('src/lib/labeling.ts'))};`);
try {
  await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error' });
} catch (error) {
  // Windows の制限環境で esbuild の子プロセスだけが EPERM になる場合も、同じ fixture を実行できるようにする。
  if (error?.code !== 'EPERM') throw error;
  const ts = await import('typescript');
  const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
  const labeling = ts.transpileModule(await readFile('src/lib/labeling.ts', 'utf8'), { compilerOptions: options }).outputText;
  const score = ts.transpileModule((await readFile('src/lib/gtScore.ts', 'utf8')).replace("'./labeling'", "'./labeling.mjs'"), { compilerOptions: options }).outputText + "\nexport { IncrementalSha256 } from './labeling.mjs';\n";
  await writeFile(path.join(dir, 'labeling.mjs'), labeling); await writeFile(out, score);
}
const mod = await import(pathToFileURL(out));
const { scoreTracking, scoreStrikes } = mod;
const box = { x:.1,y:.1,w:.2,h:.6 }, box2={x:.65,y:.1,w:.2,h:.6};
const pose = (x) => ({left_hip:{x,y:.5},right_hip:{x,y:.5}});
const skeleton={pose_fps:10,frames:Array.from({length:11},()=>({poses:[pose(.2),pose(.75)],status:['tracked','tracked']}))};
const positions={items:{'0.500':{p1:{status:'visible',box},p2:{status:'visible',box:box2}}}};
const t=scoreTracking(positions,skeleton); if(t.p1.correct!==1||t.p2.correct!==1) throw Error('tracking fixture failed');
const labels={marks:[{t:.5,frame:5,side:'L'}],reviewed:[[0,1]]};
const s=scoreStrikes(labels,[{t:.7,player:0,frame:5}],skeleton); if(s.hits!==1||s.precision!==1||s.recall!==1) throw Error('strike fixture failed');
// SHA-256 known vectors and update boundaries. The long vector crosses many 64-byte blocks and update calls.
const enc=new TextEncoder(), hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const hashChunks=chunks=>{const h=new mod.IncrementalSha256();chunks.forEach(x=>h.update(x));return h.digestHex()};
if(hashChunks([enc.encode('')])!=='e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')throw Error('SHA-256 empty vector failed');
if(hashChunks([enc.encode('a'),enc.encode('bc')])!=='ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')throw Error('SHA-256 abc vector failed');
const multi=new Uint8Array(1024*1024+137);for(let i=0;i<multi.length;i++)multi[i]=(i*31+7)&255;
const expected=hex(await crypto.subtle.digest('SHA-256',multi));
if(hashChunks([multi.subarray(0,3),multi.subarray(3,77777),multi.subarray(77777)])!==expected)throw Error('SHA-256 multi-chunk vector failed');
console.log('gtScore fixtures: OK');
