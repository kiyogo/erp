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
  for (const field of ['nonDeductibleExpenses', 'exemptIncome', 'lossCarryForward', 'taxIncentive', 'previousYearRevenue']) {
    for (const bad of ['-1', '0.1', '1e6', 'NaN', '9007199254740992', '10&' + field + '=11']) {
      assert.equal((await call(admin, query + '&' + field + '=' + bad)).status, 422, field + '=' + bad);
    }
  }
  assert.equal((await call(admin, query + '&lossCarryForward=1500000001')).status, 422);
  assert.equal((await call(admin, query + '&taxIncentive=300000001')).status, 422);
  const adjusted = await call(admin, query + '&nonDeductibleExpenses=100&exemptIncome=50&lossCarryForward=150&taxIncentive=20');
  assert.equal(adjusted.body.data.cit.taxableIncome, 1499999900);
  assert.equal(adjusted.body.data.amountPayable, 299999960);
  const initialPolicy = (await call(admin, '/tax-hub/policy')).body.policy;
  for (const value of [-1, 2.5, false, '  ', '3e8', 2 ** 53]) {
    const invalid = await call(admin, '/tax-hub/policy', 'PUT',
      { policy: { ...initialPolicy, companyTaxProfile: { ...initialPolicy.companyTaxProfile, previousYearRevenue: value } } });
    assert.equal(invalid.status, 422, String(value));
  }
  assert.equal((await call(admin, '/tax-hub/policy')).body.policy.version, initialPolicy.version);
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

test('03/TNDN chuyển lỗ theo hạn, giữ nguyên hồ sơ khi nhập sai và kiểm soát phiên bản đã chốt', async () => {
  const endpoint = '/tax-hub/cit-finalization';
  const save = data => call(admin, endpoint + '/adjustments', 'PUT', data);
  const read = year => call(admin, endpoint + '?year=' + year);
  const xmlUrl = '/tax-hub/htkk-export?form=03_TNDN&period=2026&format=json';
  const payload = {
    year: '2026', provisionalTaxPaid: 1234, totalDecreaseAdjustments: 100,
    nonDeductibleItems: [{ description: 'Chi phí thiếu căn cứ', amount: 100, id: 'client' }],
    lossCarryforwards: [
      { year: '2025', lossAmount: 2000, usedPrior: 500 },
      { year: '2020', lossAmount: 8000, usedPrior: 10 },
      { year: '2021', lossAmount: 1499999000, usedPrior: 0 },
    ],
  };
  const result = await save(payload);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const { lossCarryforwards, summary, reportVersion, updatedAt } = result.body;
  assert.notEqual(result.body.nonDeductibleItems[0].id, 'client');
  assert.deepEqual(lossCarryforwards.map(row => [row.year, row.usedCurrent, row.remaining, row.expired]), [
    ['2020', 0, 0, true], ['2021', 1499999000, 0, false], ['2025', 107, 1393, false],
  ]);
  assert.equal(summary.C4_assessableIncome, 0);
  assert.equal(summary.G1_remainingTaxDue, -1234);
  const exported = await call(admin, xmlUrl + '&reportVersion=' + reportVersion);
  assert.equal(exported.status, 200);
  assert.doesNotMatch(exported.body.xml, /<namPhatSinhLo>2020</);
  assert.match(exported.body.xml, /<soLoConDuocChuyen>1393</);
  assert.match(exported.body.xml, /<C3>1499999107</);
  assert.equal((await call(admin, xmlUrl + '&reportVersion=old')).status, 409);
  for (const extra of [
    { year: '' }, { year: '2026-01' }, { year: 2201 }, { year: null },
    { provisionalTaxPaid: -1 }, { totalDecreaseAdjustments: 0.5 }, { provisionalTaxPaid: 2 ** 53 },
    { nonDeductibleItems: [{ description: ' ', amount: 90 }] }, { nonDeductibleItems: null },
    { lossCarryforwards: [...payload.lossCarryforwards, payload.lossCarryforwards[0]] },
    ...[{ year: 2026 }, { year: 2027 }, { usedPrior: 2001 }, { lossAmount: 0 }, { usedPrior: -5 }, { lossAmount: '1' }]
      .map(change => ({ lossCarryforwards: [{ ...payload.lossCarryforwards[0], ...change }] })),
  ]) assert.equal((await save({ ...payload, ...extra })).status, 422, JSON.stringify(extra));
  assert.equal((await save({ ...payload, updatedAt: null })).status, 409);
  assert.equal((await read('2026')).body.updatedAt, updatedAt);
  assert.equal((await read('')).status, 422);
  for (const route of ['htkk-export', 'htkk-validate']) {
    for (const suffix of ['period=2026x', 'period=2026&from=2026-02-30', 'period=2026&to=2025-12-31']) {
      assert.equal((await call(admin, '/tax-hub/' + route + '?form=03_TNDN&' + suffix)).status, 422);
    }
  }
  const lock = { formCode: '03_TNDN', period: '2026', snapshot: { unrelated: 1 } };
  const locked = await call(admin, '/tax-hub/return-locks/lock', 'POST', lock);
  assert.equal(locked.status, 200);
  assert.equal(locked.body.lock.snapshot.C3_lossCarryforwardUsed, 1499999107);
  assert.equal((await read('2026')).body.locked, true);
  assert.equal((await save(payload)).status, 409);
  assert.equal((await call(admin, xmlUrl)).status, 200);
  const db = new DatabaseSync(dbPath);
  try {
    const row = db.prepare("SELECT setting_value FROM system_settings WHERE setting_key = 'finance_cit_finalization_v1'").get();
    const records = JSON.parse(row.setting_value);
    const replace = db.prepare("UPDATE system_settings SET setting_value = ? WHERE setting_key = 'finance_cit_finalization_v1'");
    records['2026'].provisionalTaxPaid++;
    replace.run(JSON.stringify(records));
    assert.equal((await read('2026')).body.lockMismatch, true);
    assert.equal((await call(admin, xmlUrl)).status, 409);
    assert.equal((await call(admin, '/tax-hub/return-locks/unlock', 'POST', { ...lock, reason: 'Kiểm tra đối chiếu' })).status, 200);
    records['2026'].lossCarryforwards.push(payload.lossCarryforwards[0]);
    replace.run(JSON.stringify(records));
    const invalid = (await read('2026')).body;
    assert.match(invalid.adjustmentError, /trùng/);
    assert.equal(invalid.lossCarryforwards.length, 4);
    assert.equal(invalid.summary, null);
    assert.equal((await call(admin, xmlUrl)).status, 422);
  } finally {
    db.close();
  }
  const repaired = await save({ ...payload, lossCarryforwards: [{ year: '2021', lossAmount: 2000000000, usedPrior: 0 }] });
  assert.equal(repaired.body.lossCarryforwards[0].remaining, 0);
  assert.equal(repaired.body.lossCarryforwards[0].usedCurrent, 1499999107);
  assert.equal((await save({ ...payload, year: '2027' })).status, 200);
  assert.equal((await read('2026')).body.updatedAt, repaired.body.updatedAt);
});

