import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const readSrc = (relPath) => readFileSync(path.join(webDir, 'src', relPath), 'utf8');

test('AlertQuickResolveModal enforces per-item invoice/document resolution, single Sản phẩm dropdown column, and zero nested modal Form scrollbars', () => {
  const modal = readSrc('components/AlertQuickResolveModal.tsx');
  assert.doesNotMatch(modal, /SHARED_BULK_DIALOG_KINDS/, 'AlertQuickResolveModal must not use blind batch apply-all popups');
  assert.doesNotMatch(modal, /Áp dụng cho \$\{actionQueue\.length\} mục/, 'AlertQuickResolveModal must never allow applying 1 invoice/doc form to all items');
  assert.ok(modal.includes("'Phân loại xử lý'") && modal.includes("'Sản phẩm'"), 'AlertQuickResolveModal must render general Phân loại xử lý column for cash/bank and Sản phẩm column for sales/einvoices');
  assert.ok(modal.includes('reclassify_cash_flow'), 'AlertQuickResolveModal must support universal non-sales / non-purchase reclassification');
  assert.ok(modal.includes('UnifiedShopProductSelect'), 'AlertQuickResolveModal must use single UnifiedShopProductSelect');
  assert.ok(modal.includes('perItemAssignments'), 'Inline Sản phẩm assignment must save per-row assignments directly without a second apply-all popup');
  assert.ok(modal.includes('nativeModalQueue'), 'Multi-item purchase/input-invoice/sales queues must step 1-by-1 through real original module modals');
  assert.ok(modal.includes('nativeDialogRoute'), 'Modal must render native module dialog navigation shortcut');
  assert.ok(modal.includes('Lưu mục ${queueIndex + 1}/${actionQueue.length} và tiếp'), 'Per-item queue must step item by item cleanly');

  for (const rel of [
    'modules/finance/PurchasingModule.tsx',
    'modules/finance/SalesModule.tsx',
    'modules/finance/TradeAdjustmentsModule.tsx',
    'modules/crm/PromotionsModule.tsx',
  ]) {
    const src = readSrc(rel);
    assert.doesNotMatch(src, /<Form[^>]*overflowY:\s*'auto'/, `${rel} must not add a second nested scrollbar on <Form> inside <Modal>`);
  }

  const banner = readSrc('components/ContextualAlertBanner.tsx');
  assert.ok(banner.includes('openBankSync=1&transferType=in'), 'Banner must link directly to Bank Sync modal for bank alerts');
});

test('SalesModule, EInvoiceModule, SePayEInvoicePanel, and CashTransactionsModule enforce single Sản phẩm select, Thu-only Nguồn thu, and valid source flows', () => {
  const salesMod = readSrc('modules/finance/SalesModule.tsx');
  assert.ok(salesMod.includes("title: 'Nguồn thu'"), 'SalesModule table must include Nguồn thu column');
  assert.ok(salesMod.includes("title: 'Hóa đơn ĐT'"), 'SalesModule table must include Hóa đơn ĐT status and action column');
  assert.ok(salesMod.includes('UnifiedShopProductSelect'), 'SalesModule form must render single UnifiedShopProductSelect');
  assert.ok(salesMod.includes("shopId: values.shopId || ''"), 'SalesModule must save shopId on create and update');
  assert.ok(salesMod.includes('createEInvoiceFromSalesDoc'), 'SalesModule must route e-invoice creation through unified createEInvoiceFromSalesDoc');

  const einvMod = readSrc('modules/finance/EInvoiceModule.tsx');
  assert.ok(einvMod.includes('aria-label="Lọc theo Nguồn thu"'), 'EInvoiceModule must filter by Nguồn thu');
  assert.ok(einvMod.includes("title: 'Nguồn thu'"), 'EInvoiceModule table must display Nguồn thu column');
  assert.ok(einvMod.includes('blockingCount'), 'EInvoiceModule pre-issue check must block when blockingCount > 0');
  assert.ok(einvMod.includes('!row.hasShopSource'), 'EInvoiceModule must gate issue action when Nguồn thu is missing');
  assert.ok(einvMod.includes('UnifiedShopProductSelect'), 'EInvoiceModule modals must render single UnifiedShopProductSelect');

  const sepayPanel = readSrc('modules/finance/SePayEInvoicePanel.tsx');
  assert.ok(sepayPanel.includes('aria-label="Lọc theo Nguồn thu"'), 'SePayEInvoicePanel must filter by Nguồn thu');
  assert.ok(sepayPanel.includes('blockingCount'), 'SePayEInvoicePanel batch issue must block on blockingCount > 0');

  const cashMod = readSrc('modules/finance/CashTransactionsModule.tsx');
  assert.ok(cashMod.includes('UnifiedShopProductSelect'), 'CashTransactionsModule must use single UnifiedShopProductSelect');
  assert.ok(cashMod.includes('formatShopSourceLabel'), 'CashTransactionsModule must format Nguồn thu labels without leaking SYS- prefixes');
  assert.ok(salesMod.includes('formatShopSourceLabel') && einvMod.includes('formatShopSourceLabel') && sepayPanel.includes('formatShopSourceLabel'), 'All finance modules must share formatShopSourceLabel');
  assert.ok(salesMod.includes('useDomainEventInvalidation') && sepayPanel.includes('useDomainEventInvalidation'), 'SalesModule and SePayEInvoicePanel must live-refresh on domain events');
  assert.ok(!cashMod.includes('Thu và Chi ngân hàng'), 'Bank Sync dropdown must ONLY offer Thu and Chi (no combined option)');
  assert.ok(!cashMod.includes('tạo nháp HĐĐT khi ghi thu'), 'Bank Sync must not show verbose e-invoice helper sentences');
  assert.ok(!cashMod.includes('Tự động nhận diện nội dung:'), 'Bank Sync must not show verbose automation summary banner');
  assert.ok(cashMod.includes("batchFilters.transferType === 'in' ? [{"), 'Bank Sync must hide Sản phẩm column when transferType is Chi (out)');
  assert.ok(cashMod.includes('bulkShopId'), 'Bulk mapper must include quick product selector for Thu');
  assert.ok(cashMod.includes('openBankSync'), 'CashTransactionsModule must open Bank Sync modal when navigated via ?openBankSync=1');
});

