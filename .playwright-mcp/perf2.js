async (page) => {
  const ctx = page.context();
  // phone: スマホ相当（CPU 4倍遅く、回線 下り 1.6Mbps・往復 150ms）。pc: そのまま
  const run = async (url, mode) => {
    const p = await ctx.newPage();
    await p.setViewportSize(mode === 'phone' ? { width: 390, height: 844 } : { width: 1920, height: 1080 });
    await p.goto(new URL(url).origin + '/login');
    await p.evaluate(() => { localStorage.setItem('kendo_theme', 'kaga'); localStorage.setItem('kendo_kids', '0'); localStorage.removeItem('kendo_token'); });
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Network.enable');
    await cdp.send('Network.clearBrowserCache');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    if (mode === 'phone') {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    }
    let bytes = 0; cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength; });
    await p.addInitScript(() => {
      window.__lt = 0; window.__lcp = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ type: 'longtask', buffered: true });
      new PerformanceObserver((l) => { const es = l.getEntries(); window.__lcp = es[es.length - 1].startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForTimeout(mode === 'phone' ? 6000 : 2500);
    const r = await p.evaluate(() => ({ lcp: Math.round(window.__lcp), busy: Math.round(window.__lt) }));
    await p.close();
    return { ...r, kb: Math.round(bytes / 1024) };
  };
  const avg = (a) => Object.fromEntries(Object.keys(a[0]).map((k) => [k, Math.round(a.reduce((s, x) => s + x[k], 0) / a.length)]));
  const out = {};
  for (const mode of ['pc', 'phone']) {
    for (const [name, origin] of [['before', 'http://localhost:4174'], ['after', 'http://localhost:4175']]) {
      const rs = []; for (let i = 0; i < 3; i++) rs.push(await run(origin + '/home', mode));
      out[`${mode}_${name}`] = avg(rs);
    }
  }
  return out;
}
