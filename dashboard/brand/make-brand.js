// Renders brand.html's pictures: each theme's logo (WebP, 3x) and favicon (PNG, 64 px) into dashboard/site/brand/,
// and its decorations as SVG files into dashboard/site/themes/<theme>/. Run from the repo root:
//   node dashboard/brand/make-brand.js            every picture
//   node dashboard/brand/make-brand.js nordic     only the names that contain "nordic"
// Needs Playwright with Chromium (npm i --no-save playwright && npx playwright install chromium).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const SITE = path.join(__dirname, '..', 'site');
const only = process.argv[2] || '';
const open = async (browser, hash, scale = 1) => {
  const page = await browser.newPage({ deviceScaleFactor: scale });
  page.on('pageerror', (e) => console.error(`brand.html: ${e.message}`)); // one theme's broken file shouldn't stop the rest
  await page.goto(`file://${path.join(__dirname, 'brand.html')}#${hash}`);
  await page.waitForSelector('body[data-ready]');
  return page;
};

(async () => {
  const browser = await chromium.launch();
  const list = await open(browser, 'svgs');
  const names = await list.evaluate(() => Object.keys(TARGETS));
  const svgs = await list.evaluate(() => window.SVG_TEXT);
  for (const [name, svg] of Object.entries(svgs)) {
    if (!name.includes(only)) continue;
    const file = path.join(SITE, 'themes', `${name}.svg`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, svg);
    console.log(`themes/${name}.svg`, svg.length, 'bytes');
  }
  await list.close();
  for (const name of names.filter((n) => n.includes(only))) {
    const logo = name.startsWith('logo-');
    const page = await open(browser, name, logo ? 3 : 1);
    let png = await page.locator('#out > svg').screenshot({ omitBackground: true });
    if (logo) {
      // Trimmed to what's drawn (an SVG's bounding box counts clipped shapes too), then WebP: Chromium encodes
      // it, about a fifth of the PNG, transparency kept
      png = Buffer.from(await page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const a = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        a.drawImage(img, 0, 0);
        const px = a.getImageData(0, 0, img.width, img.height).data;
        let [x0, y0, x1, y1] = [img.width, img.height, -1, -1];
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) if (px[(y * img.width + x) * 4 + 3] > 6) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
        const pad = 12;
        x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(img.width - 1, x1 + pad); y1 = Math.min(img.height - 1, y1 + pad);
        const c = Object.assign(document.createElement('canvas'), { width: x1 - x0 + 1, height: y1 - y0 + 1 });
        c.getContext('2d').drawImage(img, -x0, -y0);
        return c.toDataURL('image/webp', 0.9).split(',')[1];
      }, png.toString('base64')), 'base64');
    }
    const file = `${name}.${logo ? 'webp' : 'png'}`;
    fs.writeFileSync(path.join(SITE, 'brand', file), png);
    // A logo's width / height is its theme's --logo-ratio
    const size = await page.evaluate(async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); return `${i.width} / ${i.height}`; }, png.toString('base64'));
    console.log(`brand/${file}`, png.length, 'bytes,', size);
    await page.close();
  }
  await browser.close();
})();
