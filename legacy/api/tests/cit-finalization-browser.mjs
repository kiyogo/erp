import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { preview } from '../../web/node_modules/vite/dist/node/index.js';
import { startServer } from './helpers/server.mjs';
import { getFreePort } from './helpers/ephemeral-postgres.mjs';

// Chạy sau khi build web. Toàn bộ dữ liệu chỉ nằm trong cơ sở dữ liệu tạm.
const server = await startServer('citbrowser');
let browser;
let web;
let page;
try {
  const current = (await server.call(server.admin, '/system/company-profile')).body.profile;
  const profile = await server.call(server.admin, '/system/company-profile', 'PUT', {
    ...current, companyName: 'Công ty kiểm thử', taxCode: '0100109106', address: 'Hà Nội',
    legalForm: 'llc_single', companySize: 'small', industry: 'Công nghệ', accountingRegime: 'TT133',
    accountingEffectiveDate: '2026-01-01', fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
  });
  assert.equal(profile.status, 200);
  const port = await getFreePort();
  web = await preview({
    root: fileURLToPath(new URL('../../web/', import.meta.url)),
    configFile: false,
    preview: { port, strictPort: true, host: '127.0.0.1', proxy: { '/api': new URL(server.base).origin } },
  });
  const session = await server.call(null, '/auth/login', 'POST', {
    email: server.env.SEED_ADMIN_EMAIL, password: server.env.SEED_ADMIN_PASSWORD,
  });
  assert.equal(session.status, 200);
  browser = await puppeteer.launch({ headless: true, executablePath: process.env.TEST_CHROME_PATH || puppeteer.executablePath() });
  page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1440, height: 960 });
  await page.evaluateOnNewDocument(data => {
    localStorage.setItem('kiyovn_os_preferences_v1', JSON.stringify({ shellMode: 'classic' }));
    localStorage.setItem('minepanel_token', data.token || data.access_token);
    localStorage.setItem('minepanel_user', JSON.stringify(data.user));
  }, session.body);
  const open = async () => {
    await page.goto(`http://127.0.0.1:${port}/admin/finance/tax/declaration`, { waitUntil: 'domcontentloaded' });
    await click('Quyết toán 03/TNDN');
    await page.waitForFunction(() => document.body.innerText.includes('Mỗi năm một dòng'));
  };
  async function click(label) {
    const button = await page.waitForFunction(text => [...document.querySelectorAll('button')]
      .find(el => el.textContent.trim() === text && !el.disabled && el.getClientRects().length), { timeout: 15000 }, label);
    await button.asElement().click();
  }
  const disabled = label => page.evaluate(text => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === text)?.disabled, label);
  await open();
  await click('Thêm năm lỗ');
  await click('Thêm năm lỗ');
  const years = await page.$$eval('input[placeholder="Năm phát sinh lỗ"]', rows => rows.map(row => row.value));
  assert.equal(Number(years[0]) - Number(years[1]), 1);
  assert.equal(await disabled('Xuất XML HTKK 03/TNDN'), true);
  await page.click('button[aria-label="Xóa năm lỗ"]');
  await page.click('input[placeholder="Số lỗ phát sinh"]', { clickCount: 3 });
  await page.keyboard.type('12345');
  const saved = page.waitForResponse(res => res.url().endsWith('/cit-finalization/adjustments') && res.request().method() === 'PUT');
  await click('Lưu điều chỉnh');
  const res = await saved;
  assert.equal(res.status(), 200);
  const data = await res.json();
  assert.equal(data.lossCarryforwards[0].lossAmount, 12345);
  assert.equal(data.lossCarryforwards[0].year, years[1]);
  await page.waitForFunction(() => document.body.innerText.includes('Đã chuyển kỳ này'));
  assert.equal(await disabled('Xuất XML HTKK 03/TNDN'), false);
  const locked = await server.call(server.admin, '/tax-hub/return-locks/lock', 'POST', { formCode: '03_TNDN', period: data.year });
  assert.equal(locked.status, 200);
  await page.setViewport({ width: 720, height: 800 });
  await open();
  assert.equal(await disabled('Lưu điều chỉnh'), true);
  assert.equal(await disabled('Thêm năm lỗ'), true);
  assert.equal(await page.$eval('input[placeholder="Số lỗ phát sinh"]', el => el.disabled), true);
  assert.deepEqual(errors, []);
  console.log('03/TNDN trên Chrome đạt kiểm tra thêm, xóa, nhập, lưu, chặn xuất nháp và khóa năm.');
} catch (error) {
  if (page) console.error(await page.evaluate(() => document.body.innerText.slice(-850)));
  throw error;
} finally {
  await browser?.close();
  await web?.close();
  await server.stop();
  rmSync(server.directory, { recursive: true, force: true });
}
