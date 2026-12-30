import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { serializeCollectionRecord, serializeUserProfile } from '../serializers.mjs';
import { encryptField, decryptSecretStrict, tryDecryptSecret } from '../crypto.mjs';
import {
  defaultTaxPolicy,
  evaluateAccountingTreatment,
  calculateCitProjection,
  evaluateInputVatBatch,
  buildHtkkXml,
  validateHtkkXml,
} from '../taxPolicyEngine.mjs';

const directory = mkdtempSync(path.join(tmpdir(), 'kiyovn-enterprise-audit-reg-'));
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
  KIYOVN_DB_PATH: path.join(directory, 'enterprise-audit.sqlite'),
  KIYOVN_FILES_DIR: path.join(directory, 'files'),
  SEED_ADMIN_EMAIL: 'audit-admin@example.test',
  SEED_ADMIN_PASSWORD: 'Audit-Admin-26!Secure',
  SEED_ADMIN_EMPLOYEE_CODE: 'AUDIT-ADMIN',
  JWT_SECRET: 'isolated-enterprise-audit-reg-secret',
};

const seed = spawnSync(process.execPath, ['index.mjs', '--seed-admin'], {
  cwd,
  env,
  encoding: 'utf8',
  timeout: 30000,
  windowsHide: true,
});
assert.equal(seed.status, 0, seed.stderr);

const server = spawn(process.execPath, ['index.mjs'], {
  cwd,
  env,
  stdio: ['ignore', 'pipe', 'pipe'],
  windowsHide: true,
});
let logs = '';
server.stdout.on('data', (chunk) => { logs += chunk; });
server.stderr.on('data', (chunk) => { logs += chunk; });

const storage = new DatabaseSync(env.KIYOVN_DB_PATH);

after(async () => {
  storage.close();
  if (server.exitCode === null) {
    const exited = new Promise((resolve) => server.once('exit', resolve));
    server.kill();
    await exited;
  }
});

const base = `http://127.0.0.1:${port}/api/v1`;
for (let i = 0; i < 100; i += 1) {
  try {
    if ((await fetch(`${base}/health`)).ok) break;
  } catch {}
  if (server.exitCode !== null || i === 99) throw new Error(logs);
  await new Promise((resolve) => setTimeout(resolve, 100));
}

async function login(email, password) {
  const res = await fetch(`${base}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  assert.equal(res.status, 200, JSON.stringify(body));
  return {
    token: body.access_token || body.token,
    user: body.user,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${body.access_token || body.token}`,
    },
  };
}

const adminAuth = await login(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD);

