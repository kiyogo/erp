import test from 'node:test';
import assert from 'node:assert/strict';
import { HELP_GUIDES, buildDynamicFallbackVisual } from '../src/components/common/helpGuidesCatalog.ts';

test('Every registered help guide defines a pixel-exact dynamic visual scene and plain steps', () => {
  const keys = Object.keys(HELP_GUIDES);
  assert.ok(keys.length >= 40, `Expected at least 40 guides, got ${keys.length}`);
  for (const key of keys) {
    const entry = HELP_GUIDES[key];
    assert.ok(entry.title && entry.title.trim().length > 0, `${key} missing title`);
    assert.ok(entry.summary && entry.summary.trim().length > 0, `${key} missing summary`);
    assert.ok(Array.isArray(entry.steps) && entry.steps.length >= 2, `${key} needs at least 2 steps`);
    assert.ok(entry.visual && ['diff_fix', 'screen_walkthrough', 'form_walkthrough'].includes(entry.visual.mode), `${key} missing visual mode`);
    assert.ok(entry.visual.screenTitle && entry.visual.screenTitle.trim().length > 0, `${key} missing visual.screenTitle`);
  }
});

test('Dynamic fallback visual adapts to live alert context without static screenshots', () => {
  const diffVisual = buildDynamicFallbackVisual('Sửa chứng từ', 'Chứng từ đang lệch dữ liệu.', ['Chọn giá trị đúng', 'Bấm Áp dụng'], {
    docCode: 'DBH-999',
    wrongValue: 'Ví MoMo',
    rightValue: 'Bán cho người tiêu dùng',
    amountText: '250.000 ₫',
    primaryActionLabel: 'Cập nhật ngay',
  });
  assert.equal(diffVisual.mode, 'diff_fix');
  assert.equal(diffVisual.rightActionLabel, 'Cập nhật ngay');
  assert.ok(diffVisual.wrongRows?.some((r) => r.value === 'Ví MoMo' && r.isError));
  assert.ok(diffVisual.wrongRows?.some((r) => r.value === 'DBH-999'));
});
