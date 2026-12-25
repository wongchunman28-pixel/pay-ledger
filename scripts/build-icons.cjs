// node scripts/build-icons.cjs   (needs Playwright)
const { chromium } = require('playwright');
const { readFileSync } = require('fs');
const { join } = require('path');
(async () => {
  const svg = readFileSync(join(__dirname, 'icon.svg'), 'utf8');
  const b = await chromium.launch();
  for (const size of [180, 192, 512]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    await p.setContent(`<style>body{margin:0}svg{display:block;width:${size}px}</style>${svg}`);
    await p.screenshot({ path: join(__dirname, `../docs/icons/icon-${size}.png`) });
  }
  await b.close();
})();
