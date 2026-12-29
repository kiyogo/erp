import { DatabaseSync } from 'node:sqlite';
import { withCardChannel } from './helpers/intermediary.mjs';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { after, test } from 'node:test';
import {
  DECREE_254_CONSUMER_LABEL,
  extractCqtCodeFromXmlText,
  inferRealEInvoiceEnvironment,
  resolveCompliantEInvoiceBuyer,
} from '../taxHub.mjs';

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
    paymentCode: 'ORD501',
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
        content: 'ORD501 thanh toan don hang',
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

  // Cross-tenant IDOR protection: kishop cannot query kiyomc data via ?appCode= override
  await req('/tax-hub/events?appCode=kiyomc', 'GET', undefined, 403, kshopHeaders);
  await req('/tax-hub/reports/summary?appCode=kiyomc', 'GET', undefined, 403, kshopHeaders);
  await req('/tax-hub/reports/vat?appCode=kiyomc', 'GET', undefined, 403, kshopHeaders);
  await req('/tax-hub/reconciliation?appCode=kiyomc', 'GET', undefined, 403, kshopHeaders);
  await req('/tax-hub/intermediary/receivables?appCode=kiyomc', 'GET', undefined, 403, kshopHeaders);
  const kshopOnlyEvents = await req('/tax-hub/events', 'GET', undefined, 200, kshopHeaders);
  assert.equal(kshopOnlyEvents.data.every((ev) => ev.appCode === 'kishop'), true);

  // App-scoped Reports via kishop tax:read key (strictly scoped to kishop)
  const kshopSummary = await req('/tax-hub/reports/summary?from=2026-12-01&to=2026-12-31', 'GET', undefined, 200, kshopHeaders);
  assert.equal(kshopSummary.totals.eventCount, 1);
  assert.equal(kshopSummary.totals.marketplaceTotalWithheld, 6_000);

  // Company-wide Reports & Reconciliation via admin session
  const summary = await req('/tax-hub/reports/summary?from=2026-12-01&to=2026-12-31', 'GET', undefined, 200, adminHeaders);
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

test('End-to-end business-nature accounting: 200k gross / 2k fee / 198k net, intermediary CSV dryRun+apply, bank settlement (no double revenue), fee input invoice, reclassification, escrow, consumption, ledger sync & HTKK', async () => {
  const { policy } = await req('/tax-hub/policy');
  await req('/tax-hub/policy', 'PUT', { policy: withCardChannel(policy), note: 'Cấu hình kênh đối soát thẻ' });
  // 1. Ingest a 200,000 card topup initially with wrong net amount (160,000, fee=0) simulating historical KiyoMC bug
  const cardEv = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'card.topup',
    businessNature: 'service_prepayment',
    externalId: 'KMCNAPY9VUUS',
    paymentCode: 'KMCNAPY9VUUS',
    occurredAt: '2026-12-03T20:08:13+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'thesieure',
    grossAmount: 160_000,
    gatewayFee: 0,
    metadata: { credited_amount: 160_000 },
  }, 201);
  assert.equal(cardEv.event.grossAmount, 160_000);
  assert.equal(cardEv.event.reconcileStatus, 'intermediary_receivable');
  assert.ok(cardEv.event.einvoiceId);

  // 2. Dry-run TheSieuRe CSV import (200k gross, 2k fee, 198k net receivable) -> MUST NOT mutate DB yet
  const csvText = [
    'Serial,Mã nạp,Mạng,Tổng gửi,Tổng thực,Phí,Phạt,Số tiền,Trạng thái,Ngày tạo,Request ID',
    '1001,111,VIETTEL,200000,200000,1,0,198000.0,1,2026-12-03 20:08:13,KMCNAPY9VUUS',
    '1002,222,MOBIFONE,20000,0,17,0,0.0,3,2026-12-04 15:13:13,KMCNAPFAILED',
  ].join('\n');
  const dryCsv = await req('/tax-hub/intermediary/import-csv', 'POST', { provider: 'thesieure', csvText, dryRun: true });
  assert.equal(dryCsv.dryRun, true);
  assert.equal(dryCsv.matchedCount, 1);
  assert.equal(dryCsv.beforeTotals.gross, 160_000);
  assert.equal(dryCsv.afterTotals.gross, 200_000);
  assert.equal(dryCsv.afterTotals.fee, 2_000);
  assert.equal(dryCsv.afterTotals.net, 198_000);

  // Verify dry-run did not mutate event
  const beforeApplyList = await req('/tax-hub/events?q=KMCNAPY9VUUS');
  assert.equal(beforeApplyList.data[0].grossAmount, 160_000);

  // 3. Apply TheSieuRe CSV import -> updates event & draft invoice (keeps status=draft, never deletes/issues)
  const applyCsv = await req('/tax-hub/intermediary/import-csv', 'POST', { provider: 'thesieure', csvText, dryRun: false });
  assert.equal(applyCsv.dryRun, false);
  assert.equal(applyCsv.updatedEventsCount, 1);
  assert.equal(applyCsv.updatedDraftInvoicesCount, 1);

  const afterApplyList = await req('/tax-hub/events?q=KMCNAPY9VUUS');
  const updatedCard = afterApplyList.data[0];
  assert.equal(updatedCard.grossAmount, 200_000);
  assert.equal(updatedCard.gatewayFee, 2_000);
  assert.equal(updatedCard.netProceeds, 198_000);
  assert.equal(updatedCard.customerCreditAmount, 160_000);
  assert.equal(updatedCard.subtotalAmount + updatedCard.vatAmount, 200_000);
  assert.equal(updatedCard.feeInvoiceStatus, 'missing_invoice');

  // Verify linked draft e-invoice was safely updated to 200,000 and remains draft
  const cardInv = await req('/tax-hub/invoices/KMCNAPY9VUUS');
  assert.equal(cardInv.invoice.status, 'draft');
  assert.equal(cardInv.invoice.totalAmount, 200_000);
  assert.equal(cardInv.invoice.subtotalAmount + cardInv.invoice.vatAmount, 200_000);

  // 4. Intermediary transfers 198,000 to company bank -> ONLY settles TK 1388, NO 2nd revenue or invoice!
  const sepaySecret = 'sp_wh_secret_2026';
  const settleBody = JSON.stringify({
    id: 99001,
    gateway: 'MBBank',
    transactionDate: '2026-12-08 10:00:00',
    accountNumber: '6666662018',
    content: 'THESIEURE RUT TIEN VE NGAN HANG',
    transferType: 'in',
    transferAmount: 198_000,
    referenceCode: 'FT26120899001',
  });
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = `sha256=${createHmac('sha256', sepaySecret).update(`${ts}.${settleBody}`).digest('hex')}`;
  const settleWh = await fetch(`${base}/integrations/sepay/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SePay-Signature': sig, 'X-SePay-Timestamp': ts },
    body: settleBody,
  });
  assert.equal(settleWh.status, 200);

  // Check TK 1388 Intermediary Receivable Ledger
  const recLedger = await req('/tax-hub/intermediary/receivables');
  const tsrRow = recLedger.providers.find((p) => p.provider === 'thesieure');
  assert.ok(tsrRow);
  assert.equal(tsrRow.settledToBank, 198_000);
  assert.equal(tsrRow.missingFeeInvoiceTotal, 2_000);

  // 5. Record actual input VAT invoice from TheSieuRe for 2,000đ fee -> flows into finance_documents & HTKK 01_GTGT!
  const feeInv = await req('/tax-hub/intermediary/record-fee-invoice', 'POST', {
    provider: 'thesieure',
    invoiceCode: 'TSR-HD-2026-001',
    partnerName: 'Công ty TheSieuRe',
    taxCode: '0109876543',
    amount: 2_000,
    vatRate: 10,
    documentDate: '2026-12-08',
    eventIds: [updatedCard.id],
  }, 201);
  assert.equal(feeInv.linkedEventsCount, 1);
  assert.equal(feeInv.document.vatAmount, 182);

  // Verify input VAT now flows into HTKK 01_GTGT XML
  const gtgtRes = await fetch(`${base}/tax-hub/htkk-export?form=01_GTGT&from=2026-12-01&to=2026-12-31`, { headers: adminHeaders });
  const gtgtXml = await gtgtRes.text();
  assert.match(gtgtXml, /<ct25_ThueGTGTKhauTruKyNay>182<\/ct25_ThueGTGTKhauTruKyNay>/);

  // 6. KiShop escrow collection (400k) -> TK 3388, subtotal=0, vat=0, NO sales invoice
  const escrowEv = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kishop',
    eventType: 'wallet.topup',
    businessNature: 'escrow_collection',
    externalId: 'KSHOP-DEP-1',
    occurredAt: '2026-12-08T09:00:00+07:00',
    serviceCode: 'ESCROW_PASSTHROUGH',
    paymentChannel: 'sepay',
    grossAmount: 400_000,
  }, 201);
  assert.equal(escrowEv.event.subtotalAmount, 0);
  assert.equal(escrowEv.event.vatAmount, 0);
  assert.equal(escrowEv.event.escrowLiabilityAmount, 400_000);
  assert.equal(escrowEv.event.einvoiceId, '');

  // 7. Service consumption (hourly billing 108k) -> 3387 -> 5113, NO 2nd VAT or invoice
  const consumeEv = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'service.consumption',
    businessNature: 'service_consumption',
    externalId: 'CONSUME-2026-12-08',
    occurredAt: '2026-12-08T12:00:00+07:00',
    serviceCode: 'HOSTING_SERVER',
    paymentChannel: 'internal',
    grossAmount: 108_000,
  }, 201);
  assert.equal(consumeEv.event.subtotalAmount, 100_000);
  assert.equal(consumeEv.event.vatAmount, 0);
  assert.equal(consumeEv.event.einvoiceId, '');

  // 8. Safely reclassify a test topup -> internal_test: draft invoice becomes voided_draft (NOT deleted!)
  const testTopup = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'QA-TEST-01',
    occurredAt: '2026-12-08T13:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'admin_manual',
    grossAmount: 50_000,
  }, 201);
  assert.ok(testTopup.event.einvoiceId);
  const reclass = await req(`/tax-hub/events/${testTopup.event.id}/nature`, 'PATCH', {
    businessNature: 'internal_test',
    note: 'Giao dich test noi bo QA',
  });
  assert.equal(reclass.event.businessNature, 'internal_test');
  assert.equal(reclass.event.subtotalAmount, 0);
  assert.equal(reclass.event.vatAmount, 0);
  assert.equal(reclass.invoiceSync.action, 'marked_voided_draft');

  // Verify invoice still exists in DB (zero deletion) with status=voided_draft
  const voidedInv = await req('/tax-hub/invoices/QA-TEST-01');
  assert.equal(voidedInv.invoice.status, 'voided_draft');

  // 9. Sync balanced double-entry journals to ERP General Ledger (dryRun then apply + idempotent re-run)
  const dryLedger = await req('/tax-hub/ledger/sync', 'POST', { dryRun: true });
  assert.ok(dryLedger.createdCount >= 5);
  const applyLedger = await req('/tax-hub/ledger/sync', 'POST', { dryRun: false });
  assert.equal(applyLedger.createdCount, dryLedger.createdCount);

  // Re-running ledger sync must be 100% idempotent (0 new duplicates)
  const rerunLedger = await req('/tax-hub/ledger/sync', 'POST', { dryRun: false });
  assert.equal(rerunLedger.createdCount, 0);
  assert.equal(rerunLedger.updatedCount, 0);

  // 10. Legacy migration dry-run confirms 0 deleted documents & 0 auto-issued invoices
  const migDry = await req('/tax-hub/migration/reclassify-legacy', 'POST', { dryRun: true });
  assert.equal(migDry.deletedDocuments, 0);
  assert.equal(migDry.autoIssuedInvoices, 0);
});

test('HTKK XML exports strictly period-filter 01_CNKD_TMDT, 01_NTNN, and 05_KK_TNCN and validate date bounds', async () => {
  // Invalid date format or reversed range -> 422
  await req('/tax-hub/htkk-export?form=01_CNKD_TMDT&from=bad-date', 'GET', undefined, 422);
  await req('/tax-hub/htkk-export?form=01_CNKD_TMDT&from=2026-12-31&to=2026-12-01', 'GET', undefined, 422);

  // Insert marketplace withholding event in November 2026 (outside December filter)
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kishop',
    eventType: 'marketplace.order_settled',
    externalId: 'ORD-NOV-01',
    occurredAt: '2026-11-15T10:00:00+07:00',
    serviceCode: 'MARKETPLACE_FEE',
    paymentChannel: 'sepay',
    grossAmount: 1_000_000,
    platformFeeAmount: 50_000,
    marketplace: { enabled: true, grossOrderAmount: 1_000_000, categoryCode: 'goods', sellerType: 'individual' },
    seller: { id: 'seller-nov', name: 'Shop Thang 11', taxCode: '0300109103', type: 'individual' },
  }, 201);

  // November filter must include ONLY ORD-NOV-01 (15,000 withheld), NOT December ORD-501 (6,000)
  const novTmdtRes = await fetch(`${base}/tax-hub/htkk-export?form=01_CNKD_TMDT&from=2026-11-01&to=2026-11-30`, { headers: adminHeaders });
  assert.equal(novTmdtRes.status, 200);
  const novTmdtXml = await novTmdtRes.text();
  assert.match(novTmdtXml, /<TongThueNopThay>15000<\/TongThueNopThay>/);
  assert.doesNotMatch(novTmdtXml, /Shop Minh/);

  // Insert two contractor tax records (Nov vs Dec) and verify 01_NTNN period filter
  await req('/finance/contractor-taxes', 'POST', {
    contractorName: 'Hetzner Nov', country: 'Germany', contractNo: 'HD-NOV-01',
    businessType: 'services', amount: 10_000_000, priceIncludesTax: false, vatApplicable: true, paymentDate: '2026-11-10',
  }, 201);
  await req('/finance/contractor-taxes', 'POST', {
    contractorName: 'Cloudflare Dec', country: 'USA', contractNo: 'HD-DEC-01',
    businessType: 'services', amount: 20_000_000, priceIncludesTax: false, vatApplicable: true, paymentDate: '2026-12-05',
  }, 201);

  const novNtnnRes = await fetch(`${base}/tax-hub/htkk-export?form=01_NTNN&from=2026-11-01&to=2026-11-30`, { headers: adminHeaders });
  assert.equal(novNtnnRes.status, 200);
  const novNtnnXml = await novNtnnRes.text();
  assert.match(novNtnnXml, /Hetzner Nov/);
  assert.doesNotMatch(novNtnnXml, /Cloudflare Dec/);

  // Insert payroll records (scope='payroll') + casual income across Nov & Dec and verify 05_KK_TNCN period filter
  await req('/collections/payroll', 'POST', {
    record: { key: 'PAY-NOV-E1', employeeCode: 'NV-HTKK-1', name: 'Nhan vien A', month: '11/2026', gross: 25_000_000, taxDeduction: 1_200_000, status: 'Chưa chi trả' },
  }, 201);
  await req('/collections/payroll', 'POST', {
    record: { key: 'PAY-DEC-E1', employeeCode: 'NV-HTKK-1', name: 'Nhan vien A', month: '12/2026', gross: 30_000_000, taxDeduction: 2_000_000, status: 'Chưa chi trả' },
  }, 201);
  await req('/finance/casual-income', 'POST', {
    payeeName: 'Cong tac vien Nov', residency: 'resident', contractType: 'none',
    description: 'Thiet ke banner T11', amount: 5_000_000, paymentDate: '2026-11-20',
  }, 201);

  const unpaid = await fetch(`${base}/tax-hub/htkk-export?form=05_KK_TNCN&period=2026-11`, { headers: adminHeaders });
  assert.equal(unpaid.status, 200);
  assert.match(await unpaid.text(), /<ct26_TongThuNhapChiuThue>5000000<\/ct26_TongThuNhapChiuThue>/);
  const payrollDb = new DatabaseSync(env.KIYOVN_DB_PATH);
  try {
    const markPaid = payrollDb.prepare(`UPDATE collection_records SET payload_json =
      json_set(payload_json, '$.status', 'Đã chi trả', '$.paymentDate', ?)
      WHERE scope = 'payroll' AND record_key = ?`);
    assert.equal(markPaid.run('2026-11-25', 'PAY-NOV-E1').changes, 1);
    assert.equal(markPaid.run('2026-12-15', 'PAY-DEC-E1').changes, 1);
  } finally { payrollDb.close(); }
  const novTncnRes = await fetch(`${base}/tax-hub/htkk-export?form=05_KK_TNCN&from=2026-11-01&to=2026-11-30`, { headers: adminHeaders });
  assert.equal(novTncnRes.status, 200);
  const novTncnXml = await novTncnRes.text();
  assert.match(novTncnXml, /<ct21_TongSoNguoiLaoDong>2<\/ct21_TongSoNguoiLaoDong>/);
  assert.match(novTncnXml, /<ct26_TongThuNhapChiuThue>30000000<\/ct26_TongThuNhapChiuThue>/);
  assert.match(novTncnXml, /<ct32_TongThueTNCNDaKhauTru>1700000<\/ct32_TongThueTNCNDaKhauTru>/);

  const decTncnRes = await fetch(`${base}/tax-hub/htkk-export?form=05_KK_TNCN&from=2026-12-01&to=2026-12-31`, { headers: adminHeaders });
  assert.equal(decTncnRes.status, 200);
  const decTncnXml = await decTncnRes.text();
  assert.match(decTncnXml, /<ct21_TongSoNguoiLaoDong>1<\/ct21_TongSoNguoiLaoDong>/);
  assert.match(decTncnXml, /<ct26_TongThuNhapChiuThue>30000000<\/ct26_TongThuNhapChiuThue>/);
  assert.match(decTncnXml, /<ct32_TongThueTNCNDaKhauTru>2000000<\/ct32_TongThueTNCNDaKhauTru>/);
});

test('CIT projection uses prior-year revenue or configured companyTaxProfile.previousYearRevenue (never hardcoded 0)', async () => {
  // With no 2025 data and previousYearRevenue=null, 2026 CIT projection must fall back conservatively to 20% and smeExempt=false
  const summaryUnknown = await req('/tax-hub/reports/summary?from=2026-12-01&to=2026-12-31');
  assert.equal(summaryUnknown.citProjection.previousYearRevenue, null);
  assert.equal(summaryUnknown.citProjection.baseRate, 0.20);
  assert.equal(summaryUnknown.citProjection.smeExempt, false);

  // Ingest a 2025 event -> 2026 summary computes previousYearRevenue from 2025 tax_hub_events (<= 3B -> 15% tier)
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'service.sale',
    businessNature: 'service_sale',
    externalId: 'PRIOR-2025-01',
    occurredAt: '2025-06-15T10:00:00+07:00',
    serviceCode: 'HOSTING_SERVER',
    paymentChannel: 'sepay',
    grossAmount: 108_000_000,
  }, 201);

  const summaryComputed = await req('/tax-hub/reports/summary?from=2026-12-01&to=2026-12-31');
  assert.equal(summaryComputed.citProjection.previousYearRevenue, 100_000_000);
  assert.equal(summaryComputed.citProjection.previousYearRevenueSource, 'computed_tax_hub');
  assert.equal(summaryComputed.citProjection.baseRate, 0.15);

  // Configure explicit previousYearRevenue = 12B -> overrides to 17% tier
  const curPol = await req('/tax-hub/policy');
  const nextPol = structuredClone(curPol.policy);
  nextPol.companyTaxProfile.previousYearRevenue = 12_000_000_000;
  await req('/tax-hub/policy', 'PUT', { policy: nextPol, note: 'Cap nhat doanh thu nam truoc 12 ty' });

  const summaryConfigured = await req('/tax-hub/reports/summary?from=2026-12-01&to=2026-12-31');
  assert.equal(summaryConfigured.citProjection.previousYearRevenue, 12_000_000_000);
  assert.equal(summaryConfigured.citProjection.previousYearRevenueSource, 'configured');
  assert.equal(summaryConfigured.citProjection.baseRate, 0.17);

  // Restore previousYearRevenue to null so later tests remain clean
  nextPol.companyTaxProfile.previousYearRevenue = null;
  await req('/tax-hub/policy', 'PUT', { policy: nextPol, note: 'Reset previousYearRevenue' });
});

test('Cross-provider SePay + Pay2S bank dedup, loose-match manual review, manual match endpoint, and customer TSR payment protection', async () => {
  const sepaySecret = 'sp_wh_secret_2026';
  const pay2sSecret = 'p2s_wh_token_2026';

  const sendSePay = async (obj) => {
    const body = JSON.stringify(obj);
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = `sha256=${createHmac('sha256', sepaySecret).update(`${ts}.${body}`).digest('hex')}`;
    const res = await fetch(`${base}/integrations/sepay/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SePay-Signature': sig, 'X-SePay-Timestamp': ts },
      body,
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  const sendPay2S = async (transactions) => {
    const res = await fetch(`${base}/integrations/pay2s/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${pay2sSecret}` },
      body: JSON.stringify({ transactions }),
    });
    assert.equal(res.status, 200);
    return res.json();
  };

  // 1. Cross-provider duplicate: SePay then Pay2S report the SAME transfer on same account/date/amount/ref
  const evDedup = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'wallet.topup', externalId: 'DEDUP-ORD-1',
    occurredAt: '2026-12-08T02:00:00+07:00', serviceCode: 'WALLET_TOPUP', paymentChannel: 'sepay',
    paymentCode: 'KMCNAPDEDUP1', grossAmount: 250_000,
  }, 201);
  assert.ok(evDedup.event.id);

  const spRes = await sendSePay({
    id: 77001, gateway: 'MBBank', transactionDate: '2026-12-08 02:00:10', accountNumber: '09992018',
    code: 'KMCNAPDEDUP1', content: 'MBVCB KMCNAPDEDUP1 nap tien', transferType: 'in', transferAmount: 250_000, referenceCode: 'FT26120877001',
  });
  assert.equal(spRes.imported, 1);
  assert.equal(spRes.matched, 1);

  const p2sDup = await sendPay2S([{
    id: 'p2s-dup-77001', gateway: 'MBBank', transactionDate: '2026-12-08 02:00:10', transactionNumber: 'FT26120877001',
    accountNumber: '09992018', content: 'MBVCB KMCNAPDEDUP1 nap tien', transferType: 'IN', transferAmount: 250_000,
  }]);
  assert.equal(p2sDup.imported, 0);
  assert.equal(p2sDup.duplicates, 1);
  assert.equal(p2sDup.crossProviderDuplicates, 1);

  // Verify only 1 bank transaction row exists for FT26120877001
  const bankList = await req('/tax-hub/bank-transactions?limit=200');
  const matchingDedup = bankList.data.filter((t) => t.referenceCode === 'FT26120877001');
  assert.equal(matchingDedup.length, 1);

  // 2. Customer paymentCode transfer containing TSR must NOT be classified as intermediary_settlement
  const evTsrCustomer = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'wallet.topup', externalId: 'CUST-TSR-1',
    occurredAt: '2026-12-08T03:00:00+07:00', serviceCode: 'WALLET_TOPUP', paymentChannel: 'sepay',
    paymentCode: 'KMCNAPTSR99', grossAmount: 75_000,
  }, 201);
  const spCustTsr = await sendSePay({
    id: 77002, gateway: 'MBBank', transactionDate: '2026-12-08 03:00:05', accountNumber: '09992018',
    code: 'KMCNAPTSR99', content: 'KMCNAPTSR99 nap vi TSR', transferType: 'in', transferAmount: 75_000, referenceCode: 'FT26120877002',
  });
  assert.equal(spCustTsr.imported, 1);
  assert.equal(spCustTsr.matched, 1);
  const matchedCust = (await req('/tax-hub/bank-transactions?limit=200')).data.find((t) => t.referenceCode === 'FT26120877002');
  assert.equal(matchedCust.reconcileStatus, 'matched');
  assert.equal(matchedCust.matchedEventId, evTsrCustomer.event.id);

  // 3. Loose (amount + date) bank transfer without paymentCode or gatewayTxId -> needs_manual_review (never auto-guessed!)
  const evLoose = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'wallet.topup', externalId: 'LOOSE-ORD-1',
    occurredAt: '2026-12-08T04:00:00+07:00', serviceCode: 'WALLET_TOPUP', paymentChannel: 'sepay',
    grossAmount: 333_000,
  }, 201);
  const spLoose = await sendSePay({
    id: 77003, gateway: 'MBBank', transactionDate: '2026-12-08 04:05:00', accountNumber: '09992018',
    content: 'CHUYEN TIEN DICH VU KHONG CO MA', transferType: 'in', transferAmount: 333_000, referenceCode: 'FT26120877003',
  });
  assert.equal(spLoose.imported, 1);
  assert.equal(spLoose.matched, 0);
  assert.equal(spLoose.manualReview, 1);

  const reconBefore = await req('/tax-hub/reconciliation');
  assert.ok(reconBefore.manualReviewCount >= 1);
  const reviewTx = reconBefore.manualReview.find((t) => t.referenceCode === 'FT26120877003');
  assert.ok(reviewTx);

  // Confirm manual match via POST /tax-hub/bank-transactions/:id/match
  const manualRes = await req(`/tax-hub/bank-transactions/${reviewTx.id}/match`, 'POST', {
    eventId: evLoose.event.id, action: 'match', note: 'Ke toan doi chieu thu cong',
  });
  assert.equal(manualRes.status, 'matched');
  assert.equal(manualRes.bankTx.reconcileStatus, 'matched');
  assert.equal(manualRes.event.bankTxId, reviewTx.id);
});

