// Renders the README's pictures at 2x: docs/banner.html to docs/banner.jpg and docs/architecture.html to
// docs/architecture.jpg. Run from the repo root: node docs/make-images.js
// Needs Playwright with Chromium (npm i --no-save playwright && npx playwright install chromium).
const path = require('path');
const { chromium } = require('playwright');

const PICTURES = [['banner.html', '#banner', 'banner.jpg'], ['architecture.html', '#map', 'architecture.jpg']];

(async () => {
  const browser = await chromium.launch();
  for (const [page_, box, out] of PICTURES) {
    const page = await browser.newPage({ deviceScaleFactor: 2 });
    await page.goto('file://' + path.join(__dirname, page_));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0)); // the logos
    const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length);
    if (fonts < 2) throw new Error(`${page_}: fonts did not load: check dashboard/site/fonts/`);
    await page.waitForFunction(() => !document.querySelector('[data-lines]') || document.body.dataset.ready); // the map's lines
    // JPEG: the gradients and the logo make a big PNG; this is about a quarter.
    await page.locator(box).screenshot({ path: path.join(__dirname, out), type: 'jpeg', quality: 92 });
    await page.close();
  }
  await browser.close();
})();
