// 剣道AIコーチの稼働状況のページ（Cloudflare Workers・無料プラン）。
// 1分ごとにサーバー（KAGOYA）の /health を確かめて D1 に記録し、ページで「動いている／止まっている」と
// この24時間・7日間の動いていた割合、止まっていた時間帯を見せる。個人の情報は何も扱わない。
const TARGET = 'https://133-18-141-81.sslip.io/health';
const KEEP_DAYS = 14;

async function check(env) {
  const t0 = Date.now();
  let ok = 0, ms = null, note = '';
  try {
    const r = await fetch(TARGET, { cf: { cacheTtl: 0 }, signal: AbortSignal.timeout(20000) });
    ms = Date.now() - t0;
    const body = await r.text();
    ok = r.ok && body.includes('"ok":true') ? 1 : 0;
    if (!ok) note = `HTTP ${r.status}`;
  } catch (e) {
    note = String(e && e.name === 'TimeoutError' ? 'timeout' : (e && e.message) || e).slice(0, 80);
  }
  const ts = Math.floor(Date.now() / 1000);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO checks (ts, ok, ms, note) VALUES (?, ?, ?, ?)').bind(ts, ok, ms, note),
    env.DB.prepare('DELETE FROM checks WHERE ts < ?').bind(ts - KEEP_DAYS * 86400),
  ]);
}

async function summary(env) {
  const now = Math.floor(Date.now() / 1000);
  const last = await env.DB.prepare('SELECT ts, ok, ms, note FROM checks ORDER BY ts DESC LIMIT 1').first();
  const rate = async (sec) => env.DB.prepare('SELECT COUNT(*) n, SUM(ok) up FROM checks WHERE ts >= ?').bind(now - sec).first();
  const d1 = await rate(86400), d7 = await rate(7 * 86400);
  // 止まっていた時間帯（続けて ok=0 の所をまとめる）
  const rows = (await env.DB.prepare('SELECT ts, ok FROM checks WHERE ts >= ? ORDER BY ts').bind(now - 7 * 86400).all()).results || [];
  const downs = [];
  let start = null, prev = null;
  for (const r of rows) {
    if (!r.ok && start == null) start = r.ts;
    if (r.ok && start != null) { downs.push({ from: start, to: r.ts }); start = null; }
    prev = r.ts;
  }
  if (start != null) downs.push({ from: start, to: null });
  const pct = (x) => (x && x.n ? Math.round((1000 * (x.up || 0)) / x.n) / 10 : null);
  return { last, up24h: pct(d1), up7d: pct(d7), checks24h: d1 ? d1.n : 0, downs: downs.slice(-10).reverse(), now };
}

const jst = (ts) => new Date(ts * 1000).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function page(s) {
  const up = s.last && s.last.ok;
  const stale = !s.last || s.now - s.last.ts > 300;
  const state = stale ? ['確かめられていません', '#8a8a85', '#f1efe8'] : up ? ['動いています', '#3b6d11', '#eaf3de'] : ['止まっています', '#a32d2d', '#fcebeb'];
  const downs = s.downs.length
    ? s.downs.map((d) => `<li>${jst(d.from)} 〜 ${d.to ? jst(d.to) + `（約${Math.max(1, Math.round((d.to - d.from) / 60))}分）` : '今も止まっています'}</li>`).join('')
    : '<li>この7日間、止まった時間はありません</li>';
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="refresh" content="60"><title>剣道AIコーチ 稼働状況</title>
<style>body{margin:0;background:#f6f1e7;font-family:system-ui,"Hiragino Sans","Yu Gothic",sans-serif;color:#2c2c2a}
main{max-width:560px;margin:0 auto;padding:24px 16px}h1{font-size:20px;margin:0 0 16px}
.card{background:#fff;border:1px solid #e3dccf;border-radius:14px;padding:16px;margin-bottom:12px}
.state{font-size:24px;font-weight:bold;border-radius:10px;padding:14px;text-align:center}
.row{display:flex;gap:10px}.row .card{flex:1;text-align:center}.num{font-size:22px;font-weight:bold}
small,.s{color:#6b6a64;font-size:13px}ul{margin:6px 0 0;padding-left:20px;line-height:1.8}</style></head><body><main>
<h1>剣道AIコーチ 稼働状況</h1>
<div class="card"><div class="state" style="color:${state[1]};background:${state[2]}">${state[0]}</div>
<p class="s">分析・ログイン・AIコメントのサーバー。${s.last ? `最後に確かめた時刻 ${jst(s.last.ts)}${s.last.ms != null ? `（返事まで ${(s.last.ms / 1000).toFixed(1)}秒）` : ''}` : ''}</p></div>
<div class="row"><div class="card"><div class="num">${s.up24h ?? '—'}%</div><small>この24時間</small></div>
<div class="card"><div class="num">${s.up7d ?? '—'}%</div><small>この7日間</small></div></div>
<div class="card"><b>止まっていた時間</b><ul>${downs}</ul></div>
<p class="s">1分ごとに自動で確かめています。このページは1分ごとに新しくなります。止まっているときも、骨格の抽出はブラウザだけで続けられます。</p>
</main></body></html>`;
}

export default {
  async scheduled(_event, env, ctx) { ctx.waitUntil(check(env)); },
  async fetch(req, env) {
    const url = new URL(req.url);
    const s = await summary(env);
    if (url.pathname === '/api/status') {
      return Response.json({ up: !!(s.last && s.last.ok), lastCheck: s.last ? s.last.ts : null, up24h: s.up24h, up7d: s.up7d, downs: s.downs },
        { headers: { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' } });
    }
    if (url.pathname !== '/') return new Response('見つかりません', { status: 404 });
    return new Response(page(s), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  },
};
