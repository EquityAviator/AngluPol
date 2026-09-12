// Diagram screenshot helper — renders an HTML diagram to PNG at 2x device scale.
// (PNG screenshots for embedded diagrams are the sanctioned pipeline for Report-route figures.)
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const [,, htmlFile, outFile, widthArg, heightArg] = process.argv;
  const width = parseInt(widthArg || '1200', 10);
  const height = parseInt(heightArg || '860', 10);
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width, height },
    deviceScaleFactor: 2,
  });
  await page.goto('file://' + path.resolve(htmlFile), { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  const el = await page.$('.canvas');
  await el.screenshot({ path: outFile });
  await browser.close();
  console.log('Saved', outFile);
})();
