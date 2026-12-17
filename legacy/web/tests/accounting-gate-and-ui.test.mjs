import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const readSrc = (rel) => readFileSync(path.join(webDir, 'src', rel), 'utf8');

test('Finance entry enforces mandatory accounting profile gate and auto-opens fix dialogs on 409/422 prerequisite errors', () => {
  const genericSrc = readSrc('components/generic/GenericModulePage.tsx');
  assert.match(genericSrc, /FinanceAccountingProfileGuard/);
  assert.match(genericSrc, /isFinanceGateRoute/);

  const gateSrc = readSrc('components/AccountingProfileGateModal.tsx');
  assert.match(gateSrc, /COMPANY_SIZE_OPTIONS/);
  assert.match(gateSrc, /Nghị định 80\/2021\/NĐ-CP/);
  assert.match(gateSrc, /PREREQUISITE_REPAIR_EVENT/);
  assert.match(gateSrc, /normalizeVatMethodValue/);
  assert.match(gateSrc, /normalizeCitMethodValue/);
  assert.match(gateSrc, /width=\{900\}/);
  assert.doesNotMatch(gateSrc, /gridTemplateColumns:\s*'1fr 1fr'/);

  const axiosSrc = readSrc('api/axios.ts');
  assert.match(axiosSrc, /kiyovn:open-accounting-profile-gate/);
  assert.match(axiosSrc, /kiyovn:open-prerequisite-repair/);
  assert.match(axiosSrc, /Cần hoàn tất Hồ sơ kế toán/);
});

test('LiveTransformSvgPreview renders non-selectable img with zoom lightbox and modal tables stretch edge-to-edge', () => {
  const sceneSrc = readSrc('components/common/HelpVisualScene.tsx');
  assert.match(sceneSrc, /data:image\/svg\+xml;charset=utf-8/);
  assert.match(sceneSrc, /userSelect:\s*'none'/);
  assert.match(sceneSrc, /Xem ảnh minh họa/);

  const alertModalSrc = readSrc('components/AlertQuickResolveModal.tsx');
  assert.match(alertModalSrc, /modal-edge-to-edge/);

  const bannerSrc = readSrc('components/ContextualAlertBanner.tsx');
  assert.match(bannerSrc, /modal-edge-to-edge/);

  const cashSrc = readSrc('modules/finance/CashTransactionsModule.tsx');
  assert.match(cashSrc, /modal-edge-to-edge/);

  const docLinkSrc = readSrc('components/DocumentLinkInspectorModal.tsx');
  assert.match(docLinkSrc, /modal-edge-to-edge/);

  const themeCss = readSrc('custom-ui/theme.css');
  assert.match(themeCss, /margin-left:\s*calc\(var\(--modal-pad-x,\s*22px\)\s*\*\s*-1\)\s*!important/);
  assert.match(themeCss, /padding-left:\s*var\(--modal-pad-x,\s*22px\)\s*!important/);
});
