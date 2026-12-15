import { randomUUID } from 'node:crypto';
import db from './db.mjs';
import {
  computeDeduplicatedSettledVnd,
  createLinkError,
  emitDomainEvent,
  safeJsonParse,
  toVndInt,
} from './documentLinksEngine.mjs';
import {
  DEFAULT_CONSUMER_BUYER_NAME,
  areBuyerNamesEquivalent,
  detectPaymentIntermediaryBuyer,
  isCustomNonDefaultBuyerName,
} from './invoiceComplianceRules.mjs';

export const ALERT_SEVERITIES = Object.freeze(['info', 'warning', 'error', 'blocker']);
export const ALERT_STATUSES = Object.freeze(['open', 'auto_closed', 'resolved', 'dismissed', 'excepted']);

function isGenericItemNamePlain(name) {
  const norm = String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  return ['', 'dich vu cong nghe thong tin', 'hang hoa, dich vu', 'hang hoa dich vu', 'dich vu so', 'nap so du dich vu tra truoc', 'wallet_topup', 'dv01'].includes(norm);
}

export const ALERT_ACTION_LABELS = Object.freeze({
  NO_REVENUE_SOURCE_CONFIGURED: 'Thêm Nguồn thu',
  REVENUE_SOURCE_MISSING_ITEM: 'Khai báo mặt hàng',
  EINVOICE_MISSING_REVENUE_SOURCE: 'Gắn Nguồn thu',
  BANK_TX_MISSING_REVENUE_SOURCE: 'Gắn Nguồn thu',
  CASH_TX_MISSING_REVENUE_SOURCE: 'Gắn Nguồn thu',
  CASH_IN_WITHOUT_SALES_ORDER: 'Lập Đơn bán hàng',
  EINVOICE_WITHOUT_SALES_ORDER: 'Lập Đơn bán hàng',
  BANK_IN_WITHOUT_CASH_OR_ORDER: 'Lập Đơn bán hàng',
  STOCK_MOVEMENT_WITHOUT_ORDER: 'Lập Đơn bán hàng',
  CASH_OUT_WITHOUT_PURCHASE_DOC: 'Lập Đơn mua hàng',
  PURCHASE_REQUEST_WITHOUT_PO: 'Lập Đơn mua hàng',
  PURCHASE_PURPOSE_MISSING: 'Bổ sung mục đích mua',
  BANK_INFLOW_UNCLASSIFIED: 'Lập Phiếu thu',
  EINVOICE_UNDETERMINED_PAYMENT: 'Lập Phiếu thu',
  AR_PARTIAL_OPEN: 'Thu công nợ',
  DEBT_OVERDUE: 'Thu hoặc chi công nợ',
  PLATFORM_NET_MISMATCH: 'Đối soát sàn',
  EINVOICE_GENERIC_ITEM_NAME: 'Sửa tên hàng hóa',
  EINVOICE_ISSUED_GENERIC_ITEM_NAME: 'Lọc hóa đơn thay thế',
  TAX_INPUT_EINVOICE_UNPOSTED: 'Hạch toán HĐ đầu vào',
  INPUT_VAT_NONCASH_RISK: 'Hạch toán HĐ đầu vào',
  INPUT_VAT_NONCASH_COMPLIANCE: 'Hạch toán HĐ đầu vào',
  ASSET_WITHOUT_ACQUISITION_DOC: 'Bổ sung HĐ mua tài sản',
  ASSET_MISSING_DEPRECIATION: 'Trích khấu hao TSCĐ',
  ASSET_BROKEN_NO_REPAIR: 'Lập phiếu sửa chữa',
  UNBALANCED_GL: 'Điều chỉnh Sổ cái',
  NEGATIVE_CASH_BALANCE: 'Bổ sung quỹ tiền mặt',
  HR_EMPLOYEE_MISSING_DEPARTMENT: 'Gắn Phòng ban',
  HR_ACTIVE_NO_CONTRACT: 'Tạo Hợp đồng',
  HR_CONTRACT_EXPIRED_OR_UNSIGNED: 'Gia hạn Hợp đồng',
  CONTRACT_EXPIRING_SOON: 'Gia hạn Hợp đồng',
  BHXH_UNENROLLED_ACTIVE: 'Đăng ký BHXH',
  HR_MID_MONTH_PRORATION: 'Kiểm tra công và lương',
  ATTENDANCE_PENDING_REQUESTS: 'Duyệt đơn Chấm công',
  CRM_PARTNER_MISSING_TAX_CODE: 'Bổ sung Mã số thuế',
  TASK_OVERDUE_INCOMPLETE: 'Cập nhật Công việc',
  PLAN_MILESTONE_OVERDUE: 'Cập nhật Cột mốc',
  PROPOSAL_PENDING_APPROVAL: 'Duyệt Tờ trình',
  WORKFLOW_PENDING_REQUESTS: 'Duyệt Quy trình',
  LOAN_OVERDUE_OR_DUE_SOON: 'Ghi nhận Khoản vay',
  ADVANCE_OVERDUE_UNSETTLED: 'Hoàn ứng Tạm ứng',
  PREPAID_PENDING_ALLOCATION: 'Phân bổ TK 242',
  BUDGET_OVERRUN: 'Điều chỉnh Ngân sách',
  BANK_ACCOUNT_INCOMPLETE: 'Cập nhật TK Ngân hàng',
  TICKET_OVERDUE_OR_UNASSIGNED: 'Xử lý Ticket',
  DOCUMENT_PENDING_REVIEW: 'Duyệt Văn bản',
  CERT_EXPIRED_OR_EXPIRING: 'Cập nhật Chứng thư số',
  SYSTEM_BACKUP_STALE_OR_MISSING: 'Tạo bản Sao lưu',
  COMPANY_PROFILE_INCOMPLETE: 'Cập nhật Pháp nhân',
  PAYROLL_DRAFT_UNPAID: 'Chốt Bảng lương',
  INVENTORY_LOW_OR_NEGATIVE: 'Lập phiếu Nhập kho',
  ORG_UNITS_MISSING: 'Thêm Đơn vị',
  TAX_DECLARATION_UNFILED: 'Ghi nhận Nộp thuế',
  USER_ACCOUNT_INACTIVE_PENDING: 'Kích hoạt Tài khoản',
  EINVOICE_VAT_MATH_MISMATCH: 'Kiểm tra thuế GTGT HĐ',
  EINVOICE_FUTURE_DATE: 'Kiểm tra ngày lập HĐ',
  CASH_VOUCHER_PENDING_APPROVAL: 'Duyệt phiếu Thu chi',
  CASH_DUPLICATE_VOUCHER_SUSPECT: 'Rà soát phiếu trùng',
  FINANCE_DOC_OVERPAID: 'Kiểm tra thu chi vượt',
  CONTRACT_INVALID_DATE_RANGE: 'Sửa ngày Hợp đồng',
  CONTRACT_ZERO_VALUE_ACTIVE: 'Bổ sung lương Hợp đồng',
  EMPLOYEE_DUPLICATE_IDENTITY: 'Kiểm tra trùng nhân sự',
  CRM_DEBT_EXCEEDS_CREDIT_LIMIT: 'Kiểm tra hạn mức nợ',
  BANK_STATEMENT_STALE: 'Kiểm tra đồng bộ NH',
  ASSET_ZERO_USEFUL_LIFE: 'Cập nhật kỳ khấu hao',
  GL_FUTURE_OR_MISSING_DATE: 'Kiểm tra ngày Sổ cái',
  EINVOICE_PAYMENT_INTERMEDIARY_BUYER: 'Xử lý hóa đơn sai người mua',
  EINVOICE_CUSTOM_BUYER_NO_TAX: 'Rà soát tên người mua HĐ',
  REVENUE_SOURCE_CUSTOM_BUYER_NAME: 'Kiểm tra cấu hình người mua',
  SALES_DOC_PAYMENT_INTERMEDIARY_BUYER: 'Sửa khách hàng Chứng từ bán',
  CASH_PAYMENT_INTERMEDIARY_BUYER: 'Sửa đối tượng Phiếu thu',
  CROSS_DOC_BUYER_MISMATCH: 'Đồng bộ tên khách hàng',
  CRM_INTERMEDIARY_AS_CUSTOMER: 'Rà soát danh bạ khách hàng',
});

export function getAlertActionLabel(alertCode) {
  return ALERT_ACTION_LABELS[String(alertCode || '').trim()] || 'Xử lý ngay';
}

function normalizeAlertRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    alertCode: row.alert_code,
    actionLabel: getAlertActionLabel(row.alert_code),
    ruleKey: row.rule_key,
    companyId: row.company_id || '',
    shopId: row.shop_id || '',
    moduleKey: row.module_key,
    entityType: row.entity_type,
    entityId: row.entity_id,
    severity: row.severity || 'warning',
    surfaceLevel: row.surface_level || 'row',
    title: row.title,
    message: row.message,
    actionType: row.action_type || 'open_link_inspector',
    actionPayload: safeJsonParse(row.action_payload_json, {}),
    expectedAmount: toVndInt(row.expected_amount),
    actualAmount: toVndInt(row.actual_amount),
    varianceAmount: toVndInt(row.variance_amount),
    status: row.status || 'open',
    exceptionId: row.exception_id || '',
    resolvedBy: row.resolved_by || '',
    resolvedAt: row.resolved_at || '',
    resolveNote: row.resolve_note || '',
    detectedAt: row.detected_at || '',
    updatedAt: row.updated_at || '',
  };
}

function normalizeExceptionRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    alertId: row.alert_id || '',
    ruleKey: row.rule_key,
    alertCode: row.alert_code,
    companyId: row.company_id || '',
    shopId: row.shop_id || '',
    entityType: row.entity_type,
    entityId: row.entity_id,
    reason: row.reason,
    approvedBy: row.approved_by,
    expiresAt: row.expires_at,
    status: row.status,
    createdAt: row.created_at,
    revokedBy: row.revoked_by || '',
    revokedAt: row.revoked_at || '',
  };
}

function todayIsoVn() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export const HARDWARE_PURCHASE_PURPOSES = [
  'resale',
  'internal_asset',
  'customer_repair',
  'upgrade',
  'rental',
  'spare_stock',
  'buy_for_other',
  'advance_settlement',
  'deposit',
];

export const NON_EXEMPTABLE_ALERT_CODES = new Set([
  'UNBALANCED_GL',
  'DUPLICATE_POSTING',
  'OVER_ALLOCATION_BLOCKED',
  'PERIOD_LOCKED',
  'CROSS_COMPANY_FORBIDDEN',
  'UNAUTHORIZED_ACCESS',
  'DOUBLE_COUNT_BANK_CASH',
]);

/**
 * Real-time synchronous inline validator BEFORE form submission / save.
 * Returns field-level contextual warnings without blocking safe saves or mutating state.
 */
