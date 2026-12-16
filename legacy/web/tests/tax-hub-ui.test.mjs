import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(path.join(webRoot, rel), 'utf8');

const panels = [
  'src/modules/finance/SePayEInvoicePanel.tsx',
  'src/modules/finance/EInvoiceModule.tsx',
  'src/modules/finance/CashTransactionsModule.tsx',
  'src/modules/finance/CashSettingsModule.tsx',
  'src/modules/finance/TaxDynamicPanels.tsx',
  'src/modules/admin/OpenApiConnectorsPanel.tsx',
  'src/modules/finance/FinanceMasterSelects.tsx',
];

test('All new finance and admin panels follow AGENTS.md UI guardrails (no bold weights, no size=small)', () => {
  for (const rel of panels) {
    const src = read(rel);
    assert.doesNotMatch(src, /fontWeight\s*:\s*['"]?(500|600|700|800|bold)/i, rel);
    assert.doesNotMatch(src, /<(b|strong)\b/i, rel);
    assert.doesNotMatch(src, /size=["']small["']/i, rel);
  }
});

test('Features are placed inside existing ERP pages with zero duplicate menus or redundant TaxHubModule', () => {
  const menu = read('src/data/menuData.tsx');
  assert.doesNotMatch(menu, /fin-tax-hub|\/admin\/finance\/tax\/hub/);
  assert.equal(existsSync(path.join(webRoot, 'src/modules/finance/TaxHubModule.tsx')), false);

  // 1. SePay + Pay2S inside Bank Account add/edit (no standalone BankGatewayPanel or /finance/settings/integrations)
  assert.equal(existsSync(path.join(webRoot, 'src/modules/finance/BankGatewayPanel.tsx')), false);
  const bankMod = read('src/modules/finance/BankAccountsModule.tsx');
  assert.doesNotMatch(bankMod, /BankGatewayPanel/);
  assert.match(bankMod, /integrations\/sepay\/webhook/);
  assert.match(bankMod, /integrations\/pay2s\/webhook/);
  assert.match(bankMod, /webhookAuthMode/);
  assert.doesNotMatch(menu, /\/finance\/settings\/integrations/);
  assert.match(menu, /\/admin\/finance\/settings/);
  assert.doesNotMatch(read('src/components/generic/GenericModulePage.tsx'), /BankGatewayPanel|\/finance\/settings\/integrations/);

  // 2. SePay eInvoice inside E-Invoice Providers, Drafts, List & Lookup
  const einv = read('src/modules/finance/EInvoiceModule.tsx');
  assert.match(einv, /SePayEInvoiceConfigPanel/);
  assert.match(einv, /SyncedEInvoiceQueue/);
  assert.match(einv, /SyncedEInvoiceLookup/);

  // 3. Dynamic Tax Policy in Tax Types & HTKK / Ecosystem in Tax Declaration
  const tax = read('src/modules/finance/TaxModule.tsx');
  assert.match(tax, /TaxPolicyEditorPanel/);
  assert.match(tax, /TaxEcosystemDeclarationPanel/);

  // 4. Foreign vendors & 01/NTNN in Contractor Tax; 05/KK-TNCN XML in PIT Declaration
  assert.match(read('src/modules/finance/ContractorTaxModule.tsx'), /ForeignVendorFctPanel/);
  assert.match(read('src/modules/finance/PitDeclarationModule.tsx'), /05_KK_TNCN/);

  // 5. Open API Connectors in Admin System Settings (/admin/system)
  assert.match(read('src/modules/admin/AdminSystemModule.tsx'), /OpenApiConnectorsPanel/);

  // 6. Clean 12-section Finance navigation & legacy route redirects
  for (const id of [
    'fin-overview', 'fin-cash', 'fin-purchasing', 'fin-sales',
    'fin-einvoice', 'fin-inventory', 'fin-payroll', 'fin-assets-costs',
    'fin-tax', 'fin-general', 'fin-reports', 'fin-settings',
  ]) {
    assert.match(menu, new RegExp(`id:\\s*'${id}'`), id);
  }
  assert.match(read('src/components/generic/GenericModulePage.tsx'), /\/finance\/prepaid/);

  // 7. SePay eInvoice sync-down, SePay file import, issuedWithoutCash warnings, and bank->cash->invoice gate
  assert.match(einv, /Đồng bộ từ SePay/);
  assert.match(einv, /Nhập hóa đơn điện tử từ SePay/);
  assert.match(einv, /importSePayEInvoicesFile/);
  assert.match(einv, /Xuất hóa đơn từ ngân hàng/);
  assert.match(einv, /issued_without_cash/);
  assert.match(einv, /createEInvoiceFromBank/);

  const impHelper = read('src/modules/finance/eInvoiceSepayImport.ts');
  assert.match(impHelper, /parseSePayExportFile/);
  assert.match(impHelper, /parseSePayImportRawRows/);
  assert.match(impHelper, /Hóa đơn gốc/);
  assert.match(impHelper, /Tiền trước CK/);
  assert.match(impHelper, /Tổng thanh toán/);

  const cash = read('src/modules/finance/CashTransactionsModule.tsx');
  assert.match(cash, /Thu chi tự động/);
  assert.match(cash, /getBankCashSyncSummary/);
  assert.match(cash, /getUnpostedBankPreview/);
  assert.match(cash, /Xuất nhanh file Excel/);
  assert.match(cash, /postBankTransactionsToCash/);
  assert.match(cash, /ContextualAlertBanner/);
  assert.match(cash, /reconcileExternalTransactions/);
  assert.match(cash, /\/admin\/finance\/cash\/settings/);

  // 8. Cash & Bank Settings (Thiết lập -> Cài đặt) and zero legacy kiyomc references
  assert.match(menu, /fin-cash-settings-group/);
  assert.match(menu, /\/admin\/finance\/cash\/settings/);
  assert.match(read('src/components/generic/GenericModulePage.tsx'), /CashSettingsModule/);
  const cashSettings = read('src/modules/finance/CashSettingsModule.tsx');
  assert.match(cashSettings, /cash-integrations\/external\/transactions/);
  assert.match(cashSettings, /Quy tắc tự động điền Diễn giải/);
  assert.doesNotMatch(cashSettings, /Cảnh báo thiếu sao kê/);
  assert.doesNotMatch(cash, /Có .*phiếu thu chi ngân hàng chưa có sao kê/);

  // 9. Stage 1 & 2 UI checks: single native Mở Thu chi button (no Liên kết UUID input / duplicate banners), Cấu trúc mã thanh toán lives inside ShopProductsPage (not ShopSourcesPanel), and AlertQuickResolveModal pre-selects all rows with Sửa button
  const banner = read('src/components/ContextualAlertBanner.tsx');
  assert.match(banner, /Mở Thu chi/);
  assert.doesNotMatch(banner, /Mở Thu chi NH/);
  assert.doesNotMatch(banner, />Liên kết</);
  const inspector = read('src/components/DocumentLinkInspectorModal.tsx');
  assert.doesNotMatch(inspector, /Nhập ID hoặc mã phiếu/);
  assert.match(inspector, /Chọn giao dịch hoặc chứng từ cần gắn/);
  const shopPanel = read('src/modules/finance/ShopSourcesPanel.tsx');
  assert.doesNotMatch(shopPanel, /paymentCodePrefix/);
  assert.doesNotMatch(shopPanel, /Cấu trúc mã thanh toán/);
  const shopProductsPage = read('src/modules/finance/ShopProductsPage.tsx');
  assert.match(shopProductsPage, /Cấu trúc mã thanh toán/);
  assert.match(shopProductsPage, /paymentCodePrefix/);
  assert.match(shopProductsPage, /Số nguyên/);
  const alertModal = read('src/components/AlertQuickResolveModal.tsx');
  assert.match(alertModal, /const allIds = \(data\.affectedItems \|\| \[\]\)\.map/);
  assert.match(alertModal, /Sửa/);
  const einvMod = read('src/modules/finance/EInvoiceModule.tsx');
  assert.doesNotMatch(einvMod, /Chưa có Nguồn thu nào dù đã có hóa đơn điện tử/);
});

test('Zero legacy kiyomc.com / KMCNAP hardcoded references in legacy/web/src', () => {
  const hits = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs|css)$/.test(entry.name)) {
        const content = readFileSync(full, 'utf8');
        if (/kiyomc|kmcnap/i.test(content)) {
          hits.push(path.relative(webRoot, full));
        }
      }
    }
  };
  walk(path.join(webRoot, 'src'));
  assert.deepEqual(hits, [], `Legacy kiyomc/kmcnap references found in src: ${hits.join(', ')}`);
});

test('Zero em-dash (U+2014) characters anywhere in legacy/web/src', () => {
  const violations = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs|css)$/.test(entry.name)) {
        const content = readFileSync(full, 'utf8');
        if (content.includes('\u2014')) {
          violations.push(path.relative(webRoot, full));
        }
      }
    }
  };
  walk(path.join(webRoot, 'src'));
  assert.deepEqual(violations, [], `Em-dash (U+2014) is forbidden in src: ${violations.join(', ')}`);
});

test('Zero middle-dot (U+00B7) characters anywhere in legacy/web/src', () => {
  const violations = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx|js|jsx|mjs|css)$/.test(entry.name)) {
        const content = readFileSync(full, 'utf8');
        if (content.includes('\u00B7')) {
          violations.push(path.relative(webRoot, full));
        }
      }
    }
  };
  walk(path.join(webRoot, 'src'));
  assert.deepEqual(violations, [], `Middle-dot (U+00B7) is forbidden in src: ${violations.join(', ')}`);
});
