// Hóa đơn từng phát hành có thể tiếp tục được điều chỉnh hoặc thay thế.
export function hasIssuedInvoiceStatus(status) {
  return ['issued', 'adjusted', 'replaced'].includes(String(status || '').toLowerCase());
}

export function replacesOriginal(row) {
  // Dữ liệu cũ chỉ lưu liên kết đến hóa đơn gốc khi thay thế.
  const type = String(row.adjustment_type || row.adjustmentType || 'replace').trim();
  return type === 'replace' && hasIssuedInvoiceStatus(row.status);
}

export function replacedInvoiceIds(rows) {
  const ids = new Set();
  for (const row of rows) {
    const parent = String(row.parent_einvoice_id || row.parentEinvoiceId || '').trim();
    if (parent && parent !== row.id && replacesOriginal(row)) ids.add(parent);
  }
  return ids;
}

// Nháp thay thế cần theo dõi riêng, không loại hóa đơn gốc khỏi bảng kê.
export function pendingReplacements(rows) {
  return rows.filter(row => row.parent_einvoice_id && row.parent_einvoice_id !== row.id
    && (row.adjustment_type || 'replace') === 'replace'
    && ['draft', 'queued', 'processing', 'failed'].includes(row.status));
}
