import test from 'node:test';
import assert from 'node:assert/strict';
import { todayVietnamIso, nowVietnamDateTime, todayVietnamDMY } from '../src/utils/vnDate.ts';

test('Vietnam date helpers roll over at midnight Asia/Ho_Chi_Minh instead of UTC', () => {
  // 2026-06-01T17:30:00Z is 2026-06-02 00:30:00 in Asia/Ho_Chi_Minh (UTC+7)
  const earlyMorningVn = new Date('2026-06-01T17:30:00.000Z');
  assert.equal(todayVietnamIso(earlyMorningVn), '2026-06-02');
  assert.equal(todayVietnamDMY(earlyMorningVn), '02/06/2026');
  assert.equal(nowVietnamDateTime(earlyMorningVn), '2026-06-02 00:30:00');

  // 2026-07-01T18:00:00Z is 2026-07-02 01:00:00 VN; 2026-06-30T18:00:00Z is 2026-07-01 01:00:00 VN (start of new month)
  const firstOfMonthVn = new Date('2026-06-30T18:00:00.000Z');
  assert.equal(todayVietnamIso(firstOfMonthVn), '2026-07-01');
});
