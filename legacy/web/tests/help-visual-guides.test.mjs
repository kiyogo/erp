import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HELP_GUIDES, ROUTE_GUIDE_RULES, buildDynamicFallbackVisual, resolveHelpGuideForPath } from '../src/components/common/helpGuidesCatalog.ts';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const readSrc = (rel) => readFileSync(path.join(webDir, 'src', rel), 'utf8');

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

test('Pure dynamic SVG illustrations avoid gray wrapper / verbose text and AlertQuickResolveModal embeds live SVG + reuses original module dialogs', () => {
  const visualScene = readSrc('components/common/HelpVisualScene.tsx');
  assert.ok(visualScene.includes('<svg'), 'HelpVisualScene must render pure vector <svg> scenes');
  assert.ok(visualScene.includes('export const LiveTransformSvgPreview'), 'HelpVisualScene must export LiveTransformSvgPreview');
  assert.ok(visualScene.includes('SvgKTableDiff') && visualScene.includes('maxWidth: 740'), 'HelpVisualScene must render 1:1-scaled KIYOVN KTable in SVG without oversizing');
  assert.doesNotMatch(visualScene, /SvgChoiceTabsBar/, 'LiveTransformSvgPreview must not render redundant top choice tab bar above select dropdowns');
  assert.ok(visualScene.includes('var(--antd-bg-container') && visualScene.includes('var(--antd-bg-subtle'), 'HelpVisualScene must bind to KIYOVN theme CSS variables');
  assert.doesNotMatch(visualScene, /Minh họa màn hình thật/, 'HelpVisualScene must not render verbose header label');
  assert.doesNotMatch(visualScene, /Bấm từng bước bên dưới/, 'HelpVisualScene must not render verbose instruction badge');
  assert.doesNotMatch(visualScene, /Khớp 100%/i, 'HelpVisualScene must not render Khớp 100% badges');

  const catalogSrc = readSrc('components/common/helpGuidesCatalog.ts');
  assert.doesNotMatch(catalogSrc, /Khớp 100%/i, 'helpGuidesCatalog must not contain Khớp 100% badges');
  assert.doesNotMatch(catalogSrc, /\b(wrongBadge|rightBadge)\s*:/, 'helpGuidesCatalog must not define noisy corner badges');

  const helpBtn = readSrc('components/common/HelpGuideButton.tsx');
  assert.doesNotMatch(helpBtn, /activeStep === idx \+ 1/, 'HelpGuideButton must not render duplicate numbered text list below the SVG');

  const alertModal = readSrc('components/AlertQuickResolveModal.tsx');
  assert.ok(alertModal.includes('LiveTransformSvgPreview'), 'AlertQuickResolveModal must embed LiveTransformSvgPreview in update dialogs');
  assert.ok(alertModal.includes('DebtOffsetModal'), 'AlertQuickResolveModal must reuse DebtOffsetModal for debt offset resolution');
  assert.ok(alertModal.includes('VN_SETTLEMENT_FEE_ITEM_TYPES'), 'AlertQuickResolveModal must enforce Vietnamese legal fee/service item types');
  assert.doesNotMatch(alertModal, /interactiveChoices/, 'AlertQuickResolveModal must not duplicate select controls as top SVG tabs');
  assert.doesNotMatch(alertModal, /Khớp 100%/i, 'AlertQuickResolveModal must not render Khớp 100% badges');
  assert.doesNotMatch(alertModal, /\b(beforeBadge|afterBadge)\s*:/, 'AlertQuickResolveModal must not pass noisy preview corner badges');
  assert.ok(alertModal.includes('ShopProductSelect'), 'AlertQuickResolveModal must support product_select via ShopProductSelect');
  assert.ok(alertModal.includes('PurchaseVoucherModal'), 'AlertQuickResolveModal must reuse original PurchaseVoucherModal');
  assert.ok(alertModal.includes('InputEInvoiceCreateModal'), 'AlertQuickResolveModal must reuse original InputEInvoiceCreateModal');
  assert.ok(alertModal.includes('SalesVoucherModal'), 'AlertQuickResolveModal must reuse original SalesVoucherModal');
  assert.ok(alertModal.includes('ShopSourceFormModal'), 'AlertQuickResolveModal must reuse original ShopSourceFormModal');

  const themeCss = readSrc('custom-ui/theme.css');
  const indexCss = readSrc('index.css');
  const customUi = readSrc('custom-ui/index.tsx');
  assert.ok(themeCss.includes('accent-color: #009688') && indexCss.includes('accent-color: #009688'), 'Global accent-color must match KIYOVN #009688');
  assert.ok(themeCss.includes('.ant-modal:focus-visible') && indexCss.includes('*:focus-visible'), 'Global CSS must suppress browser-native orange focus outlines');
  assert.doesNotMatch(themeCss, /rgba\(5,\s*145,\s*255/, 'Theme CSS must not leak legacy AntD blue focus shadows');
  assert.doesNotMatch(customUi, /container\.focus\(\{ preventScroll: true \}\)/, 'Modal must not programmatically focus its outer container and trigger browser focus rings');
});