test('Price-exclusive VAT event, refund linked to original event, partial/multi-event TK 1388 settlements, and closed-period ledger protection', async () => {
  // 1. Price-exclusive VAT event (100k + 8% = 108k) + linked refund + over-refund rejection
  const origEv = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'service.sale', businessNature: 'service_sale',
    externalId: 'EXCL-SALE-1', occurredAt: '2026-12-08T05:00:00+07:00',
    serviceCode: 'HOSTING_SERVER', paymentChannel: 'sepay',
    grossAmount: 100_000, priceIncludesVat: false,
  }, 201);
  assert.equal(origEv.event.subtotalAmount, 100_000);
  assert.equal(origEv.event.vatAmount, 8_000);
  assert.equal(origEv.event.grossAmount, 108_000);

  const partialRefund = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'refund', businessNature: 'refund',
    externalId: 'EXCL-REFUND-1', occurredAt: '2026-12-08T06:00:00+07:00',
    serviceCode: 'HOSTING_SERVER', paymentChannel: 'sepay',
    grossAmount: 54_000, originalExternalId: 'EXCL-SALE-1',
  }, 201);
  assert.equal(partialRefund.event.originalEventId, origEv.event.id);
  assert.equal(partialRefund.event.refundAmount, 54_000);

  // Over-refund exceeding remaining 54,000 must fail with 422
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'refund', businessNature: 'refund',
    externalId: 'EXCL-REFUND-OVER', occurredAt: '2026-12-08T06:05:00+07:00',
    serviceCode: 'HOSTING_SERVER', paymentChannel: 'sepay',
    grossAmount: 60_000, originalEventId: origEv.event.id,
  }, 422);

  // 2. Partial & multi-event intermediary settlements on TK 1388
  const tsrEv1 = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'card.topup', businessNature: 'service_prepayment',
    externalId: 'TSR-MULTI-1', occurredAt: '2026-12-08T07:00:00+07:00',
    serviceCode: 'WALLET_TOPUP', paymentChannel: 'thesieure',
    grossAmount: 100_000, gatewayFee: 10_000,
  }, 201); // netProceeds = 90,000
  const tsrEv2 = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'card.topup', businessNature: 'service_prepayment',
    externalId: 'TSR-MULTI-2', occurredAt: '2026-12-08T07:05:00+07:00',
    serviceCode: 'WALLET_TOPUP', paymentChannel: 'thesieure',
    grossAmount: 100_000, gatewayFee: 10_000,
  }, 201); // netProceeds = 90,000

  // Intermediary payout #1 of 120,000 settles tsrEv1 fully (90,000) and tsrEv2 partially (30,000)
  const sepaySecret = 'sp_wh_secret_2026';
  const payoutBody = JSON.stringify({
    id: 99120, gateway: 'MBBank', transactionDate: '2026-12-08 11:00:00', accountNumber: '6666662018',
    content: 'THESIEURE RUT TIEN DOT 1', transferType: 'in', transferAmount: 120_000, referenceCode: 'FT26120899120',
  });
  const ts1 = String(Math.floor(Date.now() / 1000));
  const sig1 = `sha256=${createHmac('sha256', sepaySecret).update(`${ts1}.${payoutBody}`).digest('hex')}`;
  await fetch(`${base}/integrations/sepay/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SePay-Signature': sig1, 'X-SePay-Timestamp': ts1 },
    body: payoutBody,
  });
  const bankPayout = (await req('/tax-hub/bank-transactions?limit=200')).data.find((t) => t.referenceCode === 'FT26120899120');
  assert.equal(bankPayout.reconcileStatus, 'intermediary_settlement');

  const settleRes = await req('/tax-hub/intermediary/settle', 'POST', {
    bankTxId: bankPayout.id,
    provider: 'thesieure',
    allocations: [
      { eventId: tsrEv1.event.id, amount: 90_000 },
      { eventId: tsrEv2.event.id, amount: 30_000 },
    ],
    note: 'Phan bo tat toan dot 1',
  });
  assert.equal(settleRes.totalAllocatedNow, 120_000);
  assert.equal(settleRes.remainingOnSettlement, 0);
  assert.equal(settleRes.updatedEvents.find((e) => e.id === tsrEv1.event.id).reconcileStatus, 'intermediary_settled');
  assert.equal(settleRes.updatedEvents.find((e) => e.id === tsrEv2.event.id).reconcileStatus, 'intermediary_partially_settled');

  // Re-allocating from exhausted settlement must fail with 422
  await req('/tax-hub/intermediary/settle', 'POST', {
    bankTxId: bankPayout.id, provider: 'thesieure', allocations: [{ eventId: tsrEv2.event.id, amount: 10_000 }],
  }, 422);

  const recAfter = await req('/tax-hub/intermediary/receivables');
  const tsrSummary = recAfter.providers.find((p) => p.provider === 'thesieure');
  assert.equal(tsrSummary.allocatedAmount, 120_000);
  assert.equal(tsrSummary.partiallySettledEventCount, 1);
  assert.equal(tsrSummary.fullySettledEventCount, 1);

  // Payout #2 of 60,000 using autoAllocateFifo: true finishes remaining 60,000 on tsrEv2 (or oldest open FIFO)
  const payoutBody2 = JSON.stringify({
    id: 99121, gateway: 'MBBank', transactionDate: '2026-12-08 12:00:00', accountNumber: '6666662018',
    content: 'THESIEURE RUT TIEN DOT 2', transferType: 'in', transferAmount: 60_000, referenceCode: 'FT26120899121',
  });
  const ts2 = String(Math.floor(Date.now() / 1000));
  const sig2 = `sha256=${createHmac('sha256', sepaySecret).update(`${ts2}.${payoutBody2}`).digest('hex')}`;
  await fetch(`${base}/integrations/sepay/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-SePay-Signature': sig2, 'X-SePay-Timestamp': ts2 },
    body: payoutBody2,
  });
  const bankPayout2 = (await req('/tax-hub/bank-transactions?limit=200')).data.find((t) => t.referenceCode === 'FT26120899121');
  const fifoRes = await req('/tax-hub/intermediary/settle', 'POST', {
    bankTxId: bankPayout2.id,
    provider: 'thesieure',
    autoAllocateFifo: true,
    note: 'Phan bo tu dong FIFO',
  });
  assert.equal(fifoRes.totalAllocatedNow, 60_000);
  assert.equal(fifoRes.remainingOnSettlement, 0);

  // 3. Closed accounting period protection in syncTaxHubToGeneralLedger
  // Setup complete accounting profile + TT133 chart + close 2026-Q1
  const currentProfile = (await req('/system/company-profile')).profile;
  await req('/system/company-profile', 'PUT', {
    ...currentProfile,
    companyName: 'KIYOVN Test Co', fullName: 'Cong ty TNHH KIYOVN Test', taxCode: '0100109106',
    address: 'Ha Noi', legalForm: 'llc_single', companySize: 'small', industry: 'Cong nghe',
    accountingRegime: 'TT133', accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
  });
  await req('/finance/chart-of-accounts/templates/import', 'POST', {}, 201);
  await req('/finance/general-ledger/entries', 'POST', {
    voucherCode: 'OPEN-Q1-1', entryDate: '2026-02-10', description: 'Doanh thu Q1 de khoa ky',
    debitAccount: 'TK 1121', creditAccount: 'TK 5113', amount: 1_000_000,
  }, 201);
  await req('/finance/general-ledger/close', 'POST', { period: '2026-Q1' }, 201);

  // Ingest a Tax Hub event dated inside closed 2026-Q1
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'service.sale', businessNature: 'service_sale',
    externalId: 'CLOSED-Q1-EV', occurredAt: '2026-02-15T10:00:00+07:00',
    serviceCode: 'HOSTING_SERVER', paymentChannel: 'sepay', grossAmount: 108_000,
  }, 201);

  const dryClosed = await req('/tax-hub/ledger/sync', 'POST', { from: '2026-01-01', to: '2026-03-31', dryRun: true });
  assert.equal(dryClosed.blockedClosedPeriodCount, 1);
  assert.equal(dryClosed.blockedClosedPeriods[0].period, '2026-Q1');

  const blockedApply = await req('/tax-hub/ledger/sync', 'POST', { from: '2026-01-01', to: '2026-03-31', dryRun: false }, 409);
  assert.equal(blockedApply.code, 'CLOSED_ACCOUNTING_PERIOD');

  // 4. App-code filtering (kiyomc vs kishop), unified issued_all & batch-issue validation
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType: 'wallet.topup', businessNature: 'service_prepayment',
    externalId: 'FILTER-KMC-1', occurredAt: '2026-12-07T09:00:00+07:00',
    serviceCode: 'WALLET_TOPUP', paymentChannel: 'sepay', grossAmount: 108_000,
  }, 201);
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kishop', eventType: 'service.sale', businessNature: 'service_sale',
    externalId: 'FILTER-KSH-1', occurredAt: '2026-12-07T10:00:00+07:00',
    serviceCode: 'HOSTING_SERVER', paymentChannel: 'sepay', grossAmount: 216_000,
  }, 201);

  const unifiedAll = await req('/tax-hub/einvoices/unified?page=1&pageSize=20');
  assert.ok(Array.isArray(unifiedAll.availableAppCodes));
  assert.ok(unifiedAll.availableAppCodes.includes('kiyomc'));
  assert.ok(unifiedAll.availableAppCodes.includes('kishop'));

  const unifiedKishop = await req('/tax-hub/einvoices/unified?appCode=kishop&page=1&pageSize=20');
  assert.ok(unifiedKishop.data.length >= 1);
  assert.equal(unifiedKishop.data.every((r) => r.appCode === 'kishop'), true);

  const issuedOnly = await req('/tax-hub/einvoices/unified?legalStatus=issued_all&page=1&pageSize=20');
  assert.equal(issuedOnly.data.some((r) => r.legalStatus === 'draft'), false);

  const ledgerKishopPreview = await req('/tax-hub/ledger/sync', 'POST', {
    from: '2026-12-07', to: '2026-12-07', appCode: 'kishop', dryRun: true,
  });
  assert.equal(ledgerKishopPreview.createdCount, 1);

  const htkkKishopJson = await req('/tax-hub/htkk-export?form=01_GTGT&from=2026-12-07&to=2026-12-07&appCode=kishop&format=json');
  assert.match(htkkKishopJson.xml, /<ct27>200000<\/ct27>/);
  assert.match(htkkKishopJson.xml, /<ct28>16000<\/ct28>/);

  // Batch issue fails cleanly with 422 when SePay provider account is not configured
  const batchErr = await req('/tax-hub/einvoices/batch-issue', 'POST', { appCode: 'kiyomc', limit: 10 }, 422);
  assert.match(batchErr.message, /nhà cung cấp/);
});

