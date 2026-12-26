// Lệnh đã đối chiếu bổ sung phần tiền ra còn thiếu, không thay đổi dữ liệu ngân hàng gốc.
export function statementWithdrawals(transfers, accountId, transactions) {
  const orders = transfers.filter(t => t.sourceAccountId === accountId && t.withdrawnAt
    && t.executionStatus === 'statement_received' && t.status === 'Đã nhận theo sao kê');
  if (!orders.length) return [];
  const byRef = new Map();
  for (const tx of transactions) {
    if (tx.transfer_type !== 'out') continue;
    for (const ref of new Set([tx.reference_code, tx.provider_tx_id].map(normalizeReference))) {
      if (ref) byRef.set(ref, (byRef.get(ref) || 0) + Number(tx.amount));
    }
  }
  const result = [];
  for (const order of orders) {
    const ref = normalizeReference(order.sourceReference);
    const recorded = byRef.get(ref) || 0;
    const feeRecorded = order.fee > 0 && byRef.get(ref + '-FEE') === order.fee;
    const total = order.amount + order.fee;
    // Có thể nhập sao kê sau khi đã lập lệnh. Ưu tiên dòng thực tế theo đúng mã đơn.
    if (recorded >= total || (recorded && recorded !== order.amount && recorded !== order.fee)) continue;
    const amount = total - recorded - (feeRecorded && recorded !== order.fee ? order.fee : 0);
    if (amount <= 0) continue;
    result.push({
      key: order.key, sourceReference: order.sourceReference, withdrawnAt: order.withdrawnAt,
      intermediary: order.intermediary, amount,
      fee: feeRecorded || (recorded === order.fee && recorded !== order.amount) ? 0 : order.fee,
    });
  }
  return result;
}

function normalizeReference(value) {
  return String(value || '').trim().toUpperCase();
}
