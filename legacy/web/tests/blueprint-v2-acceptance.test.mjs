import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  NAVIGATION_V2_BUSINESS_GROUPS,
  NAVIGATION_V2_EMPLOYEE_GROUP,
  NAVIGATION_V2_ENTRIES,
  buildV2MenuTree,
  collapseSingleChildGroup,
  getNavigationV2Breadcrumb,
} from '../src/data/navigationMapV2.ts';
import { searchMenu } from '../src/components/navigation/menuSearch.ts';
import { buildLauncherEntries, filterLauncherEntries } from '../src/components/navigation/appLauncherRules.ts';
import { computeDynamicDragOffset, isThumbFullyVisible } from '../src/custom-ui/canvasScrollbars.ts';
import { classifyDialogButtonAction } from '../src/custom-ui/dialogAutoClose.ts';
import { parseInvoiceFieldsFromText } from '../src/utils/invoicePdfParser.ts';

test('Navigation V2 map contains exactly 254 entries (218 leaves, 36 groups) across 8 business groups plus employee portal', () => {
  assert.equal(NAVIGATION_V2_ENTRIES.length, 254);
  const groups = NAVIGATION_V2_ENTRIES.filter((e) => e.isGroup);
  const leaves = NAVIGATION_V2_ENTRIES.filter((e) => !e.isGroup);
  assert.equal(groups.length, 36);
  assert.equal(leaves.length, 218);
  assert.equal(leaves.some(e => e.oldPath === '/employee/assets/tasks'), false);
  assert.equal(leaves.filter(e => e.oldPath === '/employee/tasks').length, 1);
  assert.equal(getNavigationV2Breadcrumb('/employee/equity'), 'Của tôi / Cổ phần');
  assert.equal(getNavigationV2Breadcrumb('/employee/chat'), 'Của tôi / Tin nhắn');

  const allowedTop = new Set([...NAVIGATION_V2_BUSINESS_GROUPS, NAVIGATION_V2_EMPLOYEE_GROUP]);
  for (const e of NAVIGATION_V2_ENTRIES) {
    assert.ok(allowedTop.has(e.v2Group), `Unexpected V2 group: ${e.v2Group}`);
  }
  assert.equal(getNavigationV2Breadcrumb('/admin/finance/tax/declaration'), 'Thuế và hóa đơn / Kỳ kê khai');
});

test('Navigation V2 alias search resolves old title, M-code, and destination strictly inside permitted items', () => {
  const tax = { title: 'Kỳ kê khai', path: '/admin/finance/tax/declaration' };
  const leaves = { title: 'Nghỉ phép', path: '/employee/leaves' };
  assert.equal(searchMenu([leaves, tax], 'Khai thuế và HTKK')[0], tax);
  assert.equal(searchMenu([leaves, tax], 'M109')[0], tax);
  assert.equal(searchMenu([leaves, tax], 'Thuế và hóa đơn')[0], tax);
  // Unauthorized route must never appear even when searching exact M-code
  assert.deepEqual(searchMenu([leaves], 'M109'), []);
  assert.deepEqual(searchMenu([], 'M109'), []);
});

test('collapseSingleChildGroup removes redundant 1-item folder wrappers', () => {
  const tree = [
    { id: 'folder', children: [{ id: 'only-child' }] },
    { id: 'pair', children: [{ id: 'a' }, { id: 'b' }] },
  ];
  const out = collapseSingleChildGroup(tree);
  assert.equal(out[0].id, 'only-child');
  assert.equal(out[1].id, 'pair');
  assert.equal(out[1].children?.length, 2);
});

test('canvasScrollbars recomputes drag scale dynamically (#25) and checks all thumb corners for occlusion (#26)', () => {
  const baseOffset = 100;
  const deltaPx = 50;
  const offsetBefore = computeDynamicDragOffset(baseOffset, deltaPx, 500, 1000, 0.5);
  // Content grew from 1000 to 2000 mid-drag; live scale shrinks so scroll moves proportionally without stale jump
  const offsetAfterAppend = computeDynamicDragOffset(baseOffset, deltaPx, 500, 2000, 0.5);
  assert.ok(offsetAfterAppend > offsetBefore);

  const host = { contains: (el) => el?.tag === 'host' };
  assert.equal(isThumbFullyVisible(host, 10, 10, 10, 60, () => ({ tag: 'host' })), true);
  // Occlude ONLY the top edge of the scrollbar thumb (midpoint is still visible)
  assert.equal(
    isThumbFullyVisible(host, 10, 10, 10, 60, (_x, y) => ({ tag: y < 20 ? 'modal' : 'host' })),
    false,
  );
});

