import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fixture = JSON.parse(readFileSync('../backend/tests/fixtures/gt_score.json', 'utf8'));
const completenessFixtures = JSON.parse(readFileSync('../backend/tests/fixtures/completeness.json', 'utf8'));
const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-shared-'));
const entry = path.join(dir, 'entry.ts'), out = path.join(dir, 'bundle.mjs');
const labelingOut = path.join(dir, 'labeling.mjs');
await writeFile(entry, `export { scoreTracking, scoreHumanAgreement } from ${JSON.stringify(path.resolve('src/lib/gtScore.ts'))}; export { checkComplete } from ${JSON.stringify(path.resolve('src/lib/labeling.ts'))}`);
try {
  await build({ entryPoints:[entry], outfile:out, bundle:true, platform:'node', format:'esm', logLevel:'error' });
} catch (error) {
  if (error?.code !== 'EPERM') throw error;
  const ts = await import('typescript');
  const options = { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 };
  await writeFile(labelingOut, ts.transpileModule(await readFile('src/lib/labeling.ts','utf8'), {compilerOptions:options}).outputText);
  await writeFile(out, ts.transpileModule((await readFile('src/lib/gtScore.ts','utf8')).replace("'./labeling'", "'./labeling.mjs'"), {compilerOptions:options}).outputText);
}
const scoring = await import(pathToFileURL(out));
const { scoreTracking, scoreHumanAgreement } = scoring;
const checkComplete = scoring.checkComplete || (await import(pathToFileURL(labelingOut))).checkComplete;
const actual = scoreTracking(fixture.positions, fixture.skeleton);
if (JSON.stringify(actual) !== JSON.stringify(fixture.expected)) throw new Error(`shared fixture mismatch: ${JSON.stringify(actual)}`);
const a = fixture.agreement;
const agreement = scoreHumanAgreement(a.a, a.b, a.pa, a.pb);
if (JSON.stringify(agreement) !== JSON.stringify(fixture.expected_agreement)) throw new Error(`shared agreement mismatch: ${JSON.stringify(agreement)}`);
for (const test of completenessFixtures) {
  const result = checkComplete(test.label);
  if (JSON.stringify(result) !== JSON.stringify(test.expected)) throw new Error(`completeness fixture mismatch (${test.name}): ${JSON.stringify(result)}`);
}
console.log('TS shared gtScore fixture: OK');
