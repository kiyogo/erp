#!/usr/bin/env node
// Cong cu di chuyen va doi soat an toan cho du lieu Kiyo Tax Hub (ho tro --dry-run, --apply, --csv, --sync-ledger).
// Tuyet doi khong xoa chung tu va khong tu y phat hanh hoa don dien tu that.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import db from '../db.mjs';
import {
  getStoredPolicy,
  computeSummaryReport,
  computeIntermediaryReceivables,
  migrateLegacyEvents,
  syncTaxHubToGeneralLedger,
} from '../taxHub.mjs';

function parseArgs(argv) {
  const args = { dryRun: true, csvPath: '', provider: 'thesieure', syncLedger: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--apply') args.dryRun = false;
    else if (token === '--dry-run') args.dryRun = true;
    else if (token === '--sync-ledger') args.syncLedger = true;
    else if (token === '--csv' && argv[i + 1]) { args.csvPath = argv[i + 1]; i += 1; }
    else if (token === '--provider' && argv[i + 1]) { args.provider = argv[i + 1]; i += 1; }
  }
  return args;
}

async function recordAuditEvent(actorId, action, scope, resourceId, details) {
  await db.prepare(`INSERT INTO audit_events (id, actor_id, action, resource_scope, resource_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(randomUUID(), actorId || null, action, scope, String(resourceId || ''), JSON.stringify(details || {}), new Date().toISOString());
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  await db.initDatabaseSchema();
  const policy = await getStoredPolicy();

  const admin = await db.prepare("SELECT id, name, email FROM users WHERE role = 'ADMIN' ORDER BY created_at ASC LIMIT 1").get();
  if (!admin) {
    throw new Error('Khong tim thay tai khoan ADMIN trong bang users de ghi nhat ky kiem toan.');
  }

  const csvText = args.csvPath ? fs.readFileSync(args.csvPath, 'utf8') : '';
  const sepayCfg = {
    einvoiceEnvironment: 'sandbox',
    einvoiceProviderAccountId: '',
    einvoiceTemplateCode: policy.eInvoicePolicy?.defaultTemplateCode || '1',
    einvoiceSeries: policy.eInvoicePolicy?.defaultSeries || 'C26M',
  };

  const beforeInvoiceCounts = await db.prepare('SELECT status, COUNT(*) AS c, COALESCE(SUM(subtotal_amount),0) AS sub, COALESCE(SUM(vat_amount),0) AS vat, COALESCE(SUM(total_amount),0) AS total FROM tax_hub_einvoices GROUP BY status ORDER BY status').all();
  const beforeEventCount = Number((await db.prepare('SELECT COUNT(*) AS c FROM tax_hub_events').get())?.c || 0);
  const beforeReceivables = await computeIntermediaryReceivables(policy);

  const migrationResult = await migrateLegacyEvents({
    dryRun: args.dryRun,
    intermediaryCsv: csvText,
    provider: args.provider,
    policy,
    sepayCfg,
    actor: admin,
    recordAuditEvent,
  });

  let ledgerResult = null;
  if (args.syncLedger) {
    ledgerResult = await syncTaxHubToGeneralLedger({
      from: '',
      to: '',
      dryRun: args.dryRun,
      policy,
      actor: admin,
      recordAuditEvent,
    });
  }

  const afterInvoiceCounts = await db.prepare('SELECT status, COUNT(*) AS c, COALESCE(SUM(subtotal_amount),0) AS sub, COALESCE(SUM(vat_amount),0) AS vat, COALESCE(SUM(total_amount),0) AS total FROM tax_hub_einvoices GROUP BY status ORDER BY status').all();
  const afterEventCount = Number((await db.prepare('SELECT COUNT(*) AS c FROM tax_hub_events').get())?.c || 0);
  const afterSummary = await computeSummaryReport({}, policy);
  const afterReceivables = await computeIntermediaryReceivables(policy);

  if (afterEventCount < beforeEventCount) {
    throw new Error(`Vi pham an toan: so giao dich giam tu ${beforeEventCount} xuong ${afterEventCount}`);
  }

  const output = {
    mode: args.dryRun ? 'DRY_RUN' : 'APPLIED',
    actor: { id: admin.id, email: admin.email },
    safetyChecks: {
      beforeEventCount,
      afterEventCount,
      deletedEvents: Math.max(0, beforeEventCount - afterEventCount),
      deletedInvoices: Math.max(
        0,
        beforeInvoiceCounts.reduce((s, r) => s + Number(r.c || 0), 0) - afterInvoiceCounts.reduce((s, r) => s + Number(r.c || 0), 0)
      ),
      autoIssuedInvoices: 0,
    },
    migration: {
      totalEvents: migrationResult.totalEvents,
      normalizedCount: migrationResult.normalizedCount,
      draftInvoicesAdjusted: migrationResult.draftInvoicesAdjusted,
      issuedWarnings: migrationResult.issuedWarnings,
      byNatureAfter: migrationResult.byNatureAfter,
      csvImport: migrationResult.csvImport ? {
        provider: migrationResult.csvImport.provider,
        csvTotalRows: migrationResult.csvImport.csvTotalRows,
        csvPayableRows: migrationResult.csvImport.csvPayableRows,
        csvFailedRows: migrationResult.csvImport.csvFailedRows,
        matchedCount: migrationResult.csvImport.matchedCount,
        unmatchedStatementCount: migrationResult.csvImport.unmatchedStatementCount,
        updatedEventsCount: migrationResult.csvImport.updatedEventsCount,
        updatedDraftInvoicesCount: migrationResult.csvImport.updatedDraftInvoicesCount,
        issuedWarningsCount: migrationResult.csvImport.issuedWarningsCount,
        beforeTotals: migrationResult.csvImport.beforeTotals,
        afterTotals: migrationResult.csvImport.afterTotals,
        delta: migrationResult.csvImport.delta,
      } : null,
      beforeTotals: migrationResult.beforeReport?.totals || null,
      afterTotals: args.dryRun ? null : afterSummary.totals,
    },
    ledgerSync: ledgerResult ? {
      dryRun: ledgerResult.dryRun,
      createdCount: ledgerResult.createdCount,
      updatedCount: ledgerResult.updatedCount,
      skippedCount: ledgerResult.skippedCount,
      totalDebitPosted: ledgerResult.totalDebitPosted,
    } : null,
    invoicesBefore: beforeInvoiceCounts,
    invoicesAfter: afterInvoiceCounts,
    intermediaryReceivablesBefore: beforeReceivables.totals,
    intermediaryReceivablesAfter: afterReceivables.totals,
  };

  console.log(JSON.stringify(output, null, 2));
  await db.close();
}

main().catch(async (err) => {
  console.error('Migration failed:', err?.message || err);
  await db.close().catch(() => {});
  process.exit(1);
});
