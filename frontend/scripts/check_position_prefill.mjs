// AIの先入れ（選手の位置・打突の候補）を確かめる。node scripts/check_position_prefill.mjs
// 1. 骨格の番号が入れ替わっても①②をたどる  2. 迷う所・重なり・小さい枠には入れない
// 3. 人が付けた所は変えない  4. 未確認は未完成（フロントの checkComplete）  5. 読み込みで ai 印が残る・へんな値は捨てる
import { build } from 'esbuild';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';

const dir = await mkdtemp(path.join(os.tmpdir(), 'kendo-prefill-'));
const entry = path.join(dir, 'entry.ts'), out = path.join(dir, 'bundle.mjs');
await writeFile(entry, [
  `export * from ${JSON.stringify(path.resolve('src/lib/positionPrefill.ts'))};`,
  `export { checkComplete, parsePositionLabels, parseStrikeLabels, clusterStrikes, humanDetail, withoutUnconfirmedAi } from ${JSON.stringify(path.resolve('src/lib/labeling.ts'))};`,
  `export { scoreTracking } from ${JSON.stringify(path.resolve('src/lib/gtScore.ts'))};`,
].join('\n'));
await build({ entryPoints: [entry], outfile: out, bundle: true, platform: 'node', format: 'esm', logLevel: 'error',
  alias: { '@': path.resolve('src') } });
const m = await import(pathToFileURL(out));

let fails = 0;
const ok = (cond, name) => { if (!cond) { fails++; console.error('NG', name); } else console.log('ok', name); };

// 体の高さ 0.5 の人を x に立たせる（関節 6 個・腰あり）
const person = (x, conf = 0.9) => ({
  nose: { x, y: 0.25, visibility: conf }, left_shoulder: { x: x - 0.03, y: 0.35, visibility: conf }, right_shoulder: { x: x + 0.03, y: 0.35, visibility: conf },
  left_hip: { x: x - 0.02, y: 0.55, visibility: conf }, right_hip: { x: x + 0.02, y: 0.55, visibility: conf },
  left_ankle: { x: x - 0.02, y: 0.75, visibility: conf }, right_ankle: { x: x + 0.02, y: 0.75, visibility: conf },
});
const frame = (a, b, status = ['tracked', 'tracked']) => ({ poses: [a, b], status });
const N = 60; // 10fps で 6 秒
const times = [0.5, 1.5, 2.5, 3.5, 4.5, 5.5];

// --- 1. 3秒目から骨格の番号が入れ替わる（人は動いていない）。①（左 x=0.3）を追い続けること
{
  const skel = { pose_fps: 10, frames: Array.from({ length: N }, (_, i) => i < 30 ? frame(person(0.3), person(0.7)) : frame(person(0.7), person(0.3))) };
  const { items, report } = m.prefillPositions(skel, times, {});
  const allLeft = times.every((t) => { const r = items[t.toFixed(3)]; return r?.p1?.box && r.p1.box.x < 0.5 && r.p2.box.x > 0.5; });
  ok(allLeft, '番号が入れ替わっても①は左の人のまま');
  ok(times.every((t) => items[t.toFixed(3)]?.p1?.ai === 'suggested' && items[t.toFixed(3)]?.maai_ai === 'suggested'), '入れた枠・間合は suggested');
  ok(items['0.500'].maai === 'toma', '腰の差 0.4 は遠間');
  ok(report.review === times.length && report.manual === 0, '全部「確かめるだけ」');
}

