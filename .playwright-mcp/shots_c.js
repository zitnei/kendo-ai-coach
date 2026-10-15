async (page) => {
  const ONLY = ["score", "compare", "match", "menu"];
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

  const detail = '/analysis/demo_an_yamada_4';
  await shot('score', { who: 'guest', url: detail, clip: () => M(), maxH: 470, points: [
    [1, T('総合スコア'), '総合スコア（100点まん点）'],
    [2, T('一覧に戻る'), '一覧にもどる'],
  ] });
  await shot('compare', { who: 'guest', url: detail, clip: () => page.getByText('良いところ・よくないところ（8段基準・数値化）').locator('xpath=ancestor::div[contains(@class,"rounded")][1]'), maxH: 800, points: [
    [1, T('良いところ・よくないところ（8段基準・数値化）'), '良いところ・よくないところ'],
    [2, T('お手本・古文書と見比べる'), 'お手本とならべて見る'],
  ] });
  await shot('match', { who: 'guest', url: detail, clip: () => page.getByText('試合分析', { exact: true }).locator('xpath=ancestor::div[contains(@class,"rounded")][1]'), maxH: 860, points: [
    [1, T('試合分析', true), '試合の分析'],
    [2, T('4つの争い', false), '中心・距離・タイミング・心'],
  ] });
  await shot('menu', { who: 'guest', url: detail, clip: () => page.getByText('パーソナライズ練習メニュー', { exact: true }).locator('xpath=ancestor::div[contains(@class,"rounded")][1]'), maxH: 860, points: [
    [1, T('パーソナライズ練習メニュー', true), 'あなただけの練習メニュー'],
  ] });

  return { result, missing };
}
