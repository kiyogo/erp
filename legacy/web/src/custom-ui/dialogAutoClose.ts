export type DialogCommitKind = 'commit' | 'keep_open_commit' | 'delete_commit';
export type DialogButtonActionKind = 'explicit_close' | DialogCommitKind | 'neutral';

export function classifyDialogButtonAction(params: {
  label: string;
  intent?: DialogButtonActionKind;
  type?: string;
  htmlType?: string;
  danger?: boolean;
  isInternalModalOk?: boolean;
}): DialogButtonActionKind {
  // Explicit intent always wins over button label text (changing label must not change close behavior).
  if (params.intent) return params.intent;
  const text = String(params.label || '').trim();
  if (!text) return params.htmlType === 'submit' ? 'commit' : 'neutral';

  // 1. Explicit Close / Cancel buttons always close the dialog immediately
  if (/^(đóng|hủy|hủy bỏ|bỏ qua|thoát|cancel|close)$/i.test(text)) {
    return 'explicit_close';
  }

  // 2. Explicit "Save and Add another" or multi-item step-through actions never auto-close
  if (/lưu\s+và\s+thêm|tạo\s+và\s+thêm|save\s+and\s+add|lưu\s+mục\s+\d+\s*\/\s*\d+\s+và|lưu\s+và\s+sang\s+mục\s+tiếp/i.test(text)) {
    return 'keep_open_commit';
  }

  // 3. Utility, export, filter, navigation, preview, or row-helper buttons never trigger auto-close
  if (
    /(xuất|tải\s|download|sao\s*chép|copy|làm\s*mới|kiểm\s*tra|xem\s|tìm\s*kiếm|lọc|gán\s*nhanh|khôi\s*phục|thêm\s*dòng|xóa\s*hết\s*dòng|tiếp\s*theo|tiếp\s*tục|bước\s*tiếp|quay\s*lại|bỏ\s*chọn|chọn\s*tất\s*cả|chọn\s*trang|chọn\s*tệp|mở\s|hướng\s*dẫn|in\s*phiếu|đính\s*kèm|xử\s*lý|bỏ\s*qua\s*mục)/i.test(text)
  ) {
    return 'neutral';
  }

  // 4. Destructive delete / void confirmation buttons always close after completing
  if (params.danger || /^(xóa|xác\s*nhận\s*xóa|hủy\s*phiếu|thu\s*hồi|gỡ\s*bỏ|delete|remove)\b/i.test(text)) {
    return 'delete_commit';
  }

  // 5. Primary / submit / commit verbs
  if (
    params.isInternalModalOk
    || params.htmlType === 'submit'
    || params.type === 'primary'
    || /^(ghi|lưu|tạo|thêm|cập\s*nhật|xác\s*nhận|phát\s*hành|đồng\s*bộ|hoàn\s*tất|gửi|nộp|duyệt|phê\s*duyệt|áp\s*dụng|nhập\s*sao\s*kê|nhập\s*dữ\s*liệu|đồng\s*ý|chuyển|ok|save|submit|confirm)\b/i.test(text)
  ) {
    return 'commit';
  }

  return 'neutral';
}

export function shouldInterceptDialogClose(params: {
  wasOpen: boolean;
  parentOpen: boolean;
  explicitClose: boolean;
  hasRecentCommit: boolean;
  autoCloseEnabled: boolean;
  hasChildren: boolean;
  disableAutoCloseControl?: boolean;
}): boolean {
  if (params.disableAutoCloseControl) return false;
  if (!params.wasOpen || params.parentOpen) return false;
  if (params.explicitClose) return false;
  if (params.autoCloseEnabled) return false;
  if (!params.hasRecentCommit) return false;
  if (!params.hasChildren) return false;
  return true;
}

export function shouldTriggerDialogAutoClose(params: {
  commitKind: DialogCommitKind;
  threw: boolean;
  hadErrorOrWarning: boolean;
  hadSuccess: boolean;
  autoCloseEnabled: boolean;
  disableAutoCloseControl?: boolean;
}): boolean {
  if (params.disableAutoCloseControl) return false;
  if (params.threw) return false;
  if (params.commitKind !== 'commit') return false;
  if (params.hadErrorOrWarning) return false;
  if (!params.hadSuccess) return false;
  return params.autoCloseEnabled;
}
