import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { startServer } from './helpers/server.mjs';

const server = await startServer('taxestimate');
after(server.stop);
const { admin, call } = server;
const dbPath = path.join(server.directory, 'test.sqlite');

test('ước tính thuế GTGT và TNDN theo kỳ từ chứng từ và sổ cái, chỉ quản trị viên', async () => {
  const vatUrl = '/finance/tax/estimate?taxType=' + encodeURIComponent('Thuế GTGT') + '&filingMethod=' + encodeURIComponent('Tháng') + '&periodStart=2026-10-01&periodEnd=2026-10-31';
  assert.equal((await call(admin, vatUrl)).status, 409);
  const initial = (await call(admin, '/system/company-profile')).body.profile;
  const saved = await call(admin, '/system/company-profile', 'PUT', {
    ...initial, companyName: 'Công ty kiểm thử', taxCode: '0100109106', address: 'Hà Nội',
    legalForm: 'llc_single', companySize: 'small', industry: 'Công nghệ', accountingRegime: 'TT133',
    accountingEffectiveDate: '2026-01-01', fiscalYearStartMonth: 1, fiscalYearStartDay: 1, vatMethod: 'deduction',
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const db = new DatabaseSync(dbPath);
  const creator = db.prepare('SELECT id FROM users LIMIT 1').get().id;
  const stamp = new Date().toISOString();
  const insert = db.prepare("INSERT INTO finance_documents (id, document_type, code, subtype, partner_name, amount, document_date, status, vat_rate, vat_amount, created_by, created_at, updated_at) VALUES (?, 'invoice', ?, ?, ?, ?, ?, 'Đã phát hành', ?, ?, ?, ?, ?)");
  insert.run('d1', 'HD-OUT-1', 'Đầu ra', 'Khách A', 22_000_000, '2026-10-05', 10, 2_000_000, creator, stamp, stamp);
  insert.run('d2', 'HD-IN-1', 'Đầu vào', 'NCC 1', 1_100_000, '2026-10-06', 10, 100_000, creator, stamp, stamp);
  insert.run('d3', 'HD-IN-2', 'Đầu vào', 'NCC 2', 5_500_000, '2026-10-07', 10, 500_000, creator, stamp, stamp);
  db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES ('terms-d3', 'finance_document_terms', 'd3', ?, ?, ?, ?)`)
    .run(creator, JSON.stringify({ key: 'd3', terms: { paymentMethod: 'Chuyển khoản' } }), stamp, stamp);
  const ledger = db.prepare("INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at) VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)");
  const entry = (key, extra) => ledger.run(`l-${key}`, key, creator, JSON.stringify({ key, status: 'Đã ghi sổ cái', entryDate: '2026-05-10', ...extra }), stamp, stamp);
  entry('rev', { debitAccount: 'TK 112', creditAccount: 'TK 511', amount: 2_000_000_000 });
  entry('exp', { debitAccount: 'TK 642', creditAccount: 'TK 112', amount: 500_000_000 });
  db.close();

  const vat = await call(admin, vatUrl);
  assert.equal(vat.status, 200, JSON.stringify(vat.body));
  assert.equal(vat.body.data.deadline, '2026-11-20');
  assert.equal(vat.body.data.amountPayable, 1_900_000);
  assert.equal(vat.body.data.vat.deductibleInputVat, 100_000);
  assert.equal(vat.body.data.vat.inputVatNeedingProof, 500_000, 'Chọn chuyển khoản không đủ để xác nhận chứng từ thanh toán');

  const cit = await call(admin, '/finance/tax/estimate?taxType=' + encodeURIComponent('Thuế TNDN tạm tính') + '&periodStart=2026-04-01&periodEnd=2026-06-30');
  assert.equal(cit.status, 200, JSON.stringify(cit.body));
  assert.equal(cit.body.data.deadline, '2026-07-31');
  assert.equal(cit.body.data.cit.profit, 1_500_000_000);
  assert.equal(cit.body.data.cit.rate, 0.20);
  assert.equal(cit.body.data.cit.previousYearRevenue, null);
  assert.ok(cit.body.data.reviewItems.some(item => item.code === 'MISSING_PREV_REVENUE'));
  assert.equal(cit.body.data.amountPayable, 300_000_000);
  const query = '/finance/tax/estimate?taxType=' + encodeURIComponent('Thuế TNDN tạm tính') + '&periodStart=2026-04-01&periodEnd=2026-06-30';
  const zero = await call(admin, query + '&previousYearRevenue=0');
  assert.equal(zero.body.data.cit.rate, 0.15);
  assert.equal(zero.body.data.cit.previousRevenueSource, 'user_input');
  assert.equal(zero.body.data.amountPayable, 225_000_000);
  assert.equal((await call(admin, query + '&previousYearActiveMonths=13')).status, 422);
  assert.equal((await call(admin, query + '&previousYearRevenue=1.5')).status, 422);
  const explicit = await call(admin, '/finance/tax/estimate?taxType=' + encodeURIComponent('Thuế TNDN tạm tính') + '&periodStart=2026-04-01&periodEnd=2026-06-30&previousYearRevenue=60000000000');
  assert.equal(explicit.body.data.cit.rate, 0.20);
  assert.equal(explicit.body.data.amountPayable, 300_000_000);

  assert.equal((await call(admin, '/finance/tax/estimate?taxType=' + encodeURIComponent('Thuế GTGT') + '&periodStart=2026-10-01&periodEnd=2026-10-31')).status, 422, 'thiếu chu kỳ kê khai');
  assert.equal((await call(admin, '/finance/tax/estimate?taxType=Khac&periodStart=2026-10-01&periodEnd=2026-10-31')).status, 422);
  const staff = await server.makeUser('nvthue');
  assert.equal((await call(staff, '/finance/tax/estimate?taxType=' + encodeURIComponent('Thuế GTGT') + '&filingMethod=' + encodeURIComponent('Tháng') + '&periodStart=2026-10-01&periodEnd=2026-10-31')).status, 403);
});

test('TNDN cùng kỳ khớp sổ, tạm tính, quyết toán và XML khi hoàn nhập và còn chi phí sản xuất dở dang', async () => {
  const db = new DatabaseSync(dbPath);
  try {
    const owner = db.prepare('SELECT id FROM users LIMIT 1').get().id;
    const insert = db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
      VALUES (?, 'finance_general_ledger', ?, ?, ?, '2026-12-01', '2026-12-01')`);
    function post(key, debitAccount, creditAccount, amount, extra = {}) {
      insert.run(key, key, owner, JSON.stringify({ key, status: 'Đã ghi sổ cái', entryDate: '2026-12-01', debitAccount, creditAccount, amount, ...extra }));
    }
    post('interest', '635', '112', 900);
    post('refund', '112', '641', 7);
    post('unfinished', '622', '334', 1500);
    post('allocation', '627', '214', 1800);
    post('opening', '112', '511', 200, { sourceModule: 'opening_balance' });
    post('closed', '511', '911', 5000, { sourceModule: 'general_ledger_close' });
    post('undo-close', '911', '511', 5000, { sourceModule: 'journal_reversal', reversesEntryKey: 'closed' });
    post('invalid-date', '511', '112', 100, { entryDate: '2026-02-30' });
    post('undated', '511', '112', 120, { entryDate: '' });
    post('prior-sale', '112', '511', 2900000000, { entryDate: '2025-04-12' });
    post('prior-interest', '112', '515', 100000000, { entryDate: '2025-04-12' });
    post('prior-other', '112', '711', 1, { entryDate: '2025-04-12' });
    db.prepare(`INSERT INTO tax_hub_events (id, app_code, external_id, idempotency_key, event_type, business_nature, subtotal_amount, occurred_at, created_at, updated_at)
      VALUES ('prior-sale', 'erp', 'prior-sale', 'prior-sale', 'payment', 'service_sale', 2900000000, '2025-04-12', '2025-04-12', '2025-04-12')`).run();
  } finally {
    db.close();
  }
  const annual = 'from=2026-01-01&to=2026-12-31';
  const summary = (await call(admin, '/tax-hub/reports/summary?' + annual)).body.citProjection;
  const final = (await call(admin, '/tax-hub/cit-finalization?year=2026')).body;
  const estimate = (await call(admin, '/finance/tax/estimate?taxType=' + encodeURIComponent('Quyết toán thuế TNDN') + '&periodStart=2026-01-01&periodEnd=2026-12-31')).body.data;
  assert.equal(summary.previousYearRevenue, 3000000001);
  assert.equal(summary.previousYearRevenueSource, 'computed_ledger');
  assert.equal(summary.baseRate, 0.17);
  assert.equal(summary.preTaxAccountingProfit, 1499999107);
  assert.equal(estimate.cit.profit, summary.preTaxAccountingProfit);
  assert.equal(final.summary.A1_accountingProfitBeforeTax, summary.preTaxAccountingProfit);
  assert.equal(final.summary.C9_citPayable, summary.payableCit);
  assert.equal(final.appendix03_1A.sellingExpenses, -7);
  const response = await fetch(server.base + '/tax-hub/htkk-export?form=03_TNDN&period=2026&' + annual, { headers: admin.headers });
  const xml = await response.text();
  assert.equal(response.status, 200, xml.slice(0, 280));
  assert.match(xml, /<A1>1499999107<\/A1>/);
  assert.match(xml, /<ct07_ChiPhiTaiChinh>900</);
  assert.match(xml, /<ct08_ChiPhiBanHang>-7</);
});
