import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  classifyDialogButtonAction,
  shouldInterceptDialogClose,
  shouldTriggerDialogAutoClose,
} from '../src/custom-ui/dialogAutoClose.ts';

const webRoot = fileURLToPath(new URL('..', import.meta.url));

test('classifyDialogButtonAction accurately distinguishes commit, explicit close, keep-open, delete, and utility actions', () => {
  // Primary / commit actions
  assert.equal(classifyDialogButtonAction({ label: 'Ghi 5 phiếu thu chi', type: 'primary' }), 'commit');
  assert.equal(classifyDialogButtonAction({ label: 'Ghi 0 phiếu thu chi', type: 'primary' }), 'commit');
  assert.equal(classifyDialogButtonAction({ label: 'Lưu', htmlType: 'submit' }), 'commit');
  assert.equal(classifyDialogButtonAction({ label: 'Lưu thay đổi', type: 'primary' }), 'commit');
  assert.equal(classifyDialogButtonAction({ label: 'Lưu chế độ tự động' }), 'commit');
  assert.equal(classifyDialogButtonAction({ label: 'Tạo kết nối và cấp API Key', type: 'primary' }), 'commit');
  assert.equal(classifyDialogButtonAction({ label: 'Cập nhật', type: 'primary' }), 'commit');
  assert.equal(classifyDialogButtonAction({ label: 'OK', isInternalModalOk: true }), 'commit');

  // Explicit close buttons ALWAYS close
  assert.equal(classifyDialogButtonAction({ label: 'Đóng' }), 'explicit_close');
  assert.equal(classifyDialogButtonAction({ label: 'Hủy' }), 'explicit_close');
  assert.equal(classifyDialogButtonAction({ label: 'Hủy bỏ' }), 'explicit_close');
  assert.equal(classifyDialogButtonAction({ label: 'Cancel' }), 'explicit_close');

  // Save & add another or multi-item queue step -> never auto-closes
  assert.equal(classifyDialogButtonAction({ label: 'Lưu và thêm', type: 'primary' }), 'keep_open_commit');
  assert.equal(classifyDialogButtonAction({ label: 'Lưu mục 1/10 và tiếp', type: 'primary' }), 'keep_open_commit');

  // Destructive confirmation actions -> delete_commit (never kept open)
  assert.equal(classifyDialogButtonAction({ label: 'Xóa', danger: true }), 'delete_commit');
  assert.equal(classifyDialogButtonAction({ label: 'Xóa tài khoản', danger: true }), 'delete_commit');
  assert.equal(classifyDialogButtonAction({ label: 'Hủy phiếu', danger: true }), 'delete_commit');

  // Utility / navigation / helper / secondary-dialog opener buttons -> neutral (never auto-close)
  assert.equal(classifyDialogButtonAction({ label: 'Xuất nhanh file Excel' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Áp dụng gán nhanh', type: 'primary' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Khôi phục mặc định' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Thêm dòng' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Xóa hết dòng' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Tiếp theo', type: 'primary' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Tiếp tục (4 mục)', type: 'primary' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Xử lý', type: 'primary' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Xử lý lần lượt (10 mục)', type: 'primary' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Chọn tệp tải lên' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Bỏ qua mục này' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Quay lại' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Sao chép' }), 'neutral');
  assert.equal(classifyDialogButtonAction({ label: 'Kiểm tra kết nối' }), 'neutral');
});

test('Modal stack prevents nested dialogs from closing parent dialogs or rendering underneath', () => {
  const uiSrc = readFileSync(path.join(webRoot, 'src/custom-ui/index.tsx'), 'utf8');
  assert.match(uiSrc, /useModalStackEntry/);
  assert.match(uiSrc, /openModalSeqAtStart/);
  assert.match(uiSrc, /coveredByChildModal/);
  const resolveSrc = readFileSync(path.join(webRoot, 'src/components/AlertQuickResolveModal.tsx'), 'utf8');
  assert.match(resolveSrc, /Lưu mục \$\{queueIndex \+ 1\}\/\$\{actionQueue\.length\} và tiếp/);
  assert.doesNotMatch(resolveSrc, /queueIndex \+ 2/);
  assert.match(resolveSrc, /autoCloseAfterSubmit=\{false\}/);
  assert.match(resolveSrc, /baseActionTitle/);

  const themeCss = readFileSync(path.join(webRoot, 'src/custom-ui/theme.css'), 'utf8');
  assert.match(themeCss, /\.ant-modal \.ant-modal-body > \*/);
  assert.match(themeCss, /\.ant-modal \.ant-table-content/);
});