test('03/TNDN trừ thu nhập miễn thuế trước chuyển lỗ và giữ số âm của năm lỗ', async () => {
  const payload = {
    year: '2028', provisionalTaxPaid: 0, nonDeductibleItems: [{ description: 'Điều chỉnh tăng', amount: 90000000 }],
    exemptIncome: 20000000, lossCarryforwards: [
      { year: '2027', lossAmount: 20000000, usedPrior: 0 },
      { year: '2026', lossAmount: 60000000, usedPrior: 0 },
    ],
  };
  const save = body => call(admin, '/tax-hub/cit-finalization/adjustments', 'PUT', body);
  const saved = await save(payload);
  assert.equal(saved.status, 200);
  assert.equal(saved.body.summary.C1_taxableIncome, 90000000);
  assert.equal(saved.body.summary.C2_exemptIncome, 20000000);
  assert.equal(saved.body.summary.C3_lossCarryforwardUsed, 70000000);
  assert.equal(saved.body.summary.C4_assessableIncome, 0);
  assert.deepEqual(saved.body.lossCarryforwards.map(row => row.usedCurrent), [60000000, 10000000]);
  assert.equal(saved.body.lossCarryforwards[1].remaining, 10000000);
  const { exemptIncome, ...olderClient } = payload;
  assert.equal((await save(olderClient)).body.summary.C2_exemptIncome, exemptIncome);
  for (const invalid of [1.5, -1, null, '100']) assert.equal((await save({ ...payload, exemptIncome: invalid })).status, 422);
  const loss = await save({ ...payload, totalDecreaseAdjustments: 100000000 });
  assert.equal(loss.body.summary.C1_taxableIncome, -10000000);
  assert.equal(loss.body.summary.C3_lossCarryforwardUsed, 0);
  assert.equal(loss.body.summary.C4_assessableIncome, -30000000);
  assert.equal(loss.body.summary.C9_citPayable, 0);
  const xml = (await call(admin, '/tax-hub/htkk-export?form=03_TNDN&period=2028&format=json')).body;
  assert.match(xml.xml, /<C2>20000000<\/C2>/);
  assert.match(xml.xml, /<C4>-30000000<\/C4>/);
  assert.equal(xml.validation.indicators.C7, 0);
});

