import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('a pending replacement cannot remove posted entries, and adjustment reductions reverse the accounts', async (t) => {
  process.env.USE_SQLITE = 'true';
  const dir = mkdtempSync(join(tmpdir(), 'invoice-lifecycle-'));
  process.env.KIYOVN_DB_PATH = join(dir, 'test.sqlite');
  process.env.KIYOVN_DATA_DIR = dir;
  const { initDatabaseSchema, prepare, close } = await import('../db.mjs');
  t.after(async () => {
    await close();
    rmSync(dir, { recursive: true, force: true });
  });
  await initDatabaseSchema();
  const { syncEInvoicesToGeneralLedger, computeSummaryReport } = await import('../taxHub.mjs');
  const { defaultTaxPolicy } = await import('../taxPolicyEngine.mjs');
  const date = '2026-01-01';
  await prepare("INSERT INTO users (id,email,name,employee_code,role,password_hash,created_at,updated_at) VALUES ('u','u@example.test','Test','T','ADMIN','x',?,?)").run(date, date);
  const add = prepare(`INSERT INTO tax_hub_einvoices
    (id, reference_code, status, parent_einvoice_id, adjustment_type, subtotal_amount, vat_amount, total_amount, issued_date, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const sync = () => syncEInvoicesToGeneralLedger({ actorId: 'u', accountingCtx: { closedRanges: [] } });
  await add.run('a', 'A', 'issued', null, '', 10000, 1000, 11000, date, date, date);
  assert.equal((await sync()).postedCount, 2);
  await add.run('b', 'B', 'processing', 'a', 'replace', 8000, 800, 8800, date, date, date);
  assert.equal((await sync()).removedReplacedCount, 0);
  const summary = async () => (await computeSummaryReport({ from: date, to: date }, defaultTaxPolicy())).totals.outputVat;
  assert.equal(await summary(), 1000);
  await prepare("UPDATE tax_hub_einvoices SET status = 'issued' WHERE id = 'b'").run();
  assert.equal((await sync()).removedReplacedCount, 2);
  await add.run('c', 'C', 'issued', 'b', 'adjust', -1000, -100, -1100, date, date, date);
  assert.equal((await sync()).postedCount, 2);
  assert.equal(await summary(), 700);
  const rows = await prepare("SELECT payload_json FROM collection_records WHERE scope = 'finance_general_ledger' ORDER BY record_key").all();
  assert.equal(rows.length, 4);
  const { debitAccount, creditAccount, amount } = JSON.parse(rows[3].payload_json);
  assert.deepEqual([debitAccount, creditAccount, amount], ['33311', '131', 100]);
  assert.equal((await sync()).postedCount, 0);
});