test('shouldTriggerDialogAutoClose honors global setting and blocks closing on error, warning, throw, or keep-open actions', () => {
  assert.equal(
    shouldTriggerDialogAutoClose({
      commitKind: 'commit',
      threw: false,
      hadErrorOrWarning: false,
      hadSuccess: true,
      autoCloseEnabled: true,
    }),
    true,
  );
  assert.equal(
    shouldTriggerDialogAutoClose({
      commitKind: 'commit',
      threw: false,
      hadErrorOrWarning: false,
      hadSuccess: true,
      autoCloseEnabled: false,
    }),
    false,
  );
  assert.equal(
    shouldTriggerDialogAutoClose({
      commitKind: 'commit',
      threw: false,
      hadErrorOrWarning: true,
      hadSuccess: true,
      autoCloseEnabled: true,
    }),
    false,
  );
  assert.equal(
    shouldTriggerDialogAutoClose({
      commitKind: 'commit',
      threw: true,
      hadErrorOrWarning: false,
      hadSuccess: true,
      autoCloseEnabled: true,
    }),
    false,
  );
  assert.equal(
    shouldTriggerDialogAutoClose({
      commitKind: 'keep_open_commit',
      threw: false,
      hadErrorOrWarning: false,
      hadSuccess: true,
      autoCloseEnabled: true,
    }),
    false,
  );
});

test('shouldInterceptDialogClose keeps dialog open after save only when autoCloseEnabled is false and never blocks explicit close or empty modals', () => {
  assert.equal(
    shouldInterceptDialogClose({
      wasOpen: true,
      parentOpen: false,
      explicitClose: false,
      hasRecentCommit: true,
      autoCloseEnabled: false,
      hasChildren: true,
    }),
    true,
  );
  // Explicit close (X / Đóng / Hủy) ALWAYS closes
  assert.equal(
    shouldInterceptDialogClose({
      wasOpen: true,
      parentOpen: false,
      explicitClose: true,
      hasRecentCommit: true,
      autoCloseEnabled: false,
      hasChildren: true,
    }),
    false,
  );
  // Auto-close ON -> never intercepts
  assert.equal(
    shouldInterceptDialogClose({
      wasOpen: true,
      parentOpen: false,
      explicitClose: false,
      hasRecentCommit: true,
      autoCloseEnabled: true,
      hasChildren: true,
    }),
    false,
  );
  // Empty modal body -> never keeps blank modal open
  assert.equal(
    shouldInterceptDialogClose({
      wasOpen: true,
      parentOpen: false,
      explicitClose: false,
      hasRecentCommit: true,
      autoCloseEnabled: false,
      hasChildren: false,
    }),
    false,
  );
  // Confirmation dialogs opting out -> always close
  assert.equal(
    shouldInterceptDialogClose({
      wasOpen: true,
      parentOpen: false,
      explicitClose: false,
      hasRecentCommit: true,
      autoCloseEnabled: false,
      hasChildren: true,
      disableAutoCloseControl: true,
    }),
    false,
  );
});

test('SettingsAppearance exposes dialogAutoCloseMode and adheres to AGENTS.md flat UI standards (no bold weights, no non-standard buttons)', () => {
  const src = readFileSync(path.join(webRoot, 'src/pages/settings/SettingsAppearance.tsx'), 'utf8');
  assert.match(src, /dialogAutoCloseMode/);
  assert.match(src, /Tự động đóng/);
  assert.match(src, /Giữ hộp thoại mở/);
  assert.doesNotMatch(src, /fontWeight:\s*(?:500|600|700|800|['"]bold['"])/);
  assert.doesNotMatch(src, /<(?:b|strong)\b/);
  assert.doesNotMatch(src, /OptionButton/);
});

test('OverviewMetricDeck and InventoryModule keep cards concise and use custom DatePicker for dates', () => {
  const deckSrc = readFileSync(path.join(webRoot, 'src/components/OverviewMetricDeck.tsx'), 'utf8');
  const invSrc = readFileSync(path.join(webRoot, 'src/modules/finance/InventoryModule.tsx'), 'utf8');
  const themeSrc = readFileSync(path.join(webRoot, 'src/custom-ui/theme.css'), 'utf8');
  assert.doesNotMatch(deckSrc, /Cập nhật:\s*\{new Date/);
  assert.doesNotMatch(invSrc, /<input[^>]*type="date"/);
  assert.match(themeSrc, /\.ant-table-wrapper \.ant-table-content[\s\S]*overflow-x:\s*auto/);
});

test('Modal đọc ngữ cảnh hiển thị ở cả trạng thái đóng và mở', () => {
  const source = readFileSync(path.join(webRoot, 'src/custom-ui/index.tsx'), 'utf8');
  const modal = source.slice(source.indexOf('export const Modal: ModalComponent'));
  const earlyReturn = modal.indexOf('if (!shouldRender) return null');
  assert.ok(earlyReturn > 0);
  assert.match(modal.slice(0, earlyReturn), /\busePortalContainer\(\)/);
  assert.doesNotMatch(modal.slice(earlyReturn, modal.indexOf('return createPortal(')), /\buse[A-Z]\w*\(/);
});