test('Chốt tờ khai theo kỳ máy chủ, không nhận số trình duyệt và chặn chốt trùng', async () => {
  const lock = body => call(admin, '/tax-hub/return-locks/lock', 'POST', body);
  const unlock = body => call(admin, '/tax-hub/return-locks/unlock', 'POST', { ...body, reason: 'Đối chiếu lại kỳ' });
  const quarter = { formCode: '01_GTGT', period: '2036-Q1', from: '2036-01-01', to: '2036-03-31' };
  for (const bad of [{ period: '2036-01' }, { period: '2036-Q2' }, { to: '2036-03-30' },
    { formCode: '05_QTT_TNCN' }, { formCode: 'unknown' }, { appCode: 'kiyomc' }, { from: '2036-02-31' }]) {
    assert.equal((await lock({ ...quarter, ...bad })).status, 422, JSON.stringify(bad));
  }
  assert.equal((await unlock(quarter)).status, 409);
  const attempts = await Promise.all([1, 2].map(n => lock({ ...quarter, snapshot: { totalSalesBase: n } })));
  assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409]);
  const saved = attempts.find(r => r.status === 200).body.lock;
  assert.equal(saved.snapshot.totalSalesBase, 0);
  assert.ok(saved.reportVersion);
  assert.equal((await lock({ formCode: '01_GTGT', period: '2036-02' })).status, 409);
  const exported = await call(admin, '/tax-hub/htkk-export?form=01_GTGT&from=2036-01-01&to=2036-03-31&format=json');
  assert.equal(exported.status, 200);
  assert.equal(exported.body.period, '2036-Q1');
  assert.match(exported.body.xml, /<kyKKhai>Q1\/2036<\/kyKKhai>/);
  assert.equal((await unlock(quarter)).status, 200);
  assert.equal((await unlock(quarter)).status, 409);
});

test('HTKK và kiểm tra trước xuất cùng dùng khoảng ngày thực, phát hiện thay đổi sau chốt', async () => {
  for (const route of ['htkk-validate', 'htkk-export']) {
    for (const args of ['form=01_GTGT&period=2035-02&from=2035-02-29&to=2035-02-29',
      'form=01_GTGT&period=2035-01&from=2035-01-01&to=2035-03-31',
      'form=05_QTT_TNCN&period=2035&from=2036-01-01', 'form=05_KK_TNCN&period=2035-Q5']) {
      assert.equal((await call(admin, '/tax-hub/' + route + '?format=json&' + args)).status, 422, args);
    }
  }
  const row = { formCode: '05_KK_TNCN', period: '2036-02' };
  const lock = await call(admin, '/tax-hub/return-locks/lock', 'POST', row);
  assert.equal(lock.status, 200);
  assert.equal(lock.body.lock.to, '2036-02-29');
  const args = '?form=05_KK_TNCN&period=2036-02&format=json';
  const getXml = () => call(admin, '/tax-hub/htkk-export' + args);
  assert.equal((await getXml()).status, 200);
  const conn = new DatabaseSync(dbPath);
  try {
    const stamp = new Date().toISOString();
    conn.prepare(`INSERT INTO collection_records (id,scope,record_key,owner_id,payload_json,created_at,updated_at)
      VALUES ('pay-extra','finance_casual_income_payments','pay-extra',?,?,?,?)`).run(admin.id,
      JSON.stringify({ key: 'pay-extra', paymentDate: '2036-02-29', amount: 5000000, tax: 500000 }), stamp, stamp);
    assert.equal((await call(admin, '/tax-hub/htkk-validate' + args)).status, 409);
    assert.equal((await getXml()).status, 409);
    assert.equal((await call(admin, '/tax-hub/return-locks/unlock', 'POST', { ...row, reason: 'Bổ sung chứng từ' })).status, 200);
    assert.equal((await getXml()).status, 200);
  } finally {
    conn.close();
  }
});