// --- 2a. 2人が近づく所（つばぜり合い）の前後1秒には入れない
{
  const frames = Array.from({ length: N }, (_, i) => (i >= 25 && i <= 34) ? frame(person(0.48), person(0.52)) : frame(person(0.3), person(0.7)));
  const { items } = m.prefillPositions({ pose_fps: 10, frames }, times, {});
  ok(!items['2.500'] && !items['3.500'], '近い所の前後1秒は空欄（手で付ける）');
  ok(!!items['0.500']?.p1?.box && !!items['5.500']?.p1?.box, '離れた所には入る');
}
// --- 2b. interpolated・確信度が低い・小さい枠は入れない
{
  const frames = Array.from({ length: N }, () => frame(person(0.3), person(0.7)));
  frames[15] = frame(person(0.3), person(0.7), ['tracked', 'interpolated']);
  frames[25] = frame(person(0.3, 0.2), person(0.7));
  const tiny = (x) => { const p = person(x); for (const k of Object.keys(p)) p[k] = { ...p[k], y: 0.5 + (p[k].y - 0.5) * 0.2 }; return p; };
  frames[45] = frame(person(0.3), tiny(0.7));
  const { items } = m.prefillPositions({ pose_fps: 10, frames }, times, {});
  ok(items['1.500']?.p1?.box && !items['1.500']?.p2, 'interpolated の人は入れない');
  ok(!items['2.500']?.p1 && !items['2.500']?.maai, '確信度が低い人・その場面の間合は入れない');
  ok(items['4.500']?.p1?.box && !items['4.500']?.p2, '小さすぎる枠は入れない');
}
// --- 2c. 片方の腰が無いコマ（線が1本だけ）の近くは入れない
{
  const frames = Array.from({ length: N }, (_, i) => i === 35 ? frame(person(0.3), null, ['tracked', 'undetected']) : frame(person(0.3), person(0.7)));
  const { items } = m.prefillPositions({ pose_fps: 10, frames }, times, {});
  ok(!items['3.500'], '線が1本だけのコマの前後1秒は空欄');
}

// --- 3. 人が付けた所は変えない
{
  const skel = { pose_fps: 10, frames: Array.from({ length: N }, () => frame(person(0.3), person(0.7))) };
  const mine = { status: 'visible', box: { x: 0.2, y: 0.1, w: 0.2, h: 0.8 } };
  const existing = { '1.500': { p1: mine, p2: { status: 'hidden' }, maai: 'issoku', center: 'p1' } };
  const { items } = m.prefillPositions(skel, times, existing);
  const r = items['1.500'];
  ok(r.p1 === mine && r.p2.status === 'hidden' && r.maai === 'issoku' && !r.maai_ai, '人が付けた枠・状態・間合はそのまま');
}

// --- 間合の境目（アプリと同じ: >0.35 遠間 / >0.2 一足一刀 / それ以下 近間）
{
  const at = (dx) => {
    const skel = { pose_fps: 10, frames: Array.from({ length: N }, () => frame(person(0.5 - dx / 2), person(0.5 + dx / 2))) };
    return m.prefillPositions(skel, [0.5], {}).items['0.500']?.maai;
  };
  ok(at(0.36) === 'toma' && at(0.30) === 'issoku' && at(0.26) === 'issoku', '間合の帯');
}
// --- 動画の終わり（骨格より後の時刻）でも落ちない
{
  const skel = { pose_fps: 10, frames: Array.from({ length: N }, () => frame(person(0.3), person(0.7))) };
  let threw = false; try { m.prefillPositions(skel, [5.99, 6.04, 9], {}); } catch { threw = true; }
  ok(!threw, '動画の終わり・骨格より後の時刻でも落ちない');
}

// --- 4. 未確認は未完成・採点に入れない
{
  const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.6 }, box2 = { x: 0.6, y: 0.1, w: 0.2, h: 0.6 };
  const label = (ai) => ({ kind: 'positions', worklist: [0.5], anchors: [{ t: 0.5 }],
    items: { '0.500': { p1: { status: 'visible', box, ai }, p2: { status: 'visible', box: box2, ai }, maai: 'toma', center: 'even' } } });
  ok(!m.checkComplete(label('suggested')).complete, 'suggested は未完成');
  ok(m.checkComplete(label('accepted')).complete && m.checkComplete(label(undefined)).complete, 'accepted・印なし（古いデータ）は完成');
  const skel = { pose_fps: 10, frames: Array.from({ length: 11 }, () => frame(person(0.2), person(0.7))) };
  ok(m.scoreTracking(label('suggested'), skel).p1.denominator === 0, 'suggested は採点に入れない');
}

