// TT99, Phụ lục II và TT133, hướng dẫn TK 128 và 341.
// Kỳ hạn không làm thay đổi tài khoản nợ gốc của khế ước.
export function loanPrincipalRoot(regime, direction) {
  if (regime !== 'TT99' && regime !== 'TT133') return '';
  if (direction === 'borrow') return '3411';
  return regime === 'TT99' ? '1283' : '1288';
}

// Events belong to one loan. The server validates whole VND and caps principal
// at the contract amount. Never infer a drawdown allocation from due-date order.
export function loanPositionAt(loan, events, asOfDate) {
  let schedules = loan.loanSchedules || [];
  const adjustments = loan.loanScheduleAdjustments || [];
  for (let i = adjustments.length - 1; i >= 0; i--) {
    if (adjustments[i].effectiveDate > asOfDate) schedules = adjustments[i].previousSchedules || [];
  }

  const paid = new Map();
  let drawn = 0;
  let repaid = 0;
  let interestPaid = 0;
  for (const event of events) {
    if (!event || event.status === 'Đã hủy' || event.eventDate > asOfDate) continue;
    const type = event.eventType || event.type;
    if (type === 'disbursement') drawn += Number(event.principalAmount ?? event.amount ?? 0);
    if (type !== 'repayment') continue;
    const principal = Number(event.principalAmount || 0);
    const interest = Number(event.interestAmount || 0);
    repaid += principal;
    interestPaid += interest;
    const amounts = paid.get(event.scheduleKey) || { principal: 0, interest: 0 };
    amounts.principal += principal;
    amounts.interest += interest;
    paid.set(event.scheduleKey, amounts);
  }

  const outstanding = Math.max(0, drawn - repaid);
  const balance = { drawn, repaid, interestPaid, outstanding };
  if (!schedules.length) {
    return { ...balance, dues: [{ dueDate: loan.dueDate, principalDue: outstanding, interestDue: null, status: 'Chưa lập lịch hợp đồng' }] };
  }

  const dues = schedules.map(row => {
    const payment = paid.get(row.key);
    paid.delete(row.key);
    const principalDue = Number(row.principalAmount || 0) - (payment?.principal || 0);
    const interestDue = Number(row.interestAmount || 0) - (payment?.interest || 0);
    const status = !principalDue && !interestDue ? 'Đã thanh toán' : row.dueDate < asOfDate ? 'Quá hạn' : 'Chưa đến hạn';
    return { dueDate: row.dueDate, principalDue, interestDue, status };
  });
  if (!drawn || paid.size || dues.some(row => row.principalDue < 0 || row.interestDue < 0)
      || dues.reduce((sum, row) => sum + row.principalDue, 0) !== outstanding) {
    // A contract schedule for the full amount cannot identify which instalment
    // includes a partial draw. Retain the actual balance for GL reconciliation.
    return { ...balance, dues: [{ dueDate: '', principalDue: outstanding, interestDue: null,
      status: !drawn && !repaid ? 'Chưa giải ngân' : 'Cần đối chiếu lịch trả nợ' }] };
  }
  return { ...balance, dues };
}
