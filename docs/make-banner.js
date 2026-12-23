// Renders docs/banner.html to docs/banner.jpg at 2x. Run from the repo root: node docs/make-banner.js
// Needs Playwright with Chromium (npm i --no-save playwright && npx playwright install chromium).
const path = require('path');
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.goto('file://' + path.join(__dirname, 'banner.html'));
  await page.evaluate(() => document.fonts.ready);
  const fonts = await page.evaluate(() => [...document.fonts].filter((f) => f.status === 'loaded').length);
  if (fonts < 2) throw new Error('fonts did not load: check dashboard/site/fonts/');
  // JPEG: the gradients and scanlines make a PNG about 900 KB; this is about a quarter.
  await page.locator('#banner').screenshot({ path: path.join(__dirname, 'banner.jpg'), type: 'jpeg', quality: 92 });
  await browser.close();
})();