async function req(route, method = 'GET', payload, expected = 200, headers = adminAuth.headers) {
  const res = await fetch(`${base}${route}`, {
    method,
    headers,
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const text = await res.text();
  let parsed = text;
  try { parsed = JSON.parse(text); } catch {}
  assert.equal(res.status, expected, `${method} ${route} -> ${res.status}: ${text}`);
  return parsed;
}

// =========================================================================
// 1. DB-owned id/key protection in serializers & collection_records API
// =========================================================================
test('serializers enforce DB-owned id/key and decrypt user profile details without leaking enc: blobs', async () => {
  const row = {
    id: 'db-uuid-authoritative-001',
    record_key: 'db-key-authoritative-001',
    payload_json: JSON.stringify({
      id: 'forged-client-id',
      key: 'forged-client-key',
      name: 'Verified Record',
    }),
  };
  const serialized = serializeCollectionRecord(row);
  assert.equal(serialized.id, 'db-uuid-authoritative-001');
  assert.equal(serialized.key, 'db-key-authoritative-001');
  assert.equal(serialized.name, 'Verified Record');

  const encTaxCode = encryptField('0100109106', 'profile');
  const encBankAcc = encryptField('1903000112233', 'profile');
  const profileOut = serializeUserProfile(
    {
      id: 'u-ser-1',
      email: 'ser@example.test',
      name: 'Profile User',
      role: 'USER',
      employee_code: 'NV-SER-1',
      is_active: 1,
    },
    {
      phone: encryptField('0912345678', 'profile'),
      department: 'Kinh doanh',
      position: 'Chuyên viên',
      employment_status: 'Chính thức',
      details_json: JSON.stringify({
        taxCode: encTaxCode,
        bankAccount: encBankAcc,
        docNumber: encryptField('001099012345', 'profile'),
      }),
    },
  );
  assert.equal(profileOut.details.taxCode, '0100109106');
  assert.equal(profileOut.details.bankAccount, '1903000112233');
  assert.equal(profileOut.details.docNumber, '001099012345');
  assert.equal(JSON.stringify(profileOut).includes('enc:v1:'), false);

  // HTTP collection_records spoof protection
  const created = await req('/collections/hr_training_courses', 'POST', {
    record: {
      id: 'spoofed-post-id',
      key: 'temp_client_course_1',
      courseCode: 'TR-GUARD-1',
      courseName: 'An toàn thông tin',
    },
  }, 201);
  assert.notEqual(created.record.id, 'spoofed-post-id');
  assert.ok(!String(created.record.key).startsWith('temp_'), 'temp_ client key must be replaced by server UUID');

  // Forging id or key inside PATCH payload must be rejected 422
  await req(`/collections/hr_training_courses/${encodeURIComponent(created.record.key)}`, 'PATCH', {
    patch: { id: 'forged-patch-id', courseName: 'Modified' },
  }, 422);
  await req(`/collections/hr_training_courses/${encodeURIComponent(created.record.key)}`, 'PATCH', {
    patch: { key: 'forged-patch-key', courseName: 'Modified' },
  }, 422);
});

// =========================================================================
// 2. Price-exclusive VAT balance, CIT previousYearRevenue & refund linking
// =========================================================================
test('price-exclusive VAT stays balanced and CIT projection never fabricates 0 revenue or false SME exemption', () => {
  const policy = defaultTaxPolicy();

  // Price-exclusive service prepayment with intermediary fee
  const prepay = evaluateAccountingTreatment({
    businessNature: 'service_prepayment',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'thesieure',
    grossAmount: 200_000,
    gatewayFee: 2_000,
    priceIncludesVat: false,
    date: '2026-12-08',
  }, policy);
  assert.equal(prepay.subtotalAmount, 200_000);
  assert.equal(prepay.vatRate, 8);
  assert.equal(prepay.vatAmount, 16_000);
  assert.equal(prepay.invoiceTotalAmount, 216_000);
  assert.equal(prepay.netReceivable, 214_000);
  assert.equal(prepay.journalBalanced, true);
  const prepayDr = prepay.journalLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const prepayCr = prepay.journalLines.reduce((s, l) => s + Number(l.credit || 0), 0);
  assert.equal(prepayDr, prepayCr);
  assert.equal(prepayDr, 216_000);

  // Price-exclusive refund
  const refund = evaluateAccountingTreatment({
    businessNature: 'refund',
    serviceCode: 'HOSTING_SERVER',
    paymentChannel: 'sepay',
    grossAmount: 100_000,
    priceIncludesVat: false,
    date: '2026-12-08',
  }, policy);
  assert.equal(refund.subtotalAmount, 100_000);
  assert.equal(refund.vatAmount, 8_000);
  assert.equal(refund.invoiceTotalAmount, 108_000);
  assert.equal(refund.journalBalanced, true);
  const refDr = refund.journalLines.reduce((s, l) => s + Number(l.debit || 0), 0);
  const refCr = refund.journalLines.reduce((s, l) => s + Number(l.credit || 0), 0);
  assert.equal(refDr, refCr);
  assert.equal(refDr, 108_000);

  // Unknown previousYearRevenue -> conservative 20% fallback (never hardcoded 0 -> 15%) and no SME exemption without registrationDate
  const unknownCit = calculateCitProjection({
    taxYear: 2026,
    previousYearRevenue: null,
    profitBeforeTax: 100_000_000,
    registrationDate: '',
  }, policy);
  assert.equal(unknownCit.baseRate, 0.20);
  assert.equal(unknownCit.smeExempt, false);
  assert.equal(unknownCit.payableCit, 20_000_000);

  // Configured previousYearRevenue = 5B -> 17% tier, and firstTimeSme: false blocks SME exemption
  const tier17Policy = structuredClone(policy);
  tier17Policy.companyTaxProfile.firstTimeSme = false;
  tier17Policy.companyTaxProfile.previousYearRevenue = 5_000_000_000;
  const cit17 = calculateCitProjection({
    taxYear: 2026,
    previousYearRevenue: 5_000_000_000,
    profitBeforeTax: 100_000_000,
    registrationDate: '2025-09-01',
  }, tier17Policy);
  assert.equal(cit17.baseRate, 0.17);
  assert.equal(cit17.smeExempt, false);
  assert.equal(cit17.payableCit, 17_000_000);
});

// =========================================================================
// 3. Period-filtered HTKK XML for all 4 forms (01_GTGT, 01_CNKD_TMDT, 01_NTNN, 05_KK_TNCN)
// =========================================================================
test('HTKK XML exports strictly filter by from/to period across all 4 forms and read real payroll + casual scopes', async () => {
  // Invalid period params rejected
  await req('/tax-hub/htkk-export?form=01_GTGT&from=2026-12-31&to=2026-12-01', 'GET', undefined, 422);
  await req('/tax-hub/htkk-export?form=01_GTGT&from=invalid-date', 'GET', undefined, 422);

  // Seed Oct and Dec sales events (01_GTGT)
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'HTKK-OCT-SALE',
    occurredAt: '2026-10-10T10:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 1_080_000,
  }, 201);
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'HTKK-DEC-SALE',
    occurredAt: '2026-12-05T10:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 540_000,
  }, 201);

  const gtgtDec = await req('/tax-hub/htkk-export?form=01_GTGT&from=2026-12-01&to=2026-12-31', 'GET', undefined, 200);
  assert.match(gtgtDec, /<maTKhai>01_GTGT<\/maTKhai>/);
  assert.match(gtgtDec, /<ct34_TongDoanhThuBanRa>500000<\/ct34_TongDoanhThuBanRa>/);
  assert.match(gtgtDec, /<ct35_TongThueGTGTDauRa>40000<\/ct35_TongThueGTGTDauRa>/);

  // Seed Oct and Dec marketplace withholding events (01_CNKD_TMDT)
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kishop',
    eventType: 'marketplace.order_settled',
    externalId: 'HTKK-MP-OCT',
    occurredAt: '2026-10-15T10:00:00+07:00',
    serviceCode: 'MARKETPLACE_FEE',
    paymentChannel: 'internal',
    grossAmount: 1_000_000,
    platformFeeAmount: 50_000,
    marketplace: { enabled: true, grossOrderAmount: 1_000_000, categoryCode: 'goods', sellerType: 'individual' },
    seller: { id: 'seller-oct', name: 'Shop Tháng 10', taxCode: '0101111111', type: 'individual' },
  }, 201);
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kishop',
    eventType: 'marketplace.order_settled',
    externalId: 'HTKK-MP-DEC',
    occurredAt: '2026-12-06T10:00:00+07:00',
    serviceCode: 'MARKETPLACE_FEE',
    paymentChannel: 'internal',
    grossAmount: 400_000,
    platformFeeAmount: 20_000,
    marketplace: { enabled: true, grossOrderAmount: 400_000, categoryCode: 'goods', sellerType: 'individual' },
    seller: { id: 'seller-dec', name: 'Shop Tháng 12', taxCode: '0102222222', type: 'individual' },
  }, 201);

  const tmdtDec = await req('/tax-hub/htkk-export?form=01_CNKD_TMDT&from=2026-12-01&to=2026-12-31', 'GET', undefined, 200);
  assert.match(tmdtDec, /<maTKhai>01_CNKD_TMDT<\/maTKhai>/);
  assert.match(tmdtDec, /Shop Tháng 12/);
  assert.doesNotMatch(tmdtDec, /Shop Tháng 10/);
  assert.match(tmdtDec, /<TongThueNopThay>6000<\/TongThueNopThay>/);

  // Seed Oct and Dec foreign contractor taxes (01_NTNN)
  await req('/finance/contractor-taxes', 'POST', {
    contractorName: 'Oct Cloud GmbH',
    country: 'Germany',
    contractNo: 'FCT-OCT-01',
    businessType: 'services',
    amount: 10_000_000,
    priceIncludesTax: true,
    vatApplicable: true,
    paymentDate: '2026-10-12',
    filingMode: 'monthly',
  }, 201);
  const decFct = await req('/finance/contractor-taxes', 'POST', {
    contractorName: 'Dec CDN Inc',
    country: 'USA',
    contractNo: 'FCT-DEC-01',
    businessType: 'services',
    amount: 4_000_000,
    priceIncludesTax: true,
    vatApplicable: true,
    paymentDate: '2026-12-04',
    filingMode: 'monthly',
  }, 201);

  const ntnnDec = await req('/tax-hub/htkk-export?form=01_NTNN&from=2026-12-01&to=2026-12-31', 'GET', undefined, 200);
  assert.match(ntnnDec, /<maTKhai>01_NTNN<\/maTKhai>/);
  assert.match(ntnnDec, /Dec CDN Inc/);
  assert.doesNotMatch(ntnnDec, /Oct Cloud GmbH/);
  assert.match(ntnnDec, new RegExp(`<TongThuePhaiNop>${decFct.record.totalTax}</TongThuePhaiNop>`));

  // Seed Oct and Dec payroll ('payroll' scope) + casual income ('finance_casual_income_payments') -> 05_KK_TNCN
  const ts = new Date().toISOString();
  const insertCollection = storage.prepare(
    'INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  );
  insertCollection.run(
    randomUUID(),
    'payroll',
    'pay-2026-10-e1',
    adminAuth.user.id,
    JSON.stringify({ key: 'pay-2026-10-e1', month: '2026-10', employeeCode: 'NV-OCT', name: 'Oct Staff', gross: 30_000_000, taxDeduction: 1_500_000, status: 'Đã chi trả', paymentDate: '2026-10-31' }),
    ts,
    ts,
  );
  insertCollection.run(
    randomUUID(),
    'payroll',
    'pay-2026-12-e2',
    adminAuth.user.id,
    JSON.stringify({ key: 'pay-2026-12-e2', month: '2026-11', employeeCode: 'NV-DEC', name: 'Dec Staff', gross: 26_000_000, exemptIncome: 1_000_000, taxDeduction: 750_000, status: 'Đã chi trả', paymentDate: '2026-12-03' }),
    ts,
    ts,
  );
  await req('/finance/casual-income', 'POST', {
    payeeName: 'CTV Tháng 10',
    description: 'Thiết kế tháng 10',
    contractType: 'none',
    residency: 'resident',
    amount: 5_000_000,
    paymentDate: '2026-10-18',
    commitment: false,
  }, 201);
  await req('/finance/casual-income', 'POST', {
    payeeName: 'CTV Tháng 12',
    description: 'Thiết kế tháng 12',
    contractType: 'none',
    residency: 'resident',
    amount: 3_000_000,
    paymentDate: '2026-12-03',
    requestedWithholding: true,
    commitment: false,
  }, 201);

  for (const [key, status, paymentDate] of [['unpaid', 'Chưa chi trả', '2026-12-10'], ['next-year', 'Đã chi trả', '2027-01-03']]) {
    insertCollection.run(randomUUID(), 'payroll', key, adminAuth.user.id,
      JSON.stringify({ key, status, paymentDate, month: '2026-12', employeeCode: key, gross: 90_000_000, taxDeduction: 5_000_000 }), ts, ts);
  }
  const annual = await req('/tax-hub/htkk-export?form=05_QTT_TNCN&period=2026', 'GET', undefined, 200);
  assert.match(annual, /<maNV>NV-DEC<\/maNV>/);
  assert.match(annual, /<tongTNCT>25000000<\/tongTNCT>/);
  assert.doesNotMatch(annual, /<maNV>(unpaid|next-year)<\/maNV>/);
  const tncnDec = await req('/tax-hub/htkk-export?form=05_KK_TNCN&from=2026-12-01&to=2026-12-31', 'GET', undefined, 200);
  assert.match(tncnDec, /<maTKhai>05_KK_TNCN<\/maTKhai>/);
  // Dec payroll (25M, 750k PIT) + Dec casual (3M, 300k PIT) = 28M taxable, 1,050,000 PIT (excludes Oct completely)
  assert.match(tncnDec, /<ct21_TongSoNguoiLaoDong>2<\/ct21_TongSoNguoiLaoDong>/);
  assert.match(tncnDec, /<ct26_TongThuNhapChiuThue>28000000<\/ct26_TongThuNhapChiuThue>/);
  assert.match(tncnDec, /<ct32_TongThueTNCNDaKhauTru>1050000<\/ct32_TongThueTNCNDaKhauTru>/);
});

