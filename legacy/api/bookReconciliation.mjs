import { assetOriginalCost, isFixedAsset } from './assetRules.mjs';
import { documentKind, documentPostingProblem, extractLinesFromGlEntry } from './ledgerPostingRules.mjs';
import { ledgerBalances } from './misaGapP1Engine.mjs';
import { prepaidRemaining } from './prepaidRules.mjs';
import { computeThreeWayVatReconciliation } from './vatClosingAndReconcile.mjs';

const sum = (rows, value) => rows.reduce((total, row) => total + Math.round(Number(value(row) || 0)), 0);

export function reconcileBooks(reportId, data, today) {
  const { from, to, glEntries, documents, inventoryItems, assets, prepaids } = data;
  const rows = [];
  const through = date => Boolean(date) && date.slice(0, 10) <= to;
  const inPeriod = date => through(date) && date.slice(0, 10) >= from;
  const posted = glEntries.filter(e => through(e.entryDate) && (!e.status || e.status === 'Đã ghi sổ cái'));
  const balance = ledgerBalances(posted);
  const net = prefix => Number(balance(prefix));
  const add = (account, label, ledger, source, note = '', snapshot = false) => {
    const diff = source == null ? null : ledger - source;
    const historical = snapshot && to < today;
    const status = diff == null ? 'Thiếu dữ liệu' : historical ? 'Tham khảo' : diff !== 0 ? 'Chênh lệch' : 'Bằng số';
    rows.push([account, label, ledger, source, diff, status, historical ? 'So với sổ chi tiết hiện tại, chưa có bản lưu cuối kỳ. ' + note : note]);
  };
  if (reportId === 'reconcile_cash_gl' || reportId === 'reconcile_bank_gl') {
    const bank = reportId === 'reconcile_bank_gl';
    const account = bank ? '112' : '111';
    const lines = posted.filter(e => inPeriod(e.entryDate) && e.sourceModule !== 'opening_balance')
      .flatMap(extractLinesFromGlEntry).filter(line => line.account.startsWith(account));
    const transactions = bank
      ? data.statements.filter(s => s.currency === 'VND').flatMap(s => s.lines || []).filter(l => !l.duplicate && inPeriod(l.transactionDate))
      : data.cashVouchers.filter(c => ['petty', 'cash'].includes(c.source) && c.status === 'Đã hoàn thành' && inPeriod(c.transaction_date));
    for (const [type, side] of [['Thu', 'debit'], ['Chi', 'credit']]) {
      const matching = transactions.filter(t => (bank ? t.direction : t.type) === type);
      const source = transactions.length ? sum(matching, t => t.amount) : null;
      add(account, type + (bank ? ' theo sao kê' : ' theo sổ quỹ'), sum(lines, l => l[side]), source,
        bank ? 'Chỉ cộng dòng sao kê VND đã nhập, loại dòng trùng. Kiểm tra đủ tài khoản và ngày.' : 'Chỉ cộng phiếu tiền mặt đã hoàn thành.');
    }
  } else if (reportId === 'reconcile_ar_gl' || reportId === 'reconcile_ap_gl') {
    const sale = reportId === 'reconcile_ar_gl';
    const side = sale ? 'sale' : 'purchase';
    const account = sale ? '131' : '331';
    const docs = documents.filter(d => d.documentType === side && through(d.documentDate) && !documentPostingProblem(d));
    const outstanding = sum(docs, d => (documentKind(d) === side ? 1 : -1) * (d.amount - d.paidAmount));
    add(account, sale ? 'Phải thu thuần' : 'Phải trả thuần', sale ? net(account) : -net(account), docs.length ? outstanding : null,
      'Dựa trên đơn đủ điều kiện ghi sổ và số đã thanh toán. Đối chiếu riêng ứng trước và hóa đơn ghi trực tiếp.', true);
  } else if (reportId === 'reconcile_inv_gl') {
    const stock = inventoryItems.filter(i => !/công cụ|ccdc|dịch vụ/i.test(i.categoryType || ''));
    const value = sum(stock, i => i.lots?.length ? sum(i.lots, lot => lot.quantity * lot.unitCost)
      : (i.stockQty ?? i.stock ?? 0) * (i.unitPrice ?? i.costPrice ?? 0));
    add('152, 155, 156', 'Giá trị tồn kho', net('152') + net('155') + net('156'), stock.length ? value : null,
      'Theo giá vốn lô hoặc đơn giá vốn danh mục. Không bao gồm công cụ và dịch vụ.', true);
  } else if (reportId === 'reconcile_fa_gl') {
    const fixed = assets.filter(a => isFixedAsset(a) && a.status !== 'Đã thanh lý' && (!a.inUseDate || through(a.inUseDate)));
    const accounts = data.accountingRegime === 'TT133'
      ? [['2111', 'hữu hình'], ['2112', 'thuê tài chính'], ['2113', 'vô hình']]
      : [['211', 'hữu hình'], ['212', 'thuê tài chính'], ['213', 'vô hình']];
    for (const [account, kind] of accounts) {
      const items = fixed.filter(a => a.assetClass === 'Tài sản cố định ' + kind);
      if (kind === 'hữu hình' || items.length || net(account)) {
        add(account, 'Nguyên giá ' + kind, net(account), items.length ? sum(items, assetOriginalCost) : null,
          'Chỉ cộng thẻ đã xác định loại tài sản. Kiểm tra thẻ cũ chưa phân loại.', true);
      }
    }
    add('214', 'Hao mòn lũy kế', -net('214') + net('2147'), fixed.length ? sum(fixed, a => a.accumulatedDepreciation) : null,
      'Đối chiếu thêm bút toán ghi giảm tài sản.', true);
  } else if (reportId === 'reconcile_242_gl') {
    add('242', 'Chi phí chờ phân bổ', net('242'), prepaids.length ? sum(prepaids, prepaidRemaining) : null,
      'Theo bảng PB-242. Kiểm tra ngày bắt đầu và lịch phân bổ từng thẻ.', true);
  } else if (reportId === 'reconcile_vat_einvoice') {
    const { output } = computeThreeWayVatReconciliation({ from, to, glEntries, outputInvoices: data.outputEInvoices });
    add('33311', 'Thuế GTGT đầu ra', output.ledger.vatAmount, output.portal.count ? output.portal.vatAmount : null,
      `${output.portal.count} hóa đơn hiệu lực trong ERP. Không bao gồm nộp thuế và kết chuyển.`);
  }
  return { headers: ['Tài khoản', 'Chỉ tiêu', 'Sổ Cái', 'Sổ chi tiết', 'Sổ Cái trừ chi tiết', 'Trạng thái', 'Phạm vi'], rows };
}
