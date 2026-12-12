const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [, , mode, fps = '30', dur = '51'] = process.argv;
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.resolve('promo-vertical.html'));
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1500);
  if (mode === 'preview') {
    const ts = [3.5, 9.5, 14, 20.5, 27, 34.5, 42.5, 49];
    for (const t of ts) {
      await p.evaluate((t) => seek(t), t);
      await p.screenshot({ path: `pvv_${t}.png` });
    }
  } else {
    const n = Math.round(+fps * +dur);
    for (let i = 0; i < n; i++) {
      await p.evaluate((t) => seek(t), i / +fps);
      await p.screenshot({
        path: `framesv/f${String(i).padStart(5, '0')}.jpg`,
        type: 'jpeg',
        quality: 92,
      });
    }
  }
  await b.close();
})();