test('Decree 254/2026/ND-CP buyer compliance never uses username as buyer name and preserves internal reconciliation fields', async () => {
  // 1. Unidentified consumer with game username -> "Bán cho người tiêu dùng" + internalUsername preserved
  const consumer = resolveCompliantEInvoiceBuyer(
    { name: 'wezythe', email: 'wezy@example.com' },
    { externalId: 'KMCNAP123', referenceCode: 'KIYO-KIYOMC-KMCNAP123' },
  );
  assert.equal(consumer.name, DECREE_254_CONSUMER_LABEL);
  assert.equal(consumer.type, 'individual');
  assert.equal(consumer.internalUsername, 'wezythe');
  assert.equal(consumer.internalTransactionCode, 'KIYO-KIYOMC-KMCNAP123');

  const numericHandle = resolveCompliantEInvoiceBuyer(
    { name: '17nguyennhatlam', email: 'nhatlam@example.com' },
    { referenceCode: 'KIYO-KIYOMC-KMCNAP456' },
  );
  assert.equal(numericHandle.name, 'Bán cho người tiêu dùng');
  assert.equal(numericHandle.internalUsername, '17nguyennhatlam');

  // 2. Identified personal buyer with full name + CCCD
  const person = resolveCompliantEInvoiceBuyer(
    { name: 'Nguyễn Văn An', idNumber: '001200012345', username: 'nguyenvanan99', address: 'Hà Nội' },
    { referenceCode: 'KIYO-KISHOP-ORD01' },
  );
  assert.equal(person.name, 'Nguyễn Văn An');
  assert.equal(person.type, 'individual');
  assert.equal(person.taxCode, '001200012345');
  assert.equal(person.internalUsername, 'nguyenvanan99');
  assert.equal(person.internalTransactionCode, 'KIYO-KISHOP-ORD01');

  // 3. Organization buyer with company name + MST
  const company = resolveCompliantEInvoiceBuyer(
    { name: 'Công ty TNHH Công nghệ ABC', taxCode: '0101234567', username: 'abc_admin', address: 'TP.HCM' },
    { referenceCode: 'KIYO-KISHOP-ORD02' },
  );
  assert.equal(company.name, 'Công ty TNHH Công nghệ ABC');
  assert.equal(company.type, 'organization');
  assert.equal(company.taxCode, '0101234567');
  assert.equal(company.internalUsername, 'abc_admin');

  // 4. End-to-end event ingestion for KiyoMC with username creates compliant draft immediately
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    externalId: 'KMCNAP-ND254-01',
    eventType: 'service.sale',
    businessNature: 'service_sale',
    occurredAt: '2026-12-08T10:00:00+07:00',
    serviceCode: 'HOSTING_SERVER',
    paymentChannel: 'sepay',
    grossAmount: 110000,
    buyer: { name: 'player_vip_99', email: 'vip99@example.com' },
  }, 201);
  const nd254Lookup = await req('/tax-hub/einvoices/unified?search=KMCNAP-ND254-01&page=1&pageSize=5');
  assert.equal(nd254Lookup.data.length, 1);
  assert.equal(nd254Lookup.data[0].buyer?.name, 'Bán cho người tiêu dùng');
  assert.equal(nd254Lookup.data[0].buyer?.internalUsername, 'player_vip_99');
  assert.equal(nd254Lookup.data[0].buyer?.internalTransactionCode, 'KIYO-KIYOMC-KMCNAP-ND254-01');

  // 5. Compliance audit & normalize-drafts endpoints return structured results
  const audit = await req('/tax-hub/einvoices/compliance-audit');
  assert.equal(audit.decree, '254/2026/NĐ-CP');
  assert.equal(typeof audit.draftsNeedingFixCount, 'number');
  assert.equal(typeof audit.issuedWithIssuesCount, 'number');

  const normDry = await req('/tax-hub/einvoices/normalize-drafts', 'POST', { dryRun: true });
  assert.equal(normDry.dryRun, true);
  assert.equal(typeof normDry.totalScanned, 'number');

  // 6. Real XML <MCCQT> extraction, environment inference & KiyoMC/KiShop customer invoice lookup API
  assert.equal(
    extractCqtCodeFromXmlText('<HDon><MCCQT Id="Id-abc">00AEAA91B8D6AB4A20873709FA31C82623</MCCQT></HDon>'),
    '00AEAA91B8D6AB4A20873709FA31C82623',
  );
  assert.equal(extractCqtCodeFromXmlText('<HDon><SHDon>35</SHDon></HDon>'), '');
  assert.equal(
    inferRealEInvoiceEnvironment('production', 'production', 'https://portal.matbao.in/DownloadPDFCA.aspx?publishDomain=https://5901249295.sepay-einvoice.com', ''),
    'production',
  );

  // Generic draft uses service catalog name and is queryable via customer order lookup API
  assert.match(String(nd254Lookup.data[0].items?.[0]?.name || ''), /Dịch vụ máy chủ|hosting|công nghệ/i);
  const custOrderInv = await req('/tax-hub/apps/self/orders/KMCNAP-ND254-01/invoice?appCode=kiyomc');
  assert.equal(custOrderInv.invoice.buyerName, 'Bán cho người tiêu dùng');
  assert.equal(custOrderInv.invoice.isLegallyIssued, false);
  assert.equal(custOrderInv.invoice.pdfUrl, '');
  assert.ok(custOrderInv.seller);

  const custByUser = await req('/tax-hub/apps/self/einvoices?appCode=kiyomc&username=player_vip_99');
  assert.equal(custByUser.data.length, 1);
  assert.equal(custByUser.data[0].externalId, 'KMCNAP-ND254-01');

  // Normalize unissued drafts to 10% VAT while preserving gross totalAmount (110,000 -> 100,000 + 10,000)
  const normApply = await req('/tax-hub/einvoices/normalize-drafts', 'POST', { appCode: 'kiyomc', dryRun: false, targetVatRate: 10 });
  assert.ok(normApply.vatRecalculatedCount >= 1);
  const afterNorm = await req('/tax-hub/einvoices/unified?search=KMCNAP-ND254-01&page=1&pageSize=5');
  assert.equal(afterNorm.data[0].vatRate, 10);
  assert.equal(afterNorm.data[0].subtotalAmount, 100000);
  assert.equal(afterNorm.data[0].vatAmount, 10000);
  assert.equal(afterNorm.data[0].totalAmount, 110000);
});