test('AdminTrashModule supports unified multi-select restore/force-purge and obeys normal font weight rules', () => {
  const trash = readSrc('modules/admin/AdminTrashModule.tsx');
  assert.ok(trash.includes('restoreBatch'), 'AdminTrashModule must support batch restore');
  assert.ok(trash.includes('purgeBatch'), 'AdminTrashModule must support batch permanent delete and empty trash');
  assert.ok(trash.includes('Làm trống thùng rác'), 'AdminTrashModule must offer Empty Trash button');
  assert.ok(!/fontWeight:\s*([5-9]\d{2}|['"]bold['"])/.test(trash), 'AdminTrashModule must never use bold font weights');
});

test('OS window content container and action toolbars enforce min-width: 0 and flex-wrap to prevent right-edge clipping', () => {
  const osCss = readSrc('os/os.css');
  assert.ok(osCss.includes('flex: 1 1 0% !important') && osCss.includes('width: auto !important'), 'OS content pane must flex within window width next to sidebar');

  const indexCss = readSrc('index.css');
  assert.ok(indexCss.includes('.ant-pagination-container') && indexCss.includes('flex-wrap: wrap !important'), 'Pagination container must wrap cleanly');

  const contracts = readSrc('modules/hr/ContractsModule.tsx');
  assert.ok(contracts.includes("display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap'"), 'Contracts toolbar must wrap on narrow windows');
});

test('Bank sync dialog opens inline without route jumps, and cross-app OS navigation avoids render-phase window flash', () => {
  const inlineWrapper = readSrc('components/InlineBankCashSyncModal.tsx');
  assert.ok(inlineWrapper.includes('parseBankSyncPresetFromRoute'), 'Inline launcher must export parseBankSyncPresetFromRoute helper');

  for (const rel of [
    'components/ContextualAlertBanner.tsx',
    'components/AlertQuickResolveModal.tsx',
    'components/notification/NotificationDropdown.tsx',
    'os/OsTaskbar.tsx',
  ]) {
    const src = readSrc(rel);
    assert.ok(src.includes('InlineBankCashSyncModal'), `${rel} must render InlineBankCashSyncModal cleanly in place`);
  }

  const host = readSrc('os/WindowRouterHost.tsx');
  assert.ok(host.includes('windowNavigator') && host.includes('Router'), 'WindowRouterHost must intercept cross-app navigation before mutating source window location');

  const store = readSrc('os/osStore.ts');
  assert.ok(store.includes('options?: { replace?: boolean }'), 'osStore.navigateWindow must support history replacement without pushing duplicate entries');

  const purchasing = readSrc('modules/finance/PurchasingModule.tsx');
  const contracts = readSrc('modules/hr/ContractsModule.tsx');
  const sales = readSrc('modules/finance/SalesModule.tsx');
  const cash = readSrc('modules/finance/CashTransactionsModule.tsx');
  assert.equal((purchasing.match(/sp\.get\('openCreate'\) === '1'/g) || []).length, 1, 'PurchasingModule must not duplicate openCreate listener');
  assert.equal((contracts.match(/sp\.get\('openCreate'\) === '1'/g) || []).length, 1, 'ContractsModule must not duplicate openCreate listener');
  assert.ok(purchasing.includes('useLayoutEffect') && contracts.includes('useLayoutEffect') && sales.includes('useLayoutEffect') && cash.includes('useLayoutEffect'), 'Query-param dialog listeners must run in useLayoutEffect before paint');
});
