// TT99, Phụ lục II và TT133, hướng dẫn TK 128 và 341.
// Kỳ hạn không làm thay đổi tài khoản nợ gốc của khế ước.
export function loanPrincipalRoot(regime, direction) {
  if (regime !== 'TT99' && regime !== 'TT133') return '';
  if (direction === 'borrow') return '3411';
  return regime === 'TT99' ? '1283' : '1288';
}