test('SePay eInvoice pull sync, issued-without-cash warning, bank-cash decryption, and bank->cash->invoice gate', async () => {
  const http = await import('node:http');
  const mockInvoices = [
    {
      reference_code: 'KIYO-KIYOMC-KMCNAPFFQMOH',
      invoice_number: '789',
      invoice_series: 'C26TKN',
      template_code: '1',
      issued_date: '2026-12-09 10:00:00',
      status: 'issued',
      document_type: 2,
      tax_authority_code: 'M1-26-C26TKN-000789',
      pdf_url: 'https://sepay-einvoice.com/demo/789.pdf',
      xml_url: '',
      total_before_tax: 9091,
      tax_amount: 909,
      total_amount: 10000,
      buyer: { type: 'personal', name: 'Bán cho người tiêu dùng', buyer_code: 'player_ffq' },
      items: [{ line_number: 1, line_type: 1, item_code: 'DV1', item_name: 'Cloud Server KiyoMC', unit: 'Gói', quantity: 1, unit_price: 9091, tax_rate: 10, tax_amount: 909, total_amount: 9091 }],
      source: 'api',
    },
  ];
  const createdPayloads = [];
  const mockServer = http.createServer((reqNode, resNode) => {
    const reqUrl = new URL(reqNode.url, 'http://127.0.0.1');
    const chunks = [];
    reqNode.on('data', (c) => chunks.push(c));
    reqNode.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      resNode.setHeader('Content-Type', 'application/json');
      if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/token') {
        resNode.end(JSON.stringify({ success: true, data: { access_token: 'mock-einv-token', expires_in: 3600 } }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/provider-accounts') {
        resNode.end(JSON.stringify({ success: true, data: [{ id: 'prov-matbao-1', provider: 'matbao', active: true }] }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/provider-accounts/prov-matbao-1') {
        resNode.end(JSON.stringify({
          success: true,
          data: { id: 'prov-matbao-1', provider: 'matbao', templates: [{ template_code: '1', invoice_series: 'C26TKN', active: true }] },
        }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/invoices') {
        resNode.end(JSON.stringify({
          success: true,
          data: {
            paging: { per_page: 100, total: mockInvoices.length, has_more: false, current_page: 1, page_count: 1 },
            items: mockInvoices,
          },
        }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname.startsWith('/v1/invoices/')) {
        const ref = decodeURIComponent(reqUrl.pathname.slice('/v1/invoices/'.length));
        const found = mockInvoices.find((i) => i.reference_code === ref);
        if (!found) {
          resNode.statusCode = 404;
          resNode.end(JSON.stringify({ success: false, message: 'Not found' }));
          return;
        }
        resNode.end(JSON.stringify({ success: true, data: found }));
        return;
      }
      if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/invoices/create') {
        const parsed = bodyStr ? JSON.parse(bodyStr) : {};
        createdPayloads.push(parsed);
        resNode.end(JSON.stringify({ success: true, data: { tracking_code: `TRK-${parsed.reference_code}` } }));
        return;
      }
      resNode.statusCode = 404;
      resNode.end(JSON.stringify({ success: false, message: 'Unhandled mock route' }));
    });
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const mockPort = mockServer.address().port;

  try {
    await req('/integrations/sepay/config', 'PUT', {
      enabled: true,
      webhookSecret: 'sp_wh_secret_2026',
      webhookAuthMode: 'hmac',
      einvoiceEnabled: true,
      einvoiceBaseUrl: `http://127.0.0.1:${mockPort}`,
      einvoiceClientId: 'EINV-MOCK-ID',
      einvoiceClientSecret: 'EINV-MOCK-SECRET',
      einvoiceProviderAccountId: 'prov-matbao-1',
      einvoiceTemplateCode: '1',
      einvoiceSeries: 'C26TKN',
    });

    // 1. Pull remote invoices from SePay eInvoice API
    const pullRes = await req('/tax-hub/einvoices/sync-from-sepay', 'POST', {});
    assert.equal(pullRes.fetched, 1);
    assert.equal(pullRes.created, 1);

    // 2. Issued invoice from SePay is accepted, AND flagged as issuedWithoutCash
    const listBeforeCash = await req('/tax-hub/einvoices/unified?search=KMCNAPFFQMOH&page=1&pageSize=10');
    assert.equal(listBeforeCash.data.length, 1);
    assert.equal(listBeforeCash.data[0].invoiceNumber, '789');
    assert.equal(listBeforeCash.data[0].cqtCode, 'M1-26-C26TKN-000789');
    assert.equal(listBeforeCash.data[0].issuedWithoutCash, true);
    assert.ok(listBeforeCash.totals.issuedWithoutCashCount >= 1);

    // 3. Create encrypted bank account MBBank 6666662018 & ingest 2 incoming bank transactions
    const bankAccRes = await req('/finance/bank-accounts', 'POST', {
      bankName: 'MBBank',
      accountNumber: '6666662018',
      accountHolder: 'KIYO GROUP',
      legalEntity: 'CONG TY KIYO',
      currency: 'VND',
      balance: 0,
      ledgerAccountCode: '1121',
      status: 'Đang hoạt động',
      provider: 'sepay',
    }, 201);
    const bankAccountId = bankAccRes.account.key;

    const sendBankWh = async (tx) => {
      const payload = JSON.stringify(tx);
      const ts = String(Math.floor(Date.now() / 1000));
      const sig = `sha256=${createHmac('sha256', 'sp_wh_secret_2026').update(`${ts}.${payload}`).digest('hex')}`;
      const r = await fetch(`${base}/integrations/sepay/webhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-SePay-Signature': sig, 'X-SePay-Timestamp': ts },
        body: payload,
      });
      assert.equal(r.status, 200);
    };
    await sendBankWh({
      id: 991001,
      gateway: 'MBBank',
      transactionDate: '2026-12-09 10:00:00',
      accountNumber: '6666662018',
      code: 'KMCNAPFFQMOH',
      content: 'KMCNAPFFQMOH',
      transferType: 'in',
      transferAmount: 10000,
      referenceCode: 'FT261209991001',
    });
    await sendBankWh({
      id: 991002,
      gateway: 'MBBank',
      transactionDate: '2026-12-11 23:51:00',
      accountNumber: '6666662018',
      code: 'KMCNAPDE7MBR',
      content: 'KMCNAPDE7MBR',
      transferType: 'in',
      transferAmount: 25000,
      referenceCode: 'FT261211991002',
    });

    // 4. Bank candidate gate: cannot create-from-bank or issue before Thu/Chi sync
    const candsBefore = await req(`/tax-hub/einvoices/bank-candidates?bankAccountId=${encodeURIComponent(bankAccountId)}&onlyUninvoiced=1`);
    const newTxCand = candsBefore.data.find((c) => c.paymentCode === 'KMCNAPDE7MBR');
    assert.ok(newTxCand);
    assert.equal(newTxCand.cashSynced, false);

    await req('/tax-hub/einvoices/create-from-bank', 'POST', {
      bankTxId: newTxCand.bankTxId,
      issueNow: true,
    }, 422);

    const nd254Lookup = await req('/tax-hub/einvoices/unified?search=KMCNAP-ND254-01&page=1&pageSize=5');
    await req(`/tax-hub/einvoices/${encodeURIComponent(nd254Lookup.data[0].id)}/issue`, 'POST', {}, 422);

    // 5. Check cash-sync-summary sees encrypted MBBank account & unpostedCount >= 2, then post-to-cash
    const summaryBefore = await req(`/tax-hub/bank-transactions/cash-sync-summary?accountId=${encodeURIComponent(bankAccountId)}`);
    assert.equal(summaryBefore.selectedAccount.id, bankAccountId);
    assert.ok(summaryBefore.selectedAccount.unpostedCount >= 2);

    const postRes = await req('/tax-hub/bank-transactions/post-to-cash', 'POST', {
      bankAccountId,
      autoPostCashTransactions: true,
    });
    assert.ok(postRes.postedCount >= 2);
    const postedSample = postRes.results.find((r) => !r.skipped);
    assert.equal(postedSample.sourceAccountId, bankAccountId);
    assert.equal(postedSample.accountName, 'MBBank (6666662018)');

    // 6. Now issued invoice C26TKN789 is linked to cash voucher -> issuedWithoutCash becomes false!
    const listAfterCash = await req('/tax-hub/einvoices/unified?search=KMCNAPFFQMOH&page=1&pageSize=10');
    assert.equal(listAfterCash.data[0].cashSyncStatus, 'synced');
    assert.equal(listAfterCash.data[0].issuedWithoutCash, false);
    assert.ok(listAfterCash.data[0].links.cashTransactionCode.startsWith('PTNH-'));

    // 7. Even after bank->cash sync, create-from-bank MUST reject 422 without active Nguồn thu, then succeed once Nguồn thu is set!
    const missingShopFromBank = await req('/tax-hub/einvoices/create-from-bank', 'POST', {
      bankTxId: newTxCand.bankTxId,
      vatRate: 10,
      itemName: 'Dich vu may chu Cloud Server',
      issueNow: true,
    }, 422);
    assert.equal(missingShopFromBank.code, 'MISSING_REVENUE_SOURCE');

    const createdShopRes = await req('/shop-sources', 'POST', {
      code: 'SHOP-TAXHUB-01',
      name: 'Nguồn thu Cloud Server',
      defaultItemName: 'Dịch vụ máy chủ Cloud Server',
      defaultItemCode: 'CLOUD01',
      defaultUnit: 'Lần',
      defaultVatRate: 10,
    }, 201);
    const createdShopId = createdShopRes.shop.id;

    const issueFromBank = await req('/tax-hub/einvoices/create-from-bank', 'POST', {
      bankTxId: newTxCand.bankTxId,
      shopId: createdShopId,
      vatRate: 10,
      itemName: 'Dich vu may chu Cloud Server',
      issueNow: true,
    }, 201);
    assert.equal(issueFromBank.invoice.status, 'processing');
    assert.equal(issueFromBank.invoice.bankTxId, newTxCand.bankTxId);
    assert.equal(issueFromBank.invoice.shopId, createdShopId);
    assert.ok(issueFromBank.invoice.cashTransactionId);
    assert.equal(createdPayloads.length, 1);
    assert.equal(createdPayloads[0].reference_code, 'KIYO-ERP-KMCNAPDE7MBR');

    // 8. Unposted-preview + strict Vietnamese accounting law validation on custom items + dual GL write
    await req('/integrations/sepay/config', 'PUT', { autoPostCashTransactions: false });
    await sendBankWh({
      id: 991003,
      gateway: 'MBBank',
      transactionDate: '2026-12-11 23:55:00',
      accountNumber: '6666662018',
      code: 'KMCNAPBATCH1',
      content: 'CT tu 0011223344 NGUYEN VAN A toi 6666662018',
      transferType: 'in',
      transferAmount: 50000,
      referenceCode: 'FT261211991003',
    });
    const previewRes = await req(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(bankAccountId)}`);
    assert.equal(previewRes.accountingContext.regime, 'TT133');
    assert.ok(previewRes.accountingContext.validPostingOptions.some((o) => o.code === '1121'));
    const candItem = previewRes.items.find((i) => i.paymentCode === 'KMCNAPBATCH1');
    assert.ok(candItem);
    assert.equal(candItem.legalOk, true);
    assert.equal(candItem.debitAccount, '1121');

    // Reject illegal debitAccount === creditAccount & closed period
    await req('/tax-hub/bank-transactions/post-to-cash', 'POST', {
      bankAccountId,
      items: [{
        ...candItem,
        debitAccount: '1121',
        creditAccount: '1121',
      }],
    }, 422);

    await req('/tax-hub/bank-transactions/post-to-cash', 'POST', {
      bankAccountId,
      items: [{
        ...candItem,
        debitAccount: '131', // Thu cannot debit 131 instead of 112*
        creditAccount: '1121',
      }],
    }, 422);

    await req('/tax-hub/bank-transactions/post-to-cash', 'POST', {
      bankAccountId,
      items: [{
        ...candItem,
        date: '2026-02-15', // closed 2026-Q1
      }],
    }, 422);

    // Valid custom line writes both finance_cash_transactions and finance_general_ledger
    const validBatch = await req('/tax-hub/bank-transactions/post-to-cash', 'POST', {
      bankAccountId,
      items: [{
        ...candItem,
        recipientOrPayer: 'Nguyễn Văn A',
        category: 'Thu tiền khách hàng chuyển khoản',
        debitAccount: '1121',
        creditAccount: '5113',
        description: 'Thu tiền dịch vụ Cloud KiyoMC',
      }],
    });
    assert.equal(validBatch.postedCount, 1);
    const postedItem = validBatch.results[0];
    assert.equal(postedItem.debitAccount, '1121');
    assert.equal(postedItem.creditAccount, '5113');

    const glRes = await req('/collections/finance_general_ledger');
    const glMatched = (glRes.data || []).find((g) => g.voucherCode === postedItem.code);
    assert.ok(glMatched, 'Expected corresponding General Ledger entry in finance_general_ledger');
    assert.equal(glMatched.debitAccount, '1121');
    assert.equal(glMatched.creditAccount, '5113');
    assert.equal(glMatched.amount, 50000);
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
});

test('SePay multi-page backfill, sync-progress schedule metadata, and import-sepay-file (Detail 33-col & Summary 23-col)', async () => {
  const http = await import('node:http');

  const pagedItems = Array.from({ length: 5 }, (_, idx) => {
    const n = 200 + idx;
    return {
      reference_code: `KIYO-KIYOMC-PAGE-${n}`,
      invoice_number: String(n),
      invoice_series: 'C26TKN',
      template_code: '1',
      issued_date: '2026-12-09 10:00:00',
      status: 'issued',
      document_type: 2,
      tax_authority_code: `CQT-PAGE-${n}`,
      total_before_tax: 9091,
      tax_amount: 909,
      total_amount: 10000,
      buyer: { type: 'personal', name: 'Bán cho người tiêu dùng' },
      items: [{ line_number: 1, line_type: 1, item_code: 'DV1', item_name: 'Cloud Server', unit: 'Lần', quantity: 1, unit_price: 9091, tax_rate: 10, tax_amount: 909, total_amount: 9091 }],
    };
  });

  const requestedPages = [];
  const mockServer = http.createServer((reqNode, resNode) => {
    const reqUrl = new URL(reqNode.url, 'http://127.0.0.1');
    resNode.setHeader('Content-Type', 'application/json');
    if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/token') {
      resNode.end(JSON.stringify({ success: true, data: { access_token: 'mock-backfill-token', expires_in: 3600 } }));
      return;
    }
    if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/invoices') {
      const page = Number(reqUrl.searchParams.get('page') || 1);
      requestedPages.push(page);
      const item = pagedItems[page - 1];
      resNode.end(JSON.stringify({
        success: true,
        data: {
          paging: { per_page: 1, total: pagedItems.length, has_more: page < pagedItems.length, current_page: page, last_page: pagedItems.length },
          items: item ? [item] : [],
        },
      }));
      return;
    }
    if (reqNode.method === 'GET' && reqUrl.pathname.startsWith('/v1/invoices/')) {
      const ref = decodeURIComponent(reqUrl.pathname.slice('/v1/invoices/'.length));
      const found = pagedItems.find((i) => i.reference_code === ref);
      resNode.end(JSON.stringify({ success: Boolean(found), data: found || null }));
      return;
    }
    resNode.statusCode = 404;
    resNode.end(JSON.stringify({ success: false }));
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const addr = mockServer.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await req('/integrations/sepay/config', 'PUT', {
      einvoiceEnvironment: 'production',
      einvoiceBaseUrl: baseUrl,
      einvoiceClientId: 'EINV-BACKFILL-CLIENT',
      einvoiceClientSecret: 'BACKFILL-SECRET-123',
      einvoiceProviderAccountId: 'prov-matbao-1',
    });

    // Pull all 5 pages (> default 3 pages) using sync-from-sepay
    const syncRes = await req('/tax-hub/einvoices/sync-from-sepay', 'POST', {});
    assert.equal(syncRes.fetched, 5);
    assert.equal(syncRes.pagesFetched, 5);
    assert.equal(syncRes.created, 5);
    assert.deepEqual(requestedPages, [1, 2, 3, 4, 5]);
    const listPages = await req('/tax-hub/einvoices/unified?search=KIYO-KIYOMC-PAGE-&page=1&pageSize=20');
    assert.equal(listPages.data.length, 5);

    const progress = await req('/tax-hub/einvoices/sync-progress');
    assert.equal(progress.syncSchedule.autoSyncEnabled, true);
    assert.equal(progress.syncSchedule.intervalSec, 30);
    assert.equal(progress.syncSchedule.initialDelaySec, 8);
    assert.equal(progress.syncSchedule.fullBackfillIntervalHours, 24);
    assert.equal(progress.syncSchedule.runs24x7, true);
    assert.ok(progress.syncSchedule.lastBackfillAt);

    // Test SePay 33-col Detail CSV import with replaced (49) + replacement (51, Hóa đơn gốc C26TKN49)
    const detailCsv = [
      'STT,Ký hiệu,Số hóa đơn,Hóa đơn gốc,Mã tham chiếu,Mẫu hóa đơn,Ngày hóa đơn,Trạng thái,Loại hóa đơn,Trạng thái CQT,Mã CQT,Tên khách hàng,Địa chỉ,Mã số thuế,Số CCCD,Email,SĐT,Hình thức TT,Loại hàng hóa,Mã hàng hóa,Tên hàng hóa,Đơn vị tính,Số lượng,Đơn giá,Tiền trước CK,% Chiết khấu,Tiền chiết khấu,Thành tiền,Thuế suất (%),Tiền thuế,Tổng tiền (có thuế),Ghi chú,Ngày tạo',
      '49,C26TKN,49,,KIYO-KIYOMC-IMP-49,1,08/12/2026,Hóa đơn đã ký,Hóa đơn bị thay thế,Đã cấp mã/tiếp nhận,0049CQTAAA,Nguyen Van 49,,,,b49@example.com,,TM/CK,Hàng hóa/Dịch vụ,DV1,Nạp số dư dịch vụ trả trước,Lần,1,9259,9259,0,0,0,8%,741,10000,,22:13:59 08/12/2026',
      '51,C26TKN,51,C26TKN49,KIYO-KIYOMC-IMP-49-TT1,1,08/12/2026,Hóa đơn đã ký,Hóa đơn thay thế,Đã cấp mã/tiếp nhận,0051CQTBBB,Bán cho người tiêu dùng,,,,b49@example.com,,TM/CK,Hàng hóa/Dịch vụ,DV1,Dịch vụ cho thuê máy chủ đám mây (Cloud Server) KiyoMC,Lần,1,4545,4545,0,0,0,10%,455,5000,Thay thế hóa đơn,23:31:24 08/12/2026',
    ].join('\n');

    const impDetail = await req('/tax-hub/einvoices/import-sepay-file', 'POST', { csvText: detailCsv });
    assert.equal(impDetail.totalInvoices, 2);
    assert.equal(impDetail.createdCount, 2);
    assert.equal(impDetail.linkedParentCount, 1);

    const inv49 = (await req('/tax-hub/einvoices/unified?search=KIYO-KIYOMC-IMP-49&page=1&pageSize=10')).data;
    const parentRow = inv49.find((x) => x.invoiceNumber === '49');
    const childRow = inv49.find((x) => x.invoiceNumber === '51');
    assert.ok(parentRow);
    assert.ok(childRow);
    assert.equal(parentRow.status, 'replaced');
    assert.equal(parentRow.vatRate, 8);
    assert.equal(parentRow.subtotalAmount, 9259);
    assert.equal(childRow.status, 'issued');
    assert.equal(childRow.parentEinvoiceId, parentRow.id);
    assert.equal(childRow.adjustmentType, 'replace');
    assert.equal(childRow.vatRate, 10);

    // Re-importing same CSV skips without duplicating
    const reimp = await req('/tax-hub/einvoices/import-sepay-file', 'POST', { csvText: detailCsv });
    assert.equal(reimp.createdCount, 0);
    assert.equal(reimp.skippedCount, 2);

    // Test 23-col Summary CSV import
    const summaryCsv = [
      'STT,Ký hiệu,Số hóa đơn,Hóa đơn gốc,Mã tham chiếu,Mẫu hóa đơn,Ngày hóa đơn,Trạng thái,Loại hóa đơn,Trạng thái CQT,Mã CQT,Tên khách hàng,Địa chỉ,Mã số thuế,Số CCCD,Email,SĐT,Hình thức TT,Tổng tiền hàng,Tổng tiền thuế,Tổng thanh toán,Ghi chú,Ngày tạo',
      '1,C26TKN,52,,KIYO-KIYOMC-SUM-52,1,09/12/2026,Hóa đơn đã ký,Hóa đơn mới,Đã cấp mã/tiếp nhận,0052CQTCCC,Bán cho người tiêu dùng,,,,sum@example.com,,TM/CK,9091,909,10000,,19:10:07 09/12/2026',
    ].join('\n');
    const impSum = await req('/tax-hub/einvoices/import-sepay-file', 'POST', { csvText: summaryCsv });
    assert.equal(impSum.totalInvoices, 1);
    assert.equal(impSum.createdCount, 1);
    const row52 = (await req('/tax-hub/einvoices/unified?search=KIYO-KIYOMC-SUM-52&page=1&pageSize=5')).data[0];
    assert.equal(row52.totalAmount, 10000);
    assert.equal(row52.vatRate, 10);
    assert.equal(row52.cqtCode, '0052CQTCCC');
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
});

test('Smart bank classification (515/4111/3388/242/642/153), eInvoice revenue GL sync, and dual VAT + CIT declarations', async () => {
  await req('/integrations/sepay/config', 'PUT', {
    enabled: true,
    webhookAuthMode: 'apikey',
    webhookSecret: 'law-smart-secret',
    autoPostCashTransactions: false,
  });

  const sendWh = async (payload) => req('/integrations/sepay/webhook', 'POST', payload, 200, {
    Authorization: 'Apikey law-smart-secret',
  });

  for (const [transferType, keywords, counterAccountCode, category] of [
    ['in', 'dev test', '3388', 'Thu thử nghiệm chờ hoàn'],
    ['out', 'thanh toan mang fpt', '6422', 'Chi dịch vụ viễn thông'],
  ]) {
    await req('/finance/cash/auto-rules', 'POST', {
      name: category, category, transferType, keywords, counterAccountCode,
      matchField: 'content', matchMode: 'contains', skipEinvoiceDraft: true,
      autoPostToCash: false, priority: 5, isActive: true,
    }, 201);
  }
  await sendWh({ id: 992001, gateway: 'MBBank', transactionDate: '2026-10-18 00:12:00', accountNumber: '6666662018', content: '', transferType: 'in', transferAmount: 200, referenceCode: '6666662018-20261017' });
  await sendWh({ id: 992002, gateway: 'MBBank', transactionDate: '2026-12-02 06:45:00', accountNumber: '6666662018', content: 'O5CH7L8NPOU2-gop von cho cty', transferType: 'in', transferAmount: 100000, referenceCode: 'FT26336681540204' });
  await sendWh({ id: 992003, gateway: 'MBBank', transactionDate: '2026-09-25 16:54:00', accountNumber: '6666662018', content: 'NGUYEN DUC DAI SON DEV TEST', transferType: 'in', transferAmount: 2000, referenceCode: 'FT26268197653739' });
  await sendWh({ id: 992004, gateway: 'MBBank', transactionDate: '2026-12-03 16:41:00', accountNumber: '6666662018', content: 'MBCT Thanh toan mang fpt DLC1ZUF5', transferType: 'out', transferAmount: 50000, referenceCode: 'FT26337253977313' });
  await sendWh({ id: 992005, gateway: 'MBBank', transactionDate: '2026-12-02 14:25:00', accountNumber: '6666662018', content: 'Thanh toan chu ky so don hang S6690119', transferType: 'out', transferAmount: 20000, referenceCode: 'FT26336750500401' });
  await sendWh({ id: 992006, gateway: 'MBBank', transactionDate: '2026-12-09 15:10:00', accountNumber: '6666662018', content: 'MBCT Thanh toan Shopee linh kien may tinh', transferType: 'out', transferAmount: 10000, referenceCode: 'FT26343895337100' });

  const preview = await req('/tax-hub/bank-transactions/unposted-preview');
  const findByRef = (ref) => preview.items.find((i) => i.referenceCode === ref);
  assert.equal(findByRef('6666662018-20261017')?.creditAccount, '515');
  assert.equal(findByRef('FT26336681540204')?.creditAccount, '4111');
  assert.equal(findByRef('FT26268197653739')?.creditAccount, '3388');
  assert.match(String(findByRef('FT26337253977313')?.debitAccount || ''), /^642/);
  assert.equal(findByRef('FT26336750500401')?.debitAccount, '242');
  assert.equal(findByRef('FT26343895337100')?.debitAccount, '153');

  const postRes = await req('/tax-hub/bank-transactions/post-to-cash', 'POST', {
    bankAccountId: preview.bankAccount.id,
    items: preview.items.map((it) => ({ ...it, status: 'Đã hoàn thành' })),
  });
  assert.equal(postRes.postedCount, preview.items.length);
  assert.ok(postRes.einvoiceLedgerSync);

  // Verify VAT & CIT calculations agree between Tax Hub summary/HTKK and /finance/tax/estimate
  const summary = await req('/tax-hub/reports/summary?from=2026-12-01&to=2026-12-31');
  assert.ok(summary.totals.outputVat > 0);
  assert.equal(summary.citProjection.calculationMode, 'gl_backed');

  const htkkGtgt = await req('/tax-hub/htkk-export?form=01_GTGT&from=2026-12-01&to=2026-12-31&format=json');
  assert.match(htkkGtgt.xml, new RegExp(`<ct35>${summary.totals.outputVat}</ct35>`));
  assert.match(htkkGtgt.xml, new RegExp(`<ct34>${summary.totals.taxableRevenue}</ct34>`));

  const vatEst = await req('/finance/tax/estimate?taxType=Thu%E1%BA%BF+GTGT&filingMethod=Th%C3%A1ng&periodStart=2026-12-01&periodEnd=2026-12-31');
  assert.equal(vatEst.data.vat.outputVat, 6818);
  assert.ok(summary.totals.outputVat >= vatEst.data.vat.outputVat);

  const summaryYtd = await req('/tax-hub/reports/summary?from=2026-01-01&to=2026-12-31');
  const citEst = await req('/finance/tax/estimate?taxType=Thu%E1%BA%BF+TNDN+t%E1%BA%A1m+t%C3%ADnh&filingMethod=Qu%C3%BD&periodStart=2026-10-01&periodEnd=2026-12-31');
  assert.ok(citEst.data.cit.revenue >= 68382);
  assert.ok(citEst.data.cit.expense >= 50000);
  assert.equal(
    citEst.data.cit.revenue,
    summaryYtd.citProjection.accountingBreakdown.totalAccountingIncome,
  );
});

test('Bank statement import deduplicates already-synced gateway and cash rows, enriches balance, and posts only missing lines', async () => {
  const accounts = await req('/finance/bank-accounts');
  const mb = accounts.data.find((a) => String(a.accountNumber || '').includes('6666662018'));
  assert.ok(mb);

  const statementLines = [
    // New line after existing dates (newest first like MBBank export)
    {
      key: 'line-1',
      rowNumber: 1,
      transactionDate: '2026-12-13',
      transactionDateTime: '2026-12-13 01:38:28',
      direction: 'Thu',
      amount: 6000,
      balance: 205039,
      description: 'SHOPEEPAY CHUYEN TIEN KMCNAP98VALF',
      counterparty: 'CONG TY CO PHAN SHOPEEPAY',
      reference: 'FT26348000108241',
    },
    // Overlapping already-synced line (must be SKIPPED in bank tx & cash ledger!)
    {
      key: 'line-2',
      rowNumber: 2,
      transactionDate: '2026-12-03',
      transactionDateTime: '2026-12-03 16:41:00',
      direction: 'Chi',
      amount: 50000,
      balance: 199039,
      description: 'MBCT Thanh toan mang fpt DLC1ZUF5',
      counterparty: 'CONG TY VIEN THONG FPT',
      reference: 'FT26337253977313',
    },
    // Historical missing debit (-450000 on 24/09 21:08) preceded chronologically by +450000 gop von on 24/09 21:00
    {
      key: 'line-3',
      rowNumber: 3,
      transactionDate: '2026-09-24',
      transactionDateTime: '2026-09-24 21:08:08',
      direction: 'Chi',
      amount: 450000,
      balance: 2039,
      description: 'MBCT NAP QUY KHACH HANG ID 698456',
      counterparty: 'CTY TNHH PHAN MEM INET',
      reference: 'FT26267744805094',
    },
    {
      key: 'line-4',
      rowNumber: 4,
      transactionDate: '2026-09-24',
      transactionDateTime: '2026-09-24 21:00:43',
      direction: 'Thu',
      amount: 450000,
      balance: 452039,
      description: 'NGUYEN DUC DAI SON gop von cong ty',
      counterparty: 'NGUYEN DUC DAI SON',
      reference: 'FT26267406129755',
    },
    // Historical ZaloPay verification deposit (2038 -> 3388, not 131 sales revenue)
    {
      key: 'line-5',
      rowNumber: 5,
      transactionDate: '2026-08-20',
      transactionDateTime: '2026-08-20 17:34:53',
      direction: 'Thu',
      amount: 2038,
      balance: 2038,
      description: 'O5CH7K9OKFLC-SOB NHAP SO TIEN VAO DE XAC NHAN KY HOP DONG VOI ZALO PAY',
      counterparty: 'CONG TY CO PHAN ZION',
      reference: 'FT26232160080111',
    },
  ];

  // Dry run check
  const dry = await req('/tax-hub/bank-transactions/import-statement', 'POST', {
    bankAccountId: mb.key,
    fileName: 'mb-test.xlsx',
    openingBalance: 0,
    closingBalance: 205039,
    dryRun: true,
    autoPostToCash: true,
    lines: statementLines,
  });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.newBankCount, 4);
  assert.equal(dry.skippedAlreadySyncedCount, 1);
  assert.equal(dry.lineStatuses['line-2'].alreadySynced, true);
  assert.equal(dry.lineStatuses['line-2'].alreadyPostedCash, true);
  assert.equal(dry.lineStatuses['line-1'].alreadySynced, false);

  // Actual import only inserts missing bank transactions (does NOT auto-create cash vouchers or GL entries)
  const cashBefore = (await req('/finance/cash-transactions?source=bank')).data.length;
  const imp = await req('/tax-hub/bank-transactions/import-statement', 'POST', {
    bankAccountId: mb.key,
    fileName: 'mb-test.xlsx',
    openingBalance: 0,
    closingBalance: 205039,
    dryRun: false,
    lines: statementLines,
  });
  assert.equal(imp.insertedBankCount, 4);
  assert.equal(imp.skippedAlreadySyncedCount, 1);
  assert.equal(imp.postedCashCount, 0);
  assert.equal(imp.failedCashCount, 0);

  const cashAfter = (await req('/finance/cash-transactions?source=bank')).data;
  assert.equal(cashAfter.length, cashBefore);

  // Explicit unposted preview classifies new lines accurately (2038 ZaloPay verify -> 3388)
  const unposted = await req(`/tax-hub/bank-transactions/unposted-preview?bankAccountId=${encodeURIComponent(mb.key)}`);
  const zaloPreview = unposted.items.find((c) => c.referenceCode === 'FT26232160080111');
  assert.ok(zaloPreview);
  assert.equal(zaloPreview.creditAccount, '3388');

  // Overlapping row got _statementBalance enriched
  const bankList = (await req('/tax-hub/bank-transactions?limit=500')).data;
  const enrichedFpt = bankList.find((b) => b.referenceCode === 'FT26337253977313');
  assert.equal(enrichedFpt.balanceAfter, 199039);

  // Re-importing exact same statement skips 100% of rows
  const reimp = await req('/tax-hub/bank-transactions/import-statement', 'POST', {
    bankAccountId: mb.key,
    fileName: 'mb-test.xlsx',
    openingBalance: 0,
    closingBalance: 205039,
    dryRun: false,
    lines: statementLines,
  });
  assert.equal(reimp.insertedBankCount, 0);
  assert.equal(reimp.skippedAlreadySyncedCount, 5);
  assert.equal(reimp.postedCashCount, 0);

  // Supports explicit webhookAuthMode: 'none' only when enabled
  await req('/integrations/sepay/config', 'PUT', { enabled: true, webhookAuthMode: 'none' });
  const noneRes = await fetch(`${base}/integrations/sepay/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: 999881, gateway: 'MBBank', transactionDate: '2026-12-13 05:00:00', accountNumber: '6666662018',
      content: 'TEST NONE AUTH', transferType: 'in', transferAmount: 1000, referenceCode: 'FT26348999881',
    }),
  });
  assert.equal(noneRes.status, 200);
});

test('Pre-issue compliance check blocks generic IT item name without confirmation, renames drafts cleanly, and forwards custom item in batch-replace', async () => {
  const http = await import('node:http');
  const createdPayloads = [];
  const replacePayloads = [];

  const mockServer = http.createServer((reqNode, resNode) => {
    const reqUrl = new URL(reqNode.url, 'http://127.0.0.1');
    resNode.setHeader('Content-Type', 'application/json');
    let bodyRaw = '';
    reqNode.on('data', (c) => { bodyRaw += c; });
    reqNode.on('end', () => {
      if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/token') {
        resNode.end(JSON.stringify({ success: true, data: { access_token: 'mock-guard-tok', expires_in: 3600 } }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/provider-accounts') {
        resNode.end(JSON.stringify({ success: true, data: [{ id: 'prov-guard-1', provider: 'MatBao', active: true }] }));
        return;
      }
      if (reqNode.method === 'GET' && reqUrl.pathname === '/v1/provider-accounts/prov-guard-1') {
        resNode.end(JSON.stringify({ success: true, data: { id: 'prov-guard-1', provider: 'MatBao', templates: [{ template_code: '1', invoice_series: 'C26TKN', active: true }] } }));
        return;
      }
      if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/invoices/create') {
        const parsed = bodyRaw ? JSON.parse(bodyRaw) : {};
        createdPayloads.push(parsed);
        resNode.end(JSON.stringify({ success: true, data: { tracking_code: `TRK-${createdPayloads.length}` } }));
        return;
      }
      if (reqNode.method === 'POST' && reqUrl.pathname === '/v1/invoices/replace') {
        const parsed = bodyRaw ? JSON.parse(bodyRaw) : {};
        replacePayloads.push(parsed);
        resNode.end(JSON.stringify({ success: true, data: { tracking_code: `TRK-REP-${replacePayloads.length}` } }));
        return;
      }
      resNode.statusCode = 404;
      resNode.end(JSON.stringify({ success: false }));
    });
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const addr = mockServer.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    await req('/integrations/sepay/config', 'PUT', {
      enabled: true,
      webhookAuthMode: 'none',
      einvoiceEnabled: true,
      einvoiceEnvironment: 'production',
      einvoiceBaseUrl: baseUrl,
      einvoiceClientId: 'EINV-GUARD-CLIENT',
      einvoiceClientSecret: 'GUARD-SECRET-123',
      einvoiceProviderAccountId: 'prov-guard-1',
      einvoiceDefaultItemName: 'Dịch vụ công nghệ thông tin',
      einvoiceDefaultUnit: 'Lần',
      einvoiceDefaultVatRate: null,
    });

    // Seed 6 historical CQT issued invoices with specific Cloud Server item & 10% VAT
    await req('/tax-hub/einvoices/import-sepay-file', 'POST', {
      csvText: [
        'STT,Ký hiệu,Số hóa đơn,Hóa đơn gốc,Mã tham chiếu,Mẫu hóa đơn,Ngày hóa đơn,Trạng thái,Loại hóa đơn,Trạng thái CQT,Mã CQT,Tên khách hàng,Địa chỉ,Mã số thuế,Số CCCD,Email,SĐT,Hình thức TT,Loại hàng hóa,Mã hàng hóa,Tên hàng hóa,Đơn vị tính,Số lượng,Đơn giá,Tiền trước CK,% Chiết khấu,Tiền chiết khấu,Thành tiền,Thuế suất (%),Tiền thuế,Tổng tiền (có thuế),Ghi chú,Ngày tạo',
        ...[1, 2, 3, 4, 5, 6].map((n) => `90${n},C26TKN,900${n},,KIYO-HIST-CLOUD-00${n},1,10/12/2026,Hóa đơn đã ký,Hóa đơn mới,Đã cấp mã/tiếp nhận,00900${n}CQT,Bán cho người tiêu dùng,,,,h${n}@example.com,,TM/CK,Hàng hóa/Dịch vụ,CLOUD_KMC,Dịch vụ cho thuê máy chủ đám mây (Cloud Server) KiyoMC,Lần,1,100000,100000,0,0,0,10%,10000,110000,,10:0${n}:00 10/12/2026`),
      ].join('\n'),
    });

    const banksRes = await req('/finance/bank-accounts');
    const mbAcc = (banksRes.data || []).find((a) => String(a.accountNumber || '').includes('6666662018'));
    assert.ok(mbAcc);

    await fetch(`${base}/integrations/sepay/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 999992,
        gateway: 'MBBank',
        transactionDate: '2026-12-15 10:15:00',
        accountNumber: '6666662018',
        content: 'NGUYEN VAN B chuyen tien mua may chu',
        transferType: 'in',
        transferAmount: 55000,
        referenceCode: 'FT26350999992',
      }),
    });

    const cands = await req(`/tax-hub/einvoices/bank-candidates?bankAccountId=${encodeURIComponent(mbAcc.key)}&search=FT26350999992`);
    const bankCand = cands.data.find((c) => c.referenceCode === 'FT26350999992');
    assert.ok(bankCand);

    const postNoShop = await req('/tax-hub/bank-transactions/post-to-cash', 'POST', {
      bankAccountId: mbAcc.key,
      items: [{
        bankTxId: bankCand.bankTxId,
        referenceCode: bankCand.referenceCode,
        amount: 55000,
        date: '2026-12-15',
        recipientOrPayer: 'Bán cho người tiêu dùng',
        category: 'Thu tiền khách hàng chuyển khoản',
        debitAccount: '1121',
        creditAccount: '5113',
        description: 'Thu tiền khách hàng',
      }],
    });
    assert.ok((postNoShop.draftSkippedMissingShopCount || 0) >= 1, 'Bank->cash without Nguồn thu must skip creating auto e-invoice draft');

    // No draft created before Nguồn thu is attached
    const draftBeforeShopLookup = await req('/tax-hub/einvoices/unified?search=FT26350999992&page=1&pageSize=10');
    assert.equal(draftBeforeShopLookup.data.find((d) => d.referenceCode === 'KIYO-ERP-FT26350999992'), undefined);

    const market = (await req('/shop-sources', 'POST', {
      code: 'SHOP-FEE-TEST', name: 'Nguồn đối chiếu sàn', channelType: 'marketplace',
      platform: 'shop.kiyo.vn', defaultItemName: 'Phí sàn', defaultVatRate: 10,
    }, 201)).shop;
    const bankBlock = await req('/tax-hub/einvoices/create-from-bank', 'POST', {
      bankTxId: bankCand.bankTxId, shopId: market.id, itemName: 'Phí sàn', confirmWarnings: true,
    }, 422);
    assert.equal(bankBlock.code, 'PLATFORM_FEE_EVIDENCE_REQUIRED');
    const isolated = new DatabaseSync(env.KIYOVN_DB_PATH);
    const assign = isolated.prepare('UPDATE tax_hub_bank_transactions SET shop_id = ? WHERE id = ?');
    const originalShop = isolated.prepare('SELECT shop_id FROM tax_hub_bank_transactions WHERE id = ?').get(bankCand.bankTxId);
    assert.ok(!originalShop.shop_id);
    assign.run(market.id, bankCand.bankTxId);
    const syncFees = await req('/tax-hub/einvoices/sync-drafts-from-cash', 'POST', { dateFrom: '2026-12-15', dateTo: '2026-12-15' });
    assert.ok(syncFees.skippedFeeEvidenceCount >= 1);
    assert.equal(isolated.prepare('SELECT count(*) n FROM tax_hub_einvoices WHERE bank_tx_id = ?').get(bankCand.bankTxId).n, 0);
    assign.run(originalShop.shop_id, bankCand.bankTxId);

    // Attach active Nguồn thu with generic placeholder item so pre-issue scan & normalize flow are verified
    const genericShopRes = await req('/shop-sources', 'POST', {
      code: 'SHOP-GENERIC-01',
      name: 'Nguồn thu CNTT test cảnh báo',
      defaultItemName: 'Dịch vụ công nghệ thông tin',
      defaultItemCode: 'IT01',
      defaultUnit: 'Lần',
      defaultVatRate: 0,
    }, 201);
    await req('/tax-hub/einvoices/create-from-bank', 'POST', {
      bankTxId: bankCand.bankTxId,
      shopId: genericShopRes.shop.id,
      vatRate: 0,
      itemName: 'Dịch vụ công nghệ thông tin',
      issueNow: false,
    }, 201);

    // Ensure draft was created with generic item name attached to active Nguồn thu
    const draftLookup = await req('/tax-hub/einvoices/unified?search=FT26350999992&page=1&pageSize=10');
    const draftRow = draftLookup.data.find((d) => d.referenceCode === 'KIYO-ERP-FT26350999992');
    assert.ok(draftRow);
    assert.equal(draftRow.shopId, genericShopRes.shop.id);
    assert.equal(draftRow.hasGenericItemName, true);
    assert.equal(draftRow.primaryItemName, 'Dịch vụ công nghệ thông tin');
    assert.ok(draftLookup.warningSummary.draftGenericItemCount >= 1);
    assert.equal(draftLookup.warningSummary.dominantSpecificItem.itemName, 'Dịch vụ cho thuê máy chủ đám mây (Cloud Server) KiyoMC');

    // Nháp cũ lấy nguyên tiền đơn làm phí sàn phải bị chặn kể cả khi xác nhận cảnh báo.
    const original = isolated.prepare('SELECT shop_id, items_json FROM tax_hub_einvoices WHERE id = ?').get(draftRow.id);
    const changeDraft = isolated.prepare('UPDATE tax_hub_einvoices SET shop_id = ?, items_json = ? WHERE id = ?');
    try {
      changeDraft.run(market.id, JSON.stringify([{ name: 'Phí sàn thương mại điện tử' }]), draftRow.id);
      const scanFee = await req('/tax-hub/einvoices/pre-issue-check', 'POST', { ids: [draftRow.id] });
      assert.equal(scanFee.canIssue, false);
      assert.equal(scanFee.blockingCode, 'PLATFORM_FEE_EVIDENCE_REQUIRED');
      for (const route of ['/tax-hub/einvoices/batch-issue', `/tax-hub/einvoices/${draftRow.id}/issue`]) {
        const issue = await req(route, 'POST', { ids: [draftRow.id], confirmWarnings: true }, 422);
        assert.equal(issue.cannotBypass, true);
        assert.equal(issue.warningCode, scanFee.blockingCode);
      }
      assert.equal(createdPayloads.length, 0);
    } finally {
      changeDraft.run(original.shop_id, original.items_json, draftRow.id);
      isolated.close();
    }

    // Pre-issue scan reports generic item + historical VAT difference
    const scan = await req('/tax-hub/einvoices/pre-issue-check', 'POST', { ids: [draftRow.id] });
    assert.equal(scan.totalCandidates, 1);
    assert.equal(scan.genericItemCount, 1);
    assert.equal(scan.requiresConfirmation, true);

    // Direct issue & batch-issue MUST block with 422 requiresConfirmation unless confirmWarnings=true
    const singleBlock = await req(`/tax-hub/einvoices/${encodeURIComponent(draftRow.id)}/issue`, 'POST', {}, 422);
    assert.equal(singleBlock.requiresConfirmation, true);
    assert.equal(singleBlock.warningCode, 'GENERIC_ITEM_NAME');

    const batchBlock = await req('/tax-hub/einvoices/batch-issue', 'POST', { ids: [draftRow.id] }, 422);
    assert.equal(batchBlock.requiresConfirmation, true);
    assert.equal(batchBlock.warningCode, 'GENERIC_ITEM_NAME');
    assert.equal(createdPayloads.length, 0);

    // Rename draft via normalize-drafts -> generic count becomes 0, then issue succeeds cleanly without confirmWarnings
    const normRes = await req('/tax-hub/einvoices/normalize-drafts', 'POST', {
      ids: [draftRow.id],
      itemName: 'Dịch vụ cho thuê máy chủ đám mây (Cloud Server) KiyoMC',
      itemCode: 'CLOUD_KMC',
      unit: 'Lần',
      targetVatRate: 10,
      replaceGenericItems: true,
    });
    assert.equal(normRes.updatedCount, 1);
    assert.equal(normRes.itemUpdatedCount, 1);
    assert.equal(normRes.vatRecalculatedCount, 1);

    const scanAfter = await req('/tax-hub/einvoices/pre-issue-check', 'POST', { ids: [draftRow.id] });
    assert.equal(scanAfter.genericItemCount, 0);
    assert.equal(scanAfter.requiresConfirmation, false);

    const issuedOk = await req('/tax-hub/einvoices/batch-issue', 'POST', { ids: [draftRow.id] }, 200);
    assert.equal(issuedOk.issuedCount, 1);
    assert.equal(createdPayloads.length, 1);
    assert.equal(createdPayloads[0].items[0].item_name, 'Dịch vụ cho thuê máy chủ đám mây (Cloud Server) KiyoMC');
    assert.equal(createdPayloads[0].items[0].tax_rate, 10);

    // Verify batch-replace forwards custom itemName, itemCode, unit, and targetVatRate
    const histRow = (await req('/tax-hub/einvoices/unified?search=KIYO-HIST-CLOUD-001&page=1&pageSize=5')).data[0];
    const batchRep = await req('/tax-hub/einvoices/batch-replace', 'POST', {
      ids: [histRow.id],
      reason: 'Cap nhat ten mat hang thuc te',
      itemName: 'Dịch vụ Cloud VPS KiyoMC 8GB',
      itemCode: 'VPS_8G',
      unit: 'Tháng',
      targetVatRate: 8,
    }, 200);
    assert.equal(batchRep.replacedCount, 1);
    assert.equal(replacePayloads.length, 1);
    assert.equal(replacePayloads[0].items[0].item_name, 'Dịch vụ Cloud VPS KiyoMC 8GB');
    assert.equal(replacePayloads[0].items[0].item_code, 'VPS_8G');
    assert.equal(replacePayloads[0].items[0].unit, 'Tháng');
    assert.equal(replacePayloads[0].items[0].tax_rate, 8);
  } finally {
    await new Promise((resolve) => mockServer.close(resolve));
  }
});

test('Kỳ nạp ví, kỳ cung cấp dịch vụ và doanh thu năm trước được tách riêng', async () => {
  const summary = year => req(`/tax-hub/reports/summary?appCode=kiyomc&from=${year}-01-01&to=${year}-12-31`);
  const send = (year, eventType, amount) => req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc', eventType, externalId: 'TOPUP-TIMING-' + year,
    occurredAt: year + '-05-10T09:00:00+07:00', paymentChannel: eventType === 'service.consumption' ? 'internal' : 'sepay',
    serviceCode: 'HOSTING_SERVER', grossAmount: amount, requestEinvoice: true,
  }, 201);
  const { policy } = await req('/tax-hub/policy');
  try {
    for (const [year, timing] of [[2030, 'on_payment'], [2033, 'on_completion']]) {
      const next = structuredClone(policy);
      next.invoiceTimingPolicy.rules.service_prepayment = timing;
      await req('/tax-hub/policy', 'PUT', { policy: next, note: 'Kiểm tra thời điểm thu ví' });
      const paid = await send(year, 'wallet.topup_paid', 220000);
      const used = await send(year + 1, 'service.consumption', 110000);
      assert.equal(Boolean(paid.event.einvoiceId), timing === 'on_payment');
      assert.equal(Boolean(used.event.einvoiceId), timing === 'on_completion');
      const first = await summary(year);
      const second = await summary(year + 1);
      assert.equal(first.totals.deferredRevenue, timing === 'on_payment' ? 200000 : 220000);
      assert.equal(first.totals.taxableRevenue, timing === 'on_payment' ? 200000 : 0);
      assert.equal(first.citProjection.preTaxAccountingProfit, 0);
      assert.equal(second.totals.taxableRevenue, timing === 'on_payment' ? 0 : 100000);
      assert.equal(second.citProjection.preTaxAccountingProfit, 100000);
      assert.equal((await summary(year + 2)).citProjection.previousYearRevenue, 100000);
    }
  } finally {
    await req('/tax-hub/policy', 'PUT', { policy, note: 'Khôi phục chính sách kiểm thử' });
  }
});

test('Đối chiếu nguồn chỉ dành cho quản trị, tách kỳ, tiền vào MAM và thay tổng giờ khi chạy lại', async () => {
  const route = '/tax-hub/reports/sources?from=2037-07-01&to=2037-07-02';
  await req(route, 'GET', undefined, 401, {});
  await req('/tax-hub/reports/sources?from=2037-02-29&to=2037-03-02', 'GET', undefined, 422);
  await req('/tax-hub/reports/sources?from=2037-07-02&to=2037-07-01', 'GET', undefined, 422);
  const sql = new DatabaseSync(env.KIYOVN_DB_PATH);
  try {
    const insert = sql.prepare(`INSERT INTO tax_hub_bank_transactions
      (id,provider,provider_tx_id,transaction_date,transfer_type,amount,reference_code,payment_code,content,created_at,updated_at)
      VALUES (?, 'bank', ?, ?, ?, ?, 'MAM123', 'MAM456', ?, '', '')`);
    for (const [id, day, direction, amount, content] of [
      ['a', '01', 'in', 20000, ' mam123456 thêm chữ'],
      ['b', '02', 'in', 15000, 'MAM123ABC'],
      ['c', '02', 'in', 25000, 'KMCNAPABCMAM'],
      ['d', '02', 'out', 5000, 'MAM123ABC'],
      ['e', '03', 'in', 6000, 'MAM123ABC'],
      ['f', '01', 'in', 7000, 'Nội dung khác'],
    ]) insert.run('src-' + id, 'src-' + id, '2037-07-' + day + ' 23:59:59', direction, amount, content);
  } finally {
    sql.close();
  }
  const snapshot = (source, rows, asOf = new Date().toISOString()) => {
    const dir = path.join(directory, 'tax-sources', source);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'snapshot.json'), JSON.stringify({ source, asOf, rows }));
  };
  const hourly = { kind: 'hourly_charge', day: '2037-07-02', count: 2, amount: 125 };
  snapshot('kiyomc', [hourly, { ...hourly, day: '2037-06-30' }, { ...hourly, day: '2037-07-01', amount: 100 },
    { ...hourly, kind: 'monthly_purchase' }, { ...hourly, kind: 'monthly_switch' }, { ...hourly, kind: 'monthly_refund', amount: -50 }]);
  const { sources: [mc, shop, mam] } = await req(route);
  assert.deepEqual([mc.name, shop.name, mam.name], ['KiyoMC', 'KiShop', 'MAM']);
  assert.equal(shop.status, 'missing');
  assert.deepEqual(mc.rows.map(r => [r.kind, r.count, r.amount]), [
    ['monthly_purchase', 2, 125], ['monthly_switch', 2, 125], ['monthly_refund', 2, -50], ['hourly_charge', 4, 225],
  ]);
  assert.deepEqual(mam.rows.map(r => [r.kind, r.count, r.amount]), [['hourly_charge', 2, 35000]]);
  assert.equal(JSON.stringify(mam).includes('MAM123ABC'), false);
  snapshot('kiyomc', [{ ...hourly, amount: 145 }], '2020-01-01T00:00:00.000Z');
  snapshot('kishop', [hourly]);
  const { sources } = await req(route);
  assert.equal(sources[0].status, 'stale');
  assert.equal(sources[0].rows[0].amount, 145);
  assert.equal(sources[1].status, 'invalid');
  assert.equal(sources[1].rows.length, 0);
  const report = await req('/tax-hub/reports/summary?from=2037-07-01&to=2037-07-02');
  assert.equal(report.totals.taxableRevenue, 0);
  assert.equal(report.totals.outputVat, 0);
});