test('dialogAutoClose honors explicit intent over changed button labels (#29)', () => {
  assert.equal(
    classifyDialogButtonAction({ label: 'Gửi kế toán xem', intent: 'keep_open_commit', type: 'primary' }),
    'keep_open_commit',
  );
  assert.equal(
    classifyDialogButtonAction({ label: 'Lưu nháp', intent: 'explicit_close', htmlType: 'submit' }),
    'explicit_close',
  );
  assert.equal(
    classifyDialogButtonAction({ label: 'Tiếp tục xem', intent: 'commit' }),
    'commit',
  );
});

test('invoicePdfParser never invents 0 when total is missing (#12) and P0/P1/P2 source contracts stay intact', () => {
  const partial = parseInvoiceFieldsFromText('HÓA ĐƠN GIÁ TRỊ GIA TĂNG Ký hiệu: 1C26TAA Số hóa đơn: 00001234');
  assert.ok(partial);
  assert.equal(partial.totalAmount, undefined);

  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  // #13 no gross amount pre-filled into subtotalAmount
  assert.match(read('../src/modules/finance/PurchasingModule.tsx'), /subtotalAmount:\s*undefined,\s*\n\s*grossHintAmount:\s*attachInvTarget\.amount/);
  // #16 taxGroupLabel used in preview
  assert.match(read('../src/modules/finance/InputEInvoicePanel.tsx'), /taxGroupLabel\(previewRate\)/);
  // #20 persistent unlinked banner instead of silent success
  assert.match(read('../src/modules/finance/InputEInvoicePanel.tsx'), /chưa ghép với phiếu chi/);
  // #23 LoansModule never auto-picks cashAccounts[0] when >1 account exists
  assert.match(read('../src/modules/finance/LoansModule.tsx'), /cashAccounts\.length === 1 \? cashAccounts\[0\]\.key : undefined/);
  // #36 Files.tsx uses Promise.allSettled for batch delete
  assert.match(read('../src/pages/Files.tsx'), /Promise\.allSettled/);
  // #31 EmployeeQuickCreateDialog uses Vietnam local date
  assert.match(read('../src/modules/hr/EmployeeQuickCreateDialog.tsx'), /todayVietnamIso\(\)/);
  // #35 CRMContactsModule never clears paymentTerms on error
  assert.doesNotMatch(read('../src/modules/crm/CRMContactsModule.tsx'), /catch\s*\{\s*setPaymentTerms\(\[\]\)/);
  // #01/#02/#03/#04 DashboardPage contracts
  const dash = read('../src/pages/dashboard/DashboardPage.tsx');
  assert.match(dash, /statsError/);
  assert.match(dash, /\/admin\/users/);
  assert.match(dash, /requestId/);
  // #30 GenericModulePage preserves validated query params on tax alias redirect
  assert.match(read('../src/components/generic/GenericModulePage.tsx'), /allowedKeys/);
  // #06 ErrorBoundary supports local reset without full reload
  assert.match(read('../src/App.tsx'), /Không mở được phần này/);
  // V2 sidebar actually renders buildV2MenuTree, Dashboard launches GuidedPurchaseWizardModal, Workflow deep-link works
  assert.match(read('../src/App.tsx'), /buildV2MenuTree\(KIYOVN_MENU_ITEMS\)/);
  assert.match(read('../src/pages/dashboard/DashboardPage.tsx'), /GuidedPurchaseWizardModal/);
  assert.match(read('../src/modules/workflows/WorkflowRequestsModule.tsx'), /params\.get\('requestId'\)/);
});

test('buildV2MenuTree renders exact 8 business groups, hides empty groups, and collapses single-child sections', () => {
  const samplePermitted = [
    { id: 'dashboard', title: 'Bảng điều khiển', path: '/admin/dashboard' },
    { id: 'finance', title: 'Tài chính', children: [
      { id: 'fin-tax-decl', title: 'Khai thuế và HTKK', path: '/admin/finance/tax/declaration' },
      { id: 'fin-pur-orders', title: 'Chứng từ mua hàng', path: '/admin/finance/purchasing/orders' },
      { id: 'fin-cash-trx', title: 'Thu, chi tiền', path: '/admin/finance/cash/transactions' },
    ] },
  ];
  const tree = buildV2MenuTree(samplePermitted);
  assert.deepEqual(tree.map((g) => g.title), ['Hôm nay', 'Kinh doanh', 'Tiền và sổ', 'Thuế và hóa đơn']);
  // Single leaf under Hôm nay › Việc của tôi skips redundant folder wrapper
  assert.equal(tree[0].children?.[0]?.path, '/admin/dashboard');
  assert.equal(tree[3].children?.[0]?.path, '/admin/finance/tax/declaration');
  // Empty groups (Nhân sự, Cộng tác, Hệ thống, Kho và tài sản) must be hidden
  assert.equal(tree.some((g) => g.title === 'Nhân sự'), false);

  // AppLauncher supports multi-level V2 tree & searches by M-code / old title
  const launcherEntries = buildLauncherEntries(tree);
  assert.ok(launcherEntries.some((e) => e.path === '/admin/finance/tax/declaration' && e.category === 'Tài chính'));
  assert.ok(launcherEntries.some((e) => e.path === '/admin/finance/purchasing/orders' && e.category === 'Kinh doanh'));
  assert.equal(filterLauncherEntries(launcherEntries, { query: 'M109' })[0]?.path, '/admin/finance/tax/declaration');

  // Web OS Start Menu, MobileBottomNav, GuidedPurchaseWizardModal, and InputEInvoicePanel V2 contracts
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  assert.match(read('../src/os/OsStartMenu.tsx'), /8 khu nghiệp vụ V2/);
  assert.match(read('../src/components/navigation/MobileBottomNav.tsx'), /label:\s*'Hôm nay'/);
  assert.match(read('../src/components/navigation/MobileBottomNav.tsx'), /label:\s*'Thêm'/);
  assert.match(read('../src/components/navigation/MobileBottomNav.tsx'), /label:\s*'Tìm'/);
  assert.match(read('../src/components/navigation/MobileBottomNav.tsx'), /label:\s*'Tất cả'/);
  const wizard = read('../src/modules/finance/GuidedPurchaseWizardModal.tsx');
  assert.match(wizard, /payment_tranches/);
  assert.match(wizard, /attached_done/);
  assert.match(wizard, /draft_saved/);
  assert.match(wizard, /handleExportList02Draft/);
  const einvPanel = read('../src/modules/finance/InputEInvoicePanel.tsx');
  assert.match(einvPanel, /So bản gốc \(INV-02\)/);
  assert.match(einvPanel, /handleUnifiedDrop/);
  // #08 & Page 5: batch queue abort, 4-bucket accounting, history drill-down & XLSX error export
  assert.match(einvPanel, /Dừng hàng chờ/);
  assert.match(einvPanel, /exportBatchErrorsXlsx/);
  assert.match(einvPanel, /Mở lô trước/);
  // #21 PurchasingModule alert refresh retry banner
  assert.match(read('../src/modules/finance/PurchasingModule.tsx'), /retryAlertsEvaluation/);
  // #28 ReportsModule offers both 100-row preview PDF and full all-rows PDF
  assert.match(read('../src/modules/reports/ReportsModule.tsx'), /PDF_FULL/);
  // Page 33 TaxModule 4-track missing-work checklist
  assert.match(read('../src/modules/finance/TaxModule.tsx'), /Kê khai theo việc còn thiếu/);
  // Page 2 & 10 DashboardPage role shortcuts, pin/rename, and isolated practice sandbox
  const dash = read('../src/pages/dashboard/DashboardPage.tsx');
  assert.match(dash, /Thử với mẫu/);
  assert.match(dash, /Ghim lối tắt/);
  assert.match(dash, /practiceMode/);
  // Page 10 Phone-to-desktop camera handoff modal + mobile capture routes
  assert.match(read('../src/components/common/PhoneCameraHandoffModal.tsx'), /Chụp hóa đơn bằng điện thoại/);
  assert.match(read('../src/pages/MobileCapturePage.tsx'), /capture="environment"/);
  assert.match(read('../src/App.tsx'), /\/admin\/mobile-capture/);
  assert.match(read('../src/App.tsx'), /\/employee\/mobile-capture/);
  assert.match(wizard, /practice_home/);
  assert.match(wizard, /PhoneCameraHandoffModal/);
  // Page 2 & 21 Ctrl+K QuickCommandPalette searches M-codes, old titles, AND live records with company/period context
  const palette = read('../src/components/navigation/QuickCommandPalette.tsx');
  assert.match(palette, /getNavigationV2AliasesForPath/);
  assert.match(palette, /quickSearchApi\.search/);
});

