import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';
import { getFreePort } from './helpers/ephemeral-postgres.mjs';

const apiDir = fileURLToPath(new URL('..', import.meta.url));
const webDistDir = path.resolve(apiDir, '..', 'web', 'dist');
assert.ok(existsSync(path.join(webDistDir, 'index.html')), 'legacy/web/dist/index.html missing; run npm run build first.');

const tempDir = mkdtempSync(path.join(tmpdir(), 'kiyovn-phase10-chrome-'));
const apiPort = await getFreePort();
const webPort = await getFreePort();
const dbPath = path.join(tempDir, 'phase10-chrome.sqlite');

const env = {
  ...process.env,
  TZ: 'Asia/Ho_Chi_Minh',
  PORT: String(apiPort),
  HOST: '127.0.0.1',
  USE_SQLITE: 'true',
  DATABASE_URL: '',
  KIYOVN_DATA_DIR: tempDir,
  KIYOVN_DB_PATH: dbPath,
  KIYOVN_FILES_DIR: path.join(tempDir, 'files'),
  KIYOVN_MASTER_KEY: 'phase10-chrome-key-0123456789abcdef',
  JWT_SECRET: 'phase10-chrome-jwt-0123456789abcdef',
  SEED_ADMIN_EMAIL: 'chrome.admin@example.test',
  SEED_ADMIN_PASSWORD: 'ChromeAdmin-Safe!2026',
  SEED_ADMIN_EMPLOYEE_CODE: 'ADM-CHR',
  GOOGLE_ENFORCE_LOGIN: 'false',
  FRONTEND_ORIGIN: `http://127.0.0.1:${webPort}`,
};

const seeded = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd: apiDir, env, encoding: 'utf8', timeout: 30000 });
assert.equal(seeded.status, 0, seeded.stderr);

// Seed invoice #75 (4,000 VND) posted in GL
const sqlite = new DatabaseSync(dbPath);
const nowIso = new Date().toISOString();
const adminRow = sqlite.prepare('SELECT id FROM users LIMIT 1').get();
const invId = randomUUID();
sqlite.prepare(`INSERT INTO tax_hub_einvoices (
  id, app_code, reference_code, provider, environment, template_code, invoice_series, invoice_number,
  cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount,
  buyer_json, status, created_at, updated_at
) VALUES (?, 'kishop', 'KIYO-KISHOP-XD394H5FB-TT1', 'sepay', 'sandbox', '1', 'C26M', '75',
  '00378D7C83B2464FA898112F6722A8B2BC', '2026-12-08', 'VND', 4000, 0, 0, 4000,
  ?, 'issued', ?, ?)`).run(invId, JSON.stringify({ name: 'Bán cho người tiêu dùng' }), nowIso, nowIso);
sqlite.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
  VALUES (?, 'finance_general_ledger', 'gl-inv-75', ?, ?, ?, ?)`).run(
  randomUUID(),
  adminRow.id,
  JSON.stringify({
    key: 'gl-inv-75',
    voucherCode: 'HD-75',
    entryDate: '2026-12-08',
    description: 'Ghi nhận doanh thu hóa đơn 75 KIYO-KISHOP-XD394H5FB-TT1',
    debitAccount: 'TK 131',
    creditAccount: 'TK 511',
    amount: 4000,
    status: 'Đã ghi sổ cái',
    sourceReference: invId,
  }),
  nowIso,
  nowIso,
);
sqlite.close();

const apiProc = spawn(process.execPath, ['index.mjs'], { cwd: apiDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
for (let i = 0; i < 80; i += 1) {
  try {
    const r = await fetch(`http://127.0.0.1:${apiPort}/api/health`);
    if (r.ok) break;
  } catch { /* wait */ }
  await new Promise((r) => setTimeout(r, 150));
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

const staticServer = createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath.startsWith('/api')) {
    if (urlPath.includes('/domain-events/stream')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': ok\n\n');
      req.on('close', () => res.end());
      return;
    }
    const target = `http://127.0.0.1:${apiPort}${req.url}`;
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = { ...req.headers };
    delete headers.host;
    const upstream = await fetch(target, { method: req.method, headers, body });
    res.writeHead(upstream.status, Object.fromEntries(upstream.headers.entries()));
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.end(buf);
    return;
  }
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const full = path.join(webDistDir, rel);
  const filePath = existsSync(full) && statSync(full).isFile() ? full : path.join(webDistDir, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  createReadStream(filePath).pipe(res);
});
await new Promise((resolve) => staticServer.listen(webPort, '127.0.0.1', resolve));

const loginRes = await fetch(`http://127.0.0.1:${apiPort}/api/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }),
});
const loginData = await loginRes.json();
assert.ok(loginData.token, 'login token missing');

const browser = await puppeteer.launch({
  headless: true,
  executablePath: existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
});

const summary = { desktop: {}, mobile: {}, pageErrors: [] };

try {
  const page = await browser.newPage();
  page.on('pageerror', (err) => summary.pageErrors.push(String(err.message || err)));

  // Inject auth session via evaluateOnNewDocument matching legacy/web AuthContext keys
  await page.setViewport({ width: 1440, height: 900 });
  await page.evaluateOnNewDocument(({ token, user }) => {
    localStorage.setItem('minepanel_token', token);
    localStorage.setItem('minepanel_user', JSON.stringify(user));
    localStorage.setItem('kiyovn_os_mode', 'classic');
    localStorage.setItem('kiyovn_ui_mode', 'classic');
  }, { token: loginData.token, user: loginData.user });

  const routes = [
    { path: '/admin/finance/einvoices', expectedText: 'Chưa xác định cách thanh toán' },
    { path: '/admin/overview', expectedText: 'Chỉ số điều hành' },
    { path: '/admin/finance/payroll', expectedText: 'KPCĐ 2%' },
    { path: '/admin/hr/recruitment', expectedText: 'Kết nối ATS' },
  ];

  for (const r of routes) {
    await page.goto(`http://127.0.0.1:${webPort}${r.path}`, { waitUntil: 'domcontentloaded', timeout: 15000 });
    try {
      await page.waitForFunction((txt) => (document.body.innerText || '').includes(txt), { timeout: 6000 }, r.expectedText);
    } catch { /* capture actual text below */ }
    const bodyText = await page.evaluate(() => document.body.innerText || '');
    summary.desktop[r.path] = {
      loaded: bodyText.length > 50,
      hasExpected: bodyText.includes(r.expectedText),
      snippet: bodyText.replace(/\s+/g, ' ').slice(0, 140),
    };
  }

  // Mobile 390x844 check
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(`http://127.0.0.1:${webPort}/admin/finance/einvoices`, { waitUntil: 'domcontentloaded', timeout: 15000 });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const mobileMetrics = await page.evaluate(() => ({
    textLen: (document.body.innerText || '').length,
    docWidth: document.documentElement.clientWidth,
  }));
  summary.mobile['/admin/finance/einvoices'] = mobileMetrics;

  assert.equal(summary.pageErrors.length, 0, `Uncaught page errors: ${summary.pageErrors.join('; ')}`);
  console.log('PHASE10_BROWSER_E2E_RESULT:', JSON.stringify(summary));
} finally {
  await browser.close();
  staticServer.close();
  apiProc.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 200));
  rmSync(tempDir, { recursive: true, force: true });
}
process.exit(0);