test('Issuing an unissued replacement draft invokes SePay replaceInvoice and marks parent replaced', async () => {
  const { default: http } = await import('node:http');
  const replaceCalls = [];
  const createCalls = [];
  const mockServer = http.createServer(async (reqStream, resStream) => {
    const chunks = [];
    for await (const ch of reqStream) chunks.push(ch);
    const parsedBody = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const urlPath = (reqStream.url || '').split('?')[0];
    resStream.setHeader('Content-Type', 'application/json');
    if (urlPath === '/v1/token') {
      resStream.end(JSON.stringify({ success: true, data: { access_token: 'mock_tok_rep', expires_in: 3600 } }));
      return;
    }
    if (urlPath === '/v1/provider-accounts') {
      resStream.end(JSON.stringify({
        success: true,
        data: [{ id: 'acc_rep_1', provider: 'MatBao', active: true }],
      }));
      return;
    }
    if (urlPath === '/v1/provider-accounts/acc_rep_1') {
      resStream.end(JSON.stringify({
        success: true,
        data: {
          id: 'acc_rep_1',
          provider: 'MatBao',
          templates: [{ template_code: '1', invoice_series: 'C26TKN', active: true }],
        },
      }));
      return;
    }
    if (urlPath === '/v1/invoices/replace') {
      replaceCalls.push(parsedBody);
      resStream.end(JSON.stringify({ success: true, data: { tracking_code: 'TRK_REP_7650' } }));
      return;
    }
    if (urlPath === '/v1/invoices/create') {
      createCalls.push(parsedBody);
      resStream.end(JSON.stringify({ success: true, data: { tracking_code: 'TRK_CREATE_BAD' } }));
      return;
    }
    resStream.statusCode = 404;
    resStream.end(JSON.stringify({ success: false, message: 'Not found' }));
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const addr = mockServer.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const sql = new DatabaseSync(env.KIYOVN_DB_PATH);
  const nowStr = new Date().toISOString();
  const shopId = 'shop-rep-draft-1';
  const bankId = 'bank-rep-draft-1';
  const cashId = 'cash-rep-draft-1';
  const parentId = 'einv-parent-rep-1';
  const draftId = 'einv-child-rep-draft-1';
  try {
    await req('/integrations/sepay/config', 'PUT', {
      enabled: true,
      webhookAuthMode: 'none',
      einvoiceEnabled: true,
      einvoiceEnvironment: 'production',
      einvoiceClientId: 'mock_id',
      einvoiceClientSecret: 'mock_secret',
      einvoiceBaseUrl: baseUrl,
      einvoiceProviderAccountId: 'acc_rep_1',
      einvoiceTemplateCode: '1',
      einvoiceSeries: 'C26TKN',
    });
    sql.prepare(`INSERT INTO shop_sources (id, code, name, platform, channel_type, default_item_name, default_item_code, default_unit, default_vat_rate, status, created_at, updated_at)
      VALUES (?, 'KIYOMC_REP', 'Nguon Rep', 'website', 'web', 'Dịch vụ máy chủ KiyoMC', 'CLOUD', 'Lần', 10, 'active', ?, ?)`)
      .run(shopId, nowStr, nowStr);
    sql.prepare(`INSERT INTO tax_hub_bank_transactions (id, provider, provider_tx_id, transaction_date, transfer_type, amount, reference_code, payment_code, content, shop_id, created_at, updated_at)
      VALUES (?, 'statement_import', 'KMCNAPREP7650', ?, 'in', 7650, 'KMCNAPREP7650', 'KMCNAPREP7650', 'Nap the KMCNAPREP7650', ?, ?, ?)`)
      .run(bankId, nowStr.slice(0, 10) + ' 10:00:00', shopId, nowStr, nowStr);
    const adminId = sql.prepare('SELECT id FROM users LIMIT 1').get().id;
    sql.prepare(`INSERT INTO finance_cash_transactions (id, code, status, transaction_type, source, amount, transaction_date, category, counterparty, source_account_id, account_name, source_document, shop_id, created_by, created_at, updated_at)
      VALUES (?, 'PTNH-REP-7650', 'Đã hoàn thành', 'Thu', 'bank', 7650, ?, 'Thu tiền bán hàng', 'Bán cho người tiêu dùng', 'acc-1', 'MBBank', ?, ?, ?, ?, ?)`)
      .run(cashId, nowStr.slice(0, 10), 'bank-tx:' + bankId, shopId, adminId, nowStr, nowStr);
    sql.prepare(`INSERT INTO tax_hub_einvoices (id, bank_tx_id, cash_transaction_id, shop_id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'kiyomc', 'KMCNAPREP7650', 'KIYO-REP-ORIG-55', 'sepay', 'production', '1', 'C26TKN', '55', ?, 'VND', 18182, 10, 1818, 20000, '{"name":"Bán cho người tiêu dùng","type":"individual"}', '[{"item_code":"DV1","item_name":"Dịch vụ máy chủ KiyoMC","unit":"Lần","quantity":1,"unit_price":18182,"tax_rate":10,"total_amount":20000}]', 'issued', ?, ?)`)
      .run(parentId, bankId, cashId, shopId, nowStr.slice(0, 10) + ' 10:00:00', nowStr, nowStr);
    sql.prepare(`INSERT INTO tax_hub_einvoices (id, bank_tx_id, cash_transaction_id, shop_id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, parent_einvoice_id, adjustment_type, tracking_code, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'kiyomc', 'KMCNAPREP7650-TT', 'KIYO-REP-ORIG-55-TT', 'sepay', 'production', '1', 'C26TKN', '', ?, 'VND', 6955, 10, 695, 7650, '{"name":"Bán cho người tiêu dùng","type":"individual"}', '[{"item_code":"DV1","item_name":"Dịch vụ máy chủ KiyoMC","unit":"Lần","quantity":1,"unit_price":6954.55,"amount":6955,"tax_rate":10,"tax_amount":695,"total_amount":7650}]', 'draft', ?, 'replace', 'TT-55-MOCK', ?, ?)`)
      .run(draftId, bankId, cashId, shopId, nowStr.slice(0, 10) + ' 10:00:00', parentId, nowStr, nowStr);

    const issued = await req(`/tax-hub/einvoices/${draftId}/issue`, 'POST', {}, 200);
    assert.equal(issued.invoice.status, 'processing');
    assert.equal(createCalls.length, 0);
    assert.equal(replaceCalls.length, 1);
    assert.equal(replaceCalls[0].original_invoice_reference_code, 'KIYO-REP-ORIG-55');
    assert.equal(replaceCalls[0].reference_code, 'KIYO-REP-ORIG-55-TT');
    assert.equal(replaceCalls[0].total_amount, 7650);

    const updatedParent = sql.prepare('SELECT status, adjustment_type FROM tax_hub_einvoices WHERE id = ?').get(parentId);
    assert.equal(updatedParent.status, 'replaced');
    assert.equal(updatedParent.adjustment_type, 'replace');
  } finally {
    sql.close();
    await new Promise((resolve) => mockServer.close(resolve));
  }
});

test('adjust-to-zero submits SePay decrease adjustment, preserves original invoice, inserts negative child, and prevents duplicates', async () => {
  const { default: http } = await import('node:http');
  const adjustCalls = [];
  const mockServer = http.createServer(async (reqStream, resStream) => {
    const chunks = [];
    for await (const ch of reqStream) chunks.push(ch);
    const parsedBody = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const urlPath = (reqStream.url || '').split('?')[0];
    resStream.setHeader('Content-Type', 'application/json');
    if (urlPath === '/v1/token') {
      resStream.end(JSON.stringify({ success: true, data: { access_token: 'mock_tok_dc0', expires_in: 3600 } }));
      return;
    }
    if (urlPath === '/v1/provider-accounts') {
      resStream.end(JSON.stringify({ success: true, data: [{ id: 'acc_dc0_1', provider: 'MatBao', active: true }] }));
      return;
    }
    if (urlPath === '/v1/provider-accounts/acc_dc0_1') {
      resStream.end(JSON.stringify({ success: true, data: { id: 'acc_dc0_1', provider: 'MatBao', templates: [{ template_code: '1', invoice_series: 'C26TKN', active: true }] } }));
      return;
    }
    if (urlPath === '/v1/invoices/adjust') {
      adjustCalls.push(parsedBody);
      resStream.end(JSON.stringify({ success: true, data: { tracking_code: 'TRK_DC0_1609' } }));
      return;
    }
    resStream.statusCode = 404;
    resStream.end(JSON.stringify({ success: false, message: 'Not found' }));
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const sql = new DatabaseSync(env.KIYOVN_DB_PATH);
  const nowStr = new Date().toISOString();
  const invId = 'einv-dc0-parent-1609';
  try {
    await req('/integrations/sepay/config', 'PUT', {
      enabled: true,
      webhookAuthMode: 'none',
      einvoiceEnabled: true,
      einvoiceEnvironment: 'production',
      einvoiceClientId: 'mock_id',
      einvoiceClientSecret: 'mock_secret',
      einvoiceBaseUrl: baseUrl,
      einvoiceProviderAccountId: 'acc_dc0_1',
      einvoiceTemplateCode: '1',
      einvoiceSeries: 'C26TKN',
    });
    sql.prepare(`INSERT INTO tax_hub_einvoices (id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number, cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, created_at, updated_at)
      VALUES (?, 'erp', 'FT-DC0-1609', 'KIYO-DC0-ORIG-1609', 'sepay', 'production', '1', 'C26TKN', '1609', 'CQT-1609', ?, 'VND', 1853, 10, 185, 2038, '{"name":"Bán cho người tiêu dùng","type":"individual"}', '[{"item_code":"DV1","item_name":"Dich vu","unit":"Lần","quantity":1,"unit_price":1853,"amount":1853,"tax_rate":10,"tax_amount":185,"total_amount":2038}]', 'issued', ?, ?)`)
      .run(invId, nowStr.slice(0, 10), nowStr, nowStr);

    const res = await req(`/tax-hub/einvoices/${invId}/adjust-to-zero`, 'POST', { reason: 'Xuất nhầm giao dịch nội bộ' }, 200);
    assert.equal(res.ok, true);
    assert.equal(adjustCalls.length, 1);
    assert.equal(adjustCalls[0].adjustment_type, 'decrease');
    assert.equal(adjustCalls[0].original_invoice_reference_code, 'KIYO-DC0-ORIG-1609');
    assert.equal(adjustCalls[0].reference_code, 'KIYO-DC0-ORIG-1609-DC0');
    assert.equal(adjustCalls[0].is_draft, false);
    assert.equal(adjustCalls[0].total_amount, -2038);
    assert.equal(adjustCalls[0].items[0].quantity, -1);
    assert.equal(adjustCalls[0].items[0].unit_price, 1853);
    assert.equal(adjustCalls[0].items[0].tax_rate, 10);
    assert.equal(adjustCalls[0].items[0].tax_amount, -185);
    assert.ok(Number.isInteger(adjustCalls[0].items[0].tax_amount), 'SePay requires integer tax_amount');

    const parentAfter = sql.prepare('SELECT status, total_amount, cqt_code FROM tax_hub_einvoices WHERE id = ?').get(invId);
    assert.equal(parentAfter.status, 'adjusted');
    assert.equal(parentAfter.total_amount, 2038);
    assert.equal(parentAfter.cqt_code, 'CQT-1609');

    const childAfter = sql.prepare('SELECT parent_einvoice_id, adjustment_type, subtotal_amount, vat_amount, total_amount, status, tracking_code FROM tax_hub_einvoices WHERE reference_code = ?').get('KIYO-DC0-ORIG-1609-DC0');
    assert.equal(childAfter.parent_einvoice_id, invId);
    assert.equal(childAfter.adjustment_type, 'adjust');
    assert.equal(childAfter.subtotal_amount, -1853);
    assert.equal(childAfter.vat_amount, -185);
    assert.equal(childAfter.total_amount, -2038);
    assert.equal(childAfter.status, 'processing');
    assert.equal(childAfter.tracking_code, 'TRK_DC0_1609');

    const evRow = sql.prepare('SELECT evidence_type, document_number FROM alert_evidence_attachments WHERE entity_type = ? AND entity_id = ?').get('tax_hub_einvoice', invId);
    assert.equal(evRow.evidence_type, 'einvoice_adjust_zero');
    assert.equal(evRow.document_number, 'KIYO-DC0-ORIG-1609-DC0');

    // Duplicate call must be blocked 409
    await req(`/tax-hub/einvoices/${invId}/adjust-to-zero`, 'POST', {}, 409);
    assert.equal(adjustCalls.length, 1);
  } finally {
    sql.close();
    await new Promise((resolve) => mockServer.close(resolve));
  }
});

test('adjust-to-zero submits SePay 0-value replacement invoice when target is already a replacement invoice', async () => {
  const { default: http } = await import('node:http');
  const adjustCalls = [];
  const replaceCalls = [];
  const mockServer = http.createServer(async (reqStream, resStream) => {
    const chunks = [];
    for await (const ch of reqStream) chunks.push(ch);
    const parsedBody = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
    const urlPath = (reqStream.url || '').split('?')[0];
    resStream.setHeader('Content-Type', 'application/json');
    if (reqStream.method === 'POST' && urlPath === '/v1/token') {
      resStream.writeHead(200);
      resStream.end(JSON.stringify({ access_token: 'mock-tok', expires_in: 3600 }));
      return;
    }
    if (reqStream.method === 'POST' && urlPath === '/v1/invoices/adjust') {
      adjustCalls.push(parsedBody);
      resStream.writeHead(422);
      resStream.end(JSON.stringify({ success: false, message: 'Hóa đơn thay thế chỉ được xử lý tiếp bằng hình thức thay thế' }));
      return;
    }
    if (reqStream.method === 'POST' && urlPath === '/v1/invoices/replace') {
      replaceCalls.push(parsedBody);
      resStream.writeHead(202);
      resStream.end(JSON.stringify({ success: true, data: { tracking_code: 'TRK_TT0_1609' } }));
      return;
    }
    resStream.writeHead(404);
    resStream.end(JSON.stringify({ message: 'not found' }));
  });
  await new Promise((resolve) => mockServer.listen(0, '127.0.0.1', resolve));
  const baseUrl = `http://127.0.0.1:${mockServer.address().port}`;
  const sql = new DatabaseSync(env.KIYOVN_DB_PATH);
  try {
    const nowStr = new Date().toISOString();
    const rootId = 'tt0-root-1359';
    const repId = 'tt0-rep-1609';
    await req('/integrations/sepay/config', 'PUT', {
      enabled: true,
      webhookAuthMode: 'none',
      einvoiceEnabled: true,
      einvoiceEnvironment: 'production',
      einvoiceBaseUrl: baseUrl,
      einvoiceClientId: 'cid-tt0',
      einvoiceClientSecret: 'sec-tt0',
      einvoiceProviderAccountId: 'acc_tt0_1',
      einvoiceTemplateCode: '1',
      einvoiceSeries: 'C26TKN',
    });
    sql.prepare(`INSERT INTO tax_hub_einvoices (id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number, cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, adjustment_type, created_at, updated_at)
      VALUES (?, 'erp', 'FT-TT0-1359', 'KIYO-TT0-ROOT-1359', 'sepay', 'production', '1', 'C26TKN', '1359', 'CQT-1359', ?, 'VND', 1853, 10, 185, 2038, '{"name":"Bán cho người tiêu dùng","type":"individual"}', '[]', 'replaced', 'replace', ?, ?)`)
      .run(rootId, nowStr.slice(0, 10), nowStr, nowStr);
    sql.prepare(`INSERT INTO tax_hub_einvoices (id, app_code, external_id, reference_code, provider, environment, template_code, invoice_series, invoice_number, cqt_code, issued_date, currency, subtotal_amount, vat_rate, vat_amount, total_amount, buyer_json, items_json, status, parent_einvoice_id, adjustment_type, created_at, updated_at)
      VALUES (?, 'erp', 'FT-TT0-1609', 'KIYO-TT0-REP-1609', 'sepay', 'production', '1', 'C26TKN', '1609', 'CQT-1609', ?, 'VND', 1853, 10, 185, 2038, '{"name":"Bán cho người tiêu dùng","type":"individual"}', '[{"item_code":"DV1","item_name":"Dich vu","unit":"Lần","quantity":1,"unit_price":1853,"amount":1853,"tax_rate":10,"tax_amount":185,"total_amount":2038}]', 'issued', ?, 'replace', ?, ?)`)
      .run(repId, nowStr.slice(0, 10), rootId, nowStr, nowStr);

    const res = await req(`/tax-hub/einvoices/${repId}/adjust-to-zero`, 'POST', { reason: 'Xuất nhầm giao dịch nội bộ' }, 200);
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'replace');
    assert.equal(adjustCalls.length, 0, 'Must never call /v1/invoices/adjust for a replacement invoice');
    assert.equal(replaceCalls.length, 1);
    assert.equal(replaceCalls[0].original_invoice_reference_code, 'KIYO-TT0-REP-1609');
    assert.equal(replaceCalls[0].reference_code, 'KIYO-TT0-REP-1609-TT0');
    assert.equal(replaceCalls[0].is_draft, false);
    assert.equal(replaceCalls[0].total_amount, 0);
    assert.equal(replaceCalls[0].buyer.name, 'Bán cho người tiêu dùng');
    assert.equal(replaceCalls[0].items[0].line_type, 1);
    assert.equal(replaceCalls[0].items[0].quantity, 1);
    assert.equal(replaceCalls[0].items[0].unit_price, 0);
    assert.equal(replaceCalls[0].items[0].tax_rate, 10);
    assert.equal(replaceCalls[0].items[0].tax_amount, 0);
    assert.equal(replaceCalls[0].items[1].line_type, 4);

    const parentAfter = sql.prepare('SELECT status, adjustment_type, cqt_code FROM tax_hub_einvoices WHERE id = ?').get(repId);
    assert.equal(parentAfter.status, 'replaced');
    assert.equal(parentAfter.adjustment_type, 'replace');
    assert.equal(parentAfter.cqt_code, 'CQT-1609');

    const childAfter = sql.prepare('SELECT parent_einvoice_id, adjustment_type, subtotal_amount, vat_amount, total_amount, status, tracking_code FROM tax_hub_einvoices WHERE reference_code = ?').get('KIYO-TT0-REP-1609-TT0');
    assert.equal(childAfter.parent_einvoice_id, repId);
    assert.equal(childAfter.adjustment_type, 'replace');
    assert.equal(childAfter.subtotal_amount, 0);
    assert.equal(childAfter.vat_amount, 0);
    assert.equal(childAfter.total_amount, 0);
    assert.equal(childAfter.status, 'processing');
    assert.equal(childAfter.tracking_code, 'TRK_TT0_1609');

    const evRow = sql.prepare('SELECT evidence_type, document_number FROM alert_evidence_attachments WHERE entity_type = ? AND entity_id = ?').get('tax_hub_einvoice', repId);
    assert.equal(evRow.evidence_type, 'einvoice_replace_proof');
    assert.equal(evRow.document_number, 'KIYO-TT0-REP-1609-TT0');

    // Duplicate call must be blocked 409
    await req(`/tax-hub/einvoices/${repId}/adjust-to-zero`, 'POST', {}, 409);
    assert.equal(replaceCalls.length, 1);
  } finally {
    sql.close();
    await new Promise((resolve) => mockServer.close(resolve));
  }
});
