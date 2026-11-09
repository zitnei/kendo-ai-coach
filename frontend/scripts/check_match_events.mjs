// 試合ビューアの時間ボタン（lib/matchEvents.ts）を確かめる。node scripts/check_match_events.mjs
// 1. 残心は「打突の2コマ後」の時刻で結び付く  2. 小手のあと1秒以内の面は小手面  3. 音は前後0.3秒
// 4. つばぜり合いの可能性は1秒以上・0.3秒の切れ目はつなぐ  5. 時刻順・選手の番号  6. 古い分析（zanshinAt なし）は「？」
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-events-'));
const entry = path.join(dir, 'entry.ts'), out = path.join(dir, 'bundle.mjs');
await writeFile(entry, `export * from ${JSON.stringify(path.resolve('src/lib/matchEvents.ts'))};`);
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));

let fails = 0;
const ok = (cond, name) => { if (!cond) { fails++; console.error('NG', name); } else console.log('ok', name); };

const st = (t, tech, cat = 'shikake') => ({ t, frame: Math.round(t * 10), tech, cat, chance: null });
const left = { strikes: [st(5.0, '小手'), st(5.6, '面'), st(12.0, null, 'hiki')], zanshinAt: [5.8] };
const right = { strikes: [st(8.0, '胴', 'oji')], zanshinAt: [] };
const ev = m.buildMatchEvents({ left, right, fps: 10, onsets: [5.1, 7.6] });
const s = ev.filter((e) => e.kind === 'strike');
ok(s.map((e) => e.t).join(',') === '5,5.6,8,12', '時刻順');
ok(s[0].player === 0 && s[2].player === 1, '選手の番号');
ok(s[1].renzoku && s[1].name === '小手面（連続技）', '小手面');
ok(s[1].checks.stop === 'ok' && s[0].checks.stop === 'no', '残心は2コマ後の時刻で結び付く');
ok(s[0].checks.sound === 'ok' && s[1].checks.sound === 'no' && s[2].checks.sound === 'no', '音は前後0.3秒（7.6 は 8.0 から 0.4 秒で外れる）');
ok(s[3].name === '引き技（部位は分からない）' && s[3].checks.part === 'unknown', '部位不明の引き技');
ok(m.buildMatchEvents({ left, fps: 10 }).every((e) => e.checks.sound === 'unknown'), '音を調べていなければ「？」');
ok(m.buildMatchEvents({ left: { strikes: [st(3, '面')] }, fps: 10 })[0].checks.stop === 'unknown', '古い分析（zanshinAt なし）は「？」');

// つばぜり合いの可能性: 0〜0.9秒 離れている → 1.0〜2.4秒 重なり（途中0.2秒の切れ目）→ 離れる → 4.0〜4.5秒 重なり（短い）
const pose = (x) => ({
  left_shoulder: { x: x - 0.02, y: 0.3 }, right_shoulder: { x: x + 0.02, y: 0.3 },
  left_hip: { x: x - 0.02, y: 0.5 }, right_hip: { x: x + 0.02, y: 0.5 },
});
const frames = [];
for (let i = 0; i < 60; i++) {
  const t = i / 10;
  const clinch = (t >= 1 && t < 2.5 && !(t >= 1.6 && t < 1.8)) || (t >= 4 && t < 4.5);
  frames.push(clinch && i % 2 ? { poses: [null, null], status: ['clinch', 'clinch'] } : { poses: [pose(0.4), pose(clinch ? 0.45 : 0.7)] });
}
const sp = m.tsubaSpans(frames, 10);
ok(sp.length === 1, '短い重なりは数えない・切れ目はつなぐ: ' + JSON.stringify(sp));
ok(sp[0] && Math.abs(sp[0].t - 1) < 1e-6 && Math.abs(sp[0].end - 2.5) < 1e-6, '区間は 1.0〜2.5 秒');
const sum = m.summarize(m.buildMatchEvents({ left, right, frames, fps: 10 }));
ok(sum.players[0].strikes === 3 && sum.players[0].kote === 1 && sum.players[1].do === 1 && sum.tsuba === 1, '合計');
ok(m.fmtTime(65.25) === '1:05.3' || m.fmtTime(65.25) === '1:05.2', '時刻の書き方');

if (fails) { console.error(`${fails} 件 NG`); process.exit(1); }
console.log('すべて ok');
