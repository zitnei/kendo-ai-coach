async (page) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const ctx = page.context();
  const run = async (url, setup) => {
    const p = await ctx.newPage();
    await p.setViewportSize({ width: 1920, height: 1080 });
    await p.goto(new URL(url).origin + '/login');
    await p.evaluate(setup);
    await p.addInitScript(() => {
      window.__lt = 0; window.__lcp = 0;
      new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt += e.duration; }).observe({ type: 'longtask', buffered: true });
      new PerformanceObserver((l) => { const es = l.getEntries(); window.__lcp = es[es.length - 1].startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
    });
    const t0 = Date.now();
    await p.goto(url, { waitUntil: 'load' });
    await p.waitForTimeout(2500);
    const load = await p.evaluate(() => {
      const n = performance.getEntriesByType('navigation')[0];
      return { dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd), lcp: Math.round(window.__lcp), longtask: Math.round(window.__lt),
        bytes: Math.round(performance.getEntriesByType('resource').reduce((s, r) => s + (r.transferSize || 0), 0) / 1024) };
    });
    // スクロールのなめらかさ: 3秒かけて下まで→上まで動かし、1コマにかかった時間を測る
    const scroll = await p.evaluate(async () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      const frames = []; let last = performance.now(); const start = last;
      await new Promise((res) => {
        const step = (t) => {
          frames.push(t - last); last = t;
          const k = (t - start) / 3000;
          window.scrollTo(0, max * (k < 0.5 ? k * 2 : 2 - k * 2));
          if (t - start < 3000) requestAnimationFrame(step); else res(null);
        };
        requestAnimationFrame(step);
      });
      frames.shift();
      const sorted = [...frames].sort((a, b) => a - b);
      return { fps: Math.round(1000 / (frames.reduce((a, b) => a + b, 0) / frames.length)), p95ms: Math.round(sorted[Math.floor(sorted.length * 0.95)]), jank: frames.filter((f) => f > 34).length };
    });
    await p.close();
    return { ...load, ...scroll };
  };
  const adultKaga = () => { localStorage.setItem('kendo_theme', 'kaga'); localStorage.setItem('kendo_kids', '0'); localStorage.removeItem('kendo_token'); };
  const kids = () => { localStorage.setItem('kendo_theme', 'default'); localStorage.setItem('kendo_kids', '1'); localStorage.removeItem('kendo_token'); };
  const out = { old: [], new: [], newKids: [] };
  for (let i = 0; i < 3; i++) {
    out.old.push(await run('http://localhost:4174/home', adultKaga));
    out.new.push(await run('http://localhost:4175/home', adultKaga));
    out.newKids.push(await run('http://localhost:4175/home', kids));
  }
  const avg = (a) => Object.fromEntries(Object.keys(a[0]).map((k) => [k, Math.round(a.reduce((s, x) => s + x[k], 0) / a.length)]));
  return { old_10_20: avg(out.old), new: avg(out.new), new_kids: avg(out.newKids) };
}
