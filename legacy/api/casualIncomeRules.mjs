// Điều 25 TT 111/2013, từ 01/07/2026 áp dụng Điều 50 NĐ 253/2026.
const THRESHOLD_SETS = [
  { from: '2013-09-01', threshold: 2_000_000, verified: true },
  { from: '2026-07-01', threshold: 5_000_000, verified: true },
];
export const RESIDENT_RATE = 0.10;
export const NON_RESIDENT_RATE = 0.20;

const isoDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value || '') && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

export function casualThreshold(paymentDate) {
  return THRESHOLD_SETS.filter((set) => set.from <= paymentDate).at(-1);
}

export function calculateCasualIncomeTax({ amount, paymentDate, residency, commitment, taxCode, requestedWithholding = false }) {
  const value = Number(amount);
  if (!Number.isSafeInteger(value) || value <= 0) throw new Error('Số tiền chi trả phải là số nguyên dương (VND).');
  if (!isoDate(paymentDate)) throw new Error('Ngày chi trả không hợp lệ.');
  if (!['resident', 'non_resident'].includes(residency)) throw new Error('Chọn cá nhân cư trú hoặc không cư trú.');
  const set = casualThreshold(paymentDate);
  const warnings = [];
  if (!set) throw new Error('Chưa có chính sách cho ngày chi trả.');
  if (requestedWithholding && (paymentDate < '2026-07-01' || residency !== 'resident' || commitment || value >= set.threshold)) {
    throw new Error('Chỉ chọn yêu cầu khấu trừ cho cá nhân cư trú nhận dưới 5 triệu từ 01/07/2026, không đồng thời làm cam kết.');
  }
  let rate = 0;
  let basis = '';
  if (residency === 'non_resident') {
    if (commitment) throw new Error('Cá nhân không cư trú không được làm cam kết 08/CK-TNCN.');
    rate = NON_RESIDENT_RATE;
    basis = 'Cá nhân không cư trú: 20% trên thu nhập.';
  } else if (commitment) {
    if (!/^\d{10}$|^\d{12}$/.test(String(taxCode || '').trim())) throw new Error('Cá nhân làm cam kết 08/CK-TNCN phải có mã số thuế (10 số hoặc số định danh 12 số).');
    basis = 'Có cam kết 08/CK-TNCN: tạm thời chưa khấu trừ.';
  } else if (requestedWithholding) {
    rate = RESIDENT_RATE;
    basis = 'Khấu trừ 10% theo yêu cầu của cá nhân (Điều 50 NĐ 253/2026).';
  } else if (value >= set.threshold) {
    rate = RESIDENT_RATE;
    basis = `Cá nhân cư trú, mức trả từ ${set.threshold.toLocaleString('vi-VN')} đồng/lần: khấu trừ 10%.`;
  } else {
    basis = `Mức trả dưới ${set.threshold.toLocaleString('vi-VN')} đồng/lần: không khấu trừ.`;
  }
  const tax = Math.round(value * rate);
  return {
    amount: value, residency, requestedWithholding, commitment: Boolean(commitment), rate, tax, netPayment: value - tax, threshold: set.threshold, basis, warnings,
    // Bút toán gợi ý: chi phí theo số tiền trả, Có 3335 thuế TNCN khấu trừ, Có 111/112 số thực chi.
    journal: [
      { account: '642', debit: value, credit: 0, note: 'Chi phí thuê ngoài (đổi tài khoản theo mục đích)' },
      ...(tax ? [{ account: '3335', debit: 0, credit: tax, note: 'Thuế TNCN đã khấu trừ' }] : []),
      { account: '111', debit: 0, credit: value - tax, note: 'Tiền thực chi (đổi 112 nếu chuyển khoản)' },
    ],
  };
}

// Người có cam kết 08/CK-TNCN mà tổng tiền nhận trong năm vượt mức giảm trừ bản thân cả năm thì cam kết không còn phù hợp.
export function commitmentOverLimit(totalInYear, personalDeductionYear) {
  return totalInYear > personalDeductionYear;
}

export const CASUAL_INCOME_TYPE = 'Tiền công, tiền thù lao (thu nhập vãng lai)';
// Khóa nhận diện một người nhận thu nhập vãng lai: mã số thuế, rồi số định danh, rồi họ tên (viết thường).
export const casualPayeeKey = (item) => String(item.taxCode || item.identityNumber || item.payeeName || '').trim().toLocaleLowerCase('vi-VN');
