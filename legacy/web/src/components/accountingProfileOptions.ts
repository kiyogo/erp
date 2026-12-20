import { allowedAccountingRegimes } from '../../../shared/finance-periods.mjs';

export const COMPANY_SIZE_OPTIONS = [
  { value: 'micro', label: 'Siêu nhỏ' },
  { value: 'small', label: 'Nhỏ' },
  { value: 'medium', label: 'Vừa' },
  { value: 'large', label: 'Lớn' },
  { value: 'not_applicable', label: 'Không áp dụng quy mô doanh nghiệp nhỏ và vừa' },
];

const labels = {
  TT99: 'Thông tư 99/2025/TT-BTC',
  TT133: 'Thông tư 133/2016/TT-BTC',
  TT132: 'Thông tư 132/2018/TT-BTC (kỳ bắt đầu trước 01/07/2026)',
  TT58: 'Thông tư 58/2026/TT-BTC (kỳ bắt đầu từ 01/07/2026)',
  TT24: 'Thông tư 24/2017/TT-BTC (kỳ bắt đầu trước 01/01/2025)',
  TT71: 'Thông tư 71/2024/TT-BTC (kỳ bắt đầu từ 01/01/2025)',
  TT152: 'Thông tư 152/2025/TT-BTC (hộ kinh doanh, cá nhân kinh doanh)',
  other: 'Chế độ khác / đặc thù',
};

export function accountingRegimeOptions(profile: Parameters<typeof allowedAccountingRegimes>[0]) {
  return allowedAccountingRegimes(profile).map(value => ({ value, label: labels[value] }));
}
