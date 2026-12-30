import { isValidYearMonth, monthDateRange } from '../shared/finance-periods.mjs';
import { extractLinesFromGlEntry } from './ledgerPostingRules.mjs';
import { loadPrepaids, prepaidAuditIssues } from './prepaidRules.mjs';
import { replacedInvoiceIds } from './invoiceLifecycle.mjs';
import { isFixedAsset } from './assetRules.mjs';
import { evaluateAccountingCompiler } from './accountingCompiler.mjs';
import crypto from 'node:crypto';
import { resolveNonCashThreshold } from './taxPolicyEngine.mjs';

const SETTING_PERIOD_LOCKS = 'finance_period_locks_v1';
const SETTING_AUDIT_IGNORES = 'finance_audit_ignores_v1';

function parseJsonSafe(raw, fallback) {
  if (!raw) return fallback;
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(String(raw));
  } catch {
    return fallback;
  }
}

export function vietnamNowIso(nowDate = new Date()) {
  const vnMs = nowDate.getTime() + 7 * 60 * 60 * 1000;
  return new Date(vnMs).toISOString().replace('Z', '+07:00');
}

export function extractYearMonth(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(String(dateStr || '').trim());
  return m ? `${m[1]}-${m[2]}` : '';
}

export { isValidYearMonth, monthDateRange };

export function listYearMonthsUpTo(targetYm) {
  if (!isValidYearMonth(targetYm)) return [];
  const [yStr, mStr] = targetYm.split('-');
  const m = Number(mStr);
  const out = [];
  for (let i = 1; i <= m; i += 1) {
    out.push(`${yStr}-${String(i).padStart(2, '0')}`);
  }
  return out;
}

