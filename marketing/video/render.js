const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [, , mode, fps = '30', dur = '45'] = process.argv;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.resolve('' + (process.env.SRC || 'promo.html') + ''));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1500);
  if (mode === 'preview') {
    for (const t of [3.5, 8.5, 12.5, 18.5, 24.5, 31.5, 37.5, 43.5]) {
      await p.evaluate((t) => seek(t), t);
      await p.screenshot({ path: `pv_${t}.png` });
    }
  } else {
    const n = Math.round(+fps * +dur);
    for (let i = 0; i < n; i++) {
      await p.evaluate((t) => seek(t), i / +fps);
      await p.screenshot({
        path: `frames/f${String(i).padStart(5, '0')}.jpg`,
        type: 'jpeg',
        quality: 92,
      });
    }
  }
  await b.close();
})();
