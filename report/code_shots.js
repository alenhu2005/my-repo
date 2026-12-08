// code_shots.js — 產生簡報用的「程式碼截圖」（第二步：把 code_shots.py 產生的 HTML 截圖成 figures/code_*.png）
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'output', 'code_shots.json'), 'utf8'));
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 800 }, deviceScaleFactor: 2 });
  for (const key of Object.keys(man)) {
    await page.goto('file://' + path.join(ROOT, 'report', 'code_html', `${key}.html`));
    await page.evaluate(() => document.fonts.ready);
    const win = await page.$('.win');
    await win.screenshot({ path: path.join(ROOT, 'figures', `code_${key}.png`), omitBackground: true });
  }
  await browser.close();
  console.log('code shots:', Object.keys(man).length);
})();
