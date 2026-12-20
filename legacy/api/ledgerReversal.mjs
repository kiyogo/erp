import { randomUUID } from 'node:crypto';

// Called inside the ledger transaction after checking the source, date and period locks.
export async function postLedgerReversal(db, { rowId, original, actor, reversalDate, reason, accountingRegime, validateLines }) {
  if (original.status !== 'Đã ghi sổ cái' || original.reversed || original.reversedByEntryKey || original.reversesEntryKey) {
    throw new Error('Bút toán không đủ điều kiện đảo.');
  }
  const originalLines = Array.isArray(original.lines) && original.lines.length
    ? original.lines.map((line) => ({
        account: line.account,
        debit: Number(line.credit || 0),
        credit: Number(line.debit || 0),
      }))
    : [
        { account: original.creditAccount, debit: Number(original.amount || 0), credit: 0 },
        { account: original.debitAccount, debit: 0, credit: Number(original.amount || 0) },
      ];
  if (validateLines) await validateLines(originalLines);
  const contraKey = `reverse:${original.key}:${randomUUID().slice(0, 8)}`;
  const baseVoucher = String(original.voucherCode || original.key).slice(0, 48);
  const voucherCode = `DAO-${baseVoucher}`;
  const timestamp = new Date().toISOString();
  const contraRecord = {
    key: contraKey,
    voucherCode,
    entryDate: reversalDate,
    description: `Đảo bút toán ${original.voucherCode || original.key}: ${reason}`.slice(0, 500),
    ...(originalLines.length === 2 && original.debitAccount && original.creditAccount
      ? { debitAccount: original.creditAccount, creditAccount: original.debitAccount }
      : {}),
    amount: original.amount,
    lines: originalLines,
    author: actor.name,
    authorId: actor.id,
    status: 'Đã ghi sổ cái',
    sourceModule: 'journal_reversal',
    sourceReference: `reversal:${original.key}`,
    reversesEntryKey: original.key,
    reverseReason: reason,
    accountingRegime,
    createdAt: timestamp,
  };
  await db.prepare(`INSERT INTO collection_records (id, scope, record_key, owner_id, payload_json, created_at, updated_at)
    VALUES (?, 'finance_general_ledger', ?, ?, ?, ?, ?)`)
    .run(randomUUID(), contraKey, actor.id, JSON.stringify(contraRecord), timestamp, timestamp);
  const updatedOriginal = {
    ...original,
    reversed: true,
    reversedAt: timestamp,
    reversedBy: actor.name,
    reversedById: actor.id,
    reversedByEntryKey: contraKey,
    reverseReason: reason,
  };
  await db.prepare('UPDATE collection_records SET payload_json = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(updatedOriginal), timestamp, rowId);
  return contraRecord;
}