export async function getPeriodLocksMap(db) {
  const row = await db.prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?').get(SETTING_PERIOD_LOCKS);
  const parsed = parseJsonSafe(row?.setting_value, {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

export async function savePeriodLocksMap(db, locksMap, nowIsoFn = () => new Date().toISOString()) {
  const ts = nowIsoFn();
  const payload = JSON.stringify(locksMap || {});
  const existing = await db.prepare('SELECT setting_key FROM system_settings WHERE setting_key = ?').get(SETTING_PERIOD_LOCKS);
  if (existing) {
    await db.prepare('UPDATE system_settings SET setting_value = ?, updated_at = ? WHERE setting_key = ?').run(payload, ts, SETTING_PERIOD_LOCKS);
  } else {
    await db.prepare('INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)').run(SETTING_PERIOD_LOCKS, payload, ts);
  }
  return locksMap;
}

export async function getAuditIgnoresMap(db) {
  const row = await db.prepare('SELECT setting_value FROM system_settings WHERE setting_key = ?').get(SETTING_AUDIT_IGNORES);
  const parsed = parseJsonSafe(row?.setting_value, {});
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

export async function saveAuditIgnoresMap(db, ignoresMap, nowIsoFn = () => new Date().toISOString()) {
  const ts = nowIsoFn();
  const payload = JSON.stringify(ignoresMap || {});
  const existing = await db.prepare('SELECT setting_key FROM system_settings WHERE setting_key = ?').get(SETTING_AUDIT_IGNORES);
  if (existing) {
    await db.prepare('UPDATE system_settings SET setting_value = ?, updated_at = ? WHERE setting_key = ?').run(payload, ts, SETTING_AUDIT_IGNORES);
  } else {
    await db.prepare('INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES (?, ?, ?)').run(SETTING_AUDIT_IGNORES, payload, ts);
  }
  return ignoresMap;
}

/**
 * Evaluates whether an accounting date is allowed under 2-tier period locks.
 * Supports:
 * - soft lock: ADMIN / Chief Accountant can still post (returns softLockOverride: true for audit trail), others blocked
 * - hard lock: strictly blocked for everyone unless tempUnlockUntil is currently active
 * - tempUnlockUntil: automatically relocks once current time passes tempUnlockUntil
 */
export function evaluatePeriodLockStatus(entryDate, locksMap, actor = null, nowDate = new Date()) {
  const ym = extractYearMonth(entryDate);
  if (!ym) return { allowed: true, month: '', status: 'open' };
  const lock = locksMap && typeof locksMap === 'object' ? locksMap[ym] : null;
  if (!lock || (lock.level !== 'soft' && lock.level !== 'hard')) {
    return { allowed: true, month: ym, status: 'open' };
  }
  const nowMs = nowDate.getTime();
  if (lock.tempUnlockUntil) {
    const expMs = Date.parse(lock.tempUnlockUntil);
    if (Number.isFinite(expMs) && nowMs < expMs) {
      return {
        allowed: true,
        month: ym,
        status: 'temp_unlocked',
        level: lock.level,
        viaTempUnlock: true,
        tempUnlockUntil: lock.tempUnlockUntil,
      };
    }
  }
  if (lock.level === 'hard') {
    return {
      allowed: false,
      month: ym,
      status: 'hard_locked',
      level: 'hard',
      code: 'HARD_LOCKED',
      message: `Kỳ kế toán ${ym} đã khóa cứng. Hãy dùng chức năng Mở khóa tạm hoặc Mở khóa kỳ trước khi ghi nhận chứng từ.`,
    };
  }
  const roleUpper = String(actor?.role || '').toUpperCase();
  const canOverrideSoft = roleUpper === 'ADMIN' || Boolean(actor?.canOverrideSoftLock);
  if (canOverrideSoft) {
    return {
      allowed: true,
      month: ym,
      status: 'soft_locked',
      level: 'soft',
      softLockOverride: true,
      warning: `Kỳ ${ym} đang khóa mềm; thao tác của quản trị viên được ghi nhận vào nhật ký kiểm toán.`,
    };
  }
  return {
    allowed: false,
    month: ym,
    status: 'soft_locked',
    level: 'soft',
    code: 'SOFT_LOCKED',
    message: `Kỳ kế toán ${ym} đang khóa mềm. Chỉ Quản trị viên hoặc Kế toán trưởng mới được phép điều chỉnh.`,
  };
}

export function serializePeriodLocksForYear(year, locksMap, nowDate = new Date()) {
  const safeYear = /^\d{4}$/.test(String(year || '')) ? String(year) : String(new Date().getFullYear());
  const nowMs = nowDate.getTime();
  const months = [];
  for (let m = 1; m <= 12; m += 1) {
    const ym = `${safeYear}-${String(m).padStart(2, '0')}`;
    const lock = locksMap?.[ym] || null;
    let effectiveStatus = 'open';
    let tempUnlockActive = false;
    let remainingMinutes = 0;
    if (lock && (lock.level === 'soft' || lock.level === 'hard')) {
      const expMs = lock.tempUnlockUntil ? Date.parse(lock.tempUnlockUntil) : NaN;
      if (Number.isFinite(expMs) && nowMs < expMs) {
        effectiveStatus = 'temp_unlocked';
        tempUnlockActive = true;
        remainingMinutes = Math.max(1, Math.ceil((expMs - nowMs) / 60000));
      } else {
        effectiveStatus = lock.level === 'hard' ? 'hard_locked' : 'soft_locked';
      }
    }
    months.push({
      month: ym,
      label: `Tháng ${String(m).padStart(2, '0')}/${safeYear}`,
      level: lock?.level || 'open',
      effectiveStatus,
      lockedAt: lock?.lockedAt || '',
      lockedBy: lock?.lockedBy || '',
      note: lock?.note || '',
      tempUnlockActive,
      tempUnlockUntil: tempUnlockActive ? lock.tempUnlockUntil : '',
      tempUnlockReason: tempUnlockActive ? (lock.tempUnlockReason || '') : '',
      tempUnlockBy: tempUnlockActive ? (lock.tempUnlockBy || '') : '',
      remainingMinutes,
      historyCount: Array.isArray(lock?.history) ? lock.history.length : 0,
      lastHistory: Array.isArray(lock?.history) && lock.history.length > 0 ? lock.history[0] : null,
    });
  }
  return {
    year: safeYear,
    serverVietnamTime: vietnamNowIso(nowDate),
    months,
  };
}

function makeFingerprint(items) {
  return crypto.createHash('sha1').update(JSON.stringify(items || [])).digest('hex').slice(0, 16);
}

function isNonCashPaymentMethod(method) {
  const m = String(method || '').toLowerCase();
  if (!m) return false;
  return /chuyển khoản|ngân hàng|ck|bank|ủy nhiệm chi|unc|thẻ|ví điện tử|bù trừ/.test(m) && !/^tiền mặt$|^tm$/.test(m.trim());
}

/**
 * 25-rule pre-close accounting audit engine aligned with TT99/TT133 and 2025-2026 Vietnam tax law.
 */
export async function runAccountingBooksAudit(db, opts = {}) {
  const rawPeriod = String(opts.period || '').trim();
  let periodLabel = rawPeriod;
  let from = '';
  let to = '';
  if (isValidYearMonth(rawPeriod)) {
    const r = monthDateRange(rawPeriod);
    from = r.from;
    to = r.to;
  } else if (/^\d{4}$/.test(rawPeriod)) {
    from = `${rawPeriod}-01-01`;
    to = `${rawPeriod}-12-31`;
  } else {
    const vnToday = vietnamNowIso().slice(0, 10);
    periodLabel = vnToday.slice(0, 7);
    const r = monthDateRange(periodLabel);
    from = r.from;
    to = r.to;
  }

  const inRange = (dateStr) => {
    const d = String(dateStr || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    return d >= from && d <= to;
  };
  const upToEnd = (dateStr) => {
    const d = String(dateStr || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
    return d <= to;
  };

  // Load real tables safely
  const loadScope = async (scope) => {
    try {
      const rows = await db.prepare('SELECT id, record_key, payload_json FROM collection_records WHERE scope = ?').all(scope);
      return rows.map((r) => ({ ...parseJsonSafe(r.payload_json, {}), _id: r.id, _key: r.record_key }));
    } catch {
      return [];
    }
  };

  const loadTable = async (sql, params = []) => {
    try {
      return await db.prepare(sql).all(...params);
    } catch {
      return [];
    }
  };

  const [
    glAll,
    financeDocsAll,
    inventoryProducts,
    prepaidAll,
    assetsAll,
    bankTxAll,
    einvoicesAll,
    inputEinvoicesAll,
    cashTxTable,
    bankAccRows,
    ignoresMap,
  ] = await Promise.all([
    loadScope('finance_general_ledger'),
    loadTable('SELECT * FROM finance_documents'),
    loadScope('finance_inventory'),
    loadPrepaids(db),
    loadScope('asset_items'),
    loadTable('SELECT * FROM tax_hub_bank_transactions'),
    loadTable('SELECT * FROM tax_hub_einvoices'),
    loadTable('SELECT * FROM finance_input_einvoices'),
    loadTable('SELECT * FROM finance_cash_transactions'),
    loadTable('SELECT id, bank_name, ledger_account_code FROM finance_bank_accounts'),
    getAuditIgnoresMap(db),
  ]);
  const mapFinanceDocRow = (d) => ({
    _id: d.id,
    _key: d.id,
    id: d.id,
    code: d.code,
    documentNumber: d.code,
    documentType: d.document_type,
    subtype: d.subtype,
    partnerName: d.partner_name,
    taxCode: d.tax_code,
    documentDate: d.document_date,
    date: d.document_date,
    dueDate: d.due_date,
    amount: Number(d.amount || 0),
    totalAmount: Number(d.amount || 0),
    finalAmount: Number(d.amount || 0),
    vatAmount: Number(d.vat_amount || 0),
    paidAmount: Number(d.paid_amount || 0),
    remainingAmount: Math.max(0, Number(d.amount || 0) - Number(d.paid_amount || 0)),
    status: d.status,
    bankVoucherId: d.bank_tx_id || '',
  });
  const salesDocsAll = financeDocsAll.filter((d) => d.document_type === 'sale').map(mapFinanceDocRow);
  const purchaseDocsAll = financeDocsAll.filter((d) => d.document_type === 'purchase').map(mapFinanceDocRow);
  const cashDocsAll = [];

  const postedGlAll = glAll.filter((e) => !e.status || e.status === 'Đã ghi sổ cái');
  const periodGl = postedGlAll.filter((e) => inRange(e.entryDate));
  const cumulativeGl = postedGlAll.filter((e) => upToEnd(e.entryDate));

  // Build account balances up to `to`
  const accTotals = new Map();
  const addAcc = (code, dr, cr) => {
    const cur = accTotals.get(code) || { debit: 0, credit: 0 };
    cur.debit += dr;
    cur.credit += cr;
    accTotals.set(code, cur);
  };
  for (const e of cumulativeGl) {
    for (const l of extractLinesFromGlEntry(e)) {
      if (l.account) addAcc(l.account, l.debit, l.credit);
    }
  }
  const sumPrefixNetDebit = (prefixes) => {
    let net = 0;
    for (const [code, val] of accTotals.entries()) {
      if (prefixes.some((p) => code.startsWith(p))) net += val.debit - val.credit;
    }
    return Math.round(net);
  };

  const rules = [];
  const pushRule = ({ code, title, category, severity, issues, linkPath, guidance }) => {
    const issueList = Array.isArray(issues) ? issues : [];
    const count = issueList.length;
    const fp = makeFingerprint(issueList.slice(0, 50));
    const ignoreKey = `${periodLabel}:${code}`;
    const ignoreRec = ignoresMap?.[ignoreKey] || null;
    const isIgnored = Boolean(count > 0 && ignoreRec && ignoreRec.fingerprint === fp);
    rules.push({
      code,
      title,
      category,
      severity,
      effectiveStatus: count === 0 ? 'passed' : (isIgnored ? 'ignored' : severity),
      issueCount: count,
      fingerprint: fp,
      ignored: isIgnored,
      ignoreReason: isIgnored ? ignoreRec.reason : '',
      ignoredBy: isIgnored ? ignoreRec.ignoredBy : '',
      ignoredAt: isIgnored ? ignoreRec.ignoredAt : '',
      linkPath: linkPath || '/admin/finance/general/other',
      guidance: guidance || '',
      samples: issueList.slice(0, 15),
    });
  };

  // R01: Unbalanced GL entries
  const r01 = [];
  const r02 = [];
  const r03 = [];
  const r04 = [];
  const validAccRe = /^\d{3,6}(?:\.\d{1,4})?$/;
  let totalPeriodDr = 0;
  let totalPeriodCr = 0;
  for (const e of periodGl) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.entryDate || '').slice(0, 10))) {
      r04.push({ ref: e.voucherCode || e.key, detail: 'Thiếu hoặc sai định dạng ngày hạch toán' });
    }
    const lines = extractLinesFromGlEntry(e);
    let dr = 0;
    let cr = 0;
    for (const l of lines) {
      dr += Math.round(l.debit * 100);
      cr += Math.round(l.credit * 100);
      if (!l.account || !validAccRe.test(l.account)) {
        r02.push({ ref: e.voucherCode || e.key, detail: `Tài khoản không hợp lệ: "${l.account || '(trống)'}"` });
      }
      if (l.debit < 0 || l.credit < 0 || (l.debit === 0 && l.credit === 0)) {
        r03.push({ ref: e.voucherCode || e.key, detail: `Dòng TK ${l.account} có số tiền âm hoặc bằng 0` });
      }
    }
    totalPeriodDr += dr;
    totalPeriodCr += cr;
    if (dr !== cr || dr <= 0) {
      r01.push({ ref: e.voucherCode || e.key, detail: `Tổng Nợ ${(dr / 100).toLocaleString('vi-VN')} ≠ Tổng Có ${(cr / 100).toLocaleString('vi-VN')}` });
    }
  }
  pushRule({ code: 'R01_GL_UNBALANCED_ENTRY', title: 'Bút toán Sổ Cái lệch tổng Nợ và tổng Có', category: 'Sổ Cái', severity: 'error', issues: r01, linkPath: '/admin/finance/general/other', guidance: 'Điều chỉnh hoặc lập bút toán đảo để cân Nợ = Có.' });
  pushRule({ code: 'R02_GL_INVALID_ACCOUNT', title: 'Dòng hạch toán dùng mã tài khoản không hợp lệ', category: 'Sổ Cái', severity: 'error', issues: r02, linkPath: '/admin/finance/general/other', guidance: 'Cập nhật đúng mã tài khoản theo hệ thống tài khoản đang áp dụng.' });
  pushRule({ code: 'R03_GL_NEGATIVE_AMOUNT', title: 'Dòng hạch toán có số tiền âm hoặc bằng 0', category: 'Sổ Cái', severity: 'error', issues: r03, linkPath: '/admin/finance/general/other', guidance: 'Kiểm tra và loại bỏ các dòng phát sinh âm hoặc bằng 0.' });
  pushRule({ code: 'R04_GL_MISSING_DATE', title: 'Bút toán Sổ Cái thiếu ngày hạch toán', category: 'Sổ Cái', severity: 'error', issues: r04, linkPath: '/admin/finance/general/other', guidance: 'Bổ sung ngày hạch toán chuẩn YYYY-MM-DD.' });

  // R05: Trial balance check
  const r05 = totalPeriodDr !== totalPeriodCr
    ? [{ ref: periodLabel, detail: `Tổng phát sinh Nợ ${(totalPeriodDr / 100).toLocaleString('vi-VN')} ₫ ≠ Tổng Có ${(totalPeriodCr / 100).toLocaleString('vi-VN')} ₫` }]
    : [];
  pushRule({ code: 'R05_GL_TRIAL_BALANCE', title: 'Bảng cân đối phát sinh trong kỳ không cân', category: 'Sổ Cái', severity: 'error', issues: r05, linkPath: '/admin/finance/general/statements', guidance: 'Rà soát các bút toán lệch ở quy tắc R01.' });

  // R06: Cumulative balance equation
  let cumDr = 0;
  let cumCr = 0;
  for (const val of accTotals.values()) {
    cumDr += Math.round(val.debit * 100);
    cumCr += Math.round(val.credit * 100);
  }
  const r06 = cumDr !== cumCr
    ? [{ ref: periodLabel, detail: `Lũy kế Nợ ${(cumDr / 100).toLocaleString('vi-VN')} ₫ ≠ Lũy kế Có ${(cumCr / 100).toLocaleString('vi-VN')} ₫` }]
    : [];
  pushRule({ code: 'R06_BS_BALANCE_EQUATION', title: 'Cân đối lũy kế Tài sản và Nguồn vốn lệch', category: 'Báo cáo tài chính', severity: 'error', issues: r06, linkPath: '/admin/finance/general/statements', guidance: 'Kiểm tra số dư đầu kỳ và các bút toán lũy kế đến cuối kỳ.' });

  // R07 & R08: Negative cash (111) and bank (112)
  const bal111 = sumPrefixNetDebit(['111']);
  const bal112 = sumPrefixNetDebit(['112']);
  pushRule({
    code: 'R07_CASH_NEGATIVE_BALANCE',
    title: 'Quỹ tiền mặt (TK 111) âm cuối kỳ',
    category: 'Tiền và Ngân hàng',
    severity: 'block',
    issues: bal111 < 0 ? [{ ref: 'TK 111', detail: `Số dư cuối kỳ âm: ${bal111.toLocaleString('vi-VN')} ₫` }] : [],
    linkPath: '/admin/finance/cash/transactions',
    guidance: 'Kiểm tra số dư đầu kỳ tiền mặt, phiếu thu bổ sung hoặc kiểm kê quỹ.',
  });
  pushRule({
    code: 'R08_BANK_NEGATIVE_BALANCE',
    title: 'Tiền gửi ngân hàng (TK 112) âm cuối kỳ',
    category: 'Tiền và Ngân hàng',
    severity: 'block',
    issues: bal112 < 0 ? [{ ref: 'TK 112', detail: `Số dư cuối kỳ âm: ${bal112.toLocaleString('vi-VN')} ₫` }] : [],
    linkPath: '/admin/finance/cash/bank/accounts',
    guidance: 'Đối chiếu sao kê ngân hàng và kiểm tra số dư đầu kỳ tài khoản ngân hàng.',
  });

  // R09: Unposted bank statement transactions in period
  const allCashMerged = [...cashTxTable, ...cashDocsAll];
  const postedBankIds = new Set();
  for (const c of allCashMerged) {
    if (String(c.status || '') === 'Đã hủy') continue;
    const bId = String(c.bank_tx_id || c.bankTxId || '').trim();
    if (bId) postedBankIds.add(bId);
    const srcDoc = String(c.source_document || '').trim();
    if (srcDoc.startsWith('bank-tx:')) {
      const refBankId = srcDoc.slice('bank-tx:'.length).trim();
      if (refBankId) postedBankIds.add(refBankId);
    }
  }
  const r09 = bankTxAll
    .filter((b) => inRange(b.transaction_date) && !postedBankIds.has(String(b.id || '')))
    .map((b) => ({
      ref: b.reference_code || b.provider_tx_id || String(b.id || '').slice(0, 10),
      detail: `${String(b.transaction_date || '').slice(0, 10)} - ${b.transfer_type === 'out' ? 'Chi' : 'Thu'} ${Math.round(Number(b.amount || 0)).toLocaleString('vi-VN')} ₫`,
    }));
  pushRule({
    code: 'R09_BANK_UNPOSTED_TX',
    title: 'Giao dịch sao kê ngân hàng trong kỳ chưa ghi Sổ Thu chi',
    category: 'Tiền và Ngân hàng',
    severity: 'block',
    issues: r09,
    linkPath: '/admin/finance/cash/transactions',
    guidance: 'Mở Lập và đồng bộ thu chi từ ngân hàng để ghi sổ các giao dịch sao kê còn thiếu.',
  });

  // R10: Completed cash transactions missing GL entry
  const glCashRefs = new Set();
  for (const e of postedGlAll) {
    if (e.voucherCode) glCashRefs.add(String(e.voucherCode).trim().toLowerCase());
    if (e.sourceReference) glCashRefs.add(String(e.sourceReference).trim().toLowerCase());
  }
  const r10 = cashTxTable
    .filter((c) => inRange(c.transaction_date) && c.status === 'Đã hoàn thành')
    .filter((c) => {
      const code = String(c.code || '').trim().toLowerCase();
      const id = String(c.id || '').trim().toLowerCase();
      return !glCashRefs.has(code)
        && !glCashRefs.has(`cash-voucher:${id}`)
        && !glCashRefs.has(`cash:${id}`)
        && !glCashRefs.has(`cash_transaction:${id}`)
        && !glCashRefs.has(id);
    })
    .map((c) => ({
      ref: c.code || String(c.id || '').slice(0, 10),
      detail: `${String(c.transaction_date || '').slice(0, 10)} - ${c.transaction_type || c.type || ''} ${Math.round(Number(c.amount || 0)).toLocaleString('vi-VN')} ₫ chưa thấy bút toán Sổ Cái`,
    }));
  pushRule({
    code: 'R10_CASH_UNPOSTED_GL',
    title: 'Phiếu Thu chi hoàn thành chưa có bút toán Sổ Cái',
    category: 'Tiền và Ngân hàng',
    severity: 'warn',
    issues: r10,
    linkPath: '/admin/finance/cash/transactions',
    guidance: 'Kiểm tra và đồng bộ lại các phiếu thu chi hoàn thành sang Sổ Cái.',
  });

  // R11, R12, R13, R14: Outbound E-Invoices
  const replacedParentIds = replacedInvoiceIds(einvoicesAll);
  const periodEinv = einvoicesAll.filter((inv) => inRange(inv.issued_date || inv.created_at) && !replacedParentIds.has(String(inv.id || '')));
  const r11 = periodEinv
    .filter((inv) => inv.status === 'issued' && !inv.cash_transaction_id && !inv.bank_tx_id)
    .map((inv) => ({ ref: inv.invoice_number || inv.reference_code, detail: `Đã phát hành ${Math.round(Number(inv.total_amount || 0)).toLocaleString('vi-VN')} ₫ nhưng chưa gắn phiếu Thu chi` }));
  const r12 = periodEinv
    .filter((inv) => ['draft', 'failed'].includes(inv.status))
    .map((inv) => ({ ref: inv.reference_code, detail: `${inv.status === 'failed' ? 'Lỗi phát hành' : 'Bản nháp chờ xuất'} - ${Math.round(Number(inv.total_amount || 0)).toLocaleString('vi-VN')} ₫` }));
  const r13 = periodEinv
    .filter((inv) => inv.status === 'issued' && !String(inv.cqt_code || '').trim())
    .map((inv) => ({ ref: inv.invoice_number || inv.reference_code, detail: 'Đã phát hành nhưng chưa có mã CQT' }));
  const r14 = periodEinv
    .filter((inv) => Math.abs((Number(inv.subtotal_amount || 0) + Number(inv.vat_amount || 0)) - Number(inv.total_amount || 0)) > 2)
    .map((inv) => ({ ref: inv.invoice_number || inv.reference_code, detail: `Tiền hàng + Thuế ≠ Tổng cộng (${inv.total_amount})` }));

  pushRule({ code: 'R11_EINVOICE_ISSUED_NO_CASH', title: 'Hóa đơn đã phát hành chưa liên kết Thu chi / Ngân hàng', category: 'Hóa đơn và Thuế', severity: 'block', issues: r11, linkPath: '/admin/finance/e-invoice/list', guidance: 'Đối chiếu và gắn phiếu Thu chi hoặc giao dịch ngân hàng tương ứng.' });
  pushRule({ code: 'R12_EINVOICE_DRAFT_PENDING', title: 'Bản nháp hóa đơn điện tử trong kỳ chưa phát hành', category: 'Hóa đơn và Thuế', severity: 'warn', issues: r12, linkPath: '/admin/finance/e-invoice/list?status=draft', guidance: 'Kiểm tra và phát hành hóa đơn kịp thời điểm lập hóa đơn theo quy định.' });
  pushRule({ code: 'R13_EINVOICE_MISSING_CQT', title: 'Hóa đơn đã phát hành nhưng thiếu mã CQT', category: 'Hóa đơn và Thuế', severity: 'block', issues: r13, linkPath: '/admin/finance/e-invoice/list', guidance: 'Bấm Cập nhật CQT để đồng bộ mã cơ quan thuế từ nhà cung cấp HĐĐT.' });
  pushRule({ code: 'R14_EINVOICE_MATH_MISMATCH', title: 'Hóa đơn điện tử lệch công thức cộng tiền và thuế', category: 'Hóa đơn và Thuế', severity: 'error', issues: r14, linkPath: '/admin/finance/e-invoice/list', guidance: 'Kiểm tra lại dòng hàng hóa, thuế suất và làm tròn VAT trên hóa đơn.' });

  // R15: Non-cash payment threshold from centralized taxPolicyEngine (Law 48/2024 & Decree 181/2025)
  const r15 = [];
  for (const doc of purchaseDocsAll) {
    if (!inRange(doc.documentDate || doc.date) || doc.status === 'Đã hủy') continue;
    const dIso = String(doc.documentDate || doc.date || '').slice(0, 10);
    const threshold = resolveNonCashThreshold(dIso).amount;
    const total = Number(doc.finalAmount ?? doc.totalAmount ?? 0);
    const vat = Number(doc.vatAmount ?? 0);
    if (total >= threshold && vat > 0 && !isNonCashPaymentMethod(doc.paymentMethod) && !doc.bankVoucherId) {
      r15.push({ ref: doc.documentNumber || doc.code || doc._key, detail: `${dIso} - ${total.toLocaleString('vi-VN')} ₫ (ngưỡng ${threshold.toLocaleString('vi-VN')} ₫) chưa có chứng từ thanh toán ngân hàng` });
    }
  }
  for (const inv of inputEinvoicesAll) {
    if (!inRange(inv.invoice_date) || inv.status === 'cancelled') continue;
    const dIso = String(inv.invoice_date || '').slice(0, 10);
    const threshold = resolveNonCashThreshold(dIso).amount;
    const total = Number(inv.total_amount || 0);
    const vat = Number(inv.vat_amount || 0);
    if (total >= threshold && vat > 0 && !inv.bank_tx_id && !inv.cash_transaction_id && !isNonCashPaymentMethod(inv.payment_method)) {
      r15.push({ ref: `${inv.invoice_series || ''}-${inv.invoice_number || inv.id}`, detail: `HĐ đầu vào ${dIso} - ${total.toLocaleString('vi-VN')} ₫ chờ chứng từ thanh toán qua ngân hàng` });
    }
  }
  pushRule({
    code: 'R15_NON_CASH_5M_VAT',
    title: 'Hóa đơn mua vào từ 5 triệu đồng chưa có chứng từ thanh toán ngân hàng',
    category: 'Hóa đơn và Thuế',
    severity: 'block',
    issues: r15,
    linkPath: '/admin/finance/purchasing/input-invoices',
    guidance: 'Theo Luật GTGT 48/2024 và NĐ 181/2025 (từ 01/07/2025), hóa đơn từ 5.000.000 ₫ phải có chứng từ thanh toán không dùng tiền mặt mới được khấu trừ GTGT.',
  });

  // R16: Cash/Bank Sub-ledger vs GL 111+112 (+ configured wallet 1388 accounts)
  const cashNet = cashTxTable
    .filter((c) => upToEnd(c.transaction_date) && c.status === 'Đã hoàn thành')
    .reduce((sum, c) => sum + ((c.transaction_type || c.type) === 'Thu' ? Number(c.amount || 0) : -Number(c.amount || 0)), 0);
  const walletLedgerPrefixes = [...new Set(
    bankAccRows
      .map((b) => String(b.ledger_account_code || '').replace(/^TK\s*/i, '').trim())
      .filter((code) => code && !code.startsWith('111') && !code.startsWith('112')),
  )];
  const balWallet = walletLedgerPrefixes.length > 0 ? sumPrefixNetDebit(walletLedgerPrefixes) : 0;
  const glCashBank = bal111 + bal112 + balWallet;
  const r16 = (cashTxTable.length > 0 && cumulativeGl.length > 0 && Math.abs(Math.round(cashNet) - glCashBank) > 1000)
    ? [{ ref: `TK 111 + 112${walletLedgerPrefixes.length ? ` + ${walletLedgerPrefixes.join('/')}` : ''}`, detail: `Sổ Thu chi: ${Math.round(cashNet).toLocaleString('vi-VN')} ₫ - Sổ Cái: ${glCashBank.toLocaleString('vi-VN')} ₫ (lệch ${Math.abs(Math.round(cashNet) - glCashBank).toLocaleString('vi-VN')} ₫)` }]
    : [];
  pushRule({ code: 'R16_CASH_GL_RECONCILE', title: 'Chênh lệch giữa Sổ Thu chi và Sổ Cái TK 111, 112', category: 'Đối chiếu phân hệ', severity: 'warn', issues: r16, linkPath: '/admin/finance/general/ledger?tab=reconcile', guidance: 'Kiểm tra số dư đầu kỳ và đối chiếu các phiếu thu chi chưa hạch toán Sổ Cái.' });

  // R17 & R18: AR 131 & AP 331 reconciliation
  const gl131 = sumPrefixNetDebit(['131']);
  const gl331 = -sumPrefixNetDebit(['331']);
  const sub131 = salesDocsAll
    .filter((d) => upToEnd(d.documentDate || d.date) && d.status !== 'Đã hủy' && d.status !== 'Bản nháp')
    .reduce((s, d) => s + Math.max(0, Number(d.remainingAmount ?? (Number(d.finalAmount || d.totalAmount || 0) - Number(d.paidAmount || 0)))), 0);
  const sub331 = purchaseDocsAll
    .filter((d) => upToEnd(d.documentDate || d.date) && d.status !== 'Đã hủy' && d.status !== 'Bản nháp')
    .reduce((s, d) => s + Math.max(0, Number(d.remainingAmount ?? (Number(d.finalAmount || d.totalAmount || 0) - Number(d.paidAmount || 0)))), 0);
  pushRule({
    code: 'R17_AR_131_RECONCILE',
    title: 'Chênh lệch công nợ Phải thu (131) giữa Bán hàng và Sổ Cái',
    category: 'Đối chiếu phân hệ',
    severity: 'warn',
    issues: salesDocsAll.length > 0 && Math.abs(Math.round(sub131) - gl131) > 1000
      ? [{ ref: 'TK 131', detail: `Phân hệ Bán hàng: ${Math.round(sub131).toLocaleString('vi-VN')} ₫ - Sổ Cái 131: ${gl131.toLocaleString('vi-VN')} ₫` }]
      : [],
    linkPath: '/admin/finance/general/ledger?tab=reconcile',
    guidance: 'Đối chiếu chứng từ bán hàng, phiếu thu nợ và bút toán bù trừ công nợ TK 131.',
  });
  pushRule({
    code: 'R18_AP_331_RECONCILE',
    title: 'Chênh lệch công nợ Phải trả (331) giữa Mua hàng và Sổ Cái',
    category: 'Đối chiếu phân hệ',
    severity: 'warn',
    issues: purchaseDocsAll.length > 0 && Math.abs(Math.round(sub331) - gl331) > 1000
      ? [{ ref: 'TK 331', detail: `Phân hệ Mua hàng: ${Math.round(sub331).toLocaleString('vi-VN')} ₫ - Sổ Cái 331: ${gl331.toLocaleString('vi-VN')} ₫` }]
      : [],
    linkPath: '/admin/finance/general/ledger?tab=reconcile',
    guidance: 'Đối chiếu chứng từ mua hàng, phiếu thanh toán NCC và bút toán bù trừ TK 331.',
  });

  // R19 & R20: Inventory negative stock & GL 15x
  const r19 = inventoryProducts
    .filter((p) => Number(p.stockQty ?? p.quantity ?? 0) < 0 || Number(p.stockValue ?? 0) < 0)
    .map((p) => ({ ref: p.sku || p.code || p.name, detail: `Tồn kho âm: SL ${p.stockQty ?? p.quantity ?? 0}` }));
  pushRule({ code: 'R19_INVENTORY_NEGATIVE', title: 'Hàng tồn kho âm số lượng hoặc âm giá trị', category: 'Kho hàng', severity: 'block', issues: r19, linkPath: '/admin/finance/inventory/costing', guidance: 'Kiểm tra phiếu nhập/xuất kho sai ngày hoặc chạy lại tính giá xuất kho.' });

  const subInvValue = inventoryProducts.reduce((s, p) => s + Math.max(0, Number(p.stockValue ?? ((Number(p.stockQty ?? p.quantity ?? 0)) * Number(p.unitCost ?? p.costPrice ?? 0)))), 0);
  const glInvValue = sumPrefixNetDebit(['152', '153', '155', '156']);
  pushRule({
    code: 'R20_INVENTORY_GL_RECONCILE',
    title: 'Chênh lệch giá trị tồn kho giữa Sổ Kho và Sổ Cái TK 152–156',
    category: 'Kho hàng',
    severity: 'warn',
    issues: inventoryProducts.length > 0 && Math.abs(Math.round(subInvValue) - glInvValue) > 1000
      ? [{ ref: 'TK 152-156', detail: `Sổ kho: ${Math.round(subInvValue).toLocaleString('vi-VN')} ₫ - Sổ Cái: ${glInvValue.toLocaleString('vi-VN')} ₫` }]
      : [],
    linkPath: '/admin/finance/inventory/costing',
    guidance: 'Chạy tính giá xuất kho cuối kỳ và đối chiếu chứng từ nhập xuất kho chưa ghi sổ cái.',
  });

  // R21 & R22: Overdue AR / AP
  const r21 = salesDocsAll
    .filter((d) => d.status !== 'Đã hủy' && d.dueDate && String(d.dueDate).slice(0, 10) < to && Number(d.remainingAmount || 0) > 0)
    .map((d) => ({ ref: d.documentNumber || d.code || d._key, detail: `Quá hạn từ ${String(d.dueDate).slice(0, 10)} - còn phải thu ${Number(d.remainingAmount || 0).toLocaleString('vi-VN')} ₫` }));
  const r22 = purchaseDocsAll
    .filter((d) => d.status !== 'Đã hủy' && d.dueDate && String(d.dueDate).slice(0, 10) < to && Number(d.remainingAmount || 0) > 0)
    .map((d) => ({ ref: d.documentNumber || d.code || d._key, detail: `Quá hạn từ ${String(d.dueDate).slice(0, 10)} - còn phải trả ${Number(d.remainingAmount || 0).toLocaleString('vi-VN')} ₫` }));
  pushRule({ code: 'R21_UNPAID_OVERDUE_AR', title: 'Công nợ phải thu quá hạn thanh toán', category: 'Công nợ', severity: 'warn', issues: r21, linkPath: '/admin/finance/sales/orders', guidance: 'Đôn đốc thu hồi công nợ hoặc đánh giá trích lập dự phòng phải thu khó đòi TK 2293.' });
  pushRule({ code: 'R22_UNPAID_OVERDUE_AP', title: 'Công nợ phải trả quá hạn thanh toán', category: 'Công nợ', severity: 'warn', issues: r22, linkPath: '/admin/finance/purchasing/orders', guidance: 'Rà soát lịch thanh toán nhà cung cấp hoặc thực hiện bù trừ công nợ.' });

  // R23: Prepaid expenses (242) pending allocation in period
  pushRule({
    code: 'R23_PREPAID_ALLOCATION_DUE',
    title: 'Chi phí trả trước (TK 242) chưa phân bổ trong kỳ',
    category: 'Tài sản và Chi phí',
    severity: 'warn',
    issues: prepaidAuditIssues(prepaidAll, cumulativeGl, from, to, vietnamNowIso().slice(0, 10)),
    linkPath: '/admin/finance/prepaid-expenses',
    guidance: 'Đối chiếu thẻ chi phí và chứng từ Có 242 trước khi phân bổ từng khoản còn thiếu.',
  });

  // R24: Fixed asset depreciation (214) pending in period
  const hasDeprecInPeriod = periodGl.some((e) => {
    const lines = extractLinesFromGlEntry(e);
    return lines.some((l) => l.account.startsWith('214') && l.credit > 0);
  });
  const activeAssets = assetsAll.filter((a) => isFixedAsset(a) && !['Đã thanh lý', 'Hỏng', 'Ngừng sử dụng'].includes(String(a.status || '')));
  pushRule({
    code: 'R24_ASSET_DEPRECIATION_DUE',
    title: 'Tài sản cố định đang sử dụng chưa trích khấu hao kỳ này',
    category: 'Tài sản và Chi phí',
    severity: 'warn',
    issues: activeAssets.length > 0 && !hasDeprecInPeriod
      ? activeAssets.map((a) => ({ ref: a.code || a.name || a._key, detail: `Nguyên giá ${Number(a.originalPrice ?? a.originalValue ?? a.originalCost ?? a.purchasePrice ?? 0).toLocaleString('vi-VN')} ₫ chưa thấy bút toán Có 214 kỳ ${periodLabel}` }))
      : [],
    linkPath: '/admin/finance/depreciation',
    guidance: 'Chạy khấu hao tài sản cố định tháng trước khi khóa sổ và lập BCTC.',
  });

  // R25: Unclosed revenue/expense balances in period (5xx, 6xx, 7xx, 8xx not netted to 0)
  const periodAcc = new Map();
  for (const e of periodGl) {
    for (const l of extractLinesFromGlEntry(e)) {
      if (!l.account) continue;
      const cur = periodAcc.get(l.account) || { debit: 0, credit: 0 };
      cur.debit += l.debit;
      cur.credit += l.credit;
      periodAcc.set(l.account, cur);
    }
  }
  const r25 = [];
  for (const [code, val] of periodAcc.entries()) {
    if (['5', '6', '7', '8'].includes(code[0]) && Math.abs(Math.round(val.debit - val.credit)) > 1) {
      r25.push({ ref: `TK ${code}`, detail: `Còn số dư chưa kết chuyển: ${Math.abs(Math.round(val.debit - val.credit)).toLocaleString('vi-VN')} ₫` });
    }
  }
  pushRule({
    code: 'R25_PNL_CLOSING_PENDING',
    title: 'Tài khoản doanh thu, chi phí (đầu 5, 6, 7, 8) chưa kết chuyển cuối kỳ',
    category: 'Cuối kỳ',
    severity: 'warn',
    issues: r25,
    linkPath: '/admin/finance/general/profit-loss',
    guidance: 'Chạy Kết chuyển tự động sang TK 911 và TK 4212 khi chốt kỳ báo cáo.',
  });

  // Strict Accounting Compiler pre-close summary (never silently converts NOT_CHECKED or REVIEW into PASS)
  const compiler = evaluateAccountingCompiler({
    bankAccounts: bankAccRows,
    bankRows: await loadTable('SELECT id, bank_account_id, account_number, transfer_type, amount, reference_code, provider_tx_id, reconcile_status FROM tax_hub_bank_transactions'),
    cashRows: cashTxTable,
    einvoices: await loadTable('SELECT id, invoice_number, reference_code, status, subtotal_amount, vat_rate, vat_amount, total_amount, issued_date, bank_tx_id, cash_transaction_id FROM tax_hub_einvoices'),
    inputEinvs: inputEinvoicesAll,
    docs: [...salesDocsAll, ...purchaseDocsAll].map((d) => ({
      id: d._key || d.id,
      code: d.code || d.documentNumber,
      document_type: d.documentType || (purchaseDocsAll.includes(d) ? 'purchase' : 'sale'),
      partner_name: d.partnerName,
      description: d.description,
      amount: d.finalAmount ?? d.totalAmount ?? d.amount,
      vat_amount: d.vatAmount,
      status: d.status,
      document_date: d.documentDate || d.date,
    })),
    allLinks: await loadTable("SELECT source_type, source_id, target_type, target_id, link_type, status FROM document_links WHERE status = 'active'"),
    glRows: glAll.map((g) => ({ record_key: g._key, payload_json: g })),
    assetRows: assetsAll.map((a) => ({ record_key: a._key, payload_json: a })),
    prepaidItems: prepaidAll,
    asOfDate: to,
  });

  const summary = {
    totalRules: rules.length,
    errorCount: rules.filter((r) => r.effectiveStatus === 'error').length,
    blockCount: rules.filter((r) => r.effectiveStatus === 'block').length,
    warnCount: rules.filter((r) => r.effectiveStatus === 'warn').length,
    ignoredCount: rules.filter((r) => r.effectiveStatus === 'ignored').length,
    passedCount: rules.filter((r) => r.effectiveStatus === 'passed').length,
    compilerCounts: compiler.counts,
    fullyVerified: compiler.fullyVerified,
    canLockPeriod: compiler.preCloseReady && rules.every((r) => r.effectiveStatus !== 'error' && r.effectiveStatus !== 'block'),
  };

  return {
    period: periodLabel,
    from,
    to,
    checkedAt: vietnamNowIso(),
    summary,
    rules,
    compiler,
  };
}