export async function validateInlineContext(dbConn = db, { contextType = 'cash', draft = {} } = {}) {
  const warnings = [];
  const amount = toVndInt(draft.amount ?? draft.totalAmount ?? 0);
  const txDate = String(draft.transactionDate || draft.issueDate || draft.invoiceDate || todayIsoVn()).slice(0, 10);
  const nonCashThreshold = txDate >= '2025-07-01' ? 5_000_000 : 20_000_000;

  if ((contextType === 'cash' || contextType === 'input_einvoice' || contextType === 'purchase')
    && (draft.transactionType === 'Chi' || contextType === 'input_einvoice' || contextType === 'purchase')
    && amount >= nonCashThreshold
    && (draft.source === 'petty' || String(draft.paymentMethod || '').toUpperCase() === 'TM')) {
    warnings.push({
      field: draft.source ? 'source' : 'paymentMethod',
      alertCode: 'NON_CASH_VAT_THRESHOLD',
      severity: 'error',
      title: `Khoản chi từ ${(nonCashThreshold / 1_000_000).toFixed(0)} triệu cần thanh toán không dùng tiền mặt`,
      message: `Theo Luật Thuế GTGT 48/2024/QH15 hiệu lực từ 01/07/2025, hóa đơn từ ${nonCashThreshold.toLocaleString('vi-VN')} đ chi bằng tiền mặt không đủ điều kiện khấu trừ thuế GTGT đầu vào và dễ bị loại chi phí được trừ.`,
    });
  }

  if (contextType === 'cash') {
    const noteText = `${draft.category || ''} ${draft.description || ''} ${draft.note || ''}`.toLowerCase();
    const isHardwarePurchase = /(ram|ssd|nvme|cpu|laptop|máy tính|màn hình|server|thiết bị|linh kiện|card|switch)/.test(noteText);
    const cleanPurpose = String(draft.purposeType || '').trim().toLowerCase();
    if (draft.transactionType === 'Chi' && isHardwarePurchase && !draft.targetAssetId && !draft.targetInventoryCode && !HARDWARE_PURCHASE_PURPOSES.includes(cleanPurpose)) {
      warnings.push({
        field: 'purposeType',
        alertCode: 'PURCHASE_PURPOSE_MISSING',
        severity: 'warning',
        title: 'Chưa xác định mục đích khoản chi thiết bị / linh kiện',
        message: 'Chọn rõ mục đích sử dụng (bán lại, tài sản nội bộ, sửa máy khách, nâng cấp, cho thuê, kho dự phòng, mua hộ, hoàn ứng hoặc đặt cọc). Hệ thống không tự ghi tăng tài sản khi chưa xác nhận.',
        suggestedPurposes: HARDWARE_PURCHASE_PURPOSES,
      });
    }
    if (draft.sourceDocumentId) {
      const srcId = String(draft.sourceDocumentId).trim();
      const [docRow, bankRow] = await Promise.all([
        dbConn.prepare('SELECT id, code, status, amount FROM finance_documents WHERE id = ? LIMIT 1').get(srcId),
        dbConn.prepare('SELECT id, reference_code, amount FROM tax_hub_bank_transactions WHERE id = ? LIMIT 1').get(srcId),
      ]);
      if (!docRow && !bankRow) {
        warnings.push({
          field: 'sourceDocumentId',
          alertCode: 'SOURCE_DOCUMENT_NOT_FOUND',
          severity: 'error',
          title: 'Chứng từ nguồn tham chiếu không tồn tại',
          message: `Không tìm thấy mã chứng từ nguồn "${srcId}" trong sổ chứng từ hoặc sao kê ngân hàng.`,
        });
      } else if (docRow && docRow.status === 'Đã hủy') {
        warnings.push({
          field: 'sourceDocumentId',
          alertCode: 'SOURCE_DOCUMENT_CANCELLED',
          severity: 'blocker',
          title: 'Chứng từ nguồn đã bị hủy',
          message: `Chứng từ ${docRow.code} đã hủy, không thể làm căn cứ cho giao dịch này.`,
        });
      } else if (!docRow && bankRow && isHardwarePurchase && !HARDWARE_PURCHASE_PURPOSES.includes(cleanPurpose)) {
        warnings.push({
          field: 'sourceDocumentId',
          alertCode: 'SOURCE_IS_BANK_ONLY',
          severity: 'warning',
          title: 'Chứng từ nguồn mới chỉ là giao dịch ngân hàng',
          message: `Mã ${bankRow.reference_code || bankRow.id} mới chỉ xác nhận dòng tiền ngân hàng; cần bổ sung chứng từ mua hàng, phiếu sửa chữa hoặc mục đích nghiệp vụ gốc.`,
        });
      }
    }
    if (!draft.shopId && (!Array.isArray(draft.allocations) || draft.allocations.length === 0)) {
      warnings.push({
        field: 'shopId',
        alertCode: 'CASH_SHOP_UNASSIGNED',
        severity: 'info',
        title: 'Chưa chọn Nguồn thu / chi phí',
        message: 'Có thể chọn nguồn thu hoặc tách tỷ lệ nhiều nguồn để báo cáo lãi lỗ chính xác.',
      });
    }
    const isRevenueThu = draft.transactionType === 'Thu'
      && !/(von gop|gop von|vay|lai tien gui|hoan ung|thu ho|noi bo|chuyen quy)/i.test(noteText);
    if (isRevenueThu) {
      const cashInter = detectPaymentIntermediaryBuyer(draft.counterparty || draft.payerName || '');
      if (cashInter.isIntermediary) {
        warnings.push({
          field: 'counterparty',
          alertCode: 'CASH_PAYMENT_INTERMEDIARY_BUYER',
          severity: 'blocker',
          title: `Cảnh báo đỏ: Đối tượng nộp tiền đang ghi là ví/trung gian thanh toán (${cashInter.matchedProvider})`,
          message: `Không ghi tên ví điện tử hoặc cổng thanh toán ("${draft.counterparty || draft.payerName}") làm người mua. Hãy đặt thành "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc tên khách hàng thực tế.`,
        });
      }
    }
    if (isRevenueThu && amount > 0 && !draft.sourceDocumentId && !draft.salesOrderId && !draft.invoiceId && !draft.sourceDocument) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'CASH_IN_WITHOUT_SALES_ORDER',
        severity: 'warning',
        title: 'Phiếu thu chưa gắn Hóa đơn điện tử hoặc Chứng từ bán hàng gốc',
        message: 'Khoản thu doanh thu này chưa có Hóa đơn điện tử hoặc Chứng từ bán hàng liên kết. Cần đối chiếu chứng từ gốc theo Luật Kế toán 88/2015/QH13.',
      });
    }
    const isPurchaseChi = draft.transactionType === 'Chi'
      && amount >= nonCashThreshold
      && !/(luong|bhxh|thue|nsnn|phi ngan hang|noi bo|chuyen quy|tam ung)/i.test(noteText);
    if (isPurchaseChi && !draft.sourceDocumentId && !draft.purchaseOrderId && !draft.inputInvoiceId && !draft.sourceDocument) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
        severity: 'error',
        title: 'Phiếu chi chưa gắn Hóa đơn GTGT đầu vào hoặc Chứng từ mua hàng gốc',
        message: `Khoản chi từ ${nonCashThreshold.toLocaleString('vi-VN')} đ bắt buộc phải có Hóa đơn đầu vào hợp lệ và chứng từ thanh toán không dùng tiền mặt theo Luật Thuế GTGT 48/2024/QH15 và Luật Thuế TNDN.`,
      });
    }
  }

  if (contextType === 'sales') {
    const partnerName = String(draft.partnerName || draft.customerName || '').trim();
    const saleInter = detectPaymentIntermediaryBuyer(partnerName);
    if (saleInter.isIntermediary) {
      warnings.push({
        field: 'partnerName',
        alertCode: 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER',
        severity: 'blocker',
        title: `Cảnh báo đỏ: Khách hàng trên chứng từ bán hàng đang ghi là trung gian thanh toán (${saleInter.matchedProvider})`,
        message: `Không được ghi "${partnerName}" làm khách hàng bán hàng. Hãy đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc tên khách hàng thực tế.`,
      });
    }
  }

  if (contextType === 'einvoice') {
    const itemName = String(draft.itemName || draft.items?.[0]?.item_name || draft.items?.[0]?.name || '').trim();
    if (isGenericItemNamePlain(itemName)) {
      warnings.push({
        field: 'itemName',
        alertCode: 'EINVOICE_GENERIC_ITEM_NAME',
        severity: 'error',
        title: 'Tên hàng hóa trên hóa đơn đang dùng giá trị mặc định chung chung hoặc bị trống',
        message: `Tên "${itemName || 'Trống'}" không phải tên hàng hóa, dịch vụ cụ thể. Cần thiết lập sản phẩm trong Nguồn thu hoặc nhập đúng tên hàng hóa trước khi phát hành CQT.`,
      });
    }
    const draftBuyerName = String(draft.buyerName || draft.buyer?.name || '').trim();
    const interCheck = detectPaymentIntermediaryBuyer(draftBuyerName);
    if (interCheck.isIntermediary) {
      warnings.push({
        field: 'buyerName',
        alertCode: 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER',
        severity: 'blocker',
        title: `Cảnh báo đỏ: Tên người mua đang là đơn vị trung gian thanh toán (${interCheck.matchedProvider})`,
        message: `Không được xuất hóa đơn mang tên "${draftBuyerName}" (ví điện tử / cổng thanh toán). Cần đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc dùng biến {{buyer_name}} từ API web ngoài.`,
      });
    } else if (draftBuyerName && isCustomNonDefaultBuyerName(draftBuyerName)) {
      warnings.push({
        field: 'buyerName',
        alertCode: 'EINVOICE_CUSTOM_BUYER_NO_TAX',
        severity: 'warning',
        title: `Tên người mua khác mặc định "${DEFAULT_CONSUMER_BUYER_NAME}"`,
        message: `Bạn đang ghi người mua là "${draftBuyerName}". Hãy kiểm tra kỹ đây là khách hàng thực tế, không phải tên ví trung gian hay người chuyển khoản hộ.`,
      });
    }
    if (!draft.salesOrderId && !draft.sourceDocumentId && !draft.bankTxId && !draft.cashTransactionId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'EINVOICE_WITHOUT_SALES_ORDER',
        severity: 'warning',
        title: 'Hóa đơn đầu ra chưa gắn Đơn bán hàng hoặc chứng từ thu tiền',
        message: 'Nên liên kết hóa đơn với Đơn bán hàng hoặc phiếu Thu để tránh lệch doanh thu và công nợ.',
      });
    }
  }

  if (contextType === 'inventory') {
    const moveType = String(draft.type || draft.movementType || '').toLowerCase();
    if ((moveType.includes('out') || moveType.includes('xuất')) && !draft.salesOrderId && !draft.sourceDocumentId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'STOCK_OUT_WITHOUT_SALES_ORDER',
        severity: 'warning',
        title: 'Phiếu xuất kho chưa gắn Đơn bán hàng hoặc lệnh xuất gốc',
        message: 'Xuất kho không gắn đơn bán hàng hoặc chứng từ gốc sẽ khó đối chiếu giá vốn TK 632 và doanh thu TK 511.',
      });
    }
    if ((moveType.includes('in') || moveType.includes('nhập')) && !draft.purchaseOrderId && !draft.inputInvoiceId && !draft.sourceDocumentId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'STOCK_IN_WITHOUT_PURCHASE_ORDER',
        severity: 'warning',
        title: 'Phiếu nhập kho chưa gắn Đơn mua hàng hoặc Hóa đơn đầu vào',
        message: 'Nhập kho không gắn chứng từ mua hàng sẽ khó đối chiếu công nợ TK 331 và hóa đơn đầu vào (GRNI).',
      });
    }
  }

  if (contextType === 'asset') {
    const cost = toVndInt(draft.originalCost ?? draft.cost ?? amount);
    if (cost > 0 && !draft.sourceDocumentId && !draft.inputInvoiceId && !draft.cashTransactionId) {
      warnings.push({
        field: 'sourceDocumentId',
        alertCode: 'ASSET_WITHOUT_ACQUISITION_DOC',
        severity: 'warning',
        title: 'Ghi tăng tài sản chưa gắn Hóa đơn đầu vào hoặc Phiếu chi',
        message: `Tài sản trị giá ${cost.toLocaleString('vi-VN')} đ chưa liên kết chứng từ mua sắm hoặc thanh toán gốc.`,
      });
    }
  }

  if (contextType === 'gl') {
    const debitAcc = String(draft.debitAccount || '').trim();
    const creditAcc = String(draft.creditAccount || '').trim();
    if (debitAcc && creditAcc && debitAcc === creditAcc) {
      warnings.push({
        field: 'creditAccount',
        alertCode: 'UNBALANCED_GL',
        severity: 'blocker',
        title: 'Tài khoản Nợ và Tài khoản Có không được trùng nhau',
        message: `Bút toán đang ghi Nợ ${debitAcc} / Có ${creditAcc}.`,
      });
    }
    if (amount <= 0) {
      warnings.push({
        field: 'amount',
        alertCode: 'UNBALANCED_GL',
        severity: 'blocker',
        title: 'Số tiền hạch toán Sổ cái phải lớn hơn 0',
        message: 'Không thể ghi sổ bút toán có số tiền bằng 0 hoặc âm.',
      });
    }
  }

  if (contextType === 'ar_payment' && draft.documentId) {
    const doc = await dbConn.prepare('SELECT id, code, amount, paid_amount FROM finance_documents WHERE id = ? LIMIT 1').get(String(draft.documentId));
    if (doc) {
      const total = toVndInt(doc.amount);
      const alreadyPaid = toVndInt(doc.paid_amount);
      const payingNow = toVndInt(draft.payingAmount ?? amount);
      const remainingAfter = total - (alreadyPaid + payingNow);
      if (remainingAfter > 0) {
        warnings.push({
          field: 'amount',
          alertCode: 'AR_PARTIAL_OPEN',
          severity: 'info',
          title: `Sau khoản này chứng từ ${doc.code} vẫn còn mở ${remainingAfter.toLocaleString('vi-VN')} đ`,
          message: `Tổng giá trị ${total.toLocaleString('vi-VN')} đ, lũy kế thu ${(alreadyPaid + payingNow).toLocaleString('vi-VN')} đ. Hệ thống sẽ mở theo dõi công nợ còn lại.`,
        });
      } else if (remainingAfter < 0) {
        warnings.push({
          field: 'amount',
          alertCode: 'OVER_ALLOCATION_BLOCKED',
          severity: 'blocker',
          title: 'Số tiền thanh toán vượt quá giá trị còn lại của chứng từ',
          message: `Vượt ${(Math.abs(remainingAfter)).toLocaleString('vi-VN')} đ so với số còn mở ${(total - alreadyPaid).toLocaleString('vi-VN')} đ.`,
        });
      }
    }
  }

  if (contextType === 'payroll' && draft.employeeJoinDate && draft.period) {
    const joinMonth = String(draft.employeeJoinDate).slice(0, 7);
    if (joinMonth === String(draft.period).slice(0, 7) && Number(draft.employeeJoinDate.slice(8, 10)) > 1 && Number(draft.actualWorkDays || 0) >= Number(draft.standardWorkDays || 26)) {
      warnings.push({
        field: 'actualWorkDays',
        alertCode: 'HR_MID_MONTH_PRORATION',
        severity: 'warning',
        title: 'Nhân sự vào làm giữa tháng nhưng ngày công đang bằng đủ tháng',
        message: `Ngày vào làm ${draft.employeeJoinDate}, cần kiểm tra lại số công thực tế và tỷ lệ lương theo ngày làm việc.`,
      });
    }
  }

  return { valid: !warnings.some((w) => w.severity === 'blocker'), warnings };
}

