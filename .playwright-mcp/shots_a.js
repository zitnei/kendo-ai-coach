async (page) => {
  const ONLY = ["login", "register", "screen", "family", "players", "player-form", "karte", "sample"];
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
  async function shot(name, opts) { if (!ONLY.includes(name)) return; return shot2(name, opts); }
  async function shot2(name, { who = 'child', url, prep, clip, maxH = 820, minY, points = [] }) {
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

  // ---- はじめに ----
  await shot('login', { who: 'guest', url: '/login', clip: () => page.locator('div.max-w-md'), points: [
    [1, () => page.locator('#email'), 'メールアドレスかIDを入れる'],
    [2, () => page.locator('#password'), 'パスワードを入れる'],
    [3, R('button', 'ログイン'), 'ログインを押す'],
    [4, R('link', 'パスワードを忘れた'), '忘れたときはここ'],
    [5, R('link', '新規登録'), 'はじめての人はここ'],
  ] });
  await shot('register', { who: 'guest', url: '/register', clip: () => page.locator('div.max-w-md'), maxH: 1200, points: [
    [1, T('子どもの分析や結果を見ます'), '親か子どもを選ぶ'],
    [2, () => page.locator('#name'), 'お名前'],
    [3, () => page.locator('#login_id'), 'ID（ログインの名前）'],
    [4, () => page.locator('#email'), 'メールアドレス'],
    [5, () => page.locator('#password'), 'パスワード'],
    [6, () => page.locator('#code'), '家族コード（あれば）'],
    [7, R('button', '登録する'), '登録するを押す'],
  ] });
  await shot('screen', { who: 'child', url: '/home', clip: { x: 0, y: 0, w: 1280, h: 620 }, points: [
    [1, () => page.locator('aside').first(), '左のメニュー'],
    [2, () => page.locator('header img').first(), 'ロゴ：ホームにもどる'],
    [3, T('（子ども（選手））'), 'あなたの名前と立場'],
    [4, () => page.getByTitle('デザインを変える'), '画面の色を変える'],
    [5, () => page.locator('header button').last(), 'ログアウト'],
  ] });

  // ---- 家族と選手 ----
  await shot('family', { who: 'child', url: '/family', clip: M, maxH: 900, points: [
    [1, R('button', 'コピー'), '家族コードをコピー'],
    [2, T('家族の人', true), 'つながっている人'],
    [3, T('別の家族コードでつなぐ', true), 'あとから家族に入る'],
    [4, T('あなたの名前', true), '名前を変える'],
    [5, T('あなたのID（ログインに使う名前）', true), 'IDを変える'],
  ] });
  await shot('players', { who: 'child', url: '/players', clip: M, maxH: 640, points: [
    [1, R('button', '新規登録'), '選手カードを作る'],
    [2, T('剣道 太郎', true), '選手カード'],
    [3, T('アップロード（骨格分析）'), 'この選手の動画を入れる'],
    [4, T('心技体の結果'), 'まとめ（カルテ）を見る'],
  ] });
  await shot('player-form', { who: 'child', url: '/players', prep: async () => { await page.getByRole('button', { name: '新規登録' }).click(); }, clip: M, maxH: 860, points: [
    [1, () => page.locator('main input').first(), '名前（これだけ必須）'],
    [2, T('身長（cm）'), '身長・体重など'],
    [3, R('button', '登録'), '登録を押す'],
  ] });
  await shot('karte', { who: 'guest', url: '/karte?name=' + encodeURIComponent('山田 太郎（例）'), clip: { x: 0, y: 0, w: 1280, h: 820 }, points: [
    [1, T('印刷', true), '紙に印刷'],
    [2, T('期間', true), '見たい月を選ぶ'],
    [3, T('心の自己チェック', true), '心'],
    [4, T('骨格分析（動画）', true), '技'],
  ] });
  await shot('sample', { who: 'child', url: '/players', prep: async () => { await page.getByText('サンプル', { exact: true }).first().click(); }, clip: () => page.getByText('2人・使い方を見せるための見本の選手です').locator('xpath=ancestor::section[1] | ancestor::div[contains(@class,"rounded")][1]').last(), minY: undefined, maxH: 700, points: [
    [1, T('中学生', true), '年れいを選ぶ'],
    [2, R('button', 'デモを作る'), 'デモを作る'],
    [3, T('山田 太郎（例）', true), '見本の選手'],
  ] });

  // ---- 動画で分析 ----
  await shot('upload-setup', { who: 'child', url: '/upload', clip: { x: 300, y: 60, w: 980, h: 330 }, points: [
    [1, T('年齢区分', true), '大人か子供'],
    [2, T('技', true), '面・小手・胴・突き'],
    [3, T('骨格モデル（精度・速度）'), 'ふつうはバランス'],
    [4, T('追加した動画', true), '入れた動画がここに'],
  ] });
  await shot('mind', { who: 'child', url: '/upload', clip: () => page.getByText('メンタルチェックリスト（12項目）').locator('xpath=ancestor::div[contains(@class,"rounded")][1]'), maxH: 760, points: [
    [1, T('心の自己チェック（52問）を開く'), '52問に答える'],
    [2, () => page.getByPlaceholder(/受検コード/).first(), '受検コードを入れる'],
    [3, R('button', '取り込む'), '取り込む'],
    [4, T('この端末だけで答える'), '記録に残さず答える'],
    [5, T('その場で答える', true), '12問をその場で'],
  ] });
  await shot('body', { who: 'child', url: '/upload', clip: () => page.getByText('新体力テスト（体の点数）').locator('xpath=ancestor::div[contains(@class,"rounded")][1]'), maxH: 760, points: [
    [1, T('新体力テストの記録シートを開く'), '記録シートで入れる'],
    [2, () => page.getByPlaceholder(/受検コード/).nth(1), '受検コードで取り込む'],
    [3, T('年齢（4月1日時点）'), 'ここに直接入れてもOK'],
  ] });
  await shot('video', { who: 'child', url: '/upload', clip: () => page.getByText('クリックして動画を選択').locator('xpath=ancestor::div[contains(@class,"border-dashed")][1]'), maxH: 500, points: [
    [1, T('クリックして動画を選択'), 'ここを押して動画を選ぶ'],
  ] });

  // ---- 結果を見る ----
  await shot('list', { who: 'guest', url: '/analyses', prep: async () => { await page.evaluate(() => { const h = [...document.querySelectorAll('main *')].find(e => e.textContent?.trim() === '本格分析（サンプル選手）'); const sec = h?.closest('section,div.rounded-2xl,div.rounded-xl'); if (sec) sec.style.display = 'none'; }); }, clip: M, maxH: 860, points: [
    [1, T('すべて', true), '大人・子供で分ける'],
    [2, T('総合', true), 'いちばん新しい点数'],
    [3, T('スコア推移', true), '伸びがわかるグラフ'],
  ] });
  await shot('history', { who: 'guest', url: '/analyses', clip: () => page.getByText('分析履歴', { exact: true }).locator('xpath=ancestor::div[1]/..'), maxH: 520, points: [
    [1, T('【例】山田太郎・面の打ち込み③'), '押すと結果が開く'],
  ] });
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

  // ---- お手本と学び ----
  await shot('ref', { who: 'child', url: '/reference-videos', clip: M, maxH: 720, points: [
    [1, R('button', 'お手本動画'), '八段の先生のお手本'],
    [2, R('button', '強豪校・監督'), '強い大学・高校'],
    [3, R('button', 'スライド資料'), 'スライド'],
    [4, R('button', '新規登録'), 'お手本を登録'],
  ] });
  await shot('slide', { who: 'child', url: '/reference-videos', prep: async () => { await page.getByRole('button', { name: 'スライド資料' }).first().click(); }, clip: M, maxH: 720, points: [
    [1, R('button', 'スライド資料'), 'スライド資料のタブ'],
  ] });
  await shot('kengo', { who: 'child', url: '/kengo', clip: M, maxH: 760, points: [
    [1, T('宮本武蔵', false), '名人のお話'],
  ] });
  await shot('byage', { who: 'child', url: '/by-age', clip: M, maxH: 820, points: [
    [1, R('button', '小学生'), '年代を選ぶ'],
    [2, T('絵を大きく表示'), '絵を大きく'],
  ] });
  await shot('home', { who: 'child', url: '/home', clip: () => page.getByText('剣豪の教え', { exact: false }).locator('xpath=ancestor::section[1] | ancestor::div[contains(@class,"rounded")][1]').last(), maxH: 760, points: [
    [1, T('剣豪の教え'), '日がわりの教え'],
  ] });
  await shot('trivia', { who: 'child', url: '/trivia', clip: M, maxH: 640, points: [] });

  // ---- AIとみんな ----
  await shot('chat', { who: 'child', url: '/chat', clip: M, maxH: 820, points: [
    [1, T('面打ちのコツを教えて'), '質問の例を押してもOK'],
    [2, () => page.locator('main textarea'), 'ここに質問を書く'],
    [3, T('リセット'), '会話をはじめから'],
  ] });
  await shot('proposal', { who: 'child', url: '/proposals', clip: M, maxH: 640, points: [
    [1, R('button', '提案する'), '提案を書く'],
    [2, T('提案中', true), '状態でしぼる'],
  ] });

  // ---- 管理者 ----
  await shot('admin', { who: 'admin', url: '/admin', clip: M, maxH: 760, points: [
    [1, R('button', '利用者'), '利用者・家族・利用状況'],
    [2, () => page.locator('main select').first(), '立場を変える'],
    [3, R('button', 'くわしく'), '担当・ID・仮パスワード'],
  ] });
  await shot('label', { who: 'guest', url: '/label', clip: { x: 0, y: 0, w: 1280, h: 760 }, points: [] });

  return { result, missing };
}
