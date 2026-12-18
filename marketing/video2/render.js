// Renders promo.html frame by frame for one format.
// node render.js <w|v|s|p> preview            -> preview PNGs in out/pv-<f>/
// node render.js <w|v|s|p> frames [fps] [dur]  -> JPEG frames in out/frames-<f>/
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const SIZES = { w: [1920, 1080], v: [1080, 1920], s: [1080, 1080], p: [1080, 1350] };

(async () => {
  const [, , f = 'w', mode = 'preview', fps = '30', dur = '28'] = process.argv;
  const [width, height] = SIZES[f];
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await p.goto('file://' + path.resolve(__dirname, 'promo.html') + '?f=' + f);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1500);
  if (mode === 'preview') {
    const dir = path.join(__dirname, 'out', 'pv-' + f);
    fs.mkdirSync(dir, { recursive: true });
    for (const t of [1.6, 4.9, 7.5, 9.9, 14.4, 16.9, 20.6, 26.5]) {
      await p.evaluate((t) => seek(t), t);
      await p.screenshot({ path: path.join(dir, `t${t}.png`) });
    }
  } else {
    const dir = path.join(__dirname, 'out', 'frames-' + f);
    fs.mkdirSync(dir, { recursive: true });
    const n = Math.round(+fps * +dur);
    for (let i = 0; i < n; i++) {
      await p.evaluate((t) => seek(t), i / +fps);
      await p.screenshot({
        path: path.join(dir, `f${String(i).padStart(5, '0')}.jpg`),
        type: 'jpeg',
        quality: 92,
      });
    }
  }
  await b.close();
})();
