// Dự toán chỉ nhận đồng nguyên. Không chuyển chuỗi có dấu phân nhóm qua số thập phân.
export function proposalAmount(value) {
  if (value == null || value === '') return 0;
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const raw = String(value).trim().replace(/\s*(?:đ|₫|vnd)$/iu, '').replace(/[\u00a0\u202f]/g, ' ');
  if (!/^(?:\d+|\d{1,3}([., ])\d{3}(?:\1\d{3})*)$/.test(raw)) return null;
  const amount = Number(raw.replace(/[., ]/g, ''));
  return Number.isSafeInteger(amount) && amount <= 1_000_000_000_000 ? amount : null;
}
