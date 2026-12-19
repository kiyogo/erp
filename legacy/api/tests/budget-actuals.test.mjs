import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetActuals } from '../budgetActuals.mjs';
import { startServer } from './helpers/server.mjs';

test('Đối chiếu ngân sách theo năm tài chính, phòng ban và phiếu gốc', () => {
  const budget = { department: 'Kế toán', fiscalYear: 'Năm 2026', actualSpent: 5, allocatedBudget: 125 };
  const tx = { transaction_type: 'Chi', status: 'Đã hoàn thành', id: '1', amount: 100, transaction_date: '2027-01-01', department: 'kế toán' };
  const entry = { status: 'Đã ghi sổ cái', entryDate: tx.transaction_date, department: 'Kế toán', debitAccount: 'TK 642', amount: 25 };
  const [result] = budgetActuals([budget], [tx, { ...tx, status: 'Chờ duyệt' }], [
    ...[40, 60].map(amount => ({ ...entry, amount, sourceReference: 'cash-voucher:1' })),
    entry, { ...entry, lines: [{ account: '642', credit: 4 }] },
    { ...entry, sourceModule: 'general_ledger_close' }, { ...entry, reversed: true },
    { ...entry, department: 'Bán hàng' }, { ...entry, entryDate: '2026-03-31' },
  ], { fiscalYearStartMonth: 4, fiscalYearStartDay: 1 });
  assert.equal(result.actualSpent, 126);
  assert.equal(result.remainingBudget, -1);
  assert.equal(result.status, 'Vượt ngân sách');
  assert.equal(budget.actualSpent, 5);
});

test('API ngân sách tính cả dòng thứ 501 và giới hạn quyền', async t => {
  const server = await startServer('budget-actuals');
  t.after(server.stop);
  const { admin, call } = server;
  const url = '/finance/budgets/actuals';
  const staff = await server.makeUser('budgetstaff');
  assert.equal((await call(staff, url)).status, 403);
  const records = Array.from({ length: 501 }, (_, i) => ({ code: 'NS-' + i, department: 'Kế toán', fiscalYear: '2026', allocatedBudget: 100, actualSpent: 10 }));
  const res = await call(admin, '/collections/finance_budgets', 'PUT', { records });
  assert.equal(res.status, 200, JSON.stringify(res.body).slice(0, 160));
  const result = await call(admin, url);
  assert.equal(result.status, 200, JSON.stringify(result.body).slice(0, 160));
  assert.equal(result.body.data.length, 501);
  assert.equal(result.body.data[500].remainingBudget, 90);
});
