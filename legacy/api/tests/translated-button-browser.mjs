import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { createRequire } from 'node:module';

// Chạy riêng nút thật, không gửi yêu cầu ghi tới ERP.
const root = fileURLToPath(new URL('../../web/', import.meta.url));
const { createServer } = await import(createRequire(new URL('../../web/package.json', import.meta.url)).resolve('vite'));
const server = await createServer({ root, configFile: false, appType: 'custom', plugins: [{
  name: 'button-check',
  resolveId(id) { if (id === '/button-check.js') return root + 'button-check.js'; },
  load(id) {
    if (id !== root + 'button-check.js') return;
    return `
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { Button } from '/src/custom-ui/index.tsx';
      const root = createRoot(document.getElementById('test'));
      window.renderButton = loading => root.render(React.createElement(Button, { loading }, 'Lưu'));
      window.renderButton(false);
    `;
  },
}], server: { host: '127.0.0.1', port: 0, hmr: false } });
let browser;
try {
  server.middlewares.use('/button-check', (_, response) => {
    response.setHeader('Content-Type', 'text/html');
    response.end('<div id="test"></div><script type="module" src="/button-check.js"></script>');
  });
  await server.listen();
  browser = await puppeteer.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(new URL('button-check', server.resolvedUrls.local[0]).href);
  await page.waitForSelector('button', { timeout: 8000 });
  await page.evaluate(() => {
    const button = document.querySelector('button');
    const label = document.createTreeWalker(button, NodeFilter.SHOW_TEXT).nextNode();
    const translated = document.createElement('font');
    translated.textContent = label.textContent;
    label.replaceWith(translated);
    window.renderButton(true);
  });
  await page.waitForSelector('button:disabled .ant-btn-loading-icon', { timeout: 4000 });
  await page.evaluate(() => window.renderButton(false));
  await page.waitForSelector('button:enabled', { timeout: 4000 });
  assert.equal(await page.$eval('button', button => button.textContent), 'Lưu');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