export async function evaluateContextualAlerts(dbConn = db, {
  companyId = '',
  shopId = '',
  trigger = 'manual',
} = {}) {
  const now = new Date().toISOString();
  const today = todayIsoVn();

  // 1. Expire overdue alert exceptions automatically
  const activeExceptions = await dbConn.prepare(
    "SELECT * FROM alert_exceptions WHERE status = 'active'",
  ).all();
  const activeExceptionByRuleKey = new Map();
  for (const ex of activeExceptions) {
    const expStr = String(ex.expires_at || '').trim();
    const isExpired = expStr.length <= 10 ? expStr < today : expStr < now;
    if (isExpired) {
      await dbConn.prepare(
        "UPDATE alert_exceptions SET status = 'expired' WHERE id = ?",
      ).run(ex.id);
    } else {
      activeExceptionByRuleKey.set(ex.rule_key, ex);
    }
  }

  // Load current datasets in parallel
  const [
    docs,
    allLinks,
    bankRows,
    cashRows,
    einvoices,
    taxEvents,
    intermediaryAllocs,
    inputEinvs,
    contracts,
    empProfiles,
    users,
    insuranceRows,
    payrollRows,
    glRows,
    stockRows,
    assetRows,
    shopSourcesRows,
    crmRows,
    taskRows,
    proposalRows,
    leaveRows,
    docArchiveRows,
    loanRows,
    advanceRows,
    prepaidRows,
    budgetRows,
    certRows,
    depreciationRows,
    maintenanceRows,
    bankAccountRows,
    ticketRows,
    workflowReqRows,
    milestoneRows,
    backupRows,
    companyProfileRow,
    inventoryRows,
    orgUnitRows,
    taxObligationRows,
    evidenceAttachmentRows,
    existingAlerts,
  ] = await Promise.all([
    dbConn.prepare('SELECT * FROM finance_documents').all(),
    dbConn.prepare("SELECT * FROM document_links WHERE status = 'active'").all(),
    dbConn.prepare('SELECT * FROM tax_hub_bank_transactions').all(),
    dbConn.prepare('SELECT * FROM finance_cash_transactions').all(),
    dbConn.prepare('SELECT * FROM tax_hub_einvoices').all(),
    dbConn.prepare('SELECT * FROM tax_hub_events').all(),
    dbConn.prepare('SELECT * FROM tax_hub_intermediary_settlement_allocations').all(),
    dbConn.prepare('SELECT * FROM finance_input_einvoices').all(),
    dbConn.prepare('SELECT * FROM contracts').all(),
    dbConn.prepare('SELECT * FROM employee_profiles').all(),
    dbConn.prepare('SELECT id, name, email, role, is_active FROM users').all(),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('hr_insurance', 'insurance_participants', 'insurance_records')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('payroll', 'finance_payroll_sheets')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_general_ledger'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('finance_inventory_movements', 'finance_warehouse_movements', 'finance_inventory_transactions')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('finance_fixed_assets', 'assets', 'asset_items')").all().catch(() => []),
    dbConn.prepare('SELECT id, code, name, status, default_item_name, default_buyer_name, buyer_name_template FROM shop_sources').all().catch(() => []),
    dbConn.prepare('SELECT id, name, contact_type, tax_code, phone, email, credit_limit, debt_balance FROM crm_contacts').all().catch(() => []),
    dbConn.prepare('SELECT id, title, status, due_date, assignee_id FROM tasks').all().catch(() => []),
    dbConn.prepare('SELECT id, title, status, created_at FROM employee_proposals').all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('attendance_leave_requests', 'attendance_overtime_requests', 'attendance_overtime', 'attendance_explanations')").all().catch(() => []),
    dbConn.prepare('SELECT id, title, status FROM documents').all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_loans'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_advances'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_prepaid'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_budgets'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_digital_signatures'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'asset_depreciations'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'asset_maintenances'").all().catch(() => []),
    dbConn.prepare('SELECT id, bank_name, account_number, account_holder, ledger_account_code, provider, status FROM finance_bank_accounts').all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('tickets', 'ticket_incidents')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('workflow_requests', 'business_travels')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope IN ('plan_milestones', 'plan_items')").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json, created_at FROM collection_records WHERE scope = 'admin_backups'").all().catch(() => []),
    dbConn.prepare("SELECT setting_value AS value_json FROM system_settings WHERE setting_key = 'company_profile' LIMIT 1").get().catch(() => null),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_inventory'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'business_org_units'").all().catch(() => []),
    dbConn.prepare("SELECT record_key, payload_json FROM collection_records WHERE scope = 'finance_tax'").all().catch(() => []),
    dbConn.prepare('SELECT id, alert_code, entity_type, entity_id, evidence_type, document_number, file_name FROM alert_evidence_attachments').all().catch(() => []),
    dbConn.prepare('SELECT * FROM contextual_alerts').all(),
  ]);

  const evidenceByEntity = new Map();
  for (const ev of evidenceAttachmentRows || []) {
    const k = `${ev.entity_type}:${ev.entity_id}`;
    const list = evidenceByEntity.get(k) || [];
    list.push(ev);
    evidenceByEntity.set(k, list);
  }
  const hasUploadedEvidence = (entityType, entityId) => (evidenceByEntity.get(`${entityType}:${entityId}`) || []).length > 0;

  const cashToBankMap = new Map();
  const cashByBankTxId = new Map();
  for (const c of cashRows) {
    if (c.status === 'Đã hủy') continue;
    const sd = String(c.source_document || '');
    if (sd.startsWith('bank-tx:')) {
      const bId = sd.slice('bank-tx:'.length);
      cashToBankMap.set(c.id, bId);
      cashByBankTxId.set(bId, c);
    }
  }
  for (const dl of allLinks) {
    if (dl.link_type === 'bank_to_cash_sync') {
      if (dl.source_type === 'bank_transaction' && dl.target_type === 'cash_transaction') {
        cashToBankMap.set(dl.target_id, dl.source_id);
      } else if (dl.source_type === 'cash_transaction' && dl.target_type === 'bank_transaction') {
        cashToBankMap.set(dl.source_id, dl.target_id);
      }
    }
  }

  const linksByTarget = new Map();
  const linksBySource = new Map();
  for (const l of allLinks) {
    const tk = `${l.target_type}:${l.target_id}`;
    const sk = `${l.source_type}:${l.source_id}`;
    const tArr = linksByTarget.get(tk) || [];
    tArr.push(l);
    linksByTarget.set(tk, tArr);
    const sArr = linksBySource.get(sk) || [];
    sArr.push(l);
    linksBySource.set(sk, sArr);
  }

  const detectedAlerts = new Map(); // ruleKey -> descriptor

  const addDetected = (desc) => {
    if (companyId && desc.companyId && desc.companyId !== companyId) return;
    if (shopId && desc.shopId && desc.shopId !== shopId) return;
    detectedAlerts.set(desc.ruleKey, desc);
  };

  // A. AR / AP partial payments & overdue debts (Scenarios: 10M paid 6M -> remaining 4M)
  for (const d of docs) {
    if (d.status === 'Đã hủy' || d.status === 'Nháp') continue;
    const total = toVndInt(d.amount);
    const settleLinks = (linksByTarget.get(`finance_document:${d.id}`) || []).filter((l) => l.link_type === 'payment_settlement');
    const dedup = computeDeduplicatedSettledVnd(settleLinks, { cashToBankMap });
    const paid = Math.max(toVndInt(d.paid_amount), dedup.settledVnd || 0);
    const remaining = total - paid;
    const mod = d.document_type === 'purchase' ? 'payables' : 'receivables';
    if (remaining > 0 && paid > 0) {
      const isOverdue = d.due_date && d.due_date < today;
      addDetected({
        ruleKey: `AR_PARTIAL_OPEN:finance_document:${d.id}`,
        alertCode: 'AR_PARTIAL_OPEN',
        companyId: d.company_id || '',
        shopId: d.shop_id || '',
        moduleKey: mod,
        entityType: 'finance_document',
        entityId: d.id,
        severity: isOverdue ? 'warning' : 'info',
        surfaceLevel: 'row',
        title: `${d.code} mới thu chi một phần, còn mở ${remaining.toLocaleString('vi-VN')} đ`,
        message: `${d.partner_name || 'Đối tác'}: Tổng ${total.toLocaleString('vi-VN')} đ, đã thanh toán ${paid.toLocaleString('vi-VN')} đ, còn lại ${remaining.toLocaleString('vi-VN')} đ${isOverdue ? ` (quá hạn từ ${d.due_date})` : ''}.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'finance_document', entityId: d.id, remaining },
        expectedAmount: total,
        actualAmount: paid,
        varianceAmount: remaining,
      });
    } else if (remaining > 0 && d.due_date && d.due_date < today) {
      addDetected({
        ruleKey: `DEBT_OVERDUE:finance_document:${d.id}`,
        alertCode: 'DEBT_OVERDUE',
        companyId: d.company_id || '',
        shopId: d.shop_id || '',
        moduleKey: mod,
        entityType: 'finance_document',
        entityId: d.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `${d.code} quá hạn thanh toán từ ${d.due_date}`,
        message: `Còn phải ${d.document_type === 'purchase' ? 'trả' : 'thu'} ${remaining.toLocaleString('vi-VN')} đ cho ${d.partner_name || 'đối tác'}.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'finance_document', entityId: d.id },
        expectedAmount: total,
        actualAmount: paid,
        varianceAmount: remaining,
      });
    }
  }

  // B. Platform / Marketplace Netting Discrepancies (100k - 4k fee/tax = 96k expected vs 95k received -> 1k diff)
  const allocsByEventId = new Map();
  for (const al of intermediaryAllocs) {
    const arr = allocsByEventId.get(al.receivable_event_id) || [];
    arr.push(al);
    allocsByEventId.set(al.receivable_event_id, arr);
  }
  const bankById = new Map(bankRows.map((b) => [b.id, b]));
  for (const ev of taxEvents) {
    const gross = toVndInt(ev.gross_amount);
    const feesAndTax = toVndInt(ev.platform_fee_amount) + toVndInt(ev.gateway_fee) + toVndInt(ev.marketplace_vat_withheld) + toVndInt(ev.marketplace_pit_withheld);
    if (feesAndTax <= 0 && !String(ev.payment_channel || '').match(/shopee|tiktok|lazada|thesieure|gachther|sàn/i)) continue;
    const expectedNet = ev.seller_net_amount > 0 ? toVndInt(ev.seller_net_amount) : Math.max(0, gross - feesAndTax);
    const allocList = allocsByEventId.get(ev.id) || [];
    const nettingLinks = (linksByTarget.get(`tax_hub_event:${ev.id}`) || []).filter((l) => l.link_type === 'marketplace_netting' || l.link_type === 'payment_settlement');
    let actualSettled = allocList.reduce((s, r) => s + toVndInt(r.allocated_amount), 0);
    if (actualSettled === 0 && nettingLinks.length > 0) {
      actualSettled = nettingLinks.reduce((s, r) => s + toVndInt(r.allocated_amount), 0);
    } else if (actualSettled === 0 && ev.bank_tx_id && bankById.has(ev.bank_tx_id)) {
      actualSettled = toVndInt(bankById.get(ev.bank_tx_id).amount);
    }
    const variance = expectedNet - actualSettled;
    if (actualSettled > 0 && Math.abs(variance) > 0 && ev.reconcile_status !== 'intermediary_fee_adjusted') {
      addDetected({
        ruleKey: `PLATFORM_NET_MISMATCH:tax_hub_event:${ev.id}`,
        alertCode: 'PLATFORM_NET_MISMATCH',
        companyId: ev.company_id || '',
        shopId: ev.shop_id || '',
        moduleKey: 'bank',
        entityType: 'tax_hub_event',
        entityId: ev.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Lệch tiền sàn ${Math.abs(variance).toLocaleString('vi-VN')} đ (${ev.external_id || ev.payment_code || ev.id})`,
        message: `Doanh thu ròng dự kiến ${expectedNet.toLocaleString('vi-VN')} đ (tổng ${gross.toLocaleString('vi-VN')} đ trừ phí và thuế sàn ${feesAndTax.toLocaleString('vi-VN')} đ), thực nhận ${actualSettled.toLocaleString('vi-VN')} đ. Cần đối chiếu khoản phí chênh lệch ${Math.abs(variance).toLocaleString('vi-VN')} đ.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'tax_hub_event', entityId: ev.id, variance },
        expectedAmount: expectedNet,
        actualAmount: actualSettled,
        varianceAmount: variance,
      });
    }
  }

  // C. Bank inflow unknown classification (not synced to cash and no confirmed settlement link)
  for (const b of bankRows) {
    if (b.transfer_type !== 'in') continue;
    const linkedCash = cashByBankTxId.get(b.id);
    const outLinks = (linksBySource.get(`bank_transaction:${b.id}`) || []).filter((l) => ['payment_settlement', 'bank_to_cash_sync', 'marketplace_netting'].includes(l.link_type));
    if (!linkedCash && outLinks.length === 0 && !b.matched_event_id) {
      addDetected({
        ruleKey: `BANK_INFLOW_UNCLASSIFIED:bank_transaction:${b.id}`,
        alertCode: 'BANK_INFLOW_UNCLASSIFIED',
        companyId: b.company_id || '',
        shopId: b.shop_id || '',
        moduleKey: 'bank',
        entityType: 'bank_transaction',
        entityId: b.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Tiền vào ${toVndInt(b.amount).toLocaleString('vi-VN')} đ chưa xác định shop và bản chất`,
        message: `GDNH ${b.reference_code || b.provider_tx_id} (${String(b.content || '').slice(0, 80)}): chưa rõ của shop nào, thu doanh thu mới hay thu công nợ cũ.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'bank_transaction', entityId: b.id },
        expectedAmount: toVndInt(b.amount),
        actualAmount: 0,
        varianceAmount: toVndInt(b.amount),
      });
    }
  }

  // D. Issued e-invoices without payment determination (#75 case)
  const cashById = new Map(cashRows.map((c) => [c.id, c]));
  for (const inv of einvoices) {
    if (!['issued', 'adjusted'].includes(inv.status)) continue;
    const invLinks = linksByTarget.get(`tax_hub_einvoice:${inv.id}`) || [];
    const hasSettle = invLinks.some((l) => ['payment_settlement', 'marketplace_netting'].includes(l.link_type));
    const hasCash = Boolean(inv.cash_transaction_id && cashById.has(inv.cash_transaction_id));
    const hasBank = Boolean(inv.bank_tx_id && bankById.has(inv.bank_tx_id));
    const hasEv = hasUploadedEvidence('tax_hub_einvoice', inv.id);
    if (!hasSettle && !hasCash && !hasBank && !hasEv) {
      addDetected({
        ruleKey: `EINVOICE_UNDETERMINED_PAYMENT:tax_hub_einvoice:${inv.id}`,
        alertCode: 'EINVOICE_UNDETERMINED_PAYMENT',
        companyId: inv.company_id || '',
        shopId: inv.shop_id || '',
        moduleKey: 'einvoices',
        entityType: 'tax_hub_einvoice',
        entityId: inv.id,
        severity: 'info',
        surfaceLevel: 'row',
        title: `Hóa đơn ${inv.invoice_series || ''}${inv.invoice_number || inv.reference_code} chưa xác định cách thanh toán`,
        message: `Giá trị ${toVndInt(inv.total_amount).toLocaleString('vi-VN')} đ đã phát hành nhưng chưa gắn giao dịch ngân hàng, phiếu thu hay cấn trừ công nợ.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'tax_hub_einvoice', entityId: inv.id },
        expectedAmount: toVndInt(inv.total_amount),
        actualAmount: 0,
        varianceAmount: toVndInt(inv.total_amount),
      });
    }
  }

  // D2. Draft / Failed e-invoices carrying generic placeholder item names before CQT issue
  for (const inv of einvoices) {
    if (!['draft', 'failed'].includes(inv.status)) continue;
    const items = safeJsonParse(inv.items_json, []);
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    const firstName = String(first.item_name || first.name || '').trim();
    if (isGenericItemNamePlain(firstName)) {
      addDetected({
        ruleKey: `EINVOICE_GENERIC_ITEM_NAME:tax_hub_einvoice:${inv.id}`,
        alertCode: 'EINVOICE_GENERIC_ITEM_NAME',
        companyId: inv.company_id || '',
        shopId: inv.shop_id || '',
        moduleKey: 'einvoices',
        entityType: 'tax_hub_einvoice',
        entityId: inv.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Bản nháp ${inv.reference_code} đang dùng tên hàng hóa chung chung ("${firstName || 'Trống'}")`,
        message: `Cần cập nhật đúng tên sản phẩm, dịch vụ thực tế và kiểm tra thuế suất ${Number(inv.vat_rate || 0)}% trước khi bấm Phát hành lên CQT.`,
        actionType: 'open_route',
        actionPayload: { route: '/admin/finance/e-invoice/list', entityId: inv.id },
        expectedAmount: toVndInt(inv.total_amount),
        actualAmount: toVndInt(inv.total_amount),
        varianceAmount: 0,
      });
    }
  }

  // E. Purchase / Expense hardware ambiguity (Mua RAM/SSD/thiet bi chua ro TSCD, Nhap kho, hay Chi phi) & >=5M non-cash threshold
  for (const c of cashRows) {
    if (c.status === 'Đã hủy' || c.transaction_type !== 'Chi') continue;
    const desc = `${c.category || ''} ${c.note || ''}`.toLowerCase();
    const isHardware = /(ram|ssd|nvme|cpu|laptop|máy tính|màn hình|server|thiết bị|linh kiện|card đồ họa)/.test(desc);
    const linkedUsage = (linksBySource.get(`cash_transaction:${c.id}`) || []).some((l) => ['asset_acquisition', 'source_to_target', 'order_to_invoice'].includes(l.link_type))
      || (linksByTarget.get(`cash_transaction:${c.id}`) || []).some((l) => ['asset_acquisition', 'order_to_invoice'].includes(l.link_type));
    const hasPurposeTag = Boolean(c.department || c.shop_id || (c.source_document && !c.source_document.startsWith('bank-tx:')));
    if (isHardware && !linkedUsage && !hasPurposeTag) {
      addDetected({
        ruleKey: `PURCHASE_PURPOSE_MISSING:cash_transaction:${c.id}`,
        alertCode: 'PURCHASE_PURPOSE_MISSING',
        companyId: c.company_id || '',
        shopId: c.shop_id || '',
        moduleKey: 'cash',
        entityType: 'cash_transaction',
        entityId: c.id,
        severity: 'warning',
        surfaceLevel: 'row',
        title: `Phiếu chi ${c.code} mua linh kiện / thiết bị chưa gắn mục đích sử dụng`,
        message: `Khoản chi ${toVndInt(c.amount).toLocaleString('vi-VN')} đ (${c.note || c.category}) chưa rõ ghi nhận Tài sản cố định, Nhập kho hàng hóa hay Chi phí của bộ phận/shop nào.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'cash_transaction', entityId: c.id },
        expectedAmount: toVndInt(c.amount),
        actualAmount: 0,
        varianceAmount: toVndInt(c.amount),
      });
    }
    const txDate = String(c.transaction_date || '').slice(0, 10);
    const nonCashLimit = txDate >= '2025-07-01' ? 5_000_000 : 20_000_000;
    if (c.source === 'petty' && toVndInt(c.amount) >= nonCashLimit && /(mua|hóa đơn|dịch vụ|thuê)/.test(desc)) {
      addDetected({
        ruleKey: `INPUT_VAT_NONCASH_RISK:cash_transaction:${c.id}`,
        alertCode: 'INPUT_VAT_NONCASH_RISK',
        companyId: c.company_id || '',
        shopId: c.shop_id || '',
        moduleKey: 'cash',
        entityType: 'cash_transaction',
        entityId: c.id,
        severity: 'error',
        surfaceLevel: 'row',
        title: `Phiếu chi tiền mặt ${c.code} vượt ngưỡng ${nonCashLimit.toLocaleString('vi-VN')} đ`,
        message: `Chi tiền mặt ${toVndInt(c.amount).toLocaleString('vi-VN')} đ có rủi ro không được khấu trừ thuế GTGT đầu vào và chi phí được trừ theo quy định thanh toán không dùng tiền mặt.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'cash_transaction', entityId: c.id },
        expectedAmount: toVndInt(c.amount),
        actualAmount: toVndInt(c.amount),
        varianceAmount: 0,
      });
    }
  }

  for (const ii of inputEinvs) {
    if (Number(ii.non_cash_required) === 1 && Number(ii.non_cash_compliant) === 0) {
      addDetected({
        ruleKey: `INPUT_VAT_NONCASH_COMPLIANCE:finance_input_einvoice:${ii.id}`,
        alertCode: 'INPUT_VAT_NONCASH_COMPLIANCE',
        companyId: ii.company_id || '',
        shopId: ii.shop_id || '',
        moduleKey: 'purchasing',
        entityType: 'finance_input_einvoice',
        entityId: ii.id,
        severity: 'error',
        surfaceLevel: 'row',
        title: `Hóa đơn đầu vào ${ii.invoice_series}${ii.invoice_number} chưa đủ chứng từ thanh toán không dùng tiền mặt`,
        message: `Tổng thanh toán ${toVndInt(ii.total_amount).toLocaleString('vi-VN')} đ từ ${ii.seller_name || 'nhà cung cấp'} cần gắn giao dịch ngân hàng để khấu trừ VAT ${toVndInt(ii.vat_amount).toLocaleString('vi-VN')} đ.`,
        actionType: 'open_link_inspector',
        actionPayload: { entityType: 'finance_input_einvoice', entityId: ii.id },
        expectedAmount: toVndInt(ii.total_amount),
        actualAmount: 0,
        varianceAmount: toVndInt(ii.vat_amount),
      });
    }
  }

  // F. HR / Payroll / BHXH / Contracts
  const empByUserId = new Map(empProfiles.map((e) => [e.user_id, e]));
  const insuredUserIds = new Set();
  for (const ins of insuranceRows) {
    const p = safeJsonParse(ins.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('giảm') || st.includes('dừng') || st.includes('nghỉ')) continue;
    if (p.userId) insuredUserIds.add(p.userId);
    if (p.employeeId) insuredUserIds.add(p.employeeId);
  }
  const unenrolledOfficialUsers = [];
  for (const u of users) {
    if (!u.is_active) continue;
    const ep = empByUserId.get(u.id);
    if (!ep) continue;
    const statusLower = String(ep.employment_status || '').toLowerCase();
    if (statusLower.includes('chính thức') && !insuredUserIds.has(u.id)) {
      unenrolledOfficialUsers.push(u);
    }
  }
  if (unenrolledOfficialUsers.length > 0) {
    const sampleNames = unenrolledOfficialUsers.slice(0, 3).map((u) => u.name || u.email).join(', ');
    addDetected({
      ruleKey: 'BHXH_UNENROLLED_ACTIVE:insurance',
      alertCode: 'BHXH_UNENROLLED_ACTIVE',
      companyId: '',
      shopId: '',
      moduleKey: 'insurance',
      entityType: 'workflow_summary',
      entityId: 'bhxh_unenrolled_group',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unenrolledOfficialUsers.length} nhân sự chính thức chưa có hồ sơ tham gia BHXH`,
      message: `Bao gồm: ${sampleNames}${unenrolledOfficialUsers.length > 3 ? ` và ${unenrolledOfficialUsers.length - 3} nhân sự khác` : ''}. Cần lập hồ sơ tăng mới BHXH bắt buộc theo Luật BHXH 41/2024/QH15.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/insurance/overview' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  for (const pr of payrollRows) {
    const p = safeJsonParse(pr.payload_json, {});
    const uId = p.userId || p.employeeId || '';
    const ep = uId ? empByUserId.get(uId) : null;
    const period = String(p.period || '').slice(0, 7);
    const joinDate = String(ep?.join_date || p.joinDate || '').slice(0, 10);
    if (period && joinDate && joinDate.slice(0, 7) === period && Number(joinDate.slice(8, 10)) > 1) {
      const actualDays = Number(p.actualWorkDays || 0);
      const stdDays = Number(p.standardWorkDays || 26);
      if (actualDays >= stdDays && !p.prorationConfirmed) {
        addDetected({
          ruleKey: `HR_MID_MONTH_PRORATION:payroll:${pr.record_key}`,
          alertCode: 'HR_MID_MONTH_PRORATION',
          companyId: p.companyId || '',
          shopId: '',
          moduleKey: 'payroll',
          entityType: 'payroll_run',
          entityId: pr.record_key,
          severity: 'warning',
          surfaceLevel: 'row',
          title: `Bảng lương kỳ ${period} của ${p.employeeName || pr.record_key} vào làm giữa tháng (${joinDate})`,
          message: `Ngày công hiện ghi ${actualDays}/${stdDays} ngày công chuẩn dù vào làm ngày ${joinDate}, cần kiểm tra proration lương theo ngày thực tế.`,
          actionType: 'open_module',
          actionPayload: { route: '/admin/finance/payroll', key: pr.record_key },
          expectedAmount: 0,
          actualAmount: toVndInt(p.netSalary),
          varianceAmount: 0,
        });
      }
    }
  }

  for (const c of contracts) {
    if (c.status === 'Đã hủy' || c.status === 'Hết hạn') continue;
    const endDate = String(c.end_date || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      const daysLeft = Math.round((Date.parse(endDate) - Date.parse(today)) / (1000 * 60 * 60 * 24));
      if (daysLeft >= 0 && daysLeft <= 30) {
        addDetected({
          ruleKey: `CONTRACT_EXPIRING_SOON:contract:${c.id}`,
          alertCode: 'CONTRACT_EXPIRING_SOON',
          companyId: '',
          shopId: '',
          moduleKey: 'contracts',
          entityType: 'contract',
          entityId: c.id,
          severity: daysLeft <= 7 ? 'error' : 'warning',
          surfaceLevel: 'row',
          title: `Hợp đồng ${c.code} sắp hết hạn sau ${daysLeft} ngày (${endDate})`,
          message: `Hợp đồng "${c.name}" với ${c.party_b_name || c.employee_name || 'đối tác'} cần gia hạn hoặc thanh lý trước ${endDate}.`,
          actionType: 'open_module',
          actionPayload: { route: '/admin/hr/contracts', contractId: c.id },
          expectedAmount: toVndInt(c.contract_value),
          actualAmount: 0,
          varianceAmount: 0,
        });
      }
    }
  }

  // G. Cross-module workflow integrity checks (Thu/Chi, Bank, E-Invoice, Inventory, Assets, GL)
  // Compliant with Vietnamese Accounting Law 88/2015/QH13, Decree 123/2020/ND-CP & 70/2025/ND-CP, VAT Law 48/2024/QH15
  const saleDocIds = new Set(docs.filter((d) => ['sale', 'invoice'].includes(d.document_type) && d.status !== 'Đã hủy').map((d) => d.id));
  const purchaseDocIds = new Set(docs.filter((d) => ['purchase', 'bill'].includes(d.document_type) && d.status !== 'Đã hủy').map((d) => d.id));
  const inputInvIds = new Set(inputEinvs.filter((ii) => ii.status !== 'cancelled').map((ii) => ii.id));
  const activeIssuedEinvs = einvoices.filter((e) => ['issued', 'adjusted'].includes(e.status));
  const issuedEinvIds = new Set(activeIssuedEinvs.map((e) => e.id));
  const issuedEinvByBankTxId = new Set(activeIssuedEinvs.map((e) => String(e.bank_tx_id || '').trim()).filter(Boolean));
  const issuedEinvByCashId = new Set(activeIssuedEinvs.map((e) => String(e.cash_transaction_id || '').trim()).filter(Boolean));

  const hasLinkedDoc = (entityType, entityId, targetIdSet) => {
    const srcLinks = linksBySource.get(`${entityType}:${entityId}`) || [];
    const tgtLinks = linksByTarget.get(`${entityType}:${entityId}`) || [];
    return [...srcLinks, ...tgtLinks].some((l) => targetIdSet.has(l.source_id) || targetIdSet.has(l.target_id));
  };

  // G1. Completed Revenue Cash-In without BOTH E-Invoice and Sales Document (or B2B/large >= 20M without contract/order)
  // Per NĐ 123/2020/NĐ-CP & Luật Kế toán 88/2015/QH13: B2C retail receipts already backed by a CQT E-Invoice (< 20M) do NOT require fabricating an individual Sales Order.
  const cashInMissingSales = cashRows.filter((c) => {
    if (c.status !== 'Đã hoàn thành' || c.transaction_type !== 'Thu') return false;
    const desc = `${c.category || ''} ${c.note || ''}`.toLowerCase();
    if (/(vốn góp|góp vốn|vay|lãi tiền gửi|hoàn ứng|thu hộ|nội bộ|chuyển quỹ|chuyển tiền|xác nhận liên kết|xác nhận ký hợp đồng)/.test(desc)) return false;
    if (hasUploadedEvidence('cash_transaction', c.id)) return false;
    const sd = String(c.source_document || '');
    const bankIdFromSrc = sd.startsWith('bank-tx:') ? sd.slice('bank-tx:'.length) : '';
    const hasSrcSale = Boolean(sd && !sd.startsWith('bank-tx:') && !sd.startsWith('einvoice:'));
    const hasSaleLink = hasSrcSale || hasLinkedDoc('cash_transaction', c.id, saleDocIds);
    const hasEinvCoverage = sd.startsWith('einvoice:')
      || issuedEinvByCashId.has(c.id)
      || (bankIdFromSrc && issuedEinvByBankTxId.has(bankIdFromSrc))
      || hasLinkedDoc('cash_transaction', c.id, issuedEinvIds);
    const isHighValueB2B = toVndInt(c.amount) >= 20_000_000;
    if (isHighValueB2B) return !hasSaleLink;
    return !hasSaleLink && !hasEinvCoverage;
  });
  if (cashInMissingSales.length > 0) {
    const totalAmt = cashInMissingSales.reduce((s, c) => s + toVndInt(c.amount), 0);
    const sample = cashInMissingSales.slice(0, 3).map((c) => c.code || c.id).join(', ');
    addDetected({
      ruleKey: 'CASH_IN_WITHOUT_SALES_ORDER:cash',
      alertCode: 'CASH_IN_WITHOUT_SALES_ORDER',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_in_no_sales:cash',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${cashInMissingSales.length} phiếu thu doanh thu chưa có Hóa đơn điện tử và chưa có chứng từ bán hàng gốc`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ (ví dụ: ${sample}) đã thu tiền nhưng chưa xuất HĐĐT và chưa có hợp đồng/chứng từ bán hàng đối chiếu theo NĐ 123/2020/NĐ-CP.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G2. B2B / High-Value (>= 20M) Issued E-Invoices without Contract / Sales Order / Evidence
  // Per Luật Kế toán 88/2015/QH13 & NĐ 123/2020/NĐ-CP: Small B2C "Bán cho người tiêu dùng" invoices do NOT require separate manual Sales Orders.
  const einvMissingSales = einvoices.filter((inv) => {
    if (!['issued', 'adjusted'].includes(inv.status)) return false;
    if (hasUploadedEvidence('tax_hub_einvoice', inv.id)) return false;
    const buyer = safeJsonParse(inv.buyer_json, {});
    const isB2BOrLarge = Boolean(String(buyer?.taxCode || '').trim())
      || buyer?.type === 'organization'
      || toVndInt(inv.total_amount) >= 20_000_000;
    if (!isB2BOrLarge) return false;
    return !hasLinkedDoc('tax_hub_einvoice', inv.id, saleDocIds);
  });
  if (einvMissingSales.length > 0) {
    const totalAmt = einvMissingSales.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    addDetected({
      ruleKey: 'EINVOICE_WITHOUT_SALES_ORDER:einvoices',
      alertCode: 'EINVOICE_WITHOUT_SALES_ORDER',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einv_no_sales:einvoices',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${einvMissingSales.length} hóa đơn doanh nghiệp / giá trị lớn chưa gắn Hợp đồng hoặc Chứng từ bán hàng`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ (hóa đơn có MST doanh nghiệp hoặc từ 20 triệu đồng) cần đối chiếu gắn Hợp đồng, Đơn đặt hàng hoặc Biên bản nghiệm thu gốc.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G3. Unposted Bank Inflows without Cash Voucher
  const unpostedBankIn = bankRows.filter((b) => {
    if (b.transfer_type !== 'in') return false;
    if (hasUploadedEvidence('bank_transaction', b.id)) return false;
    const hasCash = cashByBankTxId.has(b.id)
      || (linksBySource.get(`bank_transaction:${b.id}`) || []).some((l) => l.link_type === 'bank_to_cash_sync');
    return !hasCash && !b.matched_event_id;
  });
  if (unpostedBankIn.length > 0) {
    const totalAmt = unpostedBankIn.reduce((s, b) => s + toVndInt(b.amount), 0);
    addDetected({
      ruleKey: 'BANK_IN_WITHOUT_CASH_OR_ORDER:bank',
      alertCode: 'BANK_IN_WITHOUT_CASH_OR_ORDER',
      companyId: '',
      shopId: '',
      moduleKey: 'bank',
      entityType: 'workflow_summary',
      entityId: 'bank_in_unposted',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unpostedBankIn.length} giao dịch sao kê tiền vào chưa đối chiếu bản chất và chưa ghi Sổ Thu chi`,
      message: `Tổng số tiền ${totalAmt.toLocaleString('vi-VN')} đ trên sao kê ngân hàng chưa được đối chiếu bằng chứng nguồn thu/công nợ để hạch toán Sổ Thu chi theo Luật Kế toán 88/2015/QH13.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/bank-accounts' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G4. Completed Cash-Out >= 500k without Input VAT Invoice / Legal Purchase Evidence
  // Per Luật Thuế GTGT 48/2024/QH15 & NĐ 181/2025/NĐ-CP (>= 5M VND mandatory non-cash + VAT invoice from 01/07/2025) & Luật Thuế TNDN Điều 9
  const cashOutMissingPurchase = cashRows.filter((c) => {
    if (c.status !== 'Đã hoàn thành' || c.transaction_type !== 'Chi') return false;
    if (toVndInt(c.amount) < 500_000) return false;
    const desc = `${c.category || ''} ${c.note || ''}`.toLowerCase();
    if (/(lương|bhxh|bảo hiểm|thuế|nsnn|nội bộ|chuyển quỹ|tạm ứng|phí ngân hàng)/.test(desc)) return false;
    if (hasUploadedEvidence('cash_transaction', c.id)) return false;
    const hasSrc = Boolean(c.source_document && !String(c.source_document).startsWith('bank-tx:'));
    const hasPurchaseLink = hasLinkedDoc('cash_transaction', c.id, purchaseDocIds);
    const hasInputInvLink = hasLinkedDoc('cash_transaction', c.id, inputInvIds);
    return !hasSrc && !hasPurchaseLink && !hasInputInvLink;
  });
  if (cashOutMissingPurchase.length > 0) {
    const totalAmt = cashOutMissingPurchase.reduce((s, c) => s + toVndInt(c.amount), 0);
    const over5mCount = cashOutMissingPurchase.filter((c) => toVndInt(c.amount) >= 5_000_000).length;
    const sample = cashOutMissingPurchase.slice(0, 3).map((c) => c.code || c.id).join(', ');
    addDetected({
      ruleKey: 'CASH_OUT_WITHOUT_PURCHASE_DOC:cash',
      alertCode: 'CASH_OUT_WITHOUT_PURCHASE_DOC',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_out_no_purchase:cash',
      severity: over5mCount > 0 ? 'error' : 'warning',
      surfaceLevel: 'banner',
      title: `${cashOutMissingPurchase.length} phiếu chi mua hàng thiếu Hóa đơn đầu vào hoặc Bằng chứng chi phí hợp lệ`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ${over5mCount > 0 ? ` (gồm ${over5mCount} khoản từ 5 triệu đồng trở lên bắt buộc có HĐ GTGT + UNC theo Luật Thuế GTGT 48/2024/QH15)` : ''} (ví dụ: ${sample}). Cần đính kèm Hóa đơn GTGT đầu vào (XML/PDF) hoặc Bảng kê 01/TNDN.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/purchasing/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G5. Inventory movements without upstream order / invoice
  const unlinkedStockMoves = stockRows.filter((sr) => {
    const p = safeJsonParse(sr.payload_json, {});
    if (String(p.status || '').toLowerCase().includes('hủy')) return false;
    return !p.sourceDocumentId && !p.orderId && !p.invoiceId && !p.referenceCode && !p.documentCode;
  });
  if (unlinkedStockMoves.length > 0) {
    addDetected({
      ruleKey: 'STOCK_MOVEMENT_WITHOUT_ORDER:inventory',
      alertCode: 'STOCK_MOVEMENT_WITHOUT_ORDER',
      companyId: '',
      shopId: '',
      moduleKey: 'inventory',
      entityType: 'workflow_summary',
      entityId: 'stock_no_order',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unlinkedStockMoves.length} phiếu nhập/xuất kho chưa gắn Đơn hàng hoặc Hóa đơn gốc`,
      message: 'Các phiếu kho không gắn chứng từ gốc dễ gây lệch tồn kho và giá vốn TK 632.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/inventory/catalog' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // G6. Fixed Assets without acquisition voucher / input invoice
  const assetsMissingDoc = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    if (cost <= 0) return false;
    const hasDoc = Boolean(p.invoiceCode || p.inputInvoiceId || p.sourceDocumentId || p.purchaseOrderId || p.cashTransactionId);
    const hasLink = (linksByTarget.get(`asset:${ar.record_key}`) || []).length > 0
      || (linksBySource.get(`asset:${ar.record_key}`) || []).length > 0
      || hasUploadedEvidence('asset', ar.record_key);
    return !hasDoc && !hasLink;
  });
  if (assetsMissingDoc.length > 0) {
    const totalCost = assetsMissingDoc.reduce((s, ar) => {
      const p = safeJsonParse(ar.payload_json, {});
      return s + toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    }, 0);
    addDetected({
      ruleKey: 'ASSET_WITHOUT_ACQUISITION_DOC:assets',
      alertCode: 'ASSET_WITHOUT_ACQUISITION_DOC',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'assets_no_doc',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${assetsMissingDoc.length} tài sản chưa gắn Hóa đơn đầu vào hoặc Phiếu chi mua sắm`,
      message: `Tổng nguyên giá ${totalCost.toLocaleString('vi-VN')} đ cần liên kết chứng từ mua sắm gốc để đảm bảo hợp lệ khấu hao và thuế TNDN.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/list' },
      expectedAmount: totalCost,
      actualAmount: 0,
      varianceAmount: totalCost,
    });
  }

  // G7. General Ledger invalid / self-offsetting entries
  const invalidGlEntries = glRows.filter((gr) => {
    const p = safeJsonParse(gr.payload_json, {});
    const debit = String(p.debitAccount || '').trim();
    const credit = String(p.creditAccount || '').trim();
    const amt = Number(p.amount || 0);
    return !debit || !credit || debit === credit || !Number.isFinite(amt) || amt <= 0;
  });
  if (invalidGlEntries.length > 0) {
    addDetected({
      ruleKey: 'UNBALANCED_GL:ledger',
      alertCode: 'UNBALANCED_GL',
      companyId: '',
      shopId: '',
      moduleKey: 'ledger',
      entityType: 'workflow_summary',
      entityId: 'gl_invalid_entries',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${invalidGlEntries.length} bút toán Sổ cái bị trùng tài khoản Nợ/Có hoặc số tiền không hợp lệ`,
      message: 'Cần rà soát và lập bút toán điều chỉnh trên Sổ cái tổng hợp để đảm bảo cân đối kế toán.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/general/other' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // G8. Issued E-Invoices carrying generic default item names (exclude already replaced/cancelled)
  const replacedParentIds = new Set(einvoices.map((e) => String(e.parent_einvoice_id || '').trim()).filter(Boolean));
  const issuedGenericEinvs = einvoices.filter((inv) => {
    if (!['issued', 'adjusted'].includes(inv.status)) return false;
    if (replacedParentIds.has(String(inv.id || '').trim())) return false;
    const items = safeJsonParse(inv.items_json, []);
    const first = Array.isArray(items) && items[0] ? items[0] : {};
    return isGenericItemNamePlain(first.item_name || first.name || '');
  });
  if (issuedGenericEinvs.length > 0) {
    const totalAmt = issuedGenericEinvs.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    addDetected({
      ruleKey: 'EINVOICE_ISSUED_GENERIC_ITEM_NAME:einvoices',
      alertCode: 'EINVOICE_ISSUED_GENERIC_ITEM_NAME',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoices_issued_generic',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${issuedGenericEinvs.length} hóa đơn đã phát hành mang tên mặc định chung chung`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ đang ghi tên mặc định ("Dịch vụ công nghệ thông tin"...) cần kiểm tra thay thế hoặc điều chỉnh nếu sai mặt hàng.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list?status=generic_item' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // G9. Missing Revenue Sources (Nguon thu) despite active cashflow / bank / einvoice data
  const activeShopSources = (shopSourcesRows || []).filter((s) => s.status !== 'inactive');
  const activeEinvoiceCount = einvoices.filter((e) => !['cancelled', 'voided_draft'].includes(e.status)).length;
  const activeCashCount = cashRows.filter((c) => c.status !== 'Đã hủy').length;
  const activeBankCount = bankRows.length;
  if (activeShopSources.length === 0 && (activeEinvoiceCount > 0 || activeCashCount > 0 || activeBankCount > 0 || glRows.length > 0)) {
    const summaryParts = [];
    if (activeEinvoiceCount > 0) summaryParts.push(`${activeEinvoiceCount} hóa đơn điện tử`);
    if (activeBankCount > 0) summaryParts.push(`${activeBankCount} giao dịch sao kê ngân hàng`);
    if (activeCashCount > 0) summaryParts.push(`${activeCashCount} phiếu thu chi`);
    const summaryText = summaryParts.join(', ') || `${glRows.length} bút toán sổ cái`;
    addDetected({
      ruleKey: 'NO_REVENUE_SOURCE_CONFIGURED:einvoices',
      alertCode: 'NO_REVENUE_SOURCE_CONFIGURED',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'no_revenue_source_global',
      severity: 'error',
      surfaceLevel: 'banner',
      title: 'Chưa khai báo Nguồn thu nhưng đã phát sinh hóa đơn, sao kê và dòng tiền',
      message: `Hệ thống đang có ${summaryText} nhưng chưa tạo Nguồn thu nào. Hãy khai báo từng Nguồn thu kèm Tên hàng hóa, dịch vụ và thuế suất GTGT riêng.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  } else if (activeShopSources.length > 0) {
    const shopsMissingItem = activeShopSources.filter((s) => !String(s.default_item_name || '').trim());
    if (shopsMissingItem.length > 0) {
      addDetected({
        ruleKey: 'REVENUE_SOURCE_MISSING_ITEM:einvoices',
        alertCode: 'REVENUE_SOURCE_MISSING_ITEM',
        companyId: '',
        shopId: '',
        moduleKey: 'einvoices',
        entityType: 'workflow_summary',
        entityId: 'revenue_source_missing_item',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${shopsMissingItem.length} Nguồn thu chưa khai báo Tên hàng hóa, dịch vụ`,
        message: `Các nguồn thu (${shopsMissingItem.slice(0, 3).map((s) => s.name || s.code).join(', ')}) cần khai báo Tên hàng hóa, dịch vụ và thuế suất GTGT riêng để xuất hóa đơn chính xác.`,
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }

    const einvNoShop = einvoices.filter((e) => ['issued', 'adjusted', 'draft'].includes(e.status) && !replacedParentIds.has(String(e.id || '').trim()) && !String(e.shop_id || '').trim());
    if (einvNoShop.length > 0) {
      addDetected({
        ruleKey: 'EINVOICE_MISSING_REVENUE_SOURCE:einvoices',
        alertCode: 'EINVOICE_MISSING_REVENUE_SOURCE',
        companyId: '',
        shopId: '',
        moduleKey: 'einvoices',
        entityType: 'workflow_summary',
        entityId: 'einvoices_no_shop',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${einvNoShop.length} hóa đơn điện tử chưa gắn Nguồn thu`,
        message: 'Các hóa đơn chưa gắn Nguồn thu sẽ không tổng hợp được doanh thu và đối chiếu mặt hàng theo từng nguồn.',
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }

    const bankInNoShop = bankRows.filter((b) => String(b.transfer_type || '').toLowerCase() === 'in' && !String(b.shop_id || '').trim());
    if (bankInNoShop.length > 0) {
      addDetected({
        ruleKey: 'BANK_TX_MISSING_REVENUE_SOURCE:bank',
        alertCode: 'BANK_TX_MISSING_REVENUE_SOURCE',
        companyId: '',
        shopId: '',
        moduleKey: 'bank',
        entityType: 'workflow_summary',
        entityId: 'bank_no_shop',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${bankInNoShop.length} giao dịch sao kê tiền vào chưa gắn Nguồn thu`,
        message: 'Cần gắn Nguồn thu cho sao kê ngân hàng để hệ thống nhận diện đúng mặt hàng, thuế suất và báo cáo dòng tiền theo nguồn.',
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }

    const cashNoShop = cashRows.filter((c) => c.status !== 'Đã hủy' && !String(c.shop_id || '').trim() && (!c.allocations_json || c.allocations_json === '[]'));
    if (cashNoShop.length > 0) {
      addDetected({
        ruleKey: 'CASH_TX_MISSING_REVENUE_SOURCE:cash',
        alertCode: 'CASH_TX_MISSING_REVENUE_SOURCE',
        companyId: '',
        shopId: '',
        moduleKey: 'cash',
        entityType: 'workflow_summary',
        entityId: 'cash_no_shop',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: `${cashNoShop.length} phiếu thu chi chưa gắn Nguồn thu`,
        message: 'Phiếu thu chi chưa gắn Nguồn thu sẽ không lên báo cáo lãi lỗ và đối chiếu dòng tiền theo từng nguồn.',
        actionType: 'open_module',
        actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }
  }

  // H1. HR: Active employees missing department
  const activeUsersList = users.filter((u) => Number(u.is_active) === 1);
  const profileByUserId = new Map(empProfiles.map((p) => [String(p.user_id || p.id || ''), p]));
  const empMissingDept = activeUsersList.filter((u) => {
    const p = profileByUserId.get(String(u.id));
    return !String(p?.department || '').trim();
  });
  if (empMissingDept.length > 0) {
    addDetected({
      ruleKey: 'HR_EMPLOYEE_MISSING_DEPARTMENT:hr',
      alertCode: 'HR_EMPLOYEE_MISSING_DEPARTMENT',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'hr_missing_dept',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${empMissingDept.length} nhân sự đang hoạt động chưa gắn Phòng ban / Đơn vị`,
      message: 'Nhân sự chưa gắn phòng ban sẽ không lên đúng bảng công, bảng lương theo đơn vị và báo cáo chi phí nhân sự.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/employees' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H2. HR / Contracts: Expired or unsigned contracts past start date
  const expiredOrUnsignedContracts = contracts.filter((c) => {
    const endDate = String(c.end_date || '').slice(0, 10);
    const startDate = String(c.start_date || '').slice(0, 10);
    const status = String(c.status || '').toLowerCase();
    const isExpired = Boolean(endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate) && endDate < today && !status.includes('chấm dứt') && !status.includes('hủy') && !status.includes('thanh lý'));
    const isOverdueSign = Boolean(status.includes('chờ ký') && startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate) && startDate <= today);
    return isExpired || isOverdueSign;
  });
  if (expiredOrUnsignedContracts.length > 0) {
    addDetected({
      ruleKey: 'HR_CONTRACT_EXPIRED_OR_UNSIGNED:hr',
      alertCode: 'HR_CONTRACT_EXPIRED_OR_UNSIGNED',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'hr_contracts_attention',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${expiredOrUnsignedContracts.length} hợp đồng đã quá hạn hoặc quá ngày hiệu lực nhưng vẫn Chờ ký`,
      message: 'Cần rà soát gia hạn, thanh lý hoặc hoàn tất ký số hợp đồng để đảm bảo tuân thủ pháp lý lao động và dịch vụ.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H3. Attendance: Pending leave / OT requests
  const pendingAttendanceReqs = (leaveRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    return st.includes('chờ') || st === 'pending';
  });
  if (pendingAttendanceReqs.length > 0) {
    addDetected({
      ruleKey: 'ATTENDANCE_PENDING_REQUESTS:attendance',
      alertCode: 'ATTENDANCE_PENDING_REQUESTS',
      companyId: '',
      shopId: '',
      moduleKey: 'attendance',
      entityType: 'workflow_summary',
      entityId: 'attendance_pending_reqs',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${pendingAttendanceReqs.length} đơn nghỉ phép hoặc tăng ca đang Chờ duyệt`,
      message: 'Cần phê duyệt hoặc từ chối đơn trước kỳ chốt công để tránh sai lệch ngày công và lương thực lĩnh.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/attendance/requests' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H4. CRM: Organization customers/suppliers missing Tax Code
  const crmMissingTax = (crmRows || []).filter((c) => {
    const cType = String(c.contact_type || '').toLowerCase();
    const isOrg = cType.includes('org') || cType.includes('company') || cType.includes('doanh') || cType.includes('supplier') || cType.includes('ncc');
    return isOrg && !String(c.tax_code || '').trim();
  });
  if (crmMissingTax.length > 0) {
    addDetected({
      ruleKey: 'CRM_PARTNER_MISSING_TAX_CODE:crm',
      alertCode: 'CRM_PARTNER_MISSING_TAX_CODE',
      companyId: '',
      shopId: '',
      moduleKey: 'crm',
      entityType: 'workflow_summary',
      entityId: 'crm_missing_tax',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${crmMissingTax.length} đối tác doanh nghiệp / nhà cung cấp chưa có Mã số thuế`,
      message: 'Thiếu mã số thuế trên danh mục CRM sẽ làm sai lệch thông tin xuất hóa đơn điện tử và đối chiếu hóa đơn đầu vào.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/crm/customers' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H5. Tasks: Overdue incomplete tasks
  const overdueTasks = (taskRows || []).filter((t) => {
    const due = String(t.due_date || '').slice(0, 10);
    const st = String(t.status || '').toLowerCase();
    const isDone = st.includes('hoàn thành') || st.includes('done') || st.includes('completed') || st.includes('hủy') || st.includes('cancel');
    return !isDone && Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today);
  });
  if (overdueTasks.length > 0) {
    addDetected({
      ruleKey: 'TASK_OVERDUE_INCOMPLETE:tasks',
      alertCode: 'TASK_OVERDUE_INCOMPLETE',
      companyId: '',
      shopId: '',
      moduleKey: 'tasks',
      entityType: 'workflow_summary',
      entityId: 'tasks_overdue',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${overdueTasks.length} công việc đã quá hạn nhưng chưa hoàn thành`,
      message: 'Cần cập nhật tiến độ, điều chỉnh thời hạn hoặc phân công lại người phụ trách.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/plans/tasks' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H6. Proposals: Pending proposals
  const pendingProposals = (proposalRows || []).filter((pr) => {
    const st = String(pr.status || '').toLowerCase();
    return st.includes('chờ') || st === 'pending';
  });
  if (pendingProposals.length > 0) {
    addDetected({
      ruleKey: 'PROPOSAL_PENDING_APPROVAL:proposals',
      alertCode: 'PROPOSAL_PENDING_APPROVAL',
      companyId: '',
      shopId: '',
      moduleKey: 'proposals',
      entityType: 'workflow_summary',
      entityId: 'proposals_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${pendingProposals.length} tờ trình / đề xuất đang chờ phê duyệt`,
      message: 'Cần rà soát phê duyệt kịp thời để không làm chậm quy trình mua sắm, tạm ứng hoặc nhân sự.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/proposals' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // H7. Tax: Input e-invoices not yet reconciled / posted
  const unpostedInputEinvs = (inputEinvs || []).filter((ie) => {
    const st = String(ie.status || '').toLowerCase();
    return !st.includes('posted') && !st.includes('đã hạch toán') && !st.includes('hủy') && !st.includes('cancel');
  });
  if (unpostedInputEinvs.length > 0) {
    const totalAmt = unpostedInputEinvs.reduce((s, ie) => s + toVndInt(ie.total_amount || 0), 0);
    addDetected({
      ruleKey: 'TAX_INPUT_EINVOICE_UNPOSTED:tax',
      alertCode: 'TAX_INPUT_EINVOICE_UNPOSTED',
      companyId: '',
      shopId: '',
      moduleKey: 'tax',
      entityType: 'workflow_summary',
      entityId: 'tax_input_unposted',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unpostedInputEinvs.length} hóa đơn đầu vào chưa hạch toán / đối chiếu khấu trừ thuế`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ cần đối chiếu chứng từ mua hàng và hạch toán TK 133 để khấu trừ thuế GTGT đúng kỳ.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/purchasing/input-invoices' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // H8. Documents: Pending/draft official documents
  const draftDocs = (docArchiveRows || []).filter((d) => {
    const st = String(d.status || '').toLowerCase();
    return st.includes('nháp') || st.includes('chờ') || st === 'draft' || st === 'pending';
  });
  if (draftDocs.length > 0) {
    addDetected({
      ruleKey: 'DOCUMENT_PENDING_REVIEW:documents',
      alertCode: 'DOCUMENT_PENDING_REVIEW',
      companyId: '',
      shopId: '',
      moduleKey: 'documents',
      entityType: 'workflow_summary',
      entityId: 'documents_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${draftDocs.length} văn bản / tài liệu đang ở trạng thái nháp hoặc chờ duyệt`,
      message: 'Cần hoàn tất ban hành hoặc ký duyệt để lưu trữ tập trung đúng quy trình.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/documents/overview' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I1. Loans overdue or due within 14 days
  const soon14 = new Date(Date.now() + (14 * 86400000) + (7 * 3600000)).toISOString().slice(0, 10);
  const dueLoans = (loanRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('tất toán') || st.includes('hủy') || st.includes('closed')) return false;
    const rem = toVndInt(p.remainingAmount ?? p.principal ?? p.amount ?? 0);
    const due = String(p.maturityDate || p.dueDate || p.nextPaymentDate || '').slice(0, 10);
    return rem > 0 && Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due <= soon14);
  });
  if (dueLoans.length > 0) {
    const totalAmt = dueLoans.reduce((s, r) => {
      const p = safeJsonParse(r.payload_json, {});
      return s + toVndInt(p.remainingAmount ?? p.principal ?? p.amount ?? 0);
    }, 0);
    addDetected({
      ruleKey: 'LOAN_OVERDUE_OR_DUE_SOON:loans',
      alertCode: 'LOAN_OVERDUE_OR_DUE_SOON',
      companyId: '',
      shopId: '',
      moduleKey: 'loans',
      entityType: 'workflow_summary',
      entityId: 'loans_due',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${dueLoans.length} khoản vay quá hạn hoặc sắp đến hạn thanh toán`,
      message: `Tổng dư nợ cần theo dõi ${totalAmt.toLocaleString('vi-VN')} đ. Hãy ghi nhận trả nợ hoặc gia hạn khế ước vay kịp thời.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/loans' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // I2. Employee advances overdue / unsettled
  const overdueAdvances = (advanceRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('đã hoàn') || st.includes('hoàn thành') || st.includes('hủy')) return false;
    const rem = toVndInt(p.remainingAmount ?? p.amount ?? 0);
    const due = String(p.dueDate || p.settlementDeadline || '').slice(0, 10);
    return rem > 0 && (!due || due <= today);
  });
  if (overdueAdvances.length > 0) {
    const totalAmt = overdueAdvances.reduce((s, r) => {
      const p = safeJsonParse(r.payload_json, {});
      return s + toVndInt(p.remainingAmount ?? p.amount ?? 0);
    }, 0);
    addDetected({
      ruleKey: 'ADVANCE_OVERDUE_UNSETTLED:advances',
      alertCode: 'ADVANCE_OVERDUE_UNSETTLED',
      companyId: '',
      shopId: '',
      moduleKey: 'advances',
      entityType: 'workflow_summary',
      entityId: 'advances_overdue',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${overdueAdvances.length} khoản tạm ứng nhân viên chưa hoàn ứng hoặc quá hạn`,
      message: `Tổng số dư tạm ứng TK 141 đang treo ${totalAmt.toLocaleString('vi-VN')} đ cần làm thủ tục hoàn ứng hoặc quyết toán chứng từ.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/advances' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // I3. Prepaid expenses pending current-month allocation
  const currentMonth = today.slice(0, 7);
  const pendingPrepaid = (prepaidRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('hết') || st.includes('hủy') || st.includes('ngừng')) return false;
    const rem = toVndInt(p.remainingAmount ?? p.amount ?? p.totalAmount ?? 0);
    return rem > 0 && String(p.lastAllocatedPeriod || '') !== currentMonth;
  });
  if (pendingPrepaid.length > 0) {
    const totalRem = pendingPrepaid.reduce((s, r) => {
      const p = safeJsonParse(r.payload_json, {});
      return s + toVndInt(p.remainingAmount ?? p.amount ?? p.totalAmount ?? 0);
    }, 0);
    addDetected({
      ruleKey: 'PREPAID_PENDING_ALLOCATION:prepaid',
      alertCode: 'PREPAID_PENDING_ALLOCATION',
      companyId: '',
      shopId: '',
      moduleKey: 'prepaid',
      entityType: 'workflow_summary',
      entityId: 'prepaid_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${pendingPrepaid.length} khoản chi phí trả trước TK 242 chưa phân bổ kỳ ${currentMonth}`,
      message: `Tổng giá trị còn lại ${totalRem.toLocaleString('vi-VN')} đ cần chạy phân bổ chi phí vào kỳ hiện tại.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/prepaid-expenses' },
      expectedAmount: totalRem,
      actualAmount: 0,
      varianceAmount: totalRem,
    });
  }

  // I4. Budget overrun
  const overrunBudgets = (budgetRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const planned = toVndInt(p.plannedAmount ?? p.amount ?? 0);
    const actual = toVndInt(p.actualAmount ?? p.spent ?? 0);
    return planned > 0 && actual > planned;
  });
  if (overrunBudgets.length > 0) {
    const overAmt = overrunBudgets.reduce((s, r) => {
      const p = safeJsonParse(r.payload_json, {});
      return s + Math.max(0, toVndInt(p.actualAmount ?? p.spent ?? 0) - toVndInt(p.plannedAmount ?? p.amount ?? 0));
    }, 0);
    addDetected({
      ruleKey: 'BUDGET_OVERRUN:budget',
      alertCode: 'BUDGET_OVERRUN',
      companyId: '',
      shopId: '',
      moduleKey: 'budget',
      entityType: 'workflow_summary',
      entityId: 'budget_overrun',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overrunBudgets.length} hạng mục chi vượt hạn mức ngân sách được duyệt`,
      message: `Tổng mức vượt ngân sách ${overAmt.toLocaleString('vi-VN')} đ. Cần rà soát cắt giảm chi phí hoặc phê duyệt điều chỉnh ngân sách.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/budget' },
      expectedAmount: 0,
      actualAmount: overAmt,
      varianceAmount: overAmt,
    });
  }

  // I5. Digital certificates expired or expiring within 30 days
  const soon30 = new Date(Date.now() + (30 * 86400000) + (7 * 3600000)).toISOString().slice(0, 10);
  const expiringCerts = (certRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const exp = String(p.validTo || p.expiryDate || p.expiresAt || '').slice(0, 10);
    return Boolean(exp && /^\d{4}-\d{2}-\d{2}$/.test(exp) && exp <= soon30);
  });
  if (expiringCerts.length > 0) {
    addDetected({
      ruleKey: 'CERT_EXPIRED_OR_EXPIRING:digital_signature',
      alertCode: 'CERT_EXPIRED_OR_EXPIRING',
      companyId: '',
      shopId: '',
      moduleKey: 'digital_signature',
      entityType: 'workflow_summary',
      entityId: 'cert_expiring',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${expiringCerts.length} chứng thư số đã hết hạn hoặc sắp hết hạn trong 30 ngày`,
      message: 'Chứng thư số hết hạn sẽ làm gián đoạn ký hóa đơn điện tử, tờ khai thuế và hợp đồng số.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/digital-signature/certificates' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I6. Negative petty cash balance
  const pettyIn = cashRows.filter((c) => c.source === 'petty' && c.transaction_type === 'Thu' && c.status !== 'Đã hủy').reduce((s, c) => s + toVndInt(c.amount), 0);
  const pettyOut = cashRows.filter((c) => c.source === 'petty' && c.transaction_type === 'Chi' && c.status !== 'Đã hủy').reduce((s, c) => s + toVndInt(c.amount), 0);
  if (pettyOut > pettyIn) {
    const deficit = pettyOut - pettyIn;
    addDetected({
      ruleKey: 'NEGATIVE_CASH_BALANCE:cash',
      alertCode: 'NEGATIVE_CASH_BALANCE',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'negative_petty_cash',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `Quỹ tiền mặt bị âm ${deficit.toLocaleString('vi-VN')} đ`,
      message: 'Tổng chi tiền mặt đang vượt tổng thu tiền mặt. Cần kiểm tra phiếu thu bổ sung, rút ngân hàng nhập quỹ hoặc đối chiếu kiểm kê quỹ.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/audit' },
      expectedAmount: pettyOut,
      actualAmount: pettyIn,
      varianceAmount: deficit,
    });
  }

  // I7. Fixed assets >= 30M without depreciation entry
  const depreciatedAssetKeys = new Set((depreciationRows || []).map((r) => {
    const p = safeJsonParse(r.payload_json, {});
    return String(p.assetKey || p.assetId || p.assetCode || '').trim();
  }).filter(Boolean));
  const assetsMissingDepr = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    if (cost < 30000000) return false;
    const key = String(ar.record_key || '').trim();
    const codeKey = String(p.code || '').trim();
    return !depreciatedAssetKeys.has(key) && (!codeKey || !depreciatedAssetKeys.has(codeKey));
  });
  if (assetsMissingDepr.length > 0) {
    addDetected({
      ruleKey: 'ASSET_MISSING_DEPRECIATION:assets',
      alertCode: 'ASSET_MISSING_DEPRECIATION',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'assets_no_depr',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${assetsMissingDepr.length} tài sản cố định nguyên giá từ 30 triệu chưa trích khấu hao`,
      message: 'Tài sản cố định cần được tính và trích khấu hao định kỳ theo Thông tư 45/2013/TT-BTC để ghi nhận chi phí hợp lệ.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/depreciation' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I8. Broken assets without repair/maintenance ticket
  const repairedKeys = new Set((maintenanceRows || []).map((r) => {
    const p = safeJsonParse(r.payload_json, {});
    return String(p.assetKey || p.assetId || p.assetCode || '').trim();
  }).filter(Boolean));
  const brokenAssets = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (!st.includes('hỏng') && !st.includes('sửa') && !st.includes('broken')) return false;
    return !repairedKeys.has(String(ar.record_key || '').trim());
  });
  if (brokenAssets.length > 0) {
    addDetected({
      ruleKey: 'ASSET_BROKEN_NO_REPAIR:assets',
      alertCode: 'ASSET_BROKEN_NO_REPAIR',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'assets_broken',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${brokenAssets.length} tài sản đang báo hỏng nhưng chưa lập phiếu sửa chữa`,
      message: 'Cần lập phiếu sửa chữa hoặc bảo trì để theo dõi chi phí và thời gian khôi phục thiết bị.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/repairs' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I9. Approved purchase requests without Purchase Order
  const approvedPRs = docs.filter((d) => {
    if (d.document_type !== 'purchase') return false;
    const sub = String(d.subtype || '').toLowerCase();
    const st = String(d.status || '').toLowerCase();
    return sub.includes('yêu cầu') && (st.includes('duyệt') || st.includes('approved'));
  });
  const poCount = docs.filter((d) => d.document_type === 'purchase' && !String(d.subtype || '').toLowerCase().includes('yêu cầu')).length;
  if (approvedPRs.length > 0 && poCount === 0) {
    addDetected({
      ruleKey: 'PURCHASE_REQUEST_WITHOUT_PO:purchasing',
      alertCode: 'PURCHASE_REQUEST_WITHOUT_PO',
      companyId: '',
      shopId: '',
      moduleKey: 'purchasing',
      entityType: 'workflow_summary',
      entityId: 'pr_without_po',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${approvedPRs.length} yêu cầu mua sắm đã duyệt nhưng chưa lập Đơn mua hàng`,
      message: 'Yêu cầu mua sắm đã phê duyệt cần chuyển thành Đơn mua hàng chính thức để theo dõi giao hàng và công nợ 331.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/purchasing/orders' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I10. Incomplete Bank Account metadata
  const incompleteBanks = (bankAccountRows || []).filter((b) => {
    if (String(b.status || '').toLowerCase().includes('đóng') || String(b.status || '').toLowerCase().includes('ngừng')) return false;
    return !String(b.ledger_account_code || '').trim() || !String(b.account_holder || '').trim() || !String(b.bank_name || '').trim();
  });
  if (incompleteBanks.length > 0) {
    addDetected({
      ruleKey: 'BANK_ACCOUNT_INCOMPLETE:bank',
      alertCode: 'BANK_ACCOUNT_INCOMPLETE',
      companyId: '',
      shopId: '',
      moduleKey: 'bank',
      entityType: 'workflow_summary',
      entityId: 'bank_incomplete',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${incompleteBanks.length} tài khoản ngân hàng thiếu Chủ tài khoản hoặc Tài khoản kế toán`,
      message: 'Cần bổ sung đầy đủ tài khoản kế toán (1121 / 1388) và tên chủ tài khoản để đối soát Sổ cái chính xác.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/bank-accounts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I11. Active non-admin employees without any contract
  const contractNamesSet = new Set(contracts.map((c) => String(c.employee_name || c.party_b_name || '').trim().toLowerCase()).filter(Boolean));
  const activeNoContract = users.filter((u) => Number(u.is_active) === 1 && String(u.role || '').toUpperCase() !== 'ADMIN' && !contractNamesSet.has(String(u.name || '').trim().toLowerCase()));
  if (activeNoContract.length > 0) {
    addDetected({
      ruleKey: 'HR_ACTIVE_NO_CONTRACT:hr',
      alertCode: 'HR_ACTIVE_NO_CONTRACT',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'hr_no_contract',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${activeNoContract.length} nhân sự đang hoạt động chưa có Hợp đồng lao động`,
      message: 'Mọi nhân sự làm việc chính thức hoặc thử việc cần có hợp đồng lao động để hợp lệ chi phí lương khi quyết toán thuế TNDN.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I12. Tickets overdue or unassigned
  const attentionTickets = (ticketRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('đóng') || st.includes('hoàn thành') || st.includes('đã xử lý') || st.includes('closed') || st.includes('resolved')) return false;
    const due = String(p.dueDate || p.slaDeadline || '').slice(0, 10);
    return !String(p.assignee || p.assigneeId || '').trim() || Boolean(due && due < today);
  });
  if (attentionTickets.length > 0) {
    addDetected({
      ruleKey: 'TICKET_OVERDUE_OR_UNASSIGNED:tickets',
      alertCode: 'TICKET_OVERDUE_OR_UNASSIGNED',
      companyId: '',
      shopId: '',
      moduleKey: 'tickets',
      entityType: 'workflow_summary',
      entityId: 'tickets_attention',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${attentionTickets.length} ticket hỗ trợ / sự cố chưa phân công hoặc quá hạn SLA`,
      message: 'Cần gán người phụ trách và phản hồi xử lý để tránh vi phạm cam kết SLA nội bộ.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/tickets' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I13. Workflow requests pending approval
  const pendingWorkflowReqs = (workflowReqRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    return st.includes('chờ') || st === 'pending';
  });
  if (pendingWorkflowReqs.length > 0) {
    addDetected({
      ruleKey: 'WORKFLOW_PENDING_REQUESTS:workflows',
      alertCode: 'WORKFLOW_PENDING_REQUESTS',
      companyId: '',
      shopId: '',
      moduleKey: 'workflows',
      entityType: 'workflow_summary',
      entityId: 'workflows_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${pendingWorkflowReqs.length} yêu cầu quy trình / công tác đang chờ duyệt`,
      message: 'Cần rà soát phê duyệt các bước quy trình đang dừng chờ xử lý.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/workflows/requests' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I14. Strategic milestones overdue
  const overdueMilestones = (milestoneRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('hoàn thành') || st.includes('done') || st.includes('hủy')) return false;
    const due = String(p.dueDate || p.targetDate || p.endDate || '').slice(0, 10);
    return Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today);
  });
  if (overdueMilestones.length > 0) {
    addDetected({
      ruleKey: 'PLAN_MILESTONE_OVERDUE:plans',
      alertCode: 'PLAN_MILESTONE_OVERDUE',
      companyId: '',
      shopId: '',
      moduleKey: 'plans',
      entityType: 'workflow_summary',
      entityId: 'milestones_overdue',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${overdueMilestones.length} cột mốc kế hoạch đã quá hạn chưa hoàn thành`,
      message: 'Cần cập nhật kết quả thực hiện hoặc điều chỉnh tiến độ kế hoạch chiến lược.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/plans/milestones' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I15. System backup missing or older than 7 days
  const cutoff7 = new Date(Date.now() - (7 * 86400000)).toISOString();
  const hasRecentBackup = (backupRows || []).some((r) => String(r.created_at || '') >= cutoff7);
  if (!hasRecentBackup && (einvoices.length > 0 || cashRows.length > 0 || users.length > 1)) {
    addDetected({
      ruleKey: 'SYSTEM_BACKUP_STALE_OR_MISSING:system',
      alertCode: 'SYSTEM_BACKUP_STALE_OR_MISSING',
      companyId: '',
      shopId: '',
      moduleKey: 'system',
      entityType: 'workflow_summary',
      entityId: 'system_backup_stale',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: 'Chưa có bản sao lưu dữ liệu trong 7 ngày gần nhất',
      message: 'Hệ thống đang lưu trữ dữ liệu kế toán và nhân sự quan trọng, cần tạo bản sao lưu định kỳ để phòng ngừa rủi ro.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/backup' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I16. Company legal profile incomplete (read real system_settings.company_profile)
  const companyProfile = companyProfileRow ? safeJsonParse(companyProfileRow.value_json, {}) : {};
  if (!String(companyProfile.taxCode || '').trim() || !String(companyProfile.companyName || companyProfile.fullName || companyProfile.name || '').trim()) {
    if (einvoices.length > 0 || cashRows.length > 0) {
      addDetected({
        ruleKey: 'COMPANY_PROFILE_INCOMPLETE:system',
        alertCode: 'COMPANY_PROFILE_INCOMPLETE',
        companyId: '',
        shopId: '',
        moduleKey: 'system',
        entityType: 'workflow_summary',
        entityId: 'company_profile_incomplete',
        severity: 'warning',
        surfaceLevel: 'banner',
        title: 'Chưa khai báo đầy đủ Tên doanh nghiệp và Mã số thuế pháp nhân',
        message: 'Thông tin pháp nhân cần khai báo đầy đủ để đồng bộ trên hóa đơn điện tử, tờ khai thuế và hợp đồng.',
        actionType: 'open_module',
        actionPayload: { route: '/admin/settings/system' },
        expectedAmount: 0,
        actualAmount: 0,
        varianceAmount: 0,
      });
    }
  }

  // I17. Payroll sheets stuck in draft / unpaid
  const unpaidPayroll = (payrollRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    return st.includes('nháp') || st.includes('chờ') || st === 'draft' || st === 'pending';
  });
  if (unpaidPayroll.length > 0) {
    addDetected({
      ruleKey: 'PAYROLL_DRAFT_UNPAID:payroll',
      alertCode: 'PAYROLL_DRAFT_UNPAID',
      companyId: '',
      shopId: '',
      moduleKey: 'payroll',
      entityType: 'workflow_summary',
      entityId: 'payroll_draft_unpaid',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${unpaidPayroll.length} bảng lương đang ở trạng thái nháp hoặc chờ duyệt chi`,
      message: 'Cần chốt bảng lương và hạch toán TK 334 đúng kỳ để tránh trễ chi trả và kê khai thuế TNCN.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/payroll' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I18. Inventory negative or below safety threshold
  const lowInventory = (inventoryRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const qty = Number(p.quantity ?? p.stock ?? p.onHand ?? 0);
    const min = Number(p.minStock ?? p.minThreshold ?? 0);
    return qty < 0 || (min > 0 && qty <= min);
  });
  if (lowInventory.length > 0) {
    addDetected({
      ruleKey: 'INVENTORY_LOW_OR_NEGATIVE:inventory',
      alertCode: 'INVENTORY_LOW_OR_NEGATIVE',
      companyId: '',
      shopId: '',
      moduleKey: 'inventory',
      entityType: 'workflow_summary',
      entityId: 'inventory_low_stock',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${lowInventory.length} mặt hàng tồn kho âm hoặc dưới định mức tối thiểu`,
      message: 'Cần lập phiếu nhập kho bổ sung hoặc kiểm kê lại để tránh xuất âm kho và sai giá vốn TK 632.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/inventory/catalog' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I19. Missing organizational units
  if ((orgUnitRows || []).length === 0 && users.length > 1) {
    addDetected({
      ruleKey: 'ORG_UNITS_MISSING:hr',
      alertCode: 'ORG_UNITS_MISSING',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'org_units_missing',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: 'Chưa khai báo Cơ cấu Đơn vị / Phòng ban',
      message: 'Hệ thống đã có nhân sự nhưng chưa có danh mục đơn vị tổ chức để phân bổ nguồn thu, chấm công và bảng lương.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/business/org-units' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // I20. Overdue unfiled / unpaid tax obligations
  const overdueTax = (taxObligationRows || []).filter((r) => {
    const p = safeJsonParse(r.payload_json, {});
    const st = String(p.status || '').toLowerCase();
    if (st.includes('đã nộp') || st.includes('hoàn thành') || st.includes('paid')) return false;
    const due = String(p.dueDate || p.deadline || '').slice(0, 10);
    return Boolean(due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due <= today);
  });
  if (overdueTax.length > 0) {
    const totalAmt = overdueTax.reduce((s, r) => s + toVndInt(safeJsonParse(r.payload_json, {}).amount || 0), 0);
    addDetected({
      ruleKey: 'TAX_DECLARATION_UNFILED:tax',
      alertCode: 'TAX_DECLARATION_UNFILED',
      companyId: '',
      shopId: '',
      moduleKey: 'tax',
      entityType: 'workflow_summary',
      entityId: 'tax_overdue',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overdueTax.length} nghĩa vụ / tờ khai thuế đã đến hạn hoặc quá hạn nộp`,
      message: `Tổng nghĩa vụ ${totalAmt.toLocaleString('vi-VN')} đ cần kê khai và lập Giấy nộp tiền NSNN kịp thời tránh tiền chậm nộp 0,03%/ngày.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/tax/declaration' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // I21. Non-resigned employees with inactive accounts
  const inactiveActiveStaff = users.filter((u) => {
    if (Number(u.is_active) === 1) return false;
    const p = profileByUserId.get(String(u.id));
    const empSt = String(p?.employment_status || '').toLowerCase();
    return !empSt.includes('nghỉ') && !empSt.includes('resign');
  });
  if (inactiveActiveStaff.length > 0) {
    addDetected({
      ruleKey: 'USER_ACCOUNT_INACTIVE_PENDING:system',
      alertCode: 'USER_ACCOUNT_INACTIVE_PENDING',
      companyId: '',
      shopId: '',
      moduleKey: 'system',
      entityType: 'workflow_summary',
      entityId: 'users_inactive_pending',
      severity: 'info',
      surfaceLevel: 'banner',
      title: `${inactiveActiveStaff.length} nhân sự chính thức nhưng tài khoản đăng nhập Chưa kích hoạt`,
      message: 'Kiểm tra và kích hoạt tài khoản hoặc cập nhật trạng thái nghỉ việc để đồng bộ nhân sự và bảo mật hệ thống.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/employees' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J1. E-Invoices VAT math mismatch
  const vatMismatchEinvs = einvoices.filter((e) => {
    if (['cancelled', 'voided_draft', 'replaced'].includes(e.status)) return false;
    const sub = toVndInt(e.subtotal_amount);
    const vat = toVndInt(e.vat_amount);
    const tot = toVndInt(e.total_amount);
    if (tot <= 0) return false;
    const sumDiff = Math.abs((sub + vat) - tot);
    const rate = Number(e.vat_rate || 0);
    const expectedVat = rate > 0 ? Math.round(sub * rate / 100) : 0;
    const rateDiff = rate > 0 ? Math.abs(expectedVat - vat) : 0;
    return sumDiff > 5 || rateDiff > 200;
  });
  if (vatMismatchEinvs.length > 0) {
    addDetected({
      ruleKey: 'EINVOICE_VAT_MATH_MISMATCH:einvoices',
      alertCode: 'EINVOICE_VAT_MATH_MISMATCH',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_vat_mismatch',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${vatMismatchEinvs.length} hóa đơn điện tử có công thức tiền trước thuế và thuế GTGT không khớp`,
      message: 'Tổng tiền trước thuế cộng tiền thuế GTGT lệch với tổng thanh toán hoặc sai tỷ lệ thuế suất. Cần kiểm tra điều chỉnh trước khi kê khai thuế.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J2. E-Invoices with future issue date
  const futureDateEinvs = einvoices.filter((e) => {
    if (!['issued', 'adjusted'].includes(e.status)) return false;
    const d = String(e.issued_date || '').slice(0, 10);
    return Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d) && d > today);
  });
  if (futureDateEinvs.length > 0) {
    addDetected({
      ruleKey: 'EINVOICE_FUTURE_DATE:einvoices',
      alertCode: 'EINVOICE_FUTURE_DATE',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_future_date',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${futureDateEinvs.length} hóa đơn đã phát hành ghi ngày lập ở tương lai`,
      message: 'Ngày lập hóa đơn vượt quá ngày hiện tại là sai thời điểm lập hóa đơn theo Nghị định 123/2020/NĐ-CP.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J3. Cash vouchers stuck in Pending Approval
  const pendingCashVouchers = cashRows.filter((c) => c.status === 'Chờ duyệt');
  if (pendingCashVouchers.length > 0) {
    const totalAmt = pendingCashVouchers.reduce((s, c) => s + toVndInt(c.amount), 0);
    addDetected({
      ruleKey: 'CASH_VOUCHER_PENDING_APPROVAL:cash',
      alertCode: 'CASH_VOUCHER_PENDING_APPROVAL',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_pending_approval',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${pendingCashVouchers.length} phiếu thu chi đang ở trạng thái Chờ duyệt`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ chưa được phê duyệt hoàn tất nên chưa đồng bộ đầy đủ vào Sổ quỹ và Sổ cái.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J4. Suspected duplicate cash vouchers (same date + type + amount + counterparty, EXCLUDING distinct real bank-tx lines!)
  const cashDupBuckets = new Map();
  for (const c of cashRows) {
    if (c.status === 'Đã hủy') continue;
    const key = `${String(c.transaction_date || '').slice(0, 10)}|${c.transaction_type}|${toVndInt(c.amount)}|${String(c.counterparty || '').trim().toLowerCase()}`;
    if (!c.counterparty || toVndInt(c.amount) < 100000) continue;
    const arr = cashDupBuckets.get(key) || [];
    arr.push(c);
    cashDupBuckets.set(key, arr);
  }
  const suspectedDupGroups = Array.from(cashDupBuckets.values()).filter((arr) => {
    if (arr.length <= 1) return false;
    // If every voucher in the group is backed by a DISTINCT real bank transaction (bank-tx:...), they are separate bank statement entries, NOT duplicates
    const bankRefs = arr.map((c) => {
      const sd = String(c.source_document || '');
      return sd.startsWith('bank-tx:') ? sd : '';
    });
    const allHaveBank = bankRefs.every(Boolean);
    if (allHaveBank && new Set(bankRefs).size === arr.length) return false;
    return true;
  });
  if (suspectedDupGroups.length > 0) {
    const dupCount = suspectedDupGroups.reduce((s, g) => s + (g.length - 1), 0);
    addDetected({
      ruleKey: 'CASH_DUPLICATE_VOUCHER_SUSPECT:cash',
      alertCode: 'CASH_DUPLICATE_VOUCHER_SUSPECT',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_dup_suspect',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `Phát hiện ${dupCount} phiếu thu chi nghi ngờ ghi trùng ngày, đối tượng và số tiền`,
      message: 'Cần rà soát đối chiếu với sao kê ngân hàng và hủy các phiếu trùng để tránh ghi đôi doanh thu hoặc chi phí.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J5. Sales / Purchase documents overpaid (paid_amount > amount)
  const overpaidDocs = docs.filter((d) => toVndInt(d.paid_amount) > toVndInt(d.amount) && toVndInt(d.amount) > 0);
  if (overpaidDocs.length > 0) {
    const excess = overpaidDocs.reduce((s, d) => s + (toVndInt(d.paid_amount) - toVndInt(d.amount)), 0);
    addDetected({
      ruleKey: 'FINANCE_DOC_OVERPAID:sales',
      alertCode: 'FINANCE_DOC_OVERPAID',
      companyId: '',
      shopId: '',
      moduleKey: 'sales',
      entityType: 'workflow_summary',
      entityId: 'docs_overpaid',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overpaidDocs.length} chứng từ mua bán bị thu hoặc chi vượt giá trị gốc`,
      message: `Tổng chênh lệch vượt ${excess.toLocaleString('vi-VN')} đ. Cần kiểm tra hạch toán trả thừa hoặc ghi nhận đặt cọc công nợ.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: excess,
      actualAmount: 0,
      varianceAmount: excess,
    });
  }

  // J6. Contracts with invalid date range (start_date > end_date)
  const invalidRangeContracts = contracts.filter((c) => {
    const s = String(c.start_date || '').slice(0, 10);
    const e = String(c.end_date || '').slice(0, 10);
    return Boolean(/^\d{4}-\d{2}-\d{2}$/.test(s) && /^\d{4}-\d{2}-\d{2}$/.test(e) && s > e);
  });
  if (invalidRangeContracts.length > 0) {
    addDetected({
      ruleKey: 'CONTRACT_INVALID_DATE_RANGE:hr',
      alertCode: 'CONTRACT_INVALID_DATE_RANGE',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'contracts_bad_dates',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${invalidRangeContracts.length} hợp đồng có ngày kết thúc nhỏ hơn ngày bắt đầu`,
      message: 'Sai khoảng thời gian hiệu lực hợp đồng cần điều chỉnh lại để hệ thống tính đúng cảnh báo hết hạn và pháp lý.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J7. Active labor/service contracts with 0 salary and 0 value
  const zeroValContracts = contracts.filter((c) => {
    const st = String(c.status || '').toLowerCase();
    if (!st.includes('hiệu lực')) return false;
    if (String(c.contract_category || '').toLowerCase() === 'nda') return false;
    return toVndInt(c.salary) <= 0 && toVndInt(c.contract_value) <= 0;
  });
  if (zeroValContracts.length > 0) {
    addDetected({
      ruleKey: 'CONTRACT_ZERO_VALUE_ACTIVE:hr',
      alertCode: 'CONTRACT_ZERO_VALUE_ACTIVE',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'contracts_zero_val',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${zeroValContracts.length} hợp đồng đang hiệu lực chưa khai báo mức lương hoặc giá trị`,
      message: 'Cần bổ sung mức lương cơ bản hoặc giá trị hợp đồng để đồng bộ bảng lương, BHXH và hạch toán chi phí.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/contracts' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J8. Duplicate employee identity (same phone across active profiles)
  const phoneGroups = new Map();
  for (const ep of empProfiles) {
    const ph = String(ep.phone || '').replace(/\D/g, '');
    if (ph.length < 9) continue;
    const arr = phoneGroups.get(ph) || [];
    arr.push(ep);
    phoneGroups.set(ph, arr);
  }
  const dupPhoneCount = Array.from(phoneGroups.values()).filter((arr) => arr.length > 1).length;
  if (dupPhoneCount > 0) {
    addDetected({
      ruleKey: 'EMPLOYEE_DUPLICATE_IDENTITY:hr',
      alertCode: 'EMPLOYEE_DUPLICATE_IDENTITY',
      companyId: '',
      shopId: '',
      moduleKey: 'hr',
      entityType: 'workflow_summary',
      entityId: 'emp_dup_identity',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${dupPhoneCount} số điện thoại bị trùng lặp giữa nhiều hồ sơ nhân sự`,
      message: 'Hồ sơ nhân sự trùng số điện thoại dễ gây nhầm lẫn khi gửi mã xác thực, ký hợp đồng và đối chiếu bảng lương.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/hr/employees' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J9. CRM debt exceeding credit limit
  const overLimitCrm = (crmRows || []).filter((c) => toVndInt(c.credit_limit) > 0 && toVndInt(c.debt_balance) > toVndInt(c.credit_limit));
  if (overLimitCrm.length > 0) {
    const overAmt = overLimitCrm.reduce((s, c) => s + (toVndInt(c.debt_balance) - toVndInt(c.credit_limit)), 0);
    addDetected({
      ruleKey: 'CRM_DEBT_EXCEEDS_CREDIT_LIMIT:crm',
      alertCode: 'CRM_DEBT_EXCEEDS_CREDIT_LIMIT',
      companyId: '',
      shopId: '',
      moduleKey: 'crm',
      entityType: 'workflow_summary',
      entityId: 'crm_over_credit_limit',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${overLimitCrm.length} khách hàng có dư nợ vượt hạn mức tín dụng`,
      message: `Tổng giá trị vượt hạn mức ${overAmt.toLocaleString('vi-VN')} đ. Cần thu hồi công nợ hoặc điều chỉnh hạn mức trước khi bán thêm.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/crm/customers' },
      expectedAmount: overAmt,
      actualAmount: 0,
      varianceAmount: overAmt,
    });
  }

  // J10. Fixed assets with zero useful life
  const zeroLifeAssets = assetRows.filter((ar) => {
    const p = safeJsonParse(ar.payload_json, {});
    const cost = toVndInt(p.originalCost ?? p.cost ?? p.purchasePrice ?? 0);
    return cost >= 30000000 && Number(p.usefulLifeMonths ?? p.depreciationMonths ?? 0) <= 0;
  });
  if (zeroLifeAssets.length > 0) {
    addDetected({
      ruleKey: 'ASSET_ZERO_USEFUL_LIFE:assets',
      alertCode: 'ASSET_ZERO_USEFUL_LIFE',
      companyId: '',
      shopId: '',
      moduleKey: 'assets',
      entityType: 'workflow_summary',
      entityId: 'asset_zero_life',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${zeroLifeAssets.length} tài sản cố định chưa khai báo số tháng trích khấu hao`,
      message: 'Cần khai báo thời gian sử dụng hữu ích (tháng) theo khung Thông tư 45/2013/TT-BTC để tính khấu hao hàng tháng.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/assets/depreciation' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J11. General Ledger entries with missing or future date
  const badDateGl = glRows.filter((gr) => {
    const p = safeJsonParse(gr.payload_json, {});
    const d = String(p.entryDate || p.date || '').slice(0, 10);
    return !d || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d > today;
  });
  if (badDateGl.length > 0) {
    addDetected({
      ruleKey: 'GL_FUTURE_OR_MISSING_DATE:ledger',
      alertCode: 'GL_FUTURE_OR_MISSING_DATE',
      companyId: '',
      shopId: '',
      moduleKey: 'ledger',
      entityType: 'workflow_summary',
      entityId: 'gl_bad_date',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${badDateGl.length} bút toán Sổ cái bị thiếu ngày hạch toán hoặc ghi ngày ở tương lai`,
      message: 'Cần bổ sung hoặc điều chỉnh đúng ngày hạch toán để báo cáo tài chính và sổ chi tiết lên đúng kỳ.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/general/other' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J12. RED ALERT: Active E-Invoices (draft or issued, not yet replaced/cancelled) with Payment Intermediary / E-Wallet Company as Buyer Name (Ví MoMo, ShopeePay, Zion, Dịch vụ Di động Trực tuyến...)
  const intermediaryBuyerEinvs = einvoices.filter((e) => {
    if (['cancelled', 'voided_draft', 'replaced'].includes(e.status)) return false;
    if (replacedParentIds.has(String(e.id || '').trim())) return false;
    const b = safeJsonParse(e.buyer_json, {});
    return detectPaymentIntermediaryBuyer(b?.name || '').isIntermediary;
  });
  if (intermediaryBuyerEinvs.length > 0) {
    const totalAmt = intermediaryBuyerEinvs.reduce((s, e) => s + toVndInt(e.total_amount), 0);
    const sampleProviders = Array.from(
      new Set(
        intermediaryBuyerEinvs.slice(0, 10).map((e) => {
          const b = safeJsonParse(e.buyer_json, {});
          return String(b?.name || '').trim();
        }).filter(Boolean),
      ),
    ).slice(0, 3).join(', ');
    const draftCnt = intermediaryBuyerEinvs.filter((e) => ['draft', 'failed'].includes(e.status)).length;
    const issuedCnt = intermediaryBuyerEinvs.length - draftCnt;
    addDetected({
      ruleKey: 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER:einvoices',
      alertCode: 'EINVOICE_PAYMENT_INTERMEDIARY_BUYER',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_intermediary_buyer',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${intermediaryBuyerEinvs.length} hóa đơn ghi nhầm tên ví điện tử hoặc công ty thanh toán trung gian làm người mua`,
      message: `Phát hiện ${issuedCnt} hóa đơn đã phát hành và ${draftCnt} bản nháp ghi người mua là ${sampleProviders || 'đơn vị thanh toán trung gian'} (tổng ${totalAmt.toLocaleString('vi-VN')} đ). Cần đổi về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc thay thế hóa đơn.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list?status=intermediary_buyer' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J13. Draft/Failed E-Invoices with custom non-default buyer name (not "Bán cho người tiêu dùng" and no tax code)
  const customBuyerDrafts = einvoices.filter((e) => {
    if (!['draft', 'failed'].includes(e.status)) return false;
    const b = safeJsonParse(e.buyer_json, {});
    const bName = String(b?.name || '').trim();
    if (!bName || detectPaymentIntermediaryBuyer(bName).isIntermediary) return false;
    return isCustomNonDefaultBuyerName(bName) && !String(b?.taxCode || '').trim();
  });
  if (customBuyerDrafts.length > 0) {
    addDetected({
      ruleKey: 'EINVOICE_CUSTOM_BUYER_NO_TAX:einvoices',
      alertCode: 'EINVOICE_CUSTOM_BUYER_NO_TAX',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'einvoice_custom_buyer_drafts',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${customBuyerDrafts.length} bản nháp hóa đơn ghi tên người mua khác mặc định "${DEFAULT_CONSUMER_BUYER_NAME}"`,
      message: 'Kiểm tra xác nhận tên khách hàng trên bản nháp hoặc đặt lại mặc định "Bán cho người tiêu dùng" trước khi phát hành CQT.',
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/e-invoice/list?status=non_default_buyer' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J14. Active Revenue Sources whose default buyer name was changed away from "Bán cho người tiêu dùng"
  const customBuyerShops = activeShopSources.filter((s) => isCustomNonDefaultBuyerName(s.default_buyer_name));
  if (customBuyerShops.length > 0) {
    addDetected({
      ruleKey: 'REVENUE_SOURCE_CUSTOM_BUYER_NAME:einvoices',
      alertCode: 'REVENUE_SOURCE_CUSTOM_BUYER_NAME',
      companyId: '',
      shopId: '',
      moduleKey: 'einvoices',
      entityType: 'workflow_summary',
      entityId: 'shop_custom_buyer',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${customBuyerShops.length} Nguồn thu đang thay đổi tên người mua mặc định khác "${DEFAULT_CONSUMER_BUYER_NAME}"`,
      message: `Nguồn thu (${customBuyerShops.slice(0, 3).map((s) => `${s.code}: ${s.default_buyer_name}`).join(', ')}) đã sửa tên người mua cố định. Nếu tích hợp web ngoài, hãy dùng biến mẫu {{buyer_name}} và giữ mặc định "${DEFAULT_CONSUMER_BUYER_NAME}".`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/settings?tab=shops' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J15. RED ALERT: Sales Documents (Đơn bán hàng / Chứng từ bán hàng) with Payment Intermediary / E-Wallet as Customer Name
  const intermediarySalesDocs = docs.filter((d) => {
    if (!['sale', 'invoice'].includes(d.document_type) || d.status === 'Đã hủy') return false;
    return detectPaymentIntermediaryBuyer(d.partner_name || '').isIntermediary;
  });
  if (intermediarySalesDocs.length > 0) {
    const totalAmt = intermediarySalesDocs.reduce((s, d) => s + toVndInt(d.amount), 0);
    const sampleNames = Array.from(new Set(intermediarySalesDocs.slice(0, 12).map((d) => String(d.partner_name || '').trim()).filter(Boolean))).slice(0, 3).join(', ');
    addDetected({
      ruleKey: 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER:sales',
      alertCode: 'SALES_DOC_PAYMENT_INTERMEDIARY_BUYER',
      companyId: '',
      shopId: '',
      moduleKey: 'sales',
      entityType: 'workflow_summary',
      entityId: 'sales_intermediary_buyer',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${intermediarySalesDocs.length} chứng từ bán hàng ghi sai khách hàng là Ví điện tử hoặc Trung gian thanh toán`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ đang ghi khách hàng là ${sampleNames || 'đơn vị thanh toán trung gian'} thay vì người mua thực tế. Cần chuẩn hóa về "${DEFAULT_CONSUMER_BUYER_NAME}" hoặc tên khách hàng thật.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J16. RED ALERT: Cash Receipts (Phiếu thu doanh thu) with Payment Intermediary / E-Wallet as Counterparty/Buyer
  const intermediaryCashReceipts = cashRows.filter((c) => {
    if (c.status === 'Đã hủy' || c.transaction_type !== 'Thu') return false;
    return detectPaymentIntermediaryBuyer(c.counterparty || '').isIntermediary;
  });
  if (intermediaryCashReceipts.length > 0) {
    const totalAmt = intermediaryCashReceipts.reduce((s, c) => s + toVndInt(c.amount), 0);
    const sampleNames = Array.from(new Set(intermediaryCashReceipts.slice(0, 12).map((c) => String(c.counterparty || '').trim()).filter(Boolean))).slice(0, 3).join(', ');
    addDetected({
      ruleKey: 'CASH_PAYMENT_INTERMEDIARY_BUYER:cash',
      alertCode: 'CASH_PAYMENT_INTERMEDIARY_BUYER',
      companyId: '',
      shopId: '',
      moduleKey: 'cash',
      entityType: 'workflow_summary',
      entityId: 'cash_intermediary_buyer',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${intermediaryCashReceipts.length} phiếu thu ghi nhầm tên Ví điện tử hoặc Trung gian thanh toán làm người mua`,
      message: `Tổng giá trị ${totalAmt.toLocaleString('vi-VN')} đ đang ghi đối tượng nộp là ${sampleNames || 'đơn vị trung gian thanh toán'}. Cần chuẩn hóa đối tượng về "${DEFAULT_CONSUMER_BUYER_NAME}" (giữ nguyên mã sao kê ngân hàng để đối chiếu).`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/cash/transactions' },
      expectedAmount: totalAmt,
      actualAmount: 0,
      varianceAmount: totalAmt,
    });
  }

  // J17. RED ALERT: Cross-Document Customer / Buyer Name Mismatch between Sales Orders <-> E-Invoices <-> Cash Receipts
  const docByIdMap = new Map(docs.filter((d) => d.status !== 'Đã hủy').map((d) => [d.id, d]));
  const einvByIdMap = new Map(einvoices.filter((e) => !['cancelled', 'voided_draft', 'replaced'].includes(e.status) && !replacedParentIds.has(String(e.id || '').trim())).map((e) => [e.id, e]));
  const crossBuyerMismatchKeys = new Set();
  const crossBuyerMismatchSamples = [];
  for (const l of allLinks) {
    const pairTypes = `${l.source_type}->${l.target_type}`;
    if (pairTypes === 'finance_document->tax_hub_einvoice' || pairTypes === 'tax_hub_einvoice->finance_document') {
      const fd = docByIdMap.get(l.source_type === 'finance_document' ? l.source_id : l.target_id);
      const ei = einvByIdMap.get(l.source_type === 'tax_hub_einvoice' ? l.source_id : l.target_id);
      if (!fd || !ei || !['sale', 'invoice'].includes(fd.document_type)) continue;
      const buyer = safeJsonParse(ei.buyer_json, {});
      const eiBuyer = String(buyer?.name || '').trim();
      const fdBuyer = String(fd.partner_name || '').trim();
      if (eiBuyer && fdBuyer && !areBuyerNamesEquivalent(fdBuyer, eiBuyer)) {
        const k = `${fd.id}:${ei.id}`;
        if (!crossBuyerMismatchKeys.has(k)) {
          crossBuyerMismatchKeys.add(k);
          crossBuyerMismatchSamples.push(`${fd.code} ("${fdBuyer}") ≠ HĐ ${ei.invoice_number || ei.reference_code} ("${eiBuyer}")`);
        }
      }
    } else if (pairTypes === 'finance_document->cash_transaction' || pairTypes === 'cash_transaction->finance_document') {
      const fd = docByIdMap.get(l.source_type === 'finance_document' ? l.source_id : l.target_id);
      const cr = cashById.get(l.source_type === 'cash_transaction' ? l.source_id : l.target_id);
      if (!fd || !cr || cr.status === 'Đã hủy' || !['sale', 'invoice'].includes(fd.document_type) || cr.transaction_type !== 'Thu') continue;
      const crBuyer = String(cr.counterparty || '').trim();
      const fdBuyer = String(fd.partner_name || '').trim();
      if (crBuyer && fdBuyer && !areBuyerNamesEquivalent(fdBuyer, crBuyer)) {
        const k = `${fd.id}:${cr.id}`;
        if (!crossBuyerMismatchKeys.has(k)) {
          crossBuyerMismatchKeys.add(k);
          crossBuyerMismatchSamples.push(`${fd.code} ("${fdBuyer}") ≠ ${cr.code} ("${crBuyer}")`);
        }
      }
    }
  }
  if (crossBuyerMismatchKeys.size > 0) {
    addDetected({
      ruleKey: 'CROSS_DOC_BUYER_MISMATCH:sales',
      alertCode: 'CROSS_DOC_BUYER_MISMATCH',
      companyId: '',
      shopId: '',
      moduleKey: 'sales',
      entityType: 'workflow_summary',
      entityId: 'cross_doc_buyer_mismatch',
      severity: 'error',
      surfaceLevel: 'banner',
      title: `${crossBuyerMismatchKeys.size} cặp chứng từ bán hàng, hóa đơn và phiếu thu bị lệch tên khách hàng`,
      message: `Tên khách hàng không đồng nhất giữa chứng từ bán hàng với hóa đơn điện tử hoặc phiếu thu (ví dụ: ${crossBuyerMismatchSamples.slice(0, 2).join('; ')}). Cần đồng bộ theo tên khách hàng hợp pháp trên Hóa đơn CQT.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/finance/sales/orders' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // J18. CRM Customers mistakenly saved as Payment Intermediary / E-Wallet Company
  const intermediaryCrmCustomers = (crmRows || []).filter((c) => {
    const ct = String(c.contact_type || '').toLowerCase();
    if (ct !== 'customer' && ct !== 'khach hang' && ct !== '') return false;
    return detectPaymentIntermediaryBuyer(c.name || '').isIntermediary;
  });
  if (intermediaryCrmCustomers.length > 0) {
    addDetected({
      ruleKey: 'CRM_INTERMEDIARY_AS_CUSTOMER:crm',
      alertCode: 'CRM_INTERMEDIARY_AS_CUSTOMER',
      companyId: '',
      shopId: '',
      moduleKey: 'crm',
      entityType: 'workflow_summary',
      entityId: 'crm_intermediary_customers',
      severity: 'warning',
      surfaceLevel: 'banner',
      title: `${intermediaryCrmCustomers.length} hồ sơ khách hàng CRM đang lưu nhầm tên Ví điện tử / Trung gian thanh toán`,
      message: `Danh bạ khách hàng có tên đơn vị trung gian thanh toán (${intermediaryCrmCustomers.slice(0, 3).map((c) => c.name).join(', ')}). Cần chuyển phân loại sang Đối tác thanh toán hoặc cập nhật đúng khách hàng.`,
      actionType: 'open_module',
      actionPayload: { route: '/admin/crm/customers' },
      expectedAmount: 0,
      actualAmount: 0,
      varianceAmount: 0,
    });
  }

  // Prune stale contract notifications in notifications table for deleted or terminated contracts
  try {
    const activeContractCodes = new Set(
      contracts
        .filter((c) => {
          const st = String(c.status || '').toLowerCase();
          return !st.includes('hủy') && !st.includes('thanh lý') && !st.includes('chấm dứt');
        })
        .map((c) => String(c.code || '').trim().toUpperCase())
        .filter(Boolean),
    );
    const contractNotifs = await dbConn.prepare("SELECT id, message FROM notifications WHERE link = '/admin/hr/contracts'").all().catch(() => []);
    for (const nf of contractNotifs) {
      const m = /hợp đồng\s+([A-Z0-9/_-]+)/i.exec(String(nf.message || ''));
      if (m && m[1] && !activeContractCodes.has(m[1].toUpperCase())) {
        await dbConn.prepare('DELETE FROM notifications WHERE id = ?').run(nf.id).catch(() => {});
      }
    }
  } catch {
    // Non-fatal cleanup
  }

  // Persist changes in a transaction: upsert active detections & auto-close cleared alerts
  const existingByRuleKey = new Map(existingAlerts.map((a) => [a.rule_key, a]));
  let openedCount = 0;
  let updatedCount = 0;
  let autoClosedCount = 0;
  let exceptedCount = 0;

  await dbConn.transaction(async () => {
    for (const [ruleKey, desc] of detectedAlerts.entries()) {
      const existing = existingByRuleKey.get(ruleKey);
      const activeEx = activeExceptionByRuleKey.get(ruleKey);
      const nextStatus = activeEx ? 'excepted' : 'open';
      if (activeEx) exceptedCount += 1;

      if (!existing) {
        const id = randomUUID();
        await dbConn.prepare(`
          INSERT INTO contextual_alerts (
            id, alert_code, rule_key, company_id, shop_id, module_key, entity_type, entity_id,
            severity, surface_level, title, message, action_type, action_payload_json,
            expected_amount, actual_amount, variance_amount, status, exception_id,
            resolved_by, resolved_at, resolve_note, detected_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', '', ?, ?)
        `).run(
          id,
          desc.alertCode,
          ruleKey,
          desc.companyId,
          desc.shopId,
          desc.moduleKey,
          desc.entityType,
          desc.entityId,
          desc.severity,
          desc.surfaceLevel,
          desc.title,
          desc.message,
          desc.actionType,
          JSON.stringify(desc.actionPayload || {}),
          desc.expectedAmount,
          desc.actualAmount,
          desc.varianceAmount,
          nextStatus,
          activeEx?.id || '',
          now,
          now,
        );
        openedCount += 1;
      } else {
        // Respect manually dismissed ONLY if condition didn't worsen AND variance didn't jump; re-open expired exceptions!
        let preservedStatus = nextStatus;
        if (!activeEx && existing.status === 'dismissed') {
          preservedStatus = 'dismissed';
        }
        await dbConn.prepare(`
          UPDATE contextual_alerts
          SET company_id = ?, shop_id = ?, severity = ?, title = ?, message = ?,
              action_payload_json = ?, expected_amount = ?, actual_amount = ?, variance_amount = ?,
              status = ?, exception_id = ?, updated_at = ?
          WHERE id = ?
        `).run(
          desc.companyId,
          desc.shopId,
          desc.severity,
          desc.title,
          desc.message,
          JSON.stringify(desc.actionPayload || {}),
          desc.expectedAmount,
          desc.actualAmount,
          desc.varianceAmount,
          preservedStatus,
          activeEx?.id || '',
          now,
          existing.id,
        );
        updatedCount += 1;
      }
    }

    for (const existing of existingAlerts) {
      if (companyId && existing.company_id && existing.company_id !== companyId) continue;
      if (shopId && existing.shop_id && existing.shop_id !== shopId) continue;
      if (!detectedAlerts.has(existing.rule_key) && ['open', 'excepted'].includes(existing.status)) {
        await dbConn.prepare(`
          UPDATE contextual_alerts
          SET status = 'auto_closed', resolved_by = 'system', resolved_at = ?, resolve_note = 'Điều kiện cảnh báo đã được xử lý sạch', updated_at = ?
          WHERE id = ?
        `).run(now, now, existing.id);
        autoClosedCount += 1;
      }
    }
  });

  if (openedCount > 0 || autoClosedCount > 0) {
    await emitDomainEvent(dbConn, {
      eventType: 'alerts.evaluated',
      entityType: 'contextual_alert',
      entityId: 'batch',
      companyId,
      shopId,
      affectedModules: ['alerts', 'einvoices', 'cash', 'bank', 'receivables', 'payables', 'overviews'],
      payload: { trigger, openedCount, updatedCount, autoClosedCount },
    }).catch(() => {});
  }

  return {
    evaluatedAt: now,
    trigger,
    totalActiveDetected: detectedAlerts.size,
    openedCount,
    updatedCount,
    autoClosedCount,
    exceptedCount,
  };
}

export async function listContextualAlerts(dbConn = db, {
  companyId = '',
  shopId = '',
  moduleKey = '',
  severity = '',
  status = 'open',
  entityType = '',
  entityId = '',
  search = '',
  allowedModules = null,
  allowedShopIds = null,
  limit = 200,
} = {}) {
  const rows = await dbConn.prepare('SELECT * FROM contextual_alerts ORDER BY updated_at DESC').all();
  const sLower = String(search || '').trim().toLowerCase();
  const safeLimit = Math.min(500, Math.max(1, Number(limit) || 200));

  const scoped = [];
  for (const row of rows) {
    const a = normalizeAlertRow(row);
    if (companyId && a.companyId && a.companyId !== companyId) continue;
    if (shopId && a.shopId && a.shopId !== shopId) continue;
    if (allowedModules instanceof Set && !allowedModules.has(a.moduleKey)) continue;
    if (allowedShopIds instanceof Set && a.shopId && !allowedShopIds.has(a.shopId)) continue;
    scoped.push(a);
  }

  const summary = {
    totalOpen: 0,
    blockerCount: 0,
    errorCount: 0,
    warningCount: 0,
    infoCount: 0,
    exceptedCount: 0,
    autoClosedCount: 0,
    byModule: {},
  };
  for (const a of scoped) {
    if (a.status === 'open') {
      summary.totalOpen += 1;
      if (a.severity === 'blocker') summary.blockerCount += 1;
      else if (a.severity === 'error') summary.errorCount += 1;
      else if (a.severity === 'warning') summary.warningCount += 1;
      else summary.infoCount += 1;
      summary.byModule[a.moduleKey] = (summary.byModule[a.moduleKey] || 0) + 1;
    } else if (a.status === 'excepted') {
      summary.exceptedCount += 1;
    } else if (a.status === 'auto_closed') {
      summary.autoClosedCount += 1;
    }
  }

  const filtered = scoped.filter((a) => {
    if (status && status !== 'all') {
      if (status === 'open_or_excepted') {
        if (!['open', 'excepted'].includes(a.status)) return false;
      } else if (a.status !== status) {
        return false;
      }
    }
    if (moduleKey && moduleKey !== 'all' && a.moduleKey !== moduleKey) return false;
    if (severity && severity !== 'all' && a.severity !== severity) return false;
    if (entityType && a.entityType !== entityType) return false;
    if (entityId && a.entityId !== entityId) return false;
    if (sLower) {
      const hay = `${a.alertCode} ${a.title} ${a.message} ${a.entityId} ${a.moduleKey}`.toLowerCase();
      if (!hay.includes(sLower)) return false;
    }
    return true;
  });

  const severityWeight = { blocker: 0, error: 1, warning: 2, info: 3 };
  filtered.sort((a, b) => (severityWeight[a.severity] ?? 9) - (severityWeight[b.severity] ?? 9) || b.updatedAt.localeCompare(a.updatedAt));

  return {
    alerts: filtered.slice(0, safeLimit),
    totalMatched: filtered.length,
    summary,
  };
}

export async function grantAlertException(dbConn = db, {
  alertId,
  reason,
  expiresAt,
  actorId = 'system',
} = {}) {
  const cleanId = String(alertId || '').trim();
  const cleanReason = String(reason || '').trim();
  const cleanExpires = String(expiresAt || '').trim();
  if (!cleanId) throw createLinkError(400, 'Thieu alertId');
  if (cleanReason.length < 5) throw createLinkError(400, 'Ly do ngoai le bat buoc toi thieu 5 ky tu', 'EXCEPTION_REASON_REQUIRED');
  if (!/^\d{4}-\d{2}-\d{2}/.test(cleanExpires)) {
    throw createLinkError(400, 'Thoi han ngoai le (expiresAt) phai theo dinh dang YYYY-MM-DD hoac ISO', 'INVALID_EXPIRY_DATE');
  }
  const now = new Date().toISOString();
  const today = todayIsoVn();
  if (cleanExpires.length <= 10 ? cleanExpires < today : cleanExpires <= now) {
    throw createLinkError(400, 'Thoi han ngoai le phai lon hon thoi diem hien tai', 'PAST_EXPIRY_DATE');
  }

  return dbConn.transaction(async () => {
    const alert = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
    if (!alert) throw createLinkError(404, 'Không tìm thấy cảnh báo cần cấp ngoại lệ');
    if (alert.severity === 'blocker' || NON_EXEMPTABLE_ALERT_CODES.has(String(alert.alert_code || ''))) {
      throw createLinkError(
        409,
        `Không được phép miễn trừ ngoại lệ đối với lỗi kiểm soát cứng (${alert.alert_code || alert.severity}): mất cân đối, ghi lặp, vượt tiền, sai quyền hoặc kỳ khóa.`,
        'EXCEPTION_FORBIDDEN_FOR_HARD_ERROR',
      );
    }

    const exId = randomUUID();
    await dbConn.prepare(`
      INSERT INTO alert_exceptions (
        id, alert_id, rule_key, alert_code, company_id, shop_id, entity_type, entity_id,
        reason, approved_by, expires_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
    `).run(
      exId,
      alert.id,
      alert.rule_key,
      alert.alert_code,
      alert.company_id || '',
      alert.shop_id || '',
      alert.entity_type,
      alert.entity_id,
      cleanReason,
      String(actorId || 'system'),
      cleanExpires,
      now,
    );

    await dbConn.prepare(`
      UPDATE contextual_alerts
      SET status = 'excepted', exception_id = ?, resolved_by = ?, resolved_at = ?, resolve_note = ?, updated_at = ?
      WHERE id = ?
    `).run(exId, String(actorId || 'system'), now, cleanReason, now, alert.id);

    const safeActor = actorId && actorId !== 'system' ? String(actorId) : null;
    await dbConn.prepare(
      'INSERT INTO audit_events (id, actor_id, action, resource_scope, resource_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      randomUUID(),
      safeActor,
      'contextual_alert.exception_granted',
      'contextual_alerts',
      alert.id,
      JSON.stringify({ exceptionId: exId, ruleKey: alert.rule_key, expiresAt: cleanExpires, reason: cleanReason }),
      now,
    );

    const updatedAlert = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ?').get(alert.id);
    const savedEx = await dbConn.prepare('SELECT * FROM alert_exceptions WHERE id = ?').get(exId);

    await emitDomainEvent(dbConn, {
      eventType: 'alert.exception_granted',
      entityType: alert.entity_type,
      entityId: alert.entity_id,
      companyId: alert.company_id || '',
      shopId: alert.shop_id || '',
      affectedModules: ['alerts', alert.module_key, 'overviews'],
      payload: { alertId: alert.id, exceptionId: exId, expiresAt: cleanExpires },
      actorId,
    });

    return { alert: normalizeAlertRow(updatedAlert), exception: normalizeExceptionRow(savedEx) };
  });
}

export async function resolveOrDismissAlert(dbConn = db, {
  alertId,
  mode = 'resolved',
  note = '',
  actorId = 'system',
} = {}) {
  const cleanId = String(alertId || '').trim();
  if (!cleanId) throw createLinkError(400, 'Thieu alertId');
  const nextStatus = mode === 'dismissed' ? 'dismissed' : 'resolved';
  const now = new Date().toISOString();
  const alert = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ? LIMIT 1').get(cleanId);
  if (!alert) throw createLinkError(404, 'Khong tim thay canh bao');

  await dbConn.prepare(`
    UPDATE contextual_alerts
    SET status = ?, resolved_by = ?, resolved_at = ?, resolve_note = ?, updated_at = ?
    WHERE id = ?
  `).run(nextStatus, String(actorId || 'system'), now, String(note || ''), now, cleanId);

  const safeActor = actorId && actorId !== 'system' ? String(actorId) : null;
  await dbConn.prepare(
    'INSERT INTO audit_events (id, actor_id, action, resource_scope, resource_id, details_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    randomUUID(),
    safeActor,
    `contextual_alert.${nextStatus}`,
    'contextual_alerts',
    cleanId,
    JSON.stringify({ ruleKey: alert.rule_key, note }),
    now,
  );

  const updated = await dbConn.prepare('SELECT * FROM contextual_alerts WHERE id = ?').get(cleanId);
  await emitDomainEvent(dbConn, {
    eventType: `alert.${nextStatus}`,
    entityType: alert.entity_type,
    entityId: alert.entity_id,
    companyId: alert.company_id || '',
    shopId: alert.shop_id || '',
    affectedModules: ['alerts', alert.module_key, 'overviews'],
    payload: { alertId: cleanId, status: nextStatus },
    actorId,
  }).catch(() => {});

  return { alert: normalizeAlertRow(updated) };
}
