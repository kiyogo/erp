import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kiyovn-wtr-test-'));
process.env.KIYOVN_DB_PATH = path.join(tmpDir, 'test.sqlite');
process.env.DATABASE_URL = '';

const { default: db, initDatabaseSchema } = await import('../db.mjs');
const {
  createOrUpdatePendingWrongTransferRefund,
  tryAutoConfirmWrongTransferRefunds,
  listWrongTransferRefunds,
} = await import('../wrongTransferRefunds.mjs');
const { evaluateContextualAlerts, listContextualAlerts } = await import('../contextualAlertsEngine.mjs');
const { buildAlertPrefill } = await import('../alertQuickResolveEngine.mjs');

await initDatabaseSchema();
await db.prepare(
  "INSERT OR IGNORE INTO users (id, email, name, employee_code, role, password_hash, is_active, created_at, updated_at) VALUES ('admin-1', 'admin@test.local', 'Admin Test', 'NV-ADMIN-1', 'ADMIN', 'test-hash', 1, '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
).run();

test.after(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
});

async function insertBankTx({ id = randomUUID(), transferType, amount, date, ref, content, raw = {}, provider = 'sepay' }) {
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO tax_hub_bank_transactions (
    id, bank_account_id, provider, provider_tx_id, bank_brand, account_number, transaction_date, transfer_type,
    amount, reference_code, payment_code, content, probable_app, matched_event_id,
    reconcile_status, flags_json, raw_json, shop_id, created_at, updated_at
  ) VALUES (?, 'acc-1', ?, ?, 'MBBank', '6666662018', ?, ?, ?, ?, '', ?, '', NULL, ?, '[]', ?, '', ?, ?)`)
    .run(id, provider, `ptx-${id}`, date, transferType, amount, ref, content, transferType === 'out' ? 'expense' : 'unmatched', JSON.stringify(raw), now, now);
  return db.prepare('SELECT * FROM tax_hub_bank_transactions WHERE id = ?').get(id);
}

test('strict account match auto-confirms ONLY when exact amount AND exact sender account match', async () => {
  const inTx = await insertBankTx({
    transferType: 'in',
    amount: 350000,
    date: '2026-12-20 10:00:00',
    ref: 'FT263540000001',
    content: 'NGUYEN VAN A chuyen nham',
    provider: 'statement_import',
    raw: { counterAccountNumber: '0987654321', counterAccountName: 'NGUYEN VAN A', counterBankName: 'VCB' },
  });

  const created = await createOrUpdatePendingWrongTransferRefund(db, { bankRow: inTx, actorId: 'admin-1' });
  assert.equal(created.autoConfirmed, false);
  assert.equal(created.record.status, 'awaiting_bank_out');
  assert.equal(created.record.expectedAccountNumber, '0987654321');
  assert.equal(created.record.expectedBankName, 'VCB');

  // Wrong account -> MUST REJECT
  const wrongAccOut = await insertBankTx({
    transferType: 'out',
    amount: 350000,
    date: '2026-12-21 10:00:00',
    ref: 'FT263550000002',
    content: 'Hoan tra chuyen nham FT263540000001',
    raw: { counterAccountNumber: '1111111111' },
  });
  const res1 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: wrongAccOut });
  assert.equal(res1.matchedCount, 0, 'Must reject outbound transfer to a different account number');

  // Missing account -> MUST REJECT when incoming statement had sender account
  const noAccOut = await insertBankTx({
    transferType: 'out',
    amount: 350000,
    date: '2026-12-21 10:05:00',
    ref: 'FT263550000003',
    content: 'Hoan tra chuyen nham FT263540000001',
    raw: {},
  });
  const res2 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: noAccOut });
  assert.equal(res2.matchedCount, 0, 'Must reject outbound transfer without account verification when expected account is known');

  // Wrong amount -> MUST REJECT
  const wrongAmtOut = await insertBankTx({
    transferType: 'out',
    amount: 349000,
    date: '2026-12-21 10:10:00',
    ref: 'FT263550000004',
    content: 'Hoan tra',
    raw: { counterAccountNumber: '0987654321' },
  });
  const res3 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: wrongAmtOut });
  assert.equal(res3.matchedCount, 0, 'Must reject outbound transfer with wrong amount');

  // Exact amount + exact account -> MUST AUTO-CONFIRM
  const exactOut = await insertBankTx({
    transferType: 'out',
    amount: 350000,
    date: '2026-12-21 10:15:00',
    ref: 'FT263550000005',
    content: 'Hoan tra tien nham',
    raw: { counterAccountNumber: '0987-654-321' },
  });
  const res4 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: exactOut });
  assert.equal(res4.matchedCount, 1);
  assert.equal(res4.matched[0].status, 'confirmed_by_statement');
  assert.equal(res4.matched[0].matchedOutRef, 'FT263550000005');

  // Replay -> MUST be idempotent (0 new matches)
  const res5 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: exactOut });
  assert.equal(res5.matchedCount, 0);

  const link = await db.prepare("SELECT certainty, status, allocated_amount, match_rule FROM document_links WHERE source_id = ? AND target_id = ? AND link_type = 'refund_settlement'")
    .get(inTx.id, exactOut.id);
  assert.equal(link.certainty, 'confirmed');
  assert.equal(link.status, 'active');
  assert.equal(Number(link.allocated_amount), 350000);
  assert.equal(link.match_rule, 'wrong_transfer_refund_account_exact');
});

test('SePay gateway inflow without sender account auto-confirms ONLY on exact amount AND exact source reference memo', async () => {
  const inTx = await insertBankTx({
    transferType: 'in',
    amount: 200000,
    date: '2026-12-21 08:21:00',
    ref: 'FT26355047016084',
    content: 'DINH NGOC KHANH HAN chuyen tien',
    raw: { gateway: 'MBBank', transferAmount: 200000, referenceCode: 'FT26355047016084' },
  });

  const created = await createOrUpdatePendingWrongTransferRefund(db, { bankRow: inTx, actorId: 'admin-1' });
  assert.equal(created.autoConfirmed, false);
  assert.equal(created.record.expectedAccountNumber, '');
  assert.equal(created.record.expectedMemo, 'Hoan tra chuyen nham FT26355047016084');

  // Same amount unrelated transfer -> MUST REJECT
  const unrelatedOut = await insertBankTx({
    transferType: 'out',
    amount: 200000,
    date: '2026-12-22 09:00:00',
    ref: 'FT263560000001',
    content: 'THANH TOAN TIEN DIEN',
    raw: {},
  });
  const res1 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: unrelatedOut });
  assert.equal(res1.matchedCount, 0);

  // Earlier date -> MUST REJECT
  const earlierOut = await insertBankTx({
    transferType: 'out',
    amount: 200000,
    date: '2026-12-20 09:00:00',
    ref: 'FT263540000099',
    content: 'Hoan tra chuyen nham FT26355047016084',
    raw: {},
  });
  const res2 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: earlierOut });
  assert.equal(res2.matchedCount, 0);

  // Exact amount + exact memo token -> MUST AUTO-CONFIRM
  const matchedOut = await insertBankTx({
    transferType: 'out',
    amount: 200000,
    date: '2026-12-29 18:50:00',
    ref: 'FT263630000123',
    content: 'Hoan tra chuyen nham FT26355047016084',
    raw: {},
  });
  const res3 = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: matchedOut });
  assert.equal(res3.matchedCount, 1);
  assert.equal(res3.matched[0].matchedOutRef, 'FT263630000123');

  const all = await listWrongTransferRefunds(db);
  assert.equal(all.filter((r) => r.status === 'confirmed_by_statement').length, 2);
});

test('WRONG_TRANSFER_REFUND_PENDING alert opens while awaiting_bank_out and auto-closes upon verified outbound match', async () => {
  const inTx = await insertBankTx({
    transferType: 'in',
    amount: 200000,
    date: '2026-12-21 08:21:00',
    ref: 'FT26355047019999',
    content: 'TRAN THI TEST chuyen nham',
    raw: { gateway: 'MBBank', transferAmount: 200000, referenceCode: 'FT26355047019999' },
  });

  const created = await createOrUpdatePendingWrongTransferRefund(db, { bankRow: inTx, actorId: 'admin-1' });
  assert.equal(created.record.status, 'awaiting_bank_out');

  await evaluateContextualAlerts(db, { trigger: 'test_pending' });
  const openRes = await listContextualAlerts(db, { status: 'open' });
  const pendingAlert = openRes.alerts.find((a) => a.alertCode === 'WRONG_TRANSFER_REFUND_PENDING');
  assert.ok(pendingAlert, 'Expected WRONG_TRANSFER_REFUND_PENDING alert to be open');
  assert.equal(pendingAlert.expectedAmount, 200000);
  assert.match(pendingAlert.title, /1 khoản chuyển nhầm chờ chuyển trả/);

  const prefill = await buildAlertPrefill(db, pendingAlert.id);
  assert.equal(prefill.dialogKind, 'wrong_transfer_refund_pending');
  assert.equal(prefill.affectedItems.length, 1);
  assert.equal(prefill.affectedItems[0].values.referenceCode, 'FT26355047019999');
  assert.equal(prefill.affectedItems[0].amount, 200000);

  const matchedOut = await insertBankTx({
    transferType: 'out',
    amount: 200000,
    date: '2026-12-29 19:45:00',
    ref: 'FT263630009999',
    content: 'Hoan tra chuyen nham FT26355047019999',
    raw: {},
  });
  const confirmRes = await tryAutoConfirmWrongTransferRefunds(db, { outBankTx: matchedOut });
  assert.equal(confirmRes.matchedCount, 1);

  await evaluateContextualAlerts(db, { trigger: 'test_confirmed' });
  const openAfter = await listContextualAlerts(db, { status: 'open' });
  assert.equal(openAfter.alerts.some((a) => a.alertCode === 'WRONG_TRANSFER_REFUND_PENDING'), false, 'Alert must auto-close after outbound confirmation');
});
