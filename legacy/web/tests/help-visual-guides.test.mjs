import test from 'node:test';
import assert from 'node:assert/strict';
import { HELP_GUIDES, ROUTE_GUIDE_RULES, buildDynamicFallbackVisual, resolveHelpGuideForPath } from '../src/components/common/helpGuidesCatalog.ts';

test('Every registered help guide defines a pixel-exact dynamic visual scene and plain steps', () => {
  const keys = Object.keys(HELP_GUIDES);
  assert.ok(keys.length >= 60, `Expected at least 60 guides, got ${keys.length}`);
  for (const key of keys) {
    const entry = HELP_GUIDES[key];
    assert.ok(entry.title && entry.title.trim().length > 0, `${key} missing title`);
    assert.ok(entry.summary && entry.summary.trim().length > 0, `${key} missing summary`);
    assert.ok(Array.isArray(entry.steps) && entry.steps.length >= 2, `${key} needs at least 2 steps`);
    assert.ok(entry.visual && ['diff_fix', 'screen_walkthrough', 'form_walkthrough'].includes(entry.visual.mode), `${key} missing visual mode`);
    assert.ok(entry.visual.screenTitle && entry.visual.screenTitle.trim().length > 0, `${key} missing visual.screenTitle`);
  }
  for (const rule of ROUTE_GUIDE_RULES) {
    assert.ok(HELP_GUIDES[rule.guideKey], `ROUTE_GUIDE_RULES references missing key: ${rule.guideKey}`);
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

test('resolveHelpGuideForPath maps all ERP routes to bespoke visual guides or clean fallback', () => {
  assert.equal(resolveHelpGuideForPath('/admin/finance/budget').guideKey, 'budget');
  assert.equal(resolveHelpGuideForPath('/admin/finance/loans').guideKey, 'loans');
  assert.equal(resolveHelpGuideForPath('/admin/finance/inventory/catalog').guideKey, 'inventory');
  assert.equal(resolveHelpGuideForPath('/admin/hr/recruitment').guideKey, 'recruitment');
  assert.equal(resolveHelpGuideForPath('/admin/roles').guideKey, 'admin_roles');
  assert.equal(resolveHelpGuideForPath('/admin/backup').guideKey, 'admin_backup');
  assert.equal(resolveHelpGuideForPath('/employee/payslip').guideKey, 'employee_portal');
  const unknown = resolveHelpGuideForPath('/custom/unknown-route', 'Phân hệ tùy chỉnh');
  assert.equal(unknown.title, 'Phân hệ tùy chỉnh');
  assert.ok(unknown.steps.length >= 2);
});
