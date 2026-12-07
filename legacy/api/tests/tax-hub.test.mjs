import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { after, test } from 'node:test';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-taxhub-test-'));
const probe = createServer();
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));

const cwd = fileURLToPath(new URL('..', import.meta.url));
const env = {
  ...process.env,
  USE_SQLITE: 'true',
  PORT: String(port),
  HOST: '127.0.0.1',
  KIYOVN_DATA_DIR: directory,
  KIYOVN_DB_PATH: path.join(directory, 'taxhub.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'taxadmin@example.test',
  SEED_ADMIN_PASSWORD: 'Tax-Admin-26!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'TAX-ADMIN',
  JWT_SECRET: 'isolated-taxhub-test-secret',
};

const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], { cwd, env, encoding: 'utf8', timeout: 30000, windowsHide: true });
assert.equal(seed.status, 0, seed.stderr);

const server = spawn(process.execPath, ['index.mjs'], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk; });
server.stderr.on('data', (chunk) => { logs += chunk; });
after(async () => {
  if (server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
});

const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 100; i += 1) {
  try { if ((await fetch(`${base}/health`)).ok) break; } catch {}
  if (server.exitCode !== null || i === 99) throw new Error(logs);
  await new Promise((resolve) => setTimeout(resolve, 100));
}

const loginRes = await fetch(`${base}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD }),
});
assert.equal(loginRes.status, 200);
const loginBody = await loginRes.json();
const adminHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${loginBody.access_token || loginBody.token}` };

async function req(route, method = 'GET', payload, expected = 200, headers = adminHeaders) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  assert.equal(res.status, expected, `${method} ${route} -> ${res.status}: ${text}`);
  return json;
}

test('OpenAPI 3.1 spec is publicly readable and documents SePay, Pay2S, and Tax Hub routes', async () => {
  const spec = await req('/tax-hub/openapi.json', 'GET', undefined, 200, {});
  assert.equal(spec.openapi, '3.1.0');
  assert.ok(spec.paths['/tax-hub/events']);
  assert.ok(spec.paths['/integrations/sepay/webhook']);
  assert.ok(spec.paths['/integrations/pay2s/webhook']);
});

test('Dynamic Tax Policy CRUD updates quotes live and supports version restore', async () => {
  const initial = await req('/tax-hub/policy');
  assert.equal(initial.policy.version, 1);

  const customPolicy = structuredClone(initial.policy);
  customPolicy.serviceCatalog.push({
    code: 'CUSTOM_ZERO',
    name: 'Dịch vụ xuất khẩu 0%',
    unit: 'Gói',
    vatMode: 'fixed',
    fixedVatRate: 0,
    revenueAccount: '5113',
    deferredAccount: '3387',
    autoIssueEinvoice: true,
    marketplaceCategory: null,
    isPassthrough: false,
    active: true,
  });
  const updated = await req('/tax-hub/policy', 'PUT', { policy: customPolicy, note: 'Thêm mã xuất khẩu' });
  assert.equal(updated.policy.version, 2);

  const quote = await req('/tax-hub/quote', 'POST', { serviceCode: 'CUSTOM_ZERO', grossAmount: 500_000, date: '2026-12-08' });
  assert.equal(quote.quote.vatRate, 0);
  assert.equal(quote.quote.vatAmount, 0);

  const restored = await req('/tax-hub/policy/versions/1/restore', 'POST', {});
  assert.equal(restored.policy.version, 3);
  assert.equal(restored.policy.serviceCatalog.some((s) => s.code === 'CUSTOM_ZERO'), false);
});

