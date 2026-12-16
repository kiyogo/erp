import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const readSrc = (relPath) => readFileSync(path.join(webDir, 'src', relPath), 'utf8');

test('AlertQuickResolveModal supports batch shared resolution for cash, sales, purchase, contract, and input invoice dialogs plus native module dialog shortcut', () => {
  const modal = readSrc('components/AlertQuickResolveModal.tsx');
  for (const kind of [
    'create_cash_voucher',
    'create_sales_order',
    'create_purchase_order',
    'create_or_update_contract',
    'create_or_post_input_invoice',
  ]) {
    assert.ok(modal.includes(`'${kind}'`), `${kind} must be enabled in SHARED_BULK_DIALOG_KINDS`);
  }
  assert.ok(modal.includes('nativeDialogRoute'), 'Modal must render native module dialog navigation shortcut');
  assert.ok(modal.includes('Áp dụng cho ${actionQueue.length} mục'), 'Batch mode button must reflect batch apply count');

  const banner = readSrc('components/ContextualAlertBanner.tsx');
  assert.ok(banner.includes('openBankSync=1&transferType=in'), 'Banner must link directly to Bank Sync modal for bank alerts');
});

test('CashTransactionsModule Hạch toán chi tiết & SalesModule expose Nguồn thu selector and deep-link handling', () => {
  const cashMod = readSrc('modules/finance/CashTransactionsModule.tsx');
  assert.ok(cashMod.includes("title: 'Nguồn thu'"), 'Hạch toán chi tiết table must include Nguồn thu column');
  assert.ok(cashMod.includes('bulkShopId'), 'Bulk mapper must include quick Nguồn thu selector');
  assert.ok(cashMod.includes("openBankSync"), 'CashTransactionsModule must open Bank Sync modal when navigated via ?openBankSync=1');

  const salesMod = readSrc('modules/finance/SalesModule.tsx');
  assert.ok(salesMod.includes("title: 'Nguồn thu'"), 'SalesModule table must include Nguồn thu column');
  assert.ok(salesMod.includes('ShopSourceSelect'), 'SalesModule form must render ShopSourceSelect');
  assert.ok(salesMod.includes("shopId: values.shopId || ''"), 'SalesModule must save shopId on create and update');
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
