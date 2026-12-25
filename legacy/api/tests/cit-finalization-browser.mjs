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
  browser = await puppeteer.launch({ headless: true, executablePath: process.env.TEST_CHROME_PATH || undefined });
  page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewport({ width: 1280, height: 900 });
  await page.evaluateOnNewDocument(data => {
    localStorage.setItem('kiyovn_os_preferences_v1', JSON.stringify({ shellMode: 'classic' }));
    localStorage.setItem('minepanel_token', data.token || data.access_token);
    localStorage.setItem('minepanel_user', JSON.stringify(data.user));
  }, session.body);
  const loadDeclaration = async () => {
    await page.goto(`http://127.0.0.1:${port}/admin/finance/tax/declaration`, { waitUntil: 'domcontentloaded' });
    // Khi bảng tổng hợp xuất hiện, nút thêm kỳ dịch xuống dưới các chỉ tiêu.
    await page.waitForFunction(() => document.body.innerText.includes('LNTT:'));
  };
  const open = async () => {
    await loadDeclaration();
    await click('Quyết toán 03/TNDN');
    await page.waitForFunction(() => document.body.innerText.includes('Mỗi năm một dòng'));
  };
  async function click(label) {
    const button = await page.waitForFunction(text => [...document.querySelectorAll('button')]
      .find(el => el.textContent.trim() === text && !el.disabled && el.getClientRects().length), { timeout: 15000 }, label);
    await button.asElement().asLocator().click();
  }
  const disabled = label => page.evaluate(text => [...document.querySelectorAll('button')].find(el => el.textContent.trim() === text)?.disabled, label);
  await loadDeclaration();
  await click('Đối chiếu 3 chiều GTGT');
  await page.waitForFunction(() => document.body.innerText.includes('Chi tiết rà soát'));
  const visibleNotes = await page.evaluate(() => [...document.querySelectorAll('td span')]
    .filter(el => /^(Hóa đơn cần rà soát|HĐ cần kiểm tra khấu trừ)/.test(el.textContent.trim()))
    .filter(el => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.right - 1, box.bottom - 1));
    }).length);
  assert.equal(visibleNotes, 2, 'Hai ghi chú đối chiếu GTGT phải hiển thị đủ ở chiều rộng 1280 px');
  await click('Đóng');
  await page.waitForFunction(() => !document.body.innerText.includes('Chi tiết rà soát'));
  await click('Thêm kỳ kê khai thuế');
  const field = async (label, selector) => {
    const handle = await page.waitForFunction((text, query) => [...document.querySelectorAll('.ant-form-item')]
      .find(el => el.getClientRects().length && el.querySelector('.ant-form-item-label')?.textContent.includes(text))
      ?.querySelector(query), { timeout: 10000 }, label, selector);
    return handle.asElement();
  };
  await (await field('Loại thuế', '.ant-select-selector')).evaluate(el => el.click());
  const option = await page.waitForFunction(() => [...document.querySelectorAll('.ant-select-item')]
    .find(el => el.textContent.trim() === 'Quyết toán thuế TNDN'));
  await option.asElement().evaluate(el => el.click());
  for (const label of ['Kỳ kê khai từ', 'Kỳ kê khai đến']) {
    await (await field(label, '.kiyovn-datepicker-input')).evaluate(el => el.click());
    await click('Hôm nay');
  }
  await click('Ước tính thuế và tra hạn nộp');
  const applied = () => [...document.querySelectorAll('button')].some(el => el.textContent.trim() === 'Áp dụng số ước tính');
  await page.waitForFunction(applied);
  const payable = await field('Số tiền phải nộp', 'input');
  assert.equal(await payable.evaluate(el => el.value), '0');
  await payable.focus();
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.type('4567');
  await (await field('Doanh thu năm trước', 'input')).type('100');
  assert.equal(await page.evaluate(applied), false);
  assert.equal(await payable.evaluate(el => el.value), '4567');
  assert.equal(await (await field('Hạn nộp tiền', '.kiyovn-datepicker-input')).evaluate(el => el.innerText.trim()), 'Chọn ngày');
  await open();
  const positions = await page.evaluate(() => ['[E1]', '[B8]', '[C2]'].map(code => {
    const label = [...document.querySelectorAll('div')].find(el => el.childElementCount === 0 && el.textContent.startsWith(code));
    return label.parentElement.querySelector('input').getBoundingClientRect().top;
  }));
  assert.ok(Math.max(...positions) - Math.min(...positions) < 1, 'Các ô nhập E1, B8 và C2 phải thẳng hàng');
  for (const count of [1, 2]) {
    const add = await page.waitForFunction(() => [...document.querySelectorAll('button')]
      .find(el => el.textContent.trim() === 'Thêm năm lỗ' && !el.disabled));
    await add.asElement().focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(n => document.querySelectorAll('input[placeholder="Năm phát sinh lỗ"]').length === n, { timeout: 5000 }, count);
  }
  const years = await page.$$eval('input[placeholder="Năm phát sinh lỗ"]', rows => rows.map(row => row.value));
  assert.equal(Number(years[0]) - Number(years[1]), 1);
  assert.equal(await disabled('Xuất XML HTKK 03/TNDN'), true);
  await page.locator('button[aria-label="Xóa năm lỗ"]').click();
  await page.waitForFunction(() => document.querySelectorAll('input[placeholder="Năm phát sinh lỗ"]').length === 1);
  await page.focus('input[placeholder="Số lỗ phát sinh"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.type('12345');
  await page.focus('input[aria-label="Thu nhập miễn thuế"]');
  await page.keyboard.down('Control');
  await page.keyboard.press('KeyA');
  await page.keyboard.up('Control');
  await page.keyboard.type('1000');
  const saved = page.waitForResponse(res => res.url().endsWith('/cit-finalization/adjustments') && res.request().method() === 'PUT');
  await click('Lưu điều chỉnh');
  const res = await saved;
  assert.equal(res.status(), 200);
  const data = await res.json();
  assert.equal(data.summary.C2_exemptIncome, 1000);
  assert.equal(data.summary.C4_assessableIncome, -1000);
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