// --- 5. 読み込みの正規化
{
  const manifest = { sha256: 'a'.repeat(64), bytes: 1, duration: 6, width: 1920, height: 1080, avg_fps: 30, fps_source: 'measured', time_base: 'browser_currentTime_sec' };
  const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.6 };
  const text = JSON.stringify({ version: 1, kind: 'positions', schema_version: 1, video_name: 'v.mp4', manifest, anchors: [], labeler: 'x', tool: 'web',
    items: { '0.500': { p1: { status: 'visible', box, ai: 'suggested' }, p2: { status: 'visible', box, ai: 'へん' }, maai: 'toma', maai_ai: 'edited' } } });
  let d = null; try { d = m.parsePositionLabels(text); } catch (e) { console.error(e); }
  const r = d?.items['0.500'];
  ok(r?.p1.ai === 'suggested' && r?.p2.ai === undefined && r?.maai_ai === 'edited', '位置の ai 印は残る・へんな値は捨てる');
  const st = JSON.stringify({ version: 1, kind: 'strikes', video: 'v.mp4', video_name: 'v.mp4', video_fps: 30, frames_file: 'v.json', pose_fps: 10, reviewed: [[0, 6]], attribution: 'side', labeler: 'x', tool: 'web',
    marks: [{ t: 1, frame: 30, side: 'R', tech: 'men', ai: 'accepted', ai_suggest: { side: 'R', tech: 'men' } }, { t: 2, frame: 60, side: 'L', ai: 'ちがう', ai_suggest: { side: 'X' } }] });
  let s = null; try { s = m.parseStrikeLabels(st); } catch (e) { console.error(e); }
  ok(s?.marks[0].ai === 'accepted' && s?.marks[0].ai_suggest?.tech === 'men' && s?.marks[1].ai === undefined && s?.marks[1].ai_suggest === undefined, '打突の ai 印は残る・へんな値は捨てる');
}

// --- 6. 打突の中身をAIがまとめて入れたもの
{
  const base = { version: 1, kind: 'strikes', video: 'v.mp4', video_name: 'v.mp4', video_fps: 30, frames_file: 'v.json', pose_fps: 10, attribution: 'side', tool: 'web', manifest: { duration: 10 }, reviewed: [[0, 10]] };
  const aiMark = { t: 2, frame: 60, side: 'L', tech: 'men', cat: 'oji', center: 'self', detail_ai: 'suggested', ai_detail: { tech: 'men', cat: 'oji' } };
  ok(!m.checkComplete({ ...base, marks: [aiMark] }).complete, '中身が未確認の印は未完成');
  ok(m.checkComplete({ ...base, marks: [{ ...aiMark, detail_ai: 'accepted' }] }).complete, '確かめた中身は完成');
  const hd = m.humanDetail(aiMark);
  ok(hd.tech === undefined && hd.cat === undefined && hd.center === 'self', '未確認のAIの値はチェックの突き合わせに入れない（人が選んだ値は入れる）');
  const { manifest: _skip, ...noManifest } = base;
  const p = m.parseStrikeLabels(JSON.stringify({ ...noManifest, labeler: 'a', marks: [aiMark, { t: 3, frame: 90, side: 'R', detail_ai: 'へん', ai_detail: { tech: 'へん' } }] }));
  ok(p.marks[0].detail_ai === 'suggested' && p.marks[0].ai_detail?.cat === 'oji' && p.marks[1].detail_ai === undefined && p.marks[1].ai_detail === undefined, '中身の ai 印は残る・へんな値は捨てる');
  const a = { ...base, labeler: 'a', marks: [aiMark] }, b = { ...base, labeler: 'b', marks: [{ t: 2.05, frame: 61, side: 'L', tech: 'kote' }] };
  const c = m.clusterStrikes([a, b]).clusters[0];
  ok(c.details[0].tech === undefined && c.details[1].tech === 'kote', '2人の突き合わせで、未確認のAIの技は食い違いにならない');
  const sent = m.withoutUnconfirmedAi({ ...base, marks: [aiMark, { ...aiMark, t: 5, detail_ai: 'accepted' }] });
  ok(sent.marks[0].tech === undefined && sent.marks[0].cat === undefined && sent.marks[0].center === 'self' && sent.marks[0].ai_detail.tech === 'men'
    && sent.marks[1].tech === 'men', '送る時は未確認のAIの値だけ外す（控えと、確かめた印は残す）');
}

if (fails) { console.error(`${fails} 件 NG`); process.exit(1); }
console.log('position prefill: OK');