// =========================================================================
// 4. Cross-provider SePay + Pay2S dedup & ambiguous bank match -> needs_manual_review
// =========================================================================
test('SePay + Pay2S cross-provider deduplication, ambiguous bank match needs_manual_review, and explicit match', async () => {
  const sepaySecret = 'reg_sepay_secret_2026';
  const pay2sSecret = 'reg_pay2s_secret_2026';
  await req('/integrations/sepay/config', 'PUT', { enabled: true, webhookSecret: sepaySecret, webhookAuthMode: 'hmac' });
  await req('/integrations/pay2s/config', 'PUT', { enabled: true, webhookSecret: pay2sSecret, webhookAuthMode: 'bearer' });

  const sendSePay = async (payload) => {
    const raw = JSON.stringify(payload);
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = `sha256=${createHmac('sha256', sepaySecret).update(`${ts}.${raw}`).digest('hex')}`;
    const res = await fetch(`${base}/integrations/sepay/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-SePay-Signature': sig, 'X-SePay-Timestamp': ts },
      body: raw,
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

  // A. Cross-provider deduplication: same bank transfer arrives from SePay then Pay2S
  const dedupEvent = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'DEDUP-EV-1',
    occurredAt: '2026-12-07T08:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    paymentCode: 'KMCNAPDEDUP1',
    grossAmount: 216_000,
  }, 201);

  const spDedup = await sendSePay({
    id: 770001,
    gateway: 'MBBank',
    transactionDate: '2026-12-07 08:01:00',
    accountNumber: '09992018',
    code: 'KMCNAPDEDUP1',
    content: 'MBVCB KMCNAPDEDUP1 nap vi',
    transferType: 'in',
    transferAmount: 216_000,
    referenceCode: 'FT261207770001',
  });
  assert.equal(spDedup.imported, 1);
  assert.equal(spDedup.matched, 1);

  const p2sDedup = await sendPay2S([{
    id: 'p2s-dup-770001',
    gateway: 'MBBank',
    transactionDate: '2026-12-07 08:01:00',
    transactionNumber: 'FT261207770001',
    accountNumber: '09992018',
    content: 'MBVCB KMCNAPDEDUP1 nap vi',
    transferType: 'IN',
    transferAmount: 216_000,
  }]);
  assert.equal(p2sDedup.imported, 0);
  assert.equal(p2sDedup.crossProviderDuplicates, 1);

  const bankList = await req('/tax-hub/bank-transactions?limit=200');
  const matchingTxs = bankList.data.filter((t) => t.referenceCode === 'FT261207770001');
  assert.equal(matchingTxs.length, 1, 'Cross-provider transfer must exist strictly once');
  assert.equal(matchingTxs[0].matchedEventId, dedupEvent.event.id);

  // B. Customer paymentCode takes priority over intermediary substring (TSR)
  const tsrSubEvent = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'CUST-TSR-SUB-1',
    occurredAt: '2026-12-07T09:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    paymentCode: 'KMCNAPTSR99',
    grossAmount: 324_000,
  }, 201);
  const spTsrCust = await sendSePay({
    id: 770002,
    gateway: 'MBBank',
    transactionDate: '2026-12-07 09:00:30',
    accountNumber: '09992018',
    content: 'CHUYEN KHOAN KMCNAPTSR99 TSR NAP VI',
    transferType: 'in',
    transferAmount: 324_000,
    referenceCode: 'FT261207770002',
  });
  assert.equal(spTsrCust.matched, 1);
  const afterTsrCust = (await req('/tax-hub/bank-transactions?limit=200')).data.find((t) => t.referenceCode === 'FT261207770002');
  assert.equal(afterTsrCust.reconcileStatus, 'matched');
  assert.equal(afterTsrCust.matchedEventId, tsrSubEvent.event.id);

  // C. Ambiguous loose match (same grossAmount + same date, no paymentCode/gatewayTxId) -> needs_manual_review
  const amb1 = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'AMB-EV-1',
    occurredAt: '2026-12-07T11:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 432_000,
  }, 201);
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'AMB-EV-2',
    occurredAt: '2026-12-07T11:05:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 432_000,
  }, 201);

  const ambWh = await sendSePay({
    id: 770003,
    gateway: 'MBBank',
    transactionDate: '2026-12-07 11:06:00',
    accountNumber: '09992018',
    content: 'KHACH CHUYEN TIEN DICH VU KHONG GHI MA',
    transferType: 'in',
    transferAmount: 432_000,
    referenceCode: 'FT261207770003',
  });
  assert.equal(ambWh.matched, 0);
  assert.equal(ambWh.manualReview, 1);

  const recon = await req('/tax-hub/reconciliation');
  assert.ok(recon.manualReviewCount >= 1);
  const ambBankTx = recon.manualReview.find((t) => t.referenceCode === 'FT261207770003');
  assert.ok(ambBankTx, 'Ambiguous bank tx must appear in manualReview');
  assert.equal(ambBankTx.reconcileStatus, 'needs_manual_review');

  // Explicit manual match resolves needs_manual_review cleanly
  const manualRes = await req(`/tax-hub/bank-transactions/${ambBankTx.id}/match`, 'POST', {
    action: 'match',
    eventId: amb1.event.id,
    note: 'Kế toán đối chiếu chứng từ',
  }, 200);
  assert.equal(manualRes.bankTx.reconcileStatus, 'matched');
  assert.equal(manualRes.bankTx.matchedEventId, amb1.event.id);
});

// =========================================================================
// 5. Closed-period protection on syncTaxHubToGeneralLedger + refund over-limit guard
// =========================================================================
test('syncTaxHubToGeneralLedger blocks posting into closed accounting periods and refunds reject over-refund', async () => {
  // Mark 2026-Q3 as closed in finance_general_ledger
  const ts = new Date().toISOString();
  storage.prepare(
    'INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(
    randomUUID(),
    'finance_general_ledger',
    'closing:2026-Q3:1',
    adminAuth.user.id,
    JSON.stringify({
      key: 'closing:2026-Q3:1',
      voucherCode: 'KC-2026Q3-1',
      entryDate: '2026-09-30',
      debitAccount: 'TK 5113',
      creditAccount: 'TK 911',
      amount: 100_000,
      status: 'Đã ghi sổ cái',
      sourceModule: 'general_ledger_close',
      sourceReference: 'period-close:2026-Q3',
    }),
    ts,
    ts,
  );

  const q3Event = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'wallet.topup',
    externalId: 'CLOSED-Q3-EV-1',
    occurredAt: '2026-08-15T10:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 108_000,
  }, 201);

  const drySync = await req('/tax-hub/ledger/sync', 'POST', {
    from: '2026-08-01',
    to: '2026-08-31',
    dryRun: true,
  }, 200);
  assert.ok(drySync.blockedClosedPeriods?.some((b) => b.period === '2026-Q3'));

  const blockedApply = await req('/tax-hub/ledger/sync', 'POST', {
    from: '2026-08-01',
    to: '2026-08-31',
    dryRun: false,
  }, 409);
  assert.equal(blockedApply.code, 'CLOSED_ACCOUNTING_PERIOD');

  const glRow = storage.prepare(
    "SELECT id FROM collection_records WHERE scope = 'finance_general_ledger' AND record_key = ?"
  ).get(`taxhub:event:${q3Event.event.id}`);
  assert.equal(glRow, undefined, 'No GL entry may be inserted into a closed period');

  // Refund linked to originalEventId: partial ok, cumulative over-refund rejected 422
  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'refund',
    businessNature: 'refund',
    externalId: 'REFUND-PARTIAL-1',
    originalEventId: q3Event.event.id,
    occurredAt: '2026-12-08T10:00:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 54_000,
  }, 201);

  await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'refund',
    businessNature: 'refund',
    externalId: 'REFUND-EXCESS-2',
    originalEventId: q3Event.event.id,
    occurredAt: '2026-12-08T10:05:00+07:00',
    serviceCode: 'WALLET_TOPUP',
    paymentChannel: 'sepay',
    grossAmount: 60_000,
  }, 422);
});

// =========================================================================
// 6. CRM multi-role legal entity + taxCode duplicate guard (never by name)
// =========================================================================
test('CRM multi-role supports single legal entity across roles and blocks cross-role taxCode duplicates without name collision', async () => {
  const created = (await req('/crm/contacts', 'POST', {
    name: 'Công ty Đa Vai Trò',
    type: 'customer',
    roles: ['customer', 'supplier'],
    taxCode: '0100109106',
    email: 'multirole@example.test',
  }, 201)).contact;
  assert.equal(created.id, created.key);
  assert.deepEqual(created.roles, ['customer', 'supplier']);

  const asCustomers = (await req('/crm/contacts?type=customer')).data;
  const asSuppliers = (await req('/crm/contacts?type=supplier')).data;
  assert.ok(asCustomers.some((c) => c.id === created.id));
  assert.ok(asSuppliers.some((c) => c.id === created.id));

  const dupCheck = await req('/crm/contacts/check-duplicate?taxCode=0100109106');
  assert.equal(dupCheck.duplicate, true);
  assert.ok(dupCheck.matches.some((m) => m.id === created.id && m.matchedBy === 'taxCode'));

  // Cross-role duplicate with same taxCode must be blocked with 409 CRM_CONTACT_DUPLICATE
  const dupCreate = await req('/crm/contacts', 'POST', {
    name: 'Tên Hoàn Toàn Khác',
    type: 'partner',
    taxCode: '0100109106',
  }, 409);
  assert.equal(dupCreate.code, 'CRM_CONTACT_DUPLICATE');
  assert.equal(dupCreate.duplicateContact?.id, created.id);

  // Same display name with NO duplicate taxCode/citizenId MUST be allowed (never merge/block by name)
  const sameName1 = (await req('/crm/contacts', 'POST', {
    name: 'Công ty Trùng Tên Hợp Pháp',
    type: 'customer',
  }, 201)).contact;
  const sameName2 = (await req('/crm/contacts', 'POST', {
    name: 'Công ty Trùng Tên Hợp Pháp',
    type: 'customer',
  }, 201)).contact;
  assert.notEqual(sameName1.id, sameName2.id);
});

// =========================================================================
// 7. RBAC & IDOR security regressions (regular USER vs admin/ledger/einvoice/peers)
// =========================================================================
test('RBAC and IDOR protections block regular users from admin/ledger/einvoice APIs and peer sensitive records', async () => {
  const pw = 'User-Sec-26!Strong';
  const userA = (await req('/users', 'POST', {
    email: 'reg-user-a@example.test',
    name: 'Nguyễn Văn Trùng Tên',
    password: pw,
    employeeCode: 'REG-A',
    role: 'USER',
  }, 201)).user;
  const userB = (await req('/users', 'POST', {
    email: 'reg-user-b@example.test',
    name: 'Trần Thị Khác',
    password: pw,
    employeeCode: 'REG-B',
    role: 'USER',
  }, 201)).user;
  const userSameName = (await req('/users', 'POST', {
    email: 'reg-user-samename@example.test',
    name: 'Nguyễn Văn Trùng Tên',
    password: pw,
    employeeCode: 'REG-SAME',
    role: 'USER',
  }, 201)).user;

  const authA = await login('reg-user-a@example.test', pw);
  const authB = await login('reg-user-b@example.test', pw);
  const authSame = await login('reg-user-samename@example.test', pw);

  // 7a. Unauthenticated /ekyc/lan-info blocked 401
  await req('/ekyc/lan-info', 'GET', undefined, 401, {});

  // 7b. Regular USER blocked 403 on GL entries/close, dashboard stats, tax payment request, Tax Hub admin/ledger/einvoice APIs, sensitive scopes
  const forbiddenCalls = [
    ['POST', '/finance/general-ledger/entries', { voucherCode: 'GL-HACK', entryDate: '2026-12-08', description: 'x', debitAccount: 'TK 1111', creditAccount: 'TK 5113', amount: 1000 }],
    ['POST', '/finance/general-ledger/close', { period: '2026-Q4' }],
    ['GET', '/dashboard/stats', undefined],
    ['POST', '/finance/payments', { beneficiary: 'Tax', bankAccountInfo: 'KBNN', category: 'Thuế', amount: 1000, paymentMethod: 'Chuyển khoản', debitAccount: '33311', sourceModule: 'finance_tax', sourceReference: 'tax-1' }],
    ['GET', '/collections/finance_tax_supplier_reviews', undefined],
    ['POST', '/collections/employee_payslips', { record: { key: 'forged-slip', employeeCode: 'REG-B', net: 999999999 } }],
    ['PUT', '/collections/employee_payslips', { records: [] }],
    ['GET', '/tax-hub/policy', undefined],
    ['POST', '/tax-hub/ledger/sync', { dryRun: true }],
    ['GET', '/tax-hub/htkk-export?form=01_GTGT&from=2026-12-01&to=2026-12-31', undefined],
    ['GET', '/tax-hub/invoices', undefined],
    ['GET', '/tax-hub/bank-transactions', undefined],
    ['POST', '/tax-hub/apps', { appCode: 'evil', name: 'Evil', scopes: ['tax:read'] }],
  ];
  for (const [method, route, payload] of forbiddenCalls) {
    await req(route, method, payload, 403, authB.headers);
  }

  // 7c. Regular USER cannot self-approve employee_bank_accounts
  const bankSub = await req('/collections/employee_bank_accounts', 'POST', {
    record: {
      bankName: 'Vietcombank',
      accountNumber: '012345678901',
      accountHolder: 'Trần Thị Khác',
      status: 'Đã duyệt',
      approvedBy: 'Self Admin',
      approvedAt: '2026-12-08',
    },
  }, 201, authB.headers);
  assert.equal(bankSub.record.status, 'Chờ duyệt');
  assert.equal(bankSub.record.approvedBy, undefined);

  // 7d. Cross-employee profile IDOR blocked 403
  await req(`/employees/${encodeURIComponent(userA.id)}`, 'GET', undefined, 403, authB.headers);
  await req(`/employees/${encodeURIComponent(userA.id)}`, 'PATCH', { phone: '0999888777' }, 403, authB.headers);

  // 7e. Cross-user PATCH /notifications/:id/read IDOR blocked 404
  const notifId = randomUUID();
  const ts = new Date().toISOString();
  storage.prepare(
    'INSERT INTO notifications (id, user_id, title, message, type, is_read, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)'
  ).run(notifId, userA.id, 'Lương bí mật', 'Chi tiết thưởng bí mật của userA', 'info', ts);
  await req(`/notifications/${encodeURIComponent(notifId)}/read`, 'PATCH', {}, 404, authB.headers);

  // 7f. Same-name contract IDOR blocked (userSameName shares exact name with userA) + signed contract immutability
  const contractRes = await req('/contracts', 'POST', {
    code: 'HD-IDOR-001',
    name: 'Hợp đồng lao động bí mật',
    contractCategory: 'labor',
    partyBType: 'employee',
    employeeId: userA.id,
    employeeCode: 'REG-A',
    employeeName: userA.name,
    partyBName: userA.name,
    department: 'Kỹ thuật',
    position: 'Kỹ sư',
    type: 'Có thời hạn 1 năm',
    startDate: '2026-01-01',
    endDate: '2026-12-31',
    salary: 35_000_000,
    status: 'Chờ ký',
  }, 201);
  const contractId = contractRes.contract.id;
  assert.equal(contractRes.contract.employeeId, userA.id);

  // userSameName must NOT see userA's contract in list, GET by id, or sign it
  const sameNameList = await req('/contracts', 'GET', undefined, 200, authSame.headers);
  assert.equal((sameNameList.data || []).some((c) => c.id === contractId), false);
  await req(`/contracts/${encodeURIComponent(contractId)}`, 'GET', undefined, 403, authSame.headers);
  await req(`/contracts/${encodeURIComponent(contractId)}/sign`, 'POST', { signerSide: 'employee', signMethod: 'digital' }, 403, authSame.headers);

  // userA CAN read and sign their own contract, and single-party sign does NOT prematurely mark 'Còn hiệu lực'
  const ownContract = await req(`/contracts/${encodeURIComponent(contractId)}`, 'GET', undefined, 200, authA.headers);
  assert.equal(ownContract.contract.id, contractId);
  const signedA = await req(`/contracts/${encodeURIComponent(contractId)}/sign`, 'POST', { signerSide: 'employee', signMethod: 'digital' }, 200, authA.headers);
  assert.equal(signedA.contract.employeeSignStatus, 'Đã ký');
  assert.notEqual(signedA.contract.status, 'Còn hiệu lực');

  // Signed contract rejects mutating core party/salary/term fields with 409
  await req(`/contracts/${encodeURIComponent(contractId)}`, 'PUT', {
    salary: 99_000_000,
    employeeName: 'Tên bị sửa sau khi ký',
  }, 409);

  // 7g. Self-password change requires currentPassword and rejects weak 6-char password
  await req(`/employees/${encodeURIComponent(userA.id)}/password`, 'POST', {
    password: 'New-Strong-26!Password',
  }, 422, authA.headers);
  await req(`/employees/${encodeURIComponent(userA.id)}/password`, 'POST', {
    currentPassword: pw,
    password: 'short1',
  }, 422, authA.headers);
});

test('Stage 1A fail-closed secret decryption, user deletion protection, and cash SoD', async () => {
  const secretEnc = encryptField('sepay-live-token-xyz', 'finance');
  assert.equal(decryptSecretStrict(secretEnc, 'finance'), 'sepay-live-token-xyz');
  assert.throws(() => decryptSecretStrict(`${secretEnc.slice(0, -6)}AAAAAA`, 'finance'));
  assert.throws(() => decryptSecretStrict('ENC:{corrupt}', 'finance'));
  assert.deepEqual(tryDecryptSecret('ENC:{corrupt}', 'finance'), { value: '', error: true });

  // User owning business/accounting record cannot be deleted via API (409)
  const ownerRes = await req('/users', 'POST', {
    email: 'acct-owner-lock@example.test',
    name: 'Kế toán khóa xóa',
    password: 'Acct-Owner-26!Secure',
    employeeCode: 'ACCT-LOCK-1',
    role: 'ADMIN',
  }, 201);
  const ownerAuth = await login('acct-owner-lock@example.test', 'Acct-Owner-26!Secure');
  await req('/collections/hr_training_courses', 'POST', {
    record: { key: 'owned-course-1', courseCode: 'KC-1', courseName: 'Khóa giữ lịch sử' },
  }, 201, ownerAuth.headers);
  await req(`/users/${encodeURIComponent(ownerRes.user.id)}`, 'DELETE', undefined, 409);

  // Delegated accountant role cannot self-approve their own pending cash voucher (409 SoD)
  await req('/collections/admin_roles', 'POST', {
    record: {
      roleCode: 'KT_THANH_TOAN',
      name: 'Kế toán thanh toán test SoD',
      permissions: { finance: { read: true, create: true, edit: true, approve: true, pay: true } },
    },
  }, 201);
  const sodUser = await req('/users', 'POST', {
    email: 'kt-sod-test@example.test',
    name: 'Kế toán SoD',
    password: 'Kt-Sod-Test-26!Secure',
    employeeCode: 'KT-SOD-1',
    role: 'USER',
    roleCode: 'KT_THANH_TOAN',
  }, 201);
  const sodAuth = await login('kt-sod-test@example.test', 'Kt-Sod-Test-26!Secure');
  await req('/auth/security-pin', 'POST', { pin: '246810', confirmPin: '246810', currentPassword: 'Kt-Sod-Test-26!Secure' }, 200, sodAuth.headers);
  const existingProfile = (await req('/system/company-profile')).profile;
  await req('/system/company-profile', 'PUT', {
    ...existingProfile,
    companyName: 'Doanh nghiệp kiểm thử Stage 1A',
    taxCode: '0012345672',
    legalForm: 'llc_single',
    companySize: 'small',
    industry: 'Kiểm thử',
    accountingRegime: 'TT133',
    accountingEffectiveDate: '2026-01-01',
    fiscalYearStartMonth: 1,
    fiscalYearStartDay: 1,
    vatMethod: 'deduction',
  });
  const bankAcc = (await req('/finance/bank-accounts', 'POST', {
    bankName: 'Techcombank SoD',
    accountNumber: '190088776655',
    accountHolder: 'KIYOVN',
    branch: 'HN',
    legalEntity: 'KIYOVN',
    currency: 'VND',
    balance: 1_000_000,
    status: 'Đang hoạt động',
  }, 201)).account;
  const pendingCash = (await req('/finance/cash-transactions', 'POST', {
    type: 'Thu',
    source: 'bank',
    sourceAccountId: bankAcc.key,
    account: bankAcc.accountNumber,
    category: 'Thu thử SoD',
    amount: 50_000,
    date: '2026-12-08',
    recipientOrPayer: 'Khách thử',
    status: 'Chờ duyệt',
  }, 201, sodAuth.headers)).transaction;
  assert.ok(sodUser.user.id);
  await req(`/finance/cash-transactions/${encodeURIComponent(pendingCash.key)}/approve`, 'POST', {}, 409, {
    ...sodAuth.headers,
    'X-Security-Pin': '246810',
  });
});

test('Stage 1B GL entry reversal, controlled period reopen, internal transfer GL posting, and TT132 close/payroll', async () => {
  await req('/auth/security-pin', 'POST', { pin: '246810', confirmPin: '246810', currentPassword: env.SEED_ADMIN_PASSWORD });
  const pinHeaders = { ...adminAuth.headers, 'X-Security-Pin': '246810' };

  await req('/finance/chart-of-accounts/templates/import', 'POST', {}, 201);
  // Post manual journal entry in Q1 2026
  const entry = (await req('/finance/general-ledger/entries', 'POST', {
    voucherCode: 'REV-TEST-01',
    entryDate: '2026-02-15',
    description: 'Doanh thu thử nghiệm Q1',
    debitAccount: '131',
    creditAccount: '5113',
    amount: 2_000_000,
  }, 201)).record;

  // Close 2026-Q1
  const closed = await req('/finance/general-ledger/close', 'POST', { period: '2026-Q1' }, 201);
  assert.ok(closed.entries >= 2);

  // Closed period blocks internal transfers dated inside closed quarter 2026-Q1
  const srcBank = (await req('/finance/bank-accounts', 'POST', {
    bankName: 'BIDV Stage1B',
    accountNumber: '215000112233',
    accountHolder: 'KIYOVN',
    branch: 'HN',
    legalEntity: 'KIYOVN',
    currency: 'VND',
    balance: 5_000_000,
    status: 'Đang hoạt động',
  }, 201)).account;
  await req('/finance/internal-transfers', 'POST', {
    requestId: randomUUID(),
    sourceAccountId: srcBank.key,
    destinationAccountId: 'petty:Quỹ tiền mặt',
    amount: 500_000,
    fee: 0,
    purpose: 'Thử khóa kỳ chuyển tiền nội bộ',
    transferDate: '2026-03-10',
  }, 409, pinHeaders);

  // Must reopen later closed quarters (2026-Q3) before reopening 2026-Q1
  await req('/finance/general-ledger/reopen', 'POST', {
    period: '2026-Q1',
    reason: 'Thử mở khóa trái thứ tự kỳ sau chưa mở',
  }, 409, pinHeaders);
  await req('/finance/general-ledger/reopen', 'POST', {
    period: '2026-Q3',
    reason: 'Mở khóa kỳ quý 3 để kiểm tra mở lại theo thứ tự ngược',
  }, 200, pinHeaders);

  // Reopen 2026-Q1 with PIN + reason
  await req('/finance/general-ledger/reopen', 'POST', {
    period: '2026-Q1',
    reason: 'Điều chỉnh bổ sung chứng từ doanh thu quý 1/2026',
  }, 200, pinHeaders);

  // Reverse the manual journal entry in reopened Q1
  const reversal = (await req(`/finance/general-ledger/entries/${encodeURIComponent(entry.key)}/reverse`, 'POST', {
    reason: 'Hạch toán nhầm khách hàng',
    reversalDate: '2026-02-20',
  }, 201, pinHeaders)).record;
  assert.equal(reversal.debitAccount, '5113');
  assert.equal(reversal.creditAccount, '131');
  assert.equal(reversal.amount, 2_000_000);
  // Cannot double-reverse
  await req(`/finance/general-ledger/entries/${encodeURIComponent(entry.key)}/reverse`, 'POST', {
    reason: 'Lần 2',
    reversalDate: '2026-02-20',
  }, 409, pinHeaders);

  // Internal transfer posts real GL entries and cancel posts contra GL reversal
  const trfRes = (await req('/finance/internal-transfers', 'POST', {
    requestId: randomUUID(),
    sourceAccountId: srcBank.key,
    destinationAccountId: 'petty:Quỹ tiền mặt',
    amount: 300_000,
    fee: 5_000,
    purpose: 'Rút tiền gửi nhập quỹ tiền mặt',
    transferDate: '2026-03-15',
  }, 201, pinHeaders)).transfer;
  assert.equal(trfRes.ledgerRecorded, true);
  assert.equal(trfRes.ledgerEntryKeys.length, 2);
  await req(`/finance/internal-transfers/${encodeURIComponent(trfRes.key)}/cancel`, 'POST', { reason: 'Hủy để kiểm tra đảo bút toán Sổ Cái' }, 200, pinHeaders);
  const glAll = (await req('/collections/finance_general_ledger?limit=200')).data;
  const trfGl = glAll.find((g) => g.key === trfRes.ledgerEntryKeys[0]);
  assert.equal(trfGl.reversed, true);
  assert.ok(glAll.some((g) => g.reversesEntryKey === trfRes.ledgerEntryKeys[0]));

  // Re-close 2026-Q1 cleanly after reopen & reversal
  await req('/finance/general-ledger/entries', 'POST', {
    voucherCode: 'REV-TEST-02',
    entryDate: '2026-03-20',
    description: 'Doanh thu đúng Q1',
    debitAccount: '131',
    creditAccount: '5113',
    amount: 1_500_000,
  }, 201);
  const reclosed = await req('/finance/general-ledger/close', 'POST', { period: '2026-Q1' }, 201);
  assert.ok(reclosed.entries >= 2);
});

test('Stage 2: Tax policy engine (same-day 5M VAT rule, bankProofVerified, HTKK 01_GTGT/05_KK_TNCN) & Bank/Document CRUD lifecycle', async () => {
  const policy = defaultTaxPolicy();

  // 1. bankProofVerified alone satisfies non-cash proof even when paidAmount is 0;
  //    AND same-supplier same-day cash invoices summing >= 5M are disallowed under ND 181/2025 Art. 26
  const batch = evaluateInputVatBatch([
    {
      id: 'pv-1',
      code: 'HD-BANK-VERIFIED',
      partnerName: 'NCC Verified',
      taxCode: '0101234567',
      documentDate: '2026-12-08',
      amount: 6_600_000,
      vatAmount: 600_000,
      paidAmount: 0,
      paymentMethod: 'bank_transfer',
      bankProofVerified: true,
      status: 'Chờ thanh toán',
    },
    {
      id: 'sd-1',
      code: 'HD-SD-1',
      partnerName: 'NCC Cùng Ngày',
      taxCode: '0309876543',
      documentDate: '2026-12-08',
      amount: 3_300_000,
      vatAmount: 300_000,
      paidAmount: 3_300_000,
      paymentMethod: 'cash',
      status: 'Đã thanh toán',
    },
    {
      id: 'sd-2',
      code: 'HD-SD-2',
      partnerName: 'NCC Cùng Ngày',
      taxCode: '0309876543',
      documentDate: '2026-12-08',
      amount: 2_200_000,
      vatAmount: 200_000,
      paidAmount: 2_200_000,
      paymentMethod: 'cash',
      status: 'Đã thanh toán',
    },
  ], { referenceDate: '2026-12-10' }, policy);

  assert.equal(batch.eligibleDocumentCount, 1);
  assert.equal(batch.eligibleDeductibleInputVat, 600_000);
  assert.equal(batch.ineligibleDocumentCount, 2);
  assert.equal(batch.ineligibleInputVat, 500_000);
  assert.deepEqual(batch.ineligibleItems.map((i) => i.id).sort(), ['sd-1', 'sd-2']);
  assert.ok(batch.reasonSummary.some((r) => r.code === 'SAME_DAY_AGGREGATE_OVER_THRESHOLD' && r.count === 2));

  const blankProfile = buildHtkkXml('01_GTGT', { period: '12/2026' }, policy);
  assert.equal(validateHtkkXml('01_GTGT', blankProfile).valid, false);
  policy.companyTaxProfile.companyName = 'Đơn vị kiểm thử';

  // 2. HTKK XML 01_GTGT spelling & 05_KK_TNCN resident/non-resident formula check
  const gtgtXml = buildHtkkXml('01_GTGT', {
    period: '12/2026',
    from: '2026-12-01',
    to: '2026-12-31',
    outputByRate: [{ rate: 8, base: 10_000_000, vat: 800_000 }],
    totalSalesBase: 10_000_000,
    totalOutputVat: 800_000,
  }, policy);
  assert.match(gtgtXml, /<soThueGTGTDuocGiam2PhanTram>200000<\/soThueGTGTDuocGiam2PhanTram>/);
  assert.equal(validateHtkkXml('01_GTGT', gtgtXml).valid, true);

  const tncnXml = buildHtkkXml('05_KK_TNCN', {
    period: '12/2026',
    from: '2026-12-01',
    to: '2026-12-31',
    employeeCount: 3,
    residentContractCount: 2,
    residentWithheldCount: 1,
    nonResidentWithheldCount: 1,
    residentTaxableIncome: 50_000_000,
    nonResidentTaxableIncome: 10_000_000,
    withheldIncomeResident: 30_000_000,
    withheldIncomeNonResident: 10_000_000,
    residentPitWithheld: 1_500_000,
    nonResidentPitWithheld: 2_000_000,
    totalTaxableIncome: 60_000_000,
    totalPitWithheld: 3_500_000,
  }, policy);
  assert.match(tncnXml, /<ct23>2<\/ct23>/);
  assert.match(tncnXml, /<ct29>40000000<\/ct29>/);
  assert.equal(validateHtkkXml('05_KK_TNCN', tncnXml).valid, true);

  // 3. Unmatched SePay Tax Hub event does NOT masquerade as 'paid' in unified einvoices
  const sepayEv = await req('/tax-hub/events', 'POST', {
    sourceApp: 'kiyomc',
    eventType: 'service.sale',
    businessNature: 'service_sale',
    externalId: 'UNPAID-SEPAY-STAGE2',
    occurredAt: '2026-12-08T10:00:00+07:00',
    serviceCode: 'HOSTING_SERVER',
    paymentChannel: 'sepay',
    paymentCode: 'KMCUNPAIDSTAGE2',
    grossAmount: 216_000,
  }, 201);
  assert.ok(sepayEv.event?.einvoiceId);
  const allUnified = await req('/tax-hub/einvoices/unified?pageSize=100');
  const matchedInv = (allUnified.data || []).find((row) => row.id === sepayEv.event.einvoiceId);
  assert.ok(matchedInv);
  assert.equal(matchedInv.paymentStatus, 'unpaid');

  // 4. Bank account PATCH & DELETE CRUD lifecycle
  const createdBank = (await req('/finance/bank-accounts', 'POST', {
    bankName: 'ACB Stage 2',
    accountNumber: '888999000111',
    accountHolder: 'KIYOVN',
    branch: 'HN',
    legalEntity: 'KIYOVN',
    currency: 'VND',
    balance: 1_000_000,
    status: 'Đang hoạt động',
  }, 201)).account;
  const updatedBank = (await req(`/finance/bank-accounts/${encodeURIComponent(createdBank.key)}`, 'PATCH', {
    branch: 'HCM',
    status: 'Ngừng giao dịch',
  }, 200)).account;
  assert.equal(updatedBank.branch, 'HCM');
  assert.equal(updatedBank.status, 'Ngừng giao dịch');
  // Non-zero balance account cannot be hard-deleted
  await req(`/finance/bank-accounts/${encodeURIComponent(createdBank.key)}`, 'DELETE', undefined, 409);
  // Zero-balance unreferenced account can be deleted
  const zeroBank = (await req('/finance/bank-accounts', 'POST', {
    bankName: 'VPBank Stage 2 Clean',
    accountNumber: '111222333444',
    accountHolder: 'KIYOVN',
    branch: 'HN',
    legalEntity: 'KIYOVN',
    currency: 'VND',
    balance: 0,
    status: 'Đang hoạt động',
  }, 201)).account;
  await req(`/finance/bank-accounts/${encodeURIComponent(zeroBank.key)}`, 'DELETE', undefined, 200);

  // 5. Finance document PATCH & Cancel + GL reversal guard
  const docCreated = (await req('/finance/documents', 'POST', {
    documentType: 'sale',
    subtype: 'Đơn bán hàng',
    partnerName: 'Khách hàng Stage 2',
    description: 'Dịch vụ Stage 2',
    amount: 1_100_000,
    paidAmount: 0,
    documentDate: '2026-12-08',
    status: 'Đã bàn giao',
    vatRate: 10,
    vatAmount: 100_000,
  }, 201)).document;
  const docPatched = (await req(`/finance/documents/${encodeURIComponent(docCreated.key)}`, 'PATCH', {
    description: 'Dịch vụ Stage 2 (đã chỉnh)',
    amount: 2_200_000,
    vatAmount: 200_000,
  }, 200)).document;
  assert.equal(docPatched.amount, 2_200_000);

  // Post document to GL (uses sourceReference = 'document:<key>') -> PATCH and cancel must return 409 until reversed
  await req(`/finance/documents/${encodeURIComponent(docCreated.key)}/ledger-entry`, 'POST', {}, 201);
  await req(`/finance/documents/${encodeURIComponent(docCreated.key)}`, 'PATCH', { description: 'Sửa sau ghi sổ' }, 409);
  await req(`/finance/documents/${encodeURIComponent(docCreated.key)}/cancel`, 'POST', { reason: 'Hủy sau ghi sổ' }, 409);

  // Create a clean unposted document -> cancel succeeds
  const docCancelable = (await req('/finance/documents', 'POST', {
    documentType: 'purchase',
    subtype: 'Đơn mua hàng',
    partnerName: 'NCC Stage 2',
    description: 'Hóa đơn hủy được',
    amount: 550_000,
    paidAmount: 0,
    documentDate: '2026-12-08',
    status: 'Chưa thanh toán',
    vatRate: 10,
    vatAmount: 50_000,
  }, 201)).document;
  const docCanceled = (await req(`/finance/documents/${encodeURIComponent(docCancelable.key)}/cancel`, 'POST', { reason: 'Nhập sai đối tác' }, 200)).document;
  assert.equal(docCanceled.status, 'Đã hủy');
});

test('Stage 4: Prepaid TK 242 amortization -> GL, Equity TK 411 -> GL, and Costing GL summary & post', async () => {
  // 1. Prepaid TK 242 monthly amortization -> GL entry & idempotent period guard
  const prepaidCreated = (await req('/collections/finance_prepaid', 'POST', {
    record: {
      code: 'CPTT-STAGE4',
      name: 'Bản quyền máy chủ 12 tháng',
      category: 'Bản quyền phần mềm',
      department: 'IT',
      totalAmount: 12_000_000,
      allocationMonths: 12,
      allocatedAmount: 0,
      startDate: '2026-12-01',
    },
  }, 201)).record;
  const amortized = await req(`/finance/prepaid-expenses/${encodeURIComponent(prepaidCreated.key)}/amortize`, 'POST', {
    period: '2026-12',
    entryDate: '2026-12-28',
  }, 201);
  assert.equal(amortized.record.sourceModule, 'prepaid_expense');
  assert.equal(amortized.record.amount, 1_000_000);
  assert.equal(amortized.item.remainingAmount, 11_000_000);
  // Duplicate amortization for the same period must be blocked (409)
  await req(`/finance/prepaid-expenses/${encodeURIComponent(prepaidCreated.key)}/amortize`, 'POST', {
    period: '2026-12',
    entryDate: '2026-12-28',
  }, 409);

  // 2. Equity TK 4111 capital contribution -> GL + Dividend declare & pay -> GL
  const eq = (await req('/collections/finance_equity', 'POST', {
    record: {
      shareholderCode: 'CD-STG4',
      type: 'Cổ đông sáng lập',
      shareClass: 'ordinary',
      holderKind: 'individual',
      nationality: 'Việt Nam',
      fullName: 'Nguyễn Văn Vốn',
      idNumber: '079090001234',
      address: 'TP.HCM',
      sharesCount: 1000,
      parValue: 10_000,
      joinDate: '2026-12-05',
      certificateNumber: 'GCN-STG4',
    },
  }, 201)).record;
  const contrib = await req(`/finance/equity/${encodeURIComponent(eq.key)}/ledger-entry`, 'POST', {
    eventType: 'contribution',
    cashAccount: '1121',
    amount: 10_000_000,
    entryDate: '2026-12-05',
  }, 201);
  assert.equal(contrib.record.sourceModule, 'equity');
  assert.equal(contrib.record.amount, 10_000_000);
  assert.equal(contrib.shareholder.ledgerPosted, true);

  const divDecl = await req(`/finance/equity/${encodeURIComponent(eq.key)}/ledger-entry`, 'POST', {
    eventType: 'dividend_declare',
    amount: 500_000,
    entryDate: '2026-12-20',
  }, 201);
  assert.equal(divDecl.record.lines.some((l) => l.credit === 500_000 && l.account.startsWith('3388')), true);

  // 3. Costing GL summary pull (154 under TT133) & GL posting (Nợ 155 / Có 154)
  await req('/finance/general-ledger/entries', 'POST', {
    voucherCode: 'NVL-STG4',
    entryDate: '2026-12-10',
    description: 'Tập hợp chi phí SXKD dở dang Stage 4',
    debitAccount: '154',
    creditAccount: '152',
    amount: 3_000_000,
  }, 201);
  const glSum = await req('/finance/costing/gl-summary?from=2026-12-01&to=2026-12-31');
  assert.ok(glSum.wipMovement >= 3_000_000);

  const runCreated = (await req('/finance/costing/runs', 'POST', {
    method: 'simple',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    productName: 'Sản phẩm Stage 4',
    unit: 'Cái',
    openingWipMaterial: 0,
    openingWipConversion: 0,
    materialCost: 3_000_000,
    laborCost: 1_000_000,
    variableOverhead: 500_000,
    fixedOverhead: 500_000,
    abnormalMaterialLoss: 0,
    normalCapacity: 100,
    wipQuantity: 0,
    wipCompletionRate: 0,
    completedQuantity: 100,
  }, 201)).record;
  const runGl = await req(`/finance/costing/${encodeURIComponent(runCreated.key)}/ledger-entry`, 'POST', {
    entryDate: '2026-12-31',
  }, 201);
  assert.equal(runGl.record.sourceModule, 'costing');
  assert.equal(runGl.run.ledgerPosted, true);
});
