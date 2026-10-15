async (page) => {
  const ONLY = ["video","list","history","compare","match","home"];
  const APP = 'http://localhost:5173';
  const API = 'http://127.0.0.1:8766/api';
  const OUT = 'C:/Users/DX16B/Downloads/kendo-ai-coach-main/kendo-ai-coach-main/_mainwt/frontend/public/tutorial/';
  await page.setViewportSize({ width: 1280, height: 860 });

  const login = async (l, p) => (await (await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: l, password: p }) })).json()).token;
  const tokens = { child: await login('けんどう太郎', 'Kendo2026'), admin: await login('dev-admin@example.com', 'testpass123'), guest: null };
  let current = 'none';
  const as = async (who) => {
    if (current === who) return;
    await page.goto(APP + '/login');
    await page.evaluate((t) => { if (t) localStorage.setItem('kendo_token', t); else localStorage.removeItem('kendo_token'); }, tokens[who]);
    current = who;
  };
  const tidy = async () => {
    await page.addStyleTag({ content: '[data-sonner-toaster],[role=region][aria-label*=Notif],li[role=status]{display:none!important} *{transition:none!important;animation:none!important}' });
  };

  // loc: Playwright locator. 返す: ページ座標の箱
  const box = async (loc) => {
    const b = await loc.first().boundingBox({ timeout: 4000 }).catch(() => null);
    if (!b) return null;
    const sy = await page.evaluate(() => scrollY), sx = await page.evaluate(() => scrollX);
    return { x: b.x + sx, y: b.y + sy, w: b.width, h: b.height };
  };

  const result = {}, missing = [];
  async function shot(name, { who = 'child', url, prep, clip, maxH = 820, minY, points = [] }) {
    await as(who);
    if (url) { await page.goto(APP + url); await page.waitForTimeout(2500); }
    await tidy();
    if (prep) { await prep(); await page.waitForTimeout(800); }
    let c;
    if (typeof clip === 'function') c = await box(clip());
    else c = clip;
    if (!c) { missing.push(name + ': clip'); return; }
    c = { x: Math.max(0, Math.round(c.x - 12)), y: Math.max(0, Math.round((minY ?? c.y) - 12)), w: Math.round(c.w + 24), h: Math.round(Math.min(c.h + 24, maxH)) };
    await page.evaluate((y) => window.scrollTo(0, Math.max(0, y - 80)), c.y);
    await page.waitForTimeout(400);
    const pts = [];
    for (const [n, f, label] of points) {
      try {
        const b = await box(f());
        if (!b) { missing.push(`${name} #${n}`); continue; }
        const x = (b.x + Math.min(18, b.w / 2) - c.x) / c.w, y = (b.y + b.h / 2 - c.y) / c.h;
        if (x < 0 || x > 1 || y < 0 || y > 1) { missing.push(`${name} #${n} out`); continue; }
        pts.push({ n, x: +x.toFixed(4), y: +y.toFixed(4), label });
      } catch (e) { missing.push(`${name} #${n} ${String(e).slice(0, 60)}`); }
    }
    await page.screenshot({ path: OUT + name + '.jpg', type: 'jpeg', quality: 82, clip: { x: c.x, y: c.y, width: c.w, height: c.h }, fullPage: true });
    result[name] = { w: c.w, h: c.h, points: pts };
  }
  const T = (t, exact = false) => () => page.getByText(t, { exact });
  const R = (role, name) => () => page.getByRole(role, { name });
  const M = () => page.locator('main');

  // 見出し a から見出し b の手前までを、main の幅で切り出す
  const range = (a, b) => async () => {
    const m = await box(M()); const ya = await box(page.getByText(a, { exact: true }));
    const yb = b ? await box(page.getByText(b, { exact: true })) : null;
    if (!m || !ya) return null;
    return { x: m.x, y: ya.y - 16, w: m.w, h: (yb ? yb.y - 24 : ya.y + 800) - (ya.y - 16) };
  };
  const shotR = async (name, o) => { const f = o.rng; o.clip = { x: 0, y: 0, w: 1, h: 1 }; await as(o.who); await page.goto(APP + o.url); await page.waitForTimeout(2500); const c = await f(); if (!c) { missing.push(name + ': range'); return; } o.clip = c; o.url = null; return shot(name, o); };
  await shot('video', { who: 'child', url: '/upload', clip: () => page.getByText('クリックして動画を選択').locator('xpath=../..'), maxH: 420, points: [
    [1, T('クリックして動画を選択'), 'ここを押して動画を選ぶ'],
  ] });
  await shot('list', { who: 'guest', url: '/analyses', clip: M, maxH: 860, points: [
    [1, T('本格分析（サンプル選手）'), '本物の流れをためせる見本'],
    [2, T('総合', true), 'いちばん新しい点数'],
    [3, T('スコア推移', true), '伸びがわかるグラフ'],
  ] });
  await shotR('history', { who: 'guest', url: '/analyses', rng: range('分析履歴', null), maxH: 460, points: [
    [1, T('【例】山田太郎・面の打ち込み③'), '押すと結果が開く'],
    [2, T('リセット'), '全部消す（注意）'],
  ] });
  await shotR('compare', { who: 'guest', url: '/analysis/demo_an_yamada_4', rng: range('良いところ・よくないところ（8段基準・数値化）', '試合分析'), maxH: 860, points: [
    [1, T('良いところ・よくないところ（8段基準・数値化）'), '良いところ・よくないところ'],
    [2, T('お手本・古文書と見比べる'), 'お手本とならべて見る'],
  ] });
  await shotR('match', { who: 'guest', url: '/analysis/demo_an_yamada_4', rng: range('試合分析', '選手別カウント（左右）'), maxH: 900, points: [
    [1, T('試合分析', true), '試合の分析'],
  ] });
  await shotR('home', { who: 'child', url: '/home', rng: range('剣豪の教え', null), maxH: 700, points: [
    [1, T('剣豪の教え', true), '日がわりの教え'],
    [2, T('別の豆知識'), 'ほかの豆知識'],
  ] });

  return { result, missing };
}
