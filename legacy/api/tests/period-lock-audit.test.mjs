import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePeriodLockStatus,
  listYearMonthsUpTo,
  serializePeriodLocksForYear,
} from '../accountingPeriodLockAndAudit.mjs';

test('evaluatePeriodLockStatus enforces hard lock, soft lock override for ADMIN, and auto-expiring temp unlock', () => {
  const now = new Date('2026-12-13T10:00:00.000Z');
  const locks = {
    '2026-10': { month: '2026-10', level: 'hard', tempUnlockUntil: null },
    '2026-11': { month: '2026-11', level: 'soft', tempUnlockUntil: null },
    '2026-09': { month: '2026-09', level: 'hard', tempUnlockUntil: '2026-12-13T10:30:00.000Z' },
    '2026-08': { month: '2026-08', level: 'hard', tempUnlockUntil: '2026-12-13T09:55:00.000Z' },
  };

  // Hard locked -> blocked even for ADMIN
  const oct = evaluatePeriodLockStatus('2026-10-15', locks, { role: 'ADMIN' }, now);
  assert.equal(oct.allowed, false);
  assert.equal(oct.code, 'HARD_LOCKED');

  // Soft locked -> blocked for USER, allowed with audit flag for ADMIN
  const novUser = evaluatePeriodLockStatus('2026-11-20', locks, { role: 'USER' }, now);
  assert.equal(novUser.allowed, false);
  assert.equal(novUser.code, 'SOFT_LOCKED');

  const novAdmin = evaluatePeriodLockStatus('2026-11-20', locks, { role: 'ADMIN' }, now);
  assert.equal(novAdmin.allowed, true);
  assert.equal(novAdmin.softLockOverride, true);

  // Active temp unlock -> allowed
  const sep = evaluatePeriodLockStatus('2026-09-10', locks, { role: 'ADMIN' }, now);
  assert.equal(sep.allowed, true);
  assert.equal(sep.viaTempUnlock, true);

  // Expired temp unlock -> automatically relocked!
  const aug = evaluatePeriodLockStatus('2026-08-10', locks, { role: 'ADMIN' }, now);
  assert.equal(aug.allowed, false);
  assert.equal(aug.code, 'HARD_LOCKED');

  // Open month -> allowed
  const dec = evaluatePeriodLockStatus('2026-12-13', locks, { role: 'USER' }, now);
  assert.equal(dec.allowed, true);
  assert.equal(dec.status, 'open');
});

test('serializePeriodLocksForYear and listYearMonthsUpTo return 12 months accurately', () => {
  assert.deepEqual(listYearMonthsUpTo('2026-04'), ['2026-01', '2026-02', '2026-03', '2026-04']);
  const now = new Date('2026-12-13T10:00:00.000Z');
  const serialized = serializePeriodLocksForYear('2026', {
    '2026-03': { month: '2026-03', level: 'hard', lockedBy: 'Admin', lockedAt: '2026-04-02T00:00:00.000Z', tempUnlockUntil: '2026-12-13T10:45:00.000Z' },
  }, now);
  assert.equal(serialized.months.length, 12);
  assert.equal(serialized.months[2].effectiveStatus, 'temp_unlocked');
  assert.equal(serialized.months[2].remainingMinutes, 45);
  assert.equal(serialized.months[0].effectiveStatus, 'open');
});