test('App Connectors, Scoped Open API, Idempotency, SePay & Pay2S Webhooks, Reconciliation, and HTKK XML', async () => {
  // 1. Provision kiyomc and kishop connectors
  const kmc = await req('/tax-hub/apps', 'POST', {
    appCode: 'kiyomc',
    name: 'KiyoMC Hosting',
    scopes: ['commerce:write', 'tax:quote', 'einvoice:issue', 'einvoice:read'],
    defaultServiceCode: 'WALLET_TOPUP',
  }, 201);
  assert.ok(kmc.apiKey.startsWith('kyk_live_'));

  const kshop = await req('/tax-hub/apps', 'POST', {
    appCode: 'kishop',
    name: 'KiShop Marketplace',
    scopes: ['commerce:write', 'tax:quote', 'tax:read'],
    defaultServiceCode: 'MARKETPLACE_FEE',
  }, 201);

  const kmcHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${kmc.apiKey}`, 'X-Kiyo-App-Id': 'kiyomc' };
  const kshopHeaders = { 'Content-Type': 'application/json', Authorization: `Bearer ${kshop.apiKey}`, 'X-Kiyo-App-Id': 'kishop' };

  // Scope enforcement: kiyomc does not have tax:read
  await req('/tax-hub/reports/summary', 'GET', undefined, 403, kmcHeaders);

  // Rules & Quote via App API Key
  const rules = await req('/tax-hub/rules?date=2026-12-08', 'GET', undefined, 200, kmcHeaders);
  assert.ok(rules.allowedVatRates.includes(8));
  assert.equal(rules.nonCashThreshold.amount, 5_000_000);

  // Ingest KiyoMC topup event + idempotency retry
  const topupPayload = {
    eventType: 'wallet.topup',
    externalId: 'TOPUP-1001',
    occurredAt: '2026-12-08T01:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    paymentCode: 'KMCNAPAB12CD',
    grossAmount: 108_000,
    buyer: { name: 'Nguyen Van A', email: 'a@example.test' },
  };
  const ev1 = await req('/tax-hub/events', 'POST', topupPayload, 201, { ...kmcHeaders, 'Idempotency-Key': 'kmc-1001' });
  assert.equal(ev1.event.vatRate, 8);
  assert.equal(ev1.event.subtotalAmount, 100_000);
  assert.equal(ev1.event.vatAmount, 8_000);
  assert.ok(ev1.event.einvoiceId);

  const ev1Dup = await req('/tax-hub/events', 'POST', topupPayload, 200, { ...kmcHeaders, 'Idempotency-Key': 'kmc-1001' });
  assert.equal(ev1Dup.idempotent, true);

  // Batch ingest TheSieuRe card topup + KiShop marketplace settlement (ND 117)
  const batchRes = await req('/tax-hub/events/batch', 'POST', {
    events: [{
      eventType: 'card.topup',
      externalId: 'TSR-2001',
      occurredAt: '2026-12-08T01:05:00+07:00',
      serviceCode: 'WALLET_TOPUP',
      paymentChannel: 'thesieure',
      grossAmount: 50_000,
    }],
  }, 200, kmcHeaders);
  assert.equal(batchRes.created, 1);

  const mpRes = await req('/tax-hub/events', 'POST', {
    eventType: 'marketplace.order_settled',
    externalId: 'ORD-501',
    occurredAt: '2026-12-08T01:10:00+07:00',
    serviceCode: 'MARKETPLACE_FEE',
    paymentChannel: 'pay2s',
    paymentCode: 'KSHOP501',
    grossAmount: 400_000,
    platformFeeAmount: 20_000,
    marketplace: { enabled: true, grossOrderAmount: 400_000, categoryCode: 'goods', sellerType: 'individual' },
    seller: { id: 'seller-1', name: 'Shop Minh', taxCode: '0123456789', type: 'individual' },
  }, 201, kshopHeaders);
  assert.equal(mpRes.event.marketplaceVatWithheld, 4_000);
  assert.equal(mpRes.event.marketplacePitWithheld, 2_000);

  // Configure SePay & Pay2S webhooks
  const sepaySecret = 'sp_wh_secret_2026';
  const pay2sSecret = 'p2s_wh_token_2026';
  await req('/integrations/sepay/config', 'PUT', { enabled: true, webhookSecret: sepaySecret, webhookAuthMode: 'hmac' });
  await req('/integrations/pay2s/config', 'PUT', { enabled: true, webhookSecret: pay2sSecret, webhookAuthMode: 'auto' });

  // Send signed SePay webhook -> auto-matches TOPUP-1001
  const spBody = JSON.stringify({
    id: 88001,
    gateway: 'MBBank',
    transactionDate: '2026-12-08 01:00:05',
    accountNumber: '09992018',
    code: 'KMCNAPAB12CD',
    content: 'MBVCB KMCNAPAB12CD nap vi',
    transferType: 'in',
    transferAmount: 108_000,
    referenceCode: 'FT26120888001',
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const spSig = `sha256=${createHmac('sha256', sepaySecret).update(`${ts}.${spBody}`).digest('hex')}`;
  const spWhRes = await fetch(`${base}/integrations/sepay/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SePay-Signature': spSig, 'X-SePay-Timestamp': ts },
    body: spBody,
  });
  assert.equal(spWhRes.status, 200);
  const spWhJson = await spWhRes.json();
  assert.equal(spWhJson.success, true);
  assert.equal(spWhJson.imported, 1);
  assert.equal(spWhJson.matched, 1);

  // Send Pay2S Bearer webhook -> auto-matches ORD-501 AND captures outgoing FCT alert!
  const p2sBody = JSON.stringify({
    transactions: [
      {
        id: 'p2s-901',
        gateway: 'MBBank',
        transactionDate: '2026-12-08 01:10:05',
        transactionNumber: 'FT261208901',
        accountNumber: '09992018',
        content: 'KSHOP501 thanh toan don hang',
        transferType: 'IN',
        transferAmount: 400_000,
      },
      {
        id: 'p2s-902',
        gateway: 'MBBank',
        transactionDate: '2026-12-08 01:15:00',
        transactionNumber: 'FT261208902',
        accountNumber: '09992018',
        content: 'PAYMENT CLOUDFLARE SERVER',
        transferType: 'OUT',
        transferAmount: 6_000_000,
      },
    ],
  });
  const p2sWhRes = await fetch(`${base}/integrations/pay2s/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pay2sSecret}` },
    body: p2sBody,
  });
  assert.equal(p2sWhRes.status, 200);
  const p2sWhJson = await p2sWhRes.json();
  assert.equal(p2sWhJson.success, true);
  assert.equal(p2sWhJson.imported, 2);
  assert.equal(p2sWhJson.matched, 1);

  // Reports & Reconciliation via kishop tax:read key
  const summary = await req('/tax-hub/reports/summary?from=2026-12-01&to=2026-12-31', 'GET', undefined, 200, kshopHeaders);
  assert.equal(summary.totals.eventCount, 3);
  assert.equal(summary.totals.bankMatchedCount, 2);
  assert.equal(summary.totals.fctAlertCount, 1);
  assert.equal(summary.totals.nonCashAlertCount, 1);
  assert.equal(summary.totals.marketplaceTotalWithheld, 6_000);

  const mpReport = await req('/tax-hub/reports/marketplace-withholding', 'GET', undefined, 200, kshopHeaders);
  assert.equal(mpReport.totals.totalWithheld, 6_000);

  // E-invoice request & lookup via kiyomc key
  const invReq = await req('/tax-hub/invoices/request', 'POST', {
    externalId: 'TOPUP-1001',
    buyer: { name: 'Công ty ABC', taxCode: '0109999999', email: 'kt@abc.vn' },
  }, 200, kmcHeaders);
  assert.equal(invReq.invoice.buyer.taxCode, '0109999999');

  const invLookup = await req('/tax-hub/invoices/TOPUP-1001', 'GET', undefined, 200, kmcHeaders);
  assert.equal(invLookup.invoice.referenceCode, invReq.invoice.referenceCode);

  // HTKK XML Export
  const gtgtRes = await fetch(`${base}/tax-hub/htkk-export?form=01_GTGT&from=2026-12-01&to=2026-12-31`, { headers: adminHeaders });
  assert.equal(gtgtRes.status, 200);
  const gtgtXml = await gtgtRes.text();
  assert.match(gtgtXml, /<maTKhai>01_GTGT<\/maTKhai>/);

  const tmdtRes = await fetch(`${base}/tax-hub/htkk-export?form=01_CNKD_TMDT&from=2026-12-01&to=2026-12-31`, { headers: adminHeaders });
  assert.equal(tmdtRes.status, 200);
  const tmdtXml = await tmdtRes.text();
  assert.match(tmdtXml, /<TongThueNopThay>6000<\/TongThueNopThay>/);
});
