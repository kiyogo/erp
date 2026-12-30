import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRightOutlined,
  DeleteOutlined,
  ExportOutlined,
  EyeOutlined,
  FormOutlined,
  LinkOutlined,
  PaperClipOutlined,
  PlusOutlined,
  SaveOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import {
  Alert,
  Button,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Spin,
  message,
} from '../custom-ui';
import api from '../api/axios';
import {
  alertsApi,
  debtOffsetApi,
  taxHubApi,
  type AlertEvidenceAttachmentRecord,
  type AlertPrefillAffectedItem,
  type AlertPrefillField,
  type AlertPrefillResponse,
  type ContextualAlertRecord,
} from '../api/endpoints';
import {
  BankAccountSelect,
  CoaAccountSelect,
  DepartmentSelect,
  ShopSourceFormModal,
  UnifiedShopProductSelect,
  VN_SETTLEMENT_FEE_ITEM_TYPES,
} from '../modules/finance/FinanceMasterSelects';
import { DebtOffsetModal } from '../modules/finance/DebtReconciliationPanel';
import { PurchaseVoucherModal, type PurchaseVoucherAlertBridge, type PurchaseVoucherInitialPreset } from '../modules/finance/PurchasingModule';
import { InputEInvoiceCreateModal } from '../modules/finance/InputEInvoicePanel';
import { SalesVoucherModal, type SalesVoucherAlertBridge } from '../modules/finance/SalesModule';
import { KTable } from './KTable';
import { DocumentLinkInspectorModal } from './DocumentLinkInspectorModal';
import { HelpGuideButton } from './common/HelpGuideButton';
import { LiveTransformSvgPreview, type LiveTransformSvgPreviewProps } from './common/HelpVisualScene';
import { InlineBankCashSyncModal, parseBankSyncPresetFromRoute } from './InlineBankCashSyncModal';
import { WrongTransferRefundQrModal, type WrongTransferRefundMeta } from './WrongTransferRefundQrModal';
import { SplitCombinedPurchaseModal } from './SplitCombinedPurchaseModal';
import { dataService } from '../services/dataService';
import { emitLocalDomainInvalidation } from '../services/domainEvents';
import { extractInvoiceFieldsFromPdfFile, type ParsedInvoiceDocument } from '../utils/invoicePdfParser';

export interface AlertQuickResolveModalProps {
  open: boolean;
  alert?: ContextualAlertRecord | null;
  alertCode?: string | null;
  onClose: () => void;
  onResolved: () => void;
  onOpenRoute?: (route: string) => void;
}

const INTERMEDIARY_BUYER_RE = /\b(?:vi\s+)?momo\b|dich\s+vu\s+di\s+dong\s+truc\s+tuyen|\bshopeepay\b|\bairpay\b|\bzalopay\b|cong\s+ty\s+(?:co\s+phan\s+)?zion\b|\bvnpay\b|vnpt[\s-]*(?:media|pay|money)|viettel\s*(?:pay|money)|\bpayoo\b|\bbaokim\b|\bnganluong\b|\bonepay\b|\b9pay\b|\bappotapay\b|\balepay\b|\bfoxpay\b|\bpay2s\b|\bsepay\b|\bpayos\b|\bcasso\b|\bnapas\b|\bthesieure\b|\bgachthe1s\b|\bmoca\b|\bgrabpay\b|\bsmartpay\b|\bvimo\b|\bsenpay\b|\btruemoney\b|\bvtcpay\b/i;

const PER_ITEM_UNIQUE_FIELD_NAMES = new Set([
  'code',
  'transactionDate',
  'docDate',
  'amount',
  'description',
  'issuedDate',
  'totalAmount',
]);

function foldVi(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

function isIntermediaryClient(raw: string): boolean {
  const f = foldVi(raw);
  return Boolean(f && INTERMEDIARY_BUYER_RE.test(f));
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function openApiBlobInNewTab(apiPath: string, mimeType = 'application/pdf', fallbackLabel = 'tệp') {
  try {
    const resp = await api.get(apiPath, { responseType: 'blob', timeout: 30000 });
    const resolvedMime = (resp.data && resp.data.type) ? resp.data.type : mimeType;
    const blob = new Blob([resp.data], { type: resolvedMime });
    const blobUrl = URL.createObjectURL(blob);
    window.open(blobUrl, '_blank', 'noopener,noreferrer');
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } catch (err: any) {
    message.error(err?.response?.data?.message || `Không mở được ${fallbackLabel}.`);
  }
}

function formatDateVnDisplay(iso?: string): string {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return s || '';
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
}

function isNavigationOnly(kind?: string) {
  return kind === 'navigate_generic_issued'
    || kind === 'navigate_intermediary_issued'
    || kind === 'navigate_invoice_review'
    || kind === 'navigate_contract_review'
    || kind === 'navigate_invariant_review';
}

function buildLiveTransformPreview(
  prefill: AlertPrefillResponse | null,
  watched: Record<string, any>,
  meta: Record<string, any>,
  sampleItem: AlertPrefillAffectedItem | null,
): LiveTransformSvgPreviewProps | null {
  if (!prefill) return null;
  const kind = prefill.dialogKind || '';
  if (isNavigationOnly(kind)) return null;
  const v = { ...meta, ...watched };
  const docCode = sampleItem?.docLines?.[0] || sampleItem?.code || 'Chứng từ đã chọn';
  const amountText = typeof sampleItem?.amount === 'number' && sampleItem.amount > 0
    ? `${sampleItem.amount.toLocaleString('vi-VN')} đ`
    : (Number(v.amount || v.totalAmount || 0) > 0 ? `${Math.round(Number(v.amount || v.totalAmount)).toLocaleString('vi-VN')} đ` : '');

  if (kind === 'fix_cross_doc_buyer_mismatch') {
    const rawSum = String(sampleItem?.summary || '');
    const mSale = rawSum.match(/Đơn bán:\s*"([^"]+)"/i);
    const mCash = rawSum.match(/Phiếu thu:\s*"([^"]+)"/i);
    const saleName = mSale?.[1] || 'Bán cho người tiêu dùng';
    const cashName = mCash?.[1] || sampleItem?.party || 'Tên người chuyển tiền';
    const strat = String(v.syncStrategy || 'prefer_real_name');
    const chosenName = strat === 'force_consumer'
      ? 'Bán cho người tiêu dùng'
      : strat === 'from_einvoice_or_consumer'
        ? saleName
        : cashName;
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Đơn bán / Hóa đơn', value: saleName, isError: strat !== 'from_einvoice_or_consumer' },
        { label: 'Phiếu thu ngân hàng', value: cashName, isError: strat !== 'prefer_real_name' },
      ],
      afterTitle: 'Sau khi đồng bộ',
      afterRows: [
        { label: 'Đơn bán / Hóa đơn', value: chosenName, isSuccess: true },
        { label: 'Phiếu thu ngân hàng', value: chosenName, isSuccess: true },
      ],
    };
  }

  if (kind === 'fix_cash_missing_statement') {
    const mode = String(v.actionMode || 'verify_source_and_product');
    const afterMap: Record<string, Array<{ label: string; value: string; isSuccess?: boolean }>> = {
      verify_source_and_product: [
        { label: 'Nguồn thu và Sản phẩm', value: v.shopId && v.productId ? 'Đã chọn Nguồn thu và Sản phẩm hợp lệ' : 'Chọn hoặc bấm + tạo ở ô bên dưới', isSuccess: true },
        { label: 'Hạch toán Sổ cái', value: 'Đối soát trung gian (TK 1388)', isSuccess: true },
      ],
      switch_to_petty: [
        { label: 'Nguồn đối soát', value: 'Quỹ tiền mặt', isSuccess: true },
        { label: 'Hạch toán Sổ cái', value: 'TK 111', isSuccess: true },
      ],
      mark_debt_offset: [
        { label: 'Chứng từ bù trừ', value: v.debtOffsetId ? 'Đã gắn chứng từ bù trừ công nợ' : 'Chọn hoặc bấm + lập chứng từ bù trừ', isSuccess: true },
        { label: 'Hạch toán Sổ cái', value: 'TK 131 / TK 331', isSuccess: true },
      ],
      link_bank_tx: [
        { label: 'Nguồn đối soát', value: v.bankTxId ? 'Đã gắn sao kê ngân hàng khớp tiền' : 'Chọn sao kê khớp tiền ở ô bên dưới', isSuccess: true },
        { label: 'Hạch toán Sổ cái', value: 'Giữ TK 112 (đủ sao kê)', isSuccess: true },
      ],
      cancel_voucher: [
        { label: 'Trạng thái phiếu', value: 'Đã hủy phiếu', isSuccess: true },
        { label: 'Hạch toán Sổ cái', value: 'Gỡ khỏi số dư', isSuccess: true },
      ],
    };
    const picked = afterMap[mode] || afterMap.verify_source_and_product;
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: picked[0]?.label || 'Nguồn đối soát', value: 'Tiền gửi NH chưa có sao kê khớp', isError: true },
        { label: 'Hạch toán Sổ cái', value: 'TK 112 (thiếu bằng chứng)', isError: true },
      ],
      afterTitle: 'Sau khi xử lý',
      afterRows: picked,
    };
  }

  if (kind === 'classify_purchase_purpose') {
    const purposeMap: Record<string, { label: string; account: string }> = {
      tool_supply: { label: 'Công cụ dụng cụ dưới 30 triệu', account: 'TK 153 / 242' },
      business_expense: { label: 'Chi phí vận hành dùng ngay', account: 'TK 642 / 641' },
      inventory: { label: 'Hàng hóa, vật tư nhập kho', account: 'TK 156 / 152' },
      fixed_asset: { label: 'Tài sản cố định từ 30 triệu (TT 45/2013)', account: 'TK 211' },
      no_invoice_b4_non_deductible: { label: 'Không HĐĐT, không CCCD - loại trừ TNDN B4', account: 'Giữ TK gốc (0 đ VAT khấu trừ)' },
      personal_non_deductible: { label: 'Chi không phục vụ SXKD (loại TNDN)', account: 'TK 811' },
    };
    const picked = purposeMap[String(v.purpose || 'tool_supply')] || purposeMap.tool_supply;
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Chứng từ', value: `${docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Mục đích chi', value: 'Chưa xác định mục đích sử dụng', isError: true },
      ],
      afterTitle: 'Sau khi phân loại',
      afterRows: [
        { label: 'Mục đích chi', value: picked.label, isSuccess: true },
        { label: 'Tài khoản hạch toán', value: picked.account, isSuccess: true },
      ],
    };
  }

  if (kind === 'fix_noncash_threshold_risk') {
    const mode = String(v.actionMode || '');
    if (!mode) return null;
    const afterLabel = mode === 'switch_to_bank'
      ? 'Chuyển nguồn sang ngân hàng trên phiếu chờ duyệt'
      : mode === 'cancel_voucher'
        ? 'Hủy phiếu chi đang chờ duyệt'
        : 'Giữ tiền mặt và đánh dấu không khấu trừ GTGT trên phiếu';
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Chứng từ', value: `${docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Nguồn chi', value: sampleItem?.issueText || 'Tiền mặt cần đối chiếu', isError: true },
      ],
      afterTitle: 'Sau khi xử lý',
      afterRows: [
        { label: 'Chứng từ', value: docCode, isSuccess: false },
        { label: 'Thao tác', value: afterLabel, isSuccess: true },
      ],
    };
  }

  if (kind === 'assign_shop_source') {
    const hasCls = Array.isArray(prefill.classificationOptions) && prefill.classificationOptions.length > 0;
    if (hasCls) {
      return {
        beforeTitle: 'Hiện tại',
        beforeRows: [
          { label: 'Phân loại', value: 'Chưa xác định', isError: true },
          { label: 'Chứng từ và hạch toán', value: 'Chưa biết là bán hàng hay chuyển nhầm / thu hộ', isError: true },
        ],
        afterTitle: 'Sau khi lưu',
        afterRows: [
          { label: 'Phân loại', value: 'Theo lựa chọn từng dòng (bán hàng, chuyển nhầm, thu hộ...)', isSuccess: true },
          { label: 'Chứng từ và hạch toán', value: 'Đúng tài khoản tương ứng, không ép lập HĐĐT nếu phi doanh thu', isSuccess: true },
        ],
      };
    }
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Nguồn thu', value: 'Chưa xác định', isError: true },
        { label: 'Sản phẩm và HĐĐT', value: 'Chưa gắn nguồn thu', isError: true },
      ],
      afterTitle: 'Sau khi gắn',
      afterRows: [
        { label: 'Nguồn thu', value: v.shopId ? 'Đã chọn Nguồn thu' : 'Chọn Nguồn thu bên dưới', isSuccess: true },
        { label: 'Sản phẩm và HĐĐT', value: v.productId ? 'Theo SP đã chọn' : 'Đồng bộ đúng sản phẩm và nguồn thu', isSuccess: true },
      ],
    };
  }

  if (['fix_einvoice_buyer_name', 'fix_sales_doc_buyer', 'fix_cash_intermediary_buyer', 'fix_crm_intermediary_customer', 'reset_shop_buyer_default'].includes(kind)) {
    const mode = String(v.actionMode || 'replace_buyer');
    const nextBuyer = String(v.buyerName || v.partnerName || v.counterparty || v.defaultBuyerName || 'Bán cho người tiêu dùng').trim() || 'Bán cho người tiêu dùng';
    const isCancelDup = kind === 'fix_sales_doc_buyer' && mode === 'cancel_duplicate';
    const isCrm = kind === 'fix_crm_intermediary_customer';
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: isCancelDup
        ? [
            { label: 'Chứng từ', value: docCode, isError: false },
            { label: 'Trạng thái', value: 'Đang hoạt động (trùng)', isError: true },
          ]
        : isCrm
          ? [
              { label: 'Đối tượng', value: sampleItem?.party || docCode, isError: false },
              { label: 'Phân loại', value: 'Khách hàng mua hàng', isError: true },
            ]
          : [
              { label: 'Chứng từ', value: docCode, isError: false },
              { label: 'Người mua', value: sampleItem?.party || 'Ví điện tử / Cổng trung gian', isError: true },
            ],
      afterTitle: 'Sau khi sửa',
      afterRows: isCancelDup
        ? [
            { label: 'Chứng từ', value: docCode, isSuccess: false },
            { label: 'Trạng thái', value: 'Đã hủy (không lặp doanh thu)', isSuccess: true },
          ]
        : isCrm
          ? [
              { label: 'Đối tượng', value: sampleItem?.party || docCode, isSuccess: false },
              { label: 'Phân loại', value: 'Đối tác dịch vụ thanh toán', isSuccess: true },
            ]
          : [
              { label: 'Chứng từ', value: docCode, isSuccess: false },
              { label: 'Người mua', value: nextBuyer, isSuccess: true },
            ],
    };
  }

  if (kind === 'approve_cash_vouchers' || kind === 'cancel_duplicate_vouchers') {
    const decision = String(v.decision || v.status || (kind === 'cancel_duplicate_vouchers' ? 'Đã hủy' : 'Đã hoàn thành'));
    const decField = (prefill.fields || []).find((f) => f.type === 'select');
    const decOpts = decField?.options || [];
    const docLabel = `${docCode}${amountText ? ` (${amountText})` : ''}`;
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Chứng từ', value: docLabel, isError: false },
        { label: 'Trạng thái', value: kind === 'cancel_duplicate_vouchers' ? 'Nghi trùng lặp' : 'Chờ duyệt', isError: true },
      ],
      afterTitle: 'Sau khi cập nhật',
      afterRows: [
        { label: 'Chứng từ', value: docLabel, isSuccess: false },
        { label: 'Trạng thái', value: decOpts.find((o) => o.value === decision)?.label || decision, isSuccess: true },
      ],
    };
  }

  if (kind === 'record_einvoice_04ss_evidence') {
    const resType = String(v.resolutionType || 'auto_adjust_zero');
    const isAuto = resType === 'auto_adjust_zero';
    const isRep = Boolean(v.isReplacementInvoice);
    const resLabel = isAuto
      ? (isRep
          ? 'Tự lập HĐ thay thế về 0 đ qua SePay'
          : `Tự lập HĐ điều chỉnh giảm${amountText ? ` (-${amountText})` : ''} qua SePay`)
      : resType === 'einvoice_adjust_zero'
        ? 'Đã lập hóa đơn điều chỉnh giảm / thay thế về 0'
        : resType === 'einvoice_replace_proof'
          ? 'Đã lập hóa đơn thay thế hợp lệ'
          : 'Đã gửi Mẫu 04/SS-HĐĐT';
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Hóa đơn đã phát hành', value: `${v.invoiceCode || docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Sai sót', value: 'Phát hành nhầm cho giao dịch không phải doanh thu', isError: true },
      ],
      afterTitle: isAuto ? 'Tự động gửi qua SePay' : 'Sau khi lưu bằng chứng',
      afterRows: [
        { label: 'Hóa đơn gốc', value: 'Giữ nguyên dữ liệu CQT', isSuccess: false },
        { label: 'Hồ sơ xử lý', value: isAuto ? `${resLabel} (còn 0 đ)` : (v.documentNumber ? `${resLabel} (${v.documentNumber})` : resLabel), isSuccess: true },
      ],
    };
  }

  if (kind === 'declare_foreign_contractor_tax') {
    const mode = String(v.actionMode || 'create_fct_record');
    const isSelf = mode === 'foreign_vendor_self_declared';
    const isNotFct = mode === 'not_foreign_fct';
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Khoản chi nước ngoài', value: `${v.contractorName || sampleItem?.party || docCode}${amountText ? ` (${amountText})` : ''}`, isError: false },
        { label: 'Thuế nhà thầu (01/NTNN)', value: 'Chưa xác định hồ sơ thuế', isError: true },
      ],
      afterTitle: 'Sau khi xử lý',
      afterRows: [
        { label: 'Nhà cung cấp', value: String(v.contractorName || sampleItem?.party || 'NCC nước ngoài'), isSuccess: false },
        { label: 'Hồ sơ thuế', value: isNotFct ? 'Không thuộc diện Thuế nhà thầu' : isSelf ? `Đã lưu Invoice quốc tế ${v.contractNo || ''}`.trim() : 'Đã ghi sổ Thuế nhà thầu 01/NTNN', isSuccess: true },
      ],
    };
  }

  if (kind === 'create_cash_voucher') {
    const pm = String(v.paymentMethod || 'Chuyển khoản');
    return {
      beforeTitle: 'Hiện tại',
      beforeRows: [
        { label: 'Hình thức', value: 'Chưa ghi sổ Thu chi', isError: true },
        { label: 'Đối tượng', value: 'Chưa lập phiếu', isError: true },
      ],
      afterTitle: 'Sau khi ghi sổ',
      afterRows: [
        { label: 'Hình thức', value: pm, isSuccess: true },
        { label: 'Đối tượng', value: `${v.counterparty || 'Bán cho người tiêu dùng'}${v.productId ? ' (có SP)' : ''}`, isSuccess: true },
      ],
    };
  }

  // Universal dynamic Before -> After SVG fallback for ALL other update dialogs
  const firstSelect = (prefill.fields || []).find((f) => f.type === 'select' && f.options && f.options.length > 0);
  const firstField = firstSelect || (prefill.fields || []).find((f) => !PER_ITEM_UNIQUE_FIELD_NAMES.has(f.name)) || (prefill.fields || [])[0];
  const rawAfterVal = firstField ? v[firstField.name] : '';
  const afterValDisplay = firstSelect
    ? (firstSelect.options?.find((o) => String(o.value) === String(rawAfterVal))?.label || String(rawAfterVal || 'Giá trị đã chọn'))
    : String(rawAfterVal || prefill.submitLabel || 'Giá trị mới');
  const docLabel = `${docCode}${amountText ? ` (${amountText})` : ''}`;
  const fieldLabel = firstField?.label || 'Trạng thái';

  return {
    beforeTitle: 'Hiện tại',
    beforeRows: [
      { label: 'Chứng từ', value: docLabel, isError: false },
      { label: fieldLabel, value: sampleItem?.issueText || sampleItem?.summary || prefill.problemSummary || 'Cần bổ sung', isError: true },
    ],
    afterTitle: 'Sau khi áp dụng',
    afterRows: [
      { label: 'Chứng từ', value: docLabel, isSuccess: false },
      { label: fieldLabel, value: afterValDisplay, isSuccess: true },
    ],
  };
}

export const AlertQuickResolveModal: React.FC<AlertQuickResolveModalProps> = ({
  open,
  alert,
  alertCode,
  onClose,
  onResolved,
  onOpenRoute,
}) => {
  const navigate = useNavigate();
  const [form] = Form.useForm();
  const [bankSyncState, setBankSyncState] = useState<{ open: boolean; transferType: 'in' | 'out'; bankAccountId?: string }>({
    open: false,
    transferType: 'in',
  });
  const evidenceFileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [prefill, setPrefill] = useState<AlertPrefillResponse | null>(null);
  const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
  const [mismatchFilter, setMismatchFilter] = useState<'all' | 'rounding_1d' | 'other'>('all');
  const [itemSearch, setItemSearch] = useState<string>('');
  const [tablePage, setTablePage] = useState<number>(1);
  const [tablePageSize, setTablePageSize] = useState<number>(20);
  const [metaValues, setMetaValues] = useState<Record<string, any>>({});
  const [watchedFormValues, setWatchedFormValues] = useState<Record<string, any>>({});
  const [activeAlertId, setActiveAlertId] = useState<string>('');
  const [viewingItem, setViewingItem] = useState<AlertPrefillAffectedItem | null>(null);
  const [splitTargetItem, setSplitTargetItem] = useState<AlertPrefillAffectedItem | null>(null);
  const [inspectLinkTarget, setInspectLinkTarget] = useState<{ entityType: string; entityId: string; title: string } | null>(null);

  // On-demand action popup dialog state (opens ONLY when clicking Save/Process or row action)
  const [actionDialogOpen, setActionDialogOpen] = useState(false);
  const [actionQueue, setActionQueue] = useState<AlertPrefillAffectedItem[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(0);
  const [stepMode, setStepMode] = useState(false);

  // Per-dialog evidence state (reset on every new item in queue)
  const [uploadedAttachments, setUploadedAttachments] = useState<AlertEvidenceAttachmentRecord[]>([]);
  const [linkedEvidenceId, setLinkedEvidenceId] = useState<string>('');
  const [evidenceDocumentNumber, setEvidenceDocumentNumber] = useState<string>('');
  const [evidenceNote, setEvidenceNote] = useState<string>('');
  const [buyerFieldWarning, setBuyerFieldWarning] = useState<string>('');

  // Reused REAL original module dialogs when opening single-item Sửa / Thêm from Alerts (zero duplicate dialogs)
  const [nativePurchaseModal, setNativePurchaseModal] = useState<{
    open: boolean;
    item?: AlertPrefillAffectedItem | null;
    preset?: PurchaseVoucherInitialPreset | null;
    bridge?: PurchaseVoucherAlertBridge | null;
  }>({ open: false });
  const [nativeInputInvModal, setNativeInputInvModal] = useState<{
    open: boolean;
    item?: AlertPrefillAffectedItem | null;
    preset?: any;
    headline?: string;
  }>({ open: false });
  const [nativeSalesModal, setNativeSalesModal] = useState<{
    open: boolean;
    item?: AlertPrefillAffectedItem | null;
    preset?: any;
    bridge?: SalesVoucherAlertBridge | null;
  }>({ open: false });
  const [nativeShopModalOpen, setNativeShopModalOpen] = useState(false);
  const [nativeModalQueue, setNativeModalQueue] = useState<AlertPrefillAffectedItem[]>([]);
  const [debtOffsetModalOpen, setDebtOffsetModalOpen] = useState(false);
  const [extraDebtOffsetOptions, setExtraDebtOffsetOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [rowShopAssignments, setRowShopAssignments] = useState<Record<string, { classification: string; shopId: string; productId: string }>>({});
  const [wrongTransferQueue, setWrongTransferQueue] = useState<AlertPrefillAffectedItem[]>([]);
  const [wrongTransferIndex, setWrongTransferIndex] = useState(0);
  const [inlineSavingIds, setInlineSavingIds] = useState<string[]>([]);

  const resetEvidenceState = () => {
    setUploadedAttachments([]);
    setLinkedEvidenceId('');
    setEvidenceDocumentNumber('');
    setEvidenceNote('');
  };

  const loadFormValues = (vals: Record<string, any>) => {
    const clean = vals || {};
    setMetaValues(clean);
    setWatchedFormValues(clean);
    const candidateBuyer = String(clean.partnerName || clean.buyerName || clean.counterparty || '');
    setBuyerFieldWarning(isIntermediaryClient(candidateBuyer) ? candidateBuyer : '');
    form.resetFields();
    form.setFieldsValue(clean);
  };

  const hydratePrefill = (data: AlertPrefillResponse) => {
    setPrefill(data);
    setActiveAlertId(data.alert.id);
    setMismatchFilter('all');
    setItemSearch('');
    setTablePage(1);
    setViewingItem(null);
    setActionDialogOpen(false);
    setActionQueue([]);
    setQueueIndex(0);
    setNativePurchaseModal({ open: false });
    setNativeInputInvModal({ open: false });
    setNativeSalesModal({ open: false });
    setNativeShopModalOpen(false);
    setNativeModalQueue([]);
    setInlineSavingIds([]);
    resetEvidenceState();
    const initialAssignments: Record<string, { classification: string; shopId: string; productId: string }> = {};
    const autoMatchedIds: string[] = [];
    for (const it of (data.affectedItems || [])) {
      const id = String(it?.id || '');
      if (!id) continue;
      const sid = String(it?.values?.shopId || '').trim();
      const pid = String(it?.values?.productId || '').trim();
      const hasClsOpts = Array.isArray(data.classificationOptions) && data.classificationOptions.length > 0;
      const rawCls = it?.values?.classification !== undefined ? String(it.values.classification || '').trim() : (hasClsOpts ? (sid ? 'sale' : '') : 'sale');
      initialAssignments[id] = { classification: rawCls, shopId: sid, productId: pid };
      if (sid) autoMatchedIds.push(id);
    }
    setRowShopAssignments(initialAssignments);
    const allIds = (data.affectedItems || []).map((it) => String(it?.id || '')).filter(Boolean);
    if (data.dialogKind === 'assign_shop_source') {
      setCheckedItemIds(autoMatchedIds);
    } else {
      setCheckedItemIds(allIds);
    }
    loadFormValues(data.initialValues || {});
    const isEmptyWorkflow = (data.affectedItems || []).length === 0
      && (data.alert?.entityType === 'workflow_summary' || data.dialogKind === 'record_einvoice_04ss_evidence');
    if (isEmptyWorkflow) {
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts']);
      onResolved();
    }
  };

  const loadPrefillById = async (targetAlertId: string, aliveCheck?: () => boolean) => {
    setLoading(true);
    try {
      const res = await alertsApi.getPrefill(targetAlertId);
      if (aliveCheck && !aliveCheck()) return;
      hydratePrefill(res.data);
    } catch (err: any) {
      if (aliveCheck && !aliveCheck()) return;
      message.error(err?.response?.data?.message || 'Không tải được dữ liệu xử lý.');
    } finally {
      if (!aliveCheck || aliveCheck()) setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || (!alert?.id && !alertCode)) {
      setPrefill(null);
      setCheckedItemIds([]);
      setItemSearch('');
      setTablePage(1);
      setMetaValues({});
      setWatchedFormValues({});
      setActiveAlertId('');
      setViewingItem(null);
      setActionDialogOpen(false);
      setActionQueue([]);
      setQueueIndex(0);
      resetEvidenceState();
      setBuyerFieldWarning('');
      return;
    }
    let alive = true;
    if (alert?.id) {
      void loadPrefillById(alert.id, () => alive);
    } else if (alertCode) {
      setLoading(true);
      void alertsApi.getPrefillByCode(alertCode)
        .then((res) => {
          if (!alive) return;
          hydratePrefill(res.data);
        })
        .catch((err: any) => {
          if (!alive) return;
          message.error(err?.response?.data?.message || 'Cảnh báo này đã được xử lý xong.');
          onClose();
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    }
    return () => { alive = false; };
  }, [open, alert?.id, alertCode]);

  const affectedItems = prefill?.affectedItems || [];
  const totalAffectedCount = prefill?.totalAffectedCount ?? affectedItems.length;
  const guide = prefill?.complianceGuide;
  const requiresEvidence = Boolean(guide?.requiresEvidence);
  const allowOptionalEvidence = Boolean(guide?.allowOptionalEvidence);
  const existingEvidenceOptions = prefill?.existingEvidenceOptions || [];
  const isNavOnly = isNavigationOnly(prefill?.dialogKind);
  const is04ssAutoMode = prefill?.dialogKind === 'record_einvoice_04ss_evidence'
    && String(watchedFormValues.resolutionType ?? metaValues.resolutionType ?? 'auto_adjust_zero') === 'auto_adjust_zero';
  const showEvidenceSection = (requiresEvidence || allowOptionalEvidence) && !isNavOnly && !is04ssAutoMode;
  const isInlineShopAssignMode = prefill?.dialogKind === 'assign_shop_source';
  const isWrongTransferPendingMode = prefill?.dialogKind === 'wrong_transfer_refund_pending';
  const classificationOptions = prefill?.classificationOptions || [];
  const hasClassificationColumn = classificationOptions.length > 0;
  const showInlineShopColumn = prefill?.dialogKind === 'assign_shop_source'
    || prefill?.dialogKind === 'create_sales_order'
    || prefill?.dialogKind === 'create_cash_voucher'
    || hasClassificationColumn;
  // Strictly per-item resolution across the entire ERP (no blind batch apply-all popup dialogs)
  const isSharedBulk = false;
  const hasListMode = affectedItems.length > 0;
  const isWorkflowListEmpty = Boolean(
    prefill
    && !hasListMode
    && prefill.dialogKind !== 'generic_resolve'
    && prefill.dialogKind !== 'navigate_invariant_review'
    && (
      prefill.alert?.entityType === 'workflow_summary'
      || prefill.dialogKind === 'record_einvoice_04ss_evidence'
    ),
  );
  const currentQueueItem = actionQueue[queueIndex] ? actionQueue[queueIndex] : null;

  const hasAmountColumn = useMemo(
    () => affectedItems.some((it) => typeof it.amount === 'number' && it.amount > 0),
    [affectedItems],
  );

  const isTiny1VndMismatch = (it: AlertPrefillAffectedItem) => /^Lệch 1\s*đ$/i.test(String(it.warningTag || '').trim());
  const mismatchCounts = useMemo(() => {
    if (prefill?.dialogKind !== 'fix_einvoice_amount_mismatch') return { total: affectedItems.length, tiny: 0, other: 0 };
    const tiny = affectedItems.filter(isTiny1VndMismatch).length;
    return { total: affectedItems.length, tiny, other: Math.max(0, affectedItems.length - tiny) };
  }, [affectedItems, prefill?.dialogKind]);

  const filteredItems = useMemo(() => {
    const base = prefill?.dialogKind === 'fix_einvoice_amount_mismatch'
      ? (mismatchFilter === 'rounding_1d'
        ? affectedItems.filter(isTiny1VndMismatch)
        : mismatchFilter === 'other'
          ? affectedItems.filter((it) => !isTiny1VndMismatch(it))
          : affectedItems)
      : affectedItems;
    const q = foldVi(itemSearch.trim());
    if (!q) return base;
    return base.filter((it) => {
      const hay = foldVi(`${it.code || ''} ${it.date || ''} ${it.party || ''} ${it.summary || ''} ${it.warningTag || ''} ${it.evidenceSummary || ''} ${it.label || ''}`);
      return hay.includes(q);
    });
  }, [affectedItems, itemSearch, prefill?.dialogKind, mismatchFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / tablePageSize));
  const safePage = Math.min(tablePage, totalPages);
  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * tablePageSize;
    return filteredItems.slice(start, start + tablePageSize);
  }, [filteredItems, safePage, tablePageSize]);

  const allFilteredChecked = filteredItems.length > 0 && filteredItems.every((it) => checkedItemIds.includes(it.id));

  const toggleSelectAllFiltered = () => {
    const filteredIds = filteredItems.map((it) => it.id);
    if (allFilteredChecked) {
      const removeSet = new Set(filteredIds);
      setCheckedItemIds((prev) => prev.filter((id) => !removeSet.has(id)));
    } else {
      setCheckedItemIds((prev) => Array.from(new Set([...prev, ...filteredIds])));
    }
  };

  const saveInlineShopAssignments = async (itemsToSave: AlertPrefillAffectedItem[], refundNotesById?: Record<string, string>) => {
    const resolvedId = activeAlertId || prefill?.alert?.id || alert?.id;
    if (!resolvedId || !prefill || itemsToSave.length === 0) return false;
    const perItemAssignments: Record<string, { classification: string; shopId: string; productId: string; refundNote?: string }> = {};
    const selectedIds: string[] = [];
    let missingCount = 0;
    for (const it of itemsToSave) {
      const cur = rowShopAssignments[it.id] || {
        classification: String(it.values?.classification || (hasClassificationColumn ? '' : 'sale')),
        shopId: String(it.values?.shopId || ''),
        productId: String(it.values?.productId || ''),
      };
      const clsVal = hasClassificationColumn ? String(cur.classification || '').trim() : 'sale';
      if (hasClassificationColumn && !clsVal) {
        missingCount += 1;
        continue;
      }
      if ((!hasClassificationColumn || clsVal === 'sale') && !String(cur.shopId || '').trim()) {
        missingCount += 1;
        continue;
      }
      perItemAssignments[it.id] = {
        classification: clsVal || 'sale',
        shopId: clsVal === 'sale' || !hasClassificationColumn ? String(cur.shopId || '').trim() : '',
        productId: clsVal === 'sale' || !hasClassificationColumn ? String(cur.productId || '').trim() : '',
        ...(refundNotesById?.[it.id] ? { refundNote: refundNotesById[it.id] } : {}),
      };
      selectedIds.push(it.id);
    }
    if (missingCount > 0 || selectedIds.length === 0) {
      message.warning(
        hasClassificationColumn
          ? `Còn ${missingCount || itemsToSave.length} dòng đã chọn chưa chọn phân loại xử lý (hoặc chưa chọn Sản phẩm cho doanh thu bán hàng).`
          : `Còn ${missingCount || itemsToSave.length} dòng đã chọn chưa chọn Nguồn thu.`,
      );
      return false;
    }
    setSaving(true);
    setInlineSavingIds(selectedIds);
    try {
      const { data } = await alertsApi.quickResolve(resolvedId, {
        dialogKind: 'assign_shop_source',
        values: {
          perItemAssignments,
          targetKind: prefill.initialValues?.targetKind || 'bank',
        },
        selectedItemIds: selectedIds,
      });
      message.success(data?.message || `Đã lưu xử lý cho ${selectedIds.length} mục.`);
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts', 'shops', 'einvoices', 'cash', 'bank', 'sales', 'ledger', 'overviews']);
      onResolved();
      const doneSet = new Set(selectedIds);
      const remaining = affectedItems.filter((it) => !doneSet.has(it.id));
      setPrefill((prev) => prev ? {
        ...prev,
        affectedItems: remaining,
        totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - selectedIds.length),
      } : prev);
      setCheckedItemIds((prev) => prev.filter((id) => !doneSet.has(id)));
      if (remaining.length === 0) {
        onClose();
      }
      return true;
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu phân loại cho các mục đã chọn.');
      return false;
    } finally {
      setSaving(false);
      setInlineSavingIds([]);
    }
  };

  const saveInlineReclassifications = async (itemsToSave: AlertPrefillAffectedItem[], refundNotesById?: Record<string, string>): Promise<boolean> => {
    const resolvedId = activeAlertId || prefill?.alert?.id || alert?.id;
    if (!resolvedId || !prefill || itemsToSave.length === 0) return false;
    const perItemAssignments: Record<string, { classification: string; refundNote?: string }> = {};
    const selectedIds: string[] = [];
    for (const it of itemsToSave) {
      const clsVal = String(rowShopAssignments[it.id]?.classification || it.values?.classification || '').trim();
      if (!clsVal || clsVal === 'sale' || clsVal === 'purchase_invoice') continue;
      perItemAssignments[it.id] = {
        classification: clsVal,
        ...(refundNotesById?.[it.id] ? { refundNote: refundNotesById[it.id] } : {}),
      };
      selectedIds.push(it.id);
    }
    if (selectedIds.length === 0) return false;
    setSaving(true);
    setInlineSavingIds(selectedIds);
    try {
      const { data } = await alertsApi.quickResolve(resolvedId, {
        dialogKind: 'reclassify_cash_flow',
        values: { perItemAssignments },
        selectedItemIds: selectedIds,
      });
      message.success(data?.message || `Đã phân loại lại ${selectedIds.length} chứng từ.`);
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts', 'cash', 'bank', 'sales', 'purchasing', 'shops', 'ledger', 'overviews']);
      onResolved();
      const doneSet = new Set(selectedIds);
      const remaining = affectedItems.filter((it) => !doneSet.has(it.id));
      setPrefill((prev) => prev ? {
        ...prev,
        affectedItems: remaining,
        totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - selectedIds.length),
      } : prev);
      setCheckedItemIds((prev) => prev.filter((id) => !doneSet.has(id)));
      if (remaining.length === 0) onClose();
      return true;
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu phân loại chứng từ.');
      return false;
    } finally {
      setSaving(false);
      setInlineSavingIds([]);
    }
  };

  const openNativeDialogForItem = (single: AlertPrefillAffectedItem, remainingQueue: AlertPrefillAffectedItem[] = []): boolean => {
    if (!prefill) return false;
    const inlineAssign = rowShopAssignments[single.id];
    const v: Record<string, any> = {
      ...(single?.values || prefill.initialValues || {}),
      ...(inlineAssign?.shopId ? { shopId: inlineAssign.shopId } : {}),
      ...(inlineAssign?.productId ? { productId: inlineAssign.productId } : {}),
    };
    const itemCode = single.docLines?.[0] || single.code || single.label || '';
    const amtStr = typeof single.amount === 'number' && single.amount > 0 ? ` - ${single.amount.toLocaleString('vi-VN')} đ` : '';
    const dateStr = single.date ? ` (${formatDateVnDisplay(single.date)})` : '';
    const queueTag = remainingQueue.length > 0 ? ` [Còn ${remainingQueue.length} mục tiếp theo]` : '';
    const headline = `${itemCode}${dateStr}${amtStr}${queueTag}`;

    if (prefill.dialogKind === 'create_purchase_order') {
      const cashId = single.entityType === 'cash_transaction'
        ? single.entityId
        : (String(v.sourceEntityType || '') === 'cash_transaction' ? String(v.sourceEntityId || '') : '');
      const purpose = String(v.purpose || '');
      setViewingItem(null);
      setNativeModalQueue(remainingQueue);
      setNativePurchaseModal({
        open: true,
        item: single,
        preset: {
          subtype: 'Hóa đơn đầu vào',
          partnerName: String(v.partnerName || single.party || '').replace(/^(Đối tác nhận tiền|Chưa ghi.*)$/i, '').trim(),
          description: String(v.description || single.summary || ''),
          documentDate: String(v.docDate || single.date || ''),
          subTotal: Math.max(0, Math.round(Number(v.amount || single.amount || 0))),
          purchaseMode: purpose === 'inventory' ? 'domestic_stock' : 'domestic_non_stock',
          expenseAccount: purpose === 'fixed_asset' ? '211' : '6427',
          invoiceMode: 'with_invoice',
          status: 'Chờ xử lý',
        },
        bridge: {
          alertId: activeAlertId || prefill.alert.id,
          alertCode: prefill.alert.alertCode,
          sourceCashId: cashId || undefined,
          sourceCashLabel: headline,
          requiresEvidence: Boolean(prefill.complianceGuide?.requiresEvidence),
          existingEvidenceOptions: prefill.existingEvidenceOptions || [],
        },
      });
      return true;
    }

    if (prefill.dialogKind === 'create_or_post_input_invoice') {
      const cashId = single.entityType === 'cash_transaction' ? single.entityId : String(v.cashTransactionId || '');
      const bankTxId = single.entityType === 'bank_transaction' ? single.entityId : String(v.bankTxId || '');
      const total = Math.max(0, Math.round(Number(v.totalAmount || v.amount || single.amount || 0)));
      const rate = Number(v.vatRate ?? 0);
      const subtotal = rate > 0 && total > 0 ? Math.round(total / (1 + rate / 100)) : total;
      setViewingItem(null);
      setNativeModalQueue(remainingQueue);
      setNativeInputInvModal({
        open: true,
        item: single,
        headline,
        preset: {
          assetId: v.assetId || undefined,
          invoiceSeries: String(v.invoiceSeries || ''),
          invoiceNumber: String(v.invoiceNumber || ''),
          invoiceDate: String(v.issuedDate || single.date || ''),
          sellerName: String(v.sellerName || single.party || '').replace(/^(Đối tác nhận tiền|Chưa ghi.*)$/i, '').trim(),
          sellerTaxCode: String(v.sellerTaxCode || ''),
          subtotalAmount: v.assetId ? undefined : subtotal,
          vatRate: v.vatRate == null || v.vatRate === '' ? undefined : rate,
          paymentMethod: 'CK',
          expenseAccount: '6427',
          notes: String(v.note || single.summary || ''),
          cashTransactionId: cashId || undefined,
          bankTxId: bankTxId || undefined,
        },
      });
      return true;
    }

    if (prefill.dialogKind === 'create_sales_order') {
      const cashId = single.entityType === 'cash_transaction'
        ? single.entityId
        : String(v.sourceCashId || (String(v.sourceEntityType || '') === 'cash_transaction' ? v.sourceEntityId : '') || '');
      const einvoiceId = single.entityType === 'tax_hub_einvoice'
        ? single.entityId
        : String(v.sourceEinvoiceId || '');
      const bankTxId = String(v.sourceBankTxId || '');
      const total = Math.max(0, Math.round(Number(v.amount || single.amount || 0)));
      const vatRate = Number(v.vatRate || 0);
      const subTotal = Number(v.subtotalAmount || 0) > 0
        ? Math.round(Number(v.subtotalAmount))
        : (vatRate > 0 ? Math.round(total / (1 + vatRate / 100)) : total);
      const exactVatAmt = v.vatAmount !== undefined && Number.isFinite(Number(v.vatAmount))
        ? Math.round(Number(v.vatAmount))
        : (total > 0 && subTotal > 0 ? Math.max(0, total - subTotal) : undefined);
      setViewingItem(null);
      setNativeModalQueue(remainingQueue);
      setNativeSalesModal({
        open: true,
        item: single,
        preset: {
          subtype: 'Đơn bán hàng',
          partnerName: String(v.partnerName || single.party || 'Bán cho người tiêu dùng'),
          taxCode: String(v.taxCode || ''),
          description: String(v.description || single.summary || ''),
          documentDate: String(v.docDate || single.date || ''),
          subTotal,
          vatRate,
          vatAmount: exactVatAmt,
          totalAmount: total,
          shopId: String(v.shopId || ''),
          productId: String(v.productId || ''),
          status: 'Đã duyệt',
        },
        bridge: {
          alertId: activeAlertId || prefill.alert.id,
          alertCode: prefill.alert.alertCode,
          sourceCashId: cashId || undefined,
          sourceBankTxId: bankTxId || undefined,
          sourceEinvoiceId: einvoiceId || undefined,
          disableAutoEInvoiceDraft: Boolean(einvoiceId),
          sourceCashLabel: headline,
        },
      });
      return true;
    }

    return false;
  };

  const openActionDialogForItems = (itemsToProcess: AlertPrefillAffectedItem[]) => {
    if (!prefill) return;
    if (isNavOnly) {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    if (itemsToProcess.length === 0) {
      message.warning('Vui lòng chọn ít nhất 1 mục trong danh sách.');
      return;
    }

    // Pending wrong-transfer refunds open VietQR directly to send back & re-check outbound statements
    if (isWrongTransferPendingMode) {
      setWrongTransferQueue(itemsToProcess);
      setWrongTransferIndex(0);
      return;
    }

    // Wrong transfer opens VietQR refund dialog immediately instead of stopping at "chờ hoàn trả"
    if (isInlineShopAssignMode) {
      const wrongItems = itemsToProcess.filter((it) =>
        String(rowShopAssignments[it.id]?.classification || it.values?.classification || '').trim() === 'wrong_transfer',
      );
      if (wrongItems.length > 0) {
        const otherItems = itemsToProcess.filter((it) => !wrongItems.some((w) => w.id === it.id));
        if (otherItems.length > 0) {
          void saveInlineShopAssignments(otherItems).then((ok) => {
            if (!ok) return;
            setWrongTransferQueue(wrongItems);
            setWrongTransferIndex(0);
          });
        } else {
          setWrongTransferQueue(wrongItems);
          setWrongTransferIndex(0);
        }
        return;
      }
      void saveInlineShopAssignments(itemsToProcess);
      return;
    }

    // If rows in create_sales_order / create_purchase_order were classified as non-sales / non-purchase (e.g. Chuyển nhầm, Thu hộ, Hoàn tiền...)
    if (hasClassificationColumn) {
      const reclassifyItems = itemsToProcess.filter((it) => {
        const clsVal = String(rowShopAssignments[it.id]?.classification || it.values?.classification || '').trim();
        return Boolean(clsVal && clsVal !== 'sale' && clsVal !== 'purchase_invoice');
      });
      const wrongItems = reclassifyItems.filter((it) =>
        String(rowShopAssignments[it.id]?.classification || it.values?.classification || '').trim() === 'wrong_transfer',
      );
      if (wrongItems.length > 0 && wrongItems.length === reclassifyItems.length && wrongItems.length === itemsToProcess.length) {
        setWrongTransferQueue(wrongItems);
        setWrongTransferIndex(0);
        return;
      }
      if (wrongItems.length > 0) {
        const nonWrongReclassify = reclassifyItems.filter((it) => !wrongItems.some((w) => w.id === it.id));
        const runAfter = () => {
          setWrongTransferQueue(wrongItems);
          setWrongTransferIndex(0);
        };
        if (nonWrongReclassify.length > 0) {
          void saveInlineReclassifications(nonWrongReclassify).then((ok) => { if (ok) runAfter(); });
        } else {
          runAfter();
        }
        return;
      }
      if (reclassifyItems.length > 0 && reclassifyItems.length === itemsToProcess.length) {
        void saveInlineReclassifications(reclassifyItems);
        return;
      }
      if (reclassifyItems.length > 0) {
        void saveInlineReclassifications(reclassifyItems).then((ok) => {
          if (!ok) return;
          const doneIds = new Set(reclassifyItems.map((x) => x.id));
          const left = itemsToProcess.filter((it) => !doneIds.has(it.id));
          if (left.length > 0) openNativeDialogForItem(left[0], left.slice(1));
        });
        return;
      }
    }

    // Direct 1-click cleanup for Chi vouchers/bank txs erroneously carrying Nguồn thu
    if (prefill.dialogKind === 'clear_invalid_out_shop_source') {
      void (async () => {
        const resolvedId = activeAlertId || prefill.alert.id;
        const itemIds = itemsToProcess.map((it) => it.id);
        setSaving(true);
        try {
          const { data } = await alertsApi.quickResolve(resolvedId, {
            dialogKind: 'clear_invalid_out_shop_source',
            values: { confirmClear: 'yes' },
            selectedItemIds: itemIds,
          });
          message.success(data?.message || `Đã gỡ Nguồn thu trên ${itemIds.length} khoản Chi.`);
          void dataService.refreshNotifications();
          emitLocalDomainInvalidation(['alerts', 'cash', 'bank', 'purchasing', 'shops', 'overviews']);
          onResolved();
          const doneSet = new Set(itemIds);
          const remaining = affectedItems.filter((it) => !doneSet.has(it.id));
          setPrefill((prev) => prev ? { ...prev, affectedItems: remaining, totalAffectedCount: remaining.length } : prev);
          setCheckedItemIds((prev) => prev.filter((id) => !doneSet.has(id)));
          if (remaining.length === 0) onClose();
        } catch (err: any) {
          message.error(err?.response?.data?.message || 'Không thể gỡ Nguồn thu gắn nhầm.');
        } finally {
          setSaving(false);
        }
      })();
      return;
    }

    // Reuse REAL original module dialogs (stepping 1-by-1 even when multiple items are selected)
    if (openNativeDialogForItem(itemsToProcess[0], itemsToProcess.slice(1))) {
      return;
    }

    const hydratedQueue = itemsToProcess.map((it) => {
      const inlineAssign = rowShopAssignments[it.id];
      if (!inlineAssign) return it;
      return {
        ...it,
        values: {
          ...(it.values || {}),
          ...(inlineAssign.shopId ? { shopId: inlineAssign.shopId } : {}),
          ...(inlineAssign.productId ? { productId: inlineAssign.productId } : {}),
        },
      };
    });

    resetEvidenceState();
    setStepMode(true);
    setActionQueue(hydratedQueue);
    setQueueIndex(0);
    loadFormValues(hydratedQueue[0]?.values || prefill.initialValues || {});
    setViewingItem(null);
    setActionDialogOpen(true);
  };

  const handleOpenActionFromList = () => {
    if (!prefill) return;
    if (isNavOnly) {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    const idSet = new Set(checkedItemIds);
    const orderedSelected = affectedItems.filter((it) => idSet.has(it.id));
    openActionDialogForItems(orderedSelected);
  };

  const applyParsedDocumentToForm = (doc: ParsedInvoiceDocument | null | undefined, fileName: string) => {
    if (!doc || !prefill) return;
    const fieldNames = new Set((prefill.fields || []).map((f) => f.name));
    const current = form.getFieldsValue() || {};
    const patch: Record<string, any> = {};
    const setIfPresent = (name: string, val: any, overwriteEmptyOnly = true) => {
      if (!fieldNames.has(name) || val === undefined || val === null || val === '' || val === 0) return;
      if (overwriteEmptyOnly && current[name] !== undefined && current[name] !== null && String(current[name]).trim() !== '') return;
      patch[name] = val;
    };
    setIfPresent('documentNumber', doc.documentNumber);
    setIfPresent('invoiceNumber', doc.invoiceNumber || doc.documentNumber);
    setIfPresent('invoiceSeries', doc.invoiceSeries);
    setIfPresent('invoiceDate', doc.invoiceDate);
    setIfPresent('issuedDate', doc.invoiceDate);
    setIfPresent('resolutionDate', doc.resolutionDate || doc.invoiceDate, false);
    setIfPresent('paymentDate', doc.invoiceDate);
    setIfPresent('resolutionType', doc.resolutionType, false);
    setIfPresent('sellerName', doc.sellerName);
    setIfPresent('sellerTaxCode', doc.sellerTaxCode);
    setIfPresent('partnerName', doc.sellerName);
    setIfPresent('contractorName', doc.sellerName);
    setIfPresent('contractNo', doc.documentNumber || doc.invoiceNumber);
    setIfPresent('subtotalAmount', doc.subtotalAmount);
    setIfPresent('vatRate', doc.vatRate);
    setIfPresent('vatAmount', doc.vatAmount);
    setIfPresent('totalAmount', doc.totalAmount);
    setIfPresent('amount', doc.totalAmount);
    setIfPresent('note', doc.note);
    setIfPresent('description', doc.note);
    if (doc.documentNumber && !evidenceDocumentNumber.trim()) {
      setEvidenceDocumentNumber(doc.documentNumber);
    }
    if (doc.note && !evidenceNote.trim()) {
      setEvidenceNote(doc.note);
    }
    if (Object.keys(patch).length > 0) {
      form.setFieldsValue(patch);
      setWatchedFormValues((prev) => ({ ...prev, ...patch }));
      const summaryParts = [
        doc.documentNumber ? `Số ${doc.documentNumber}` : '',
        doc.invoiceDate ? `ngày ${doc.invoiceDate}` : '',
        doc.totalAmount ? `${Math.round(doc.totalAmount).toLocaleString('vi-VN')} đ` : '',
      ].filter(Boolean);
      message.success(`Đã tự đọc từ "${fileName}"${summaryParts.length ? `: ${summaryParts.join(' - ')}` : ''}.`);
    }
  };

  const handleUploadEvidenceFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !prefill) return;
    setUploadingEvidence(true);
    try {
      const added: AlertEvidenceAttachmentRecord[] = [];
      let firstParsed: { doc: ParsedInvoiceDocument; fileName: string } | null = null;
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
          message.error(`Tệp "${file.name}" vượt quá 10 MB.`);
          continue;
        }
        const b64 = await readFileAsBase64(file);
        const { data } = await alertsApi.uploadEvidence({
          alertId: activeAlertId || prefill.alert.id,
          alertCode: prefill.alert.alertCode,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64: b64,
          documentNumber: evidenceDocumentNumber.trim(),
          note: evidenceNote.trim(),
        });
        if (data?.attachment) added.push(data.attachment);
        if (!firstParsed && data?.parsedDocument) {
          firstParsed = { doc: data.parsedDocument, fileName: file.name };
        } else if (!firstParsed && (file.name.toLowerCase().endsWith('.pdf') || file.type === 'application/pdf')) {
          const pdfDoc = await extractInvoiceFieldsFromPdfFile(file);
          if (pdfDoc) firstParsed = { doc: pdfDoc, fileName: file.name };
        }
      }
      if (added.length > 0) {
        setUploadedAttachments((prev) => [...prev, ...added]);
        if (firstParsed) {
          applyParsedDocumentToForm(firstParsed.doc, firstParsed.fileName);
        } else {
          message.success(`Đã tải lên ${added.length} tệp.`);
        }
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Tải tệp thất bại.');
    } finally {
      setUploadingEvidence(false);
    }
  };

  const handleRemoveEvidence = async (attId: string) => {
    try {
      await alertsApi.deleteEvidence(attId);
      setUploadedAttachments((prev) => prev.filter((a) => a.id !== attId));
    } catch {
      setUploadedAttachments((prev) => prev.filter((a) => a.id !== attId));
    }
  };

  const openRouteTarget = (targetRoute: string) => {
    if (!targetRoute) return;
    setActionDialogOpen(false);
    const syncPreset = parseBankSyncPresetFromRoute(targetRoute);
    if (syncPreset) {
      onClose();
      setBankSyncState({
        open: true,
        transferType: syncPreset.transferType,
        bankAccountId: syncPreset.bankAccountId,
      });
      return;
    }
    onClose();
    if (onOpenRoute) {
      onOpenRoute(targetRoute);
    } else {
      navigate(targetRoute);
    }
  };

  useEffect(() => {
    if (!form || typeof (form as any).subscribe !== 'function') return;
    return (form as any).subscribe(() => {
      try {
        setWatchedFormValues({ ...(form.getFieldsValue() || {}) });
      } catch {}
    });
  }, [form]);

  useEffect(() => {
    if (!open || !prefill) return;
    if (actionDialogOpen) {
      const targetVals = isSharedBulk && actionQueue.length > 1
        ? (prefill.initialValues || actionQueue[0]?.values || {})
        : (actionQueue[queueIndex]?.values || actionQueue[0]?.values || prefill.initialValues || {});
      form.resetFields();
      form.setFieldsValue(targetVals);
      setMetaValues(targetVals);
      setWatchedFormValues(targetVals);
      const candidateBuyer = String(targetVals.partnerName || targetVals.buyerName || targetVals.counterparty || '');
      setBuyerFieldWarning(isIntermediaryClient(candidateBuyer) ? candidateBuyer : '');
    }
  }, [open, actionDialogOpen, queueIndex, activeAlertId, stepMode]);

  const hasValidEvidence = !requiresEvidence
    || uploadedAttachments.length > 0
    || Boolean(linkedEvidenceId)
    || (prefill?.dialogKind === 'record_einvoice_04ss_evidence' && Boolean(watchedFormValues.linkedAdjustmentInvoiceId || metaValues.linkedAdjustmentInvoiceId));

  const handleSkipCurrentItem = () => {
    if (isSharedBulk) return;
    const nextIdx = queueIndex + 1;
    if (nextIdx < actionQueue.length) {
      resetEvidenceState();
      setQueueIndex(nextIdx);
      loadFormValues(actionQueue[nextIdx]?.values || prefill?.initialValues || {});
    } else {
      setActionDialogOpen(false);
    }
  };

  const handleSubmit = async (formVals: Record<string, any>) => {
    const resolvedId = activeAlertId || prefill?.alert?.id || alert?.id;
    if (!resolvedId || !prefill) return;
    if (isNavOnly) {
      openRouteTarget(prefill.route || '/admin/finance/e-invoice/list?status=intermediary_buyer');
      return;
    }
    if (is04ssAutoMode) {
      const targetEinvoiceId = String(
        currentQueueItem?.entityId
        || currentQueueItem?.values?.einvoiceId
        || metaValues.einvoiceId
        || formVals.einvoiceId
        || '',
      ).trim();
      if (!targetEinvoiceId) {
        message.error('Không xác định được hóa đơn cần xử lý về 0.');
        return;
      }
      setSaving(true);
      try {
        const mergedValues = { ...metaValues, ...formVals };
        const { data } = await taxHubApi.adjustEInvoiceToZero(targetEinvoiceId, {
          reason: String(mergedValues.note || '').trim() || undefined,
        });
        message.success(data?.message || 'Đã gửi xử lý hóa đơn về 0 qua SePay.');
        void dataService.refreshNotifications();
        emitLocalDomainInvalidation(['alerts', 'einvoices', 'tax', 'ledger', 'overviews']);
        onResolved();
        if (hasListMode && currentQueueItem) {
          const doneId = currentQueueItem.id;
          const remainingAffected = affectedItems.filter((it) => it.id !== doneId);
          setPrefill((prev) => prev ? {
            ...prev,
            affectedItems: remainingAffected,
            totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1),
          } : prev);
          setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
          const nextIdx = queueIndex + 1;
          if (nextIdx < actionQueue.length) {
            resetEvidenceState();
            setQueueIndex(nextIdx);
            loadFormValues(actionQueue[nextIdx]?.values || prefill.initialValues || {});
            return;
          }
          setActionDialogOpen(false);
          setActionQueue([]);
          setQueueIndex(0);
          resetEvidenceState();
          if (remainingAffected.length === 0) onClose();
          return;
        }
        setActionDialogOpen(false);
        onClose();
      } catch (err: any) {
        message.error(err?.response?.data?.message || 'Không thể gửi xử lý hóa đơn về 0 qua SePay.');
      } finally {
        setSaving(false);
      }
      return;
    }
    if (requiresEvidence && !hasValidEvidence) {
      message.error(
        prefill.dialogKind === 'record_einvoice_04ss_evidence'
          ? 'Cần tải tệp PDF/XML Mẫu 04/SS-HĐĐT hoặc hóa đơn điều chỉnh giảm về 0 trước khi lưu.'
          : 'Cần tải tệp hóa đơn hoặc chọn hóa đơn đã lưu trước khi lưu.',
      );
      return;
    }

    let effectiveSelectedIds: string[] = [];
    if (hasListMode) {
      if (isSharedBulk) {
        effectiveSelectedIds = actionQueue.map((it) => it.id);
      } else if (currentQueueItem) {
        effectiveSelectedIds = [currentQueueItem.id];
      }
      if (effectiveSelectedIds.length === 0) {
        message.error('Vui lòng chọn ít nhất 1 mục cần xử lý.');
        return;
      }
    }

    setSaving(true);
    try {
      const mergedValues = { ...metaValues, ...formVals };
      const effectiveLinkedEv = linkedEvidenceId
        || (prefill.dialogKind === 'record_einvoice_04ss_evidence' && mergedValues.linkedAdjustmentInvoiceId
          ? `tax_hub_einvoice:${mergedValues.linkedAdjustmentInvoiceId}`
          : undefined);
      const effectiveDocNum = evidenceDocumentNumber.trim()
        || String(mergedValues.documentNumber || mergedValues.invoiceNumber || mergedValues.contractNo || '').trim()
        || undefined;
      const effectiveNote = evidenceNote.trim()
        || String(mergedValues.note || '').trim()
        || undefined;
      const { data } = await alertsApi.quickResolve(resolvedId, {
        dialogKind: prefill.dialogKind,
        values: mergedValues,
        selectedItemIds: effectiveSelectedIds,
        evidenceAttachmentIds: uploadedAttachments.map((a) => a.id),
        linkedEvidenceId: effectiveLinkedEv,
        evidenceDocumentNumber: effectiveDocNum,
        evidenceNote: effectiveNote,
      });
      const doneMsg = data?.message || 'Đã lưu thành công.';
      message.success(doneMsg);
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts', 'contracts', 'hr', 'einvoices', 'cash', 'bank', 'sales', 'purchasing', 'overviews']);
      onResolved();

      // Per-item queue: advance seamlessly to the next selected item
      if (hasListMode && !isSharedBulk && currentQueueItem) {
        const doneId = currentQueueItem.id;
        const remainingAffected = affectedItems.filter((it) => it.id !== doneId);
        setPrefill((prev) => prev ? {
          ...prev,
          affectedItems: remainingAffected,
          totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1),
        } : prev);
        setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));

        const nextIdx = queueIndex + 1;
        if (nextIdx < actionQueue.length) {
          resetEvidenceState();
          setQueueIndex(nextIdx);
          const nextRaw = { ...(actionQueue[nextIdx]?.values || prefill.initialValues || {}) };
          if (prefill.dialogKind === 'classify_purchase_purpose' && !nextRaw.purpose && formVals.purpose) {
            nextRaw.purpose = formVals.purpose;
          }
          loadFormValues(nextRaw);
          return;
        }
        // Finished the entire selected queue
        setActionDialogOpen(false);
        setActionQueue([]);
        setQueueIndex(0);
        resetEvidenceState();
        if (remainingAffected.length === 0) {
          onClose();
        }
        return;
      }

      // Shared bulk action or no-list single form
      setActionDialogOpen(false);
      setActionQueue([]);
      setQueueIndex(0);
      resetEvidenceState();

      if (hasListMode && isSharedBulk) {
        const doneSet = new Set(effectiveSelectedIds);
        const remainingAffected = affectedItems.filter((it) => !doneSet.has(it.id));
        if (remainingAffected.length > 0) {
          setPrefill((prev) => prev ? {
            ...prev,
            affectedItems: remainingAffected,
            totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - effectiveSelectedIds.length),
          } : prev);
          setCheckedItemIds([]);
          return;
        }
      }

      onClose();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu xử lý.');
    } finally {
      setSaving(false);
    }
  };

  const handleBatchSubmitQueue = async () => {
    const resolvedId = activeAlertId || prefill?.alert?.id || alert?.id;
    if (!resolvedId || !prefill || actionQueue.length === 0) return;
    if (requiresEvidence && !hasValidEvidence) {
      message.error(
        prefill.dialogKind === 'record_einvoice_04ss_evidence'
          ? 'Cần tải tệp PDF/XML Mẫu 04/SS-HĐĐT hoặc hóa đơn điều chỉnh giảm về 0 trước khi lưu.'
          : 'Cần tải tệp hóa đơn hoặc chọn hóa đơn đã lưu trước khi lưu.',
      );
      return;
    }
    setSaving(true);
    try {
      const formVals = await form.validateFields();
      const mergedValues = { ...metaValues, ...formVals };
      const selectedIds = actionQueue.map((it) => it.id);
      const effectiveLinkedEv = linkedEvidenceId
        || (prefill.dialogKind === 'record_einvoice_04ss_evidence' && mergedValues.linkedAdjustmentInvoiceId
          ? `tax_hub_einvoice:${mergedValues.linkedAdjustmentInvoiceId}`
          : undefined);
      const effectiveDocNum = evidenceDocumentNumber.trim()
        || String(mergedValues.documentNumber || mergedValues.invoiceNumber || mergedValues.contractNo || '').trim()
        || undefined;
      const effectiveNote = evidenceNote.trim()
        || String(mergedValues.note || '').trim()
        || undefined;
      const { data } = await alertsApi.quickResolve(resolvedId, {
        dialogKind: prefill.dialogKind,
        values: mergedValues,
        selectedItemIds: selectedIds,
        evidenceAttachmentIds: uploadedAttachments.map((a) => a.id),
        linkedEvidenceId: effectiveLinkedEv,
        evidenceDocumentNumber: effectiveDocNum,
        evidenceNote: effectiveNote,
      });
      message.success(data?.message || `Đã xử lý xong ${selectedIds.length} mục.`);
      void dataService.refreshNotifications();
      emitLocalDomainInvalidation(['alerts', 'contracts', 'hr', 'einvoices', 'cash', 'bank', 'sales', 'purchasing', 'overviews']);
      onResolved();
      const doneSet = new Set(selectedIds);
      const remainingAffected = affectedItems.filter((it) => !doneSet.has(it.id));
      setActionDialogOpen(false);
      setActionQueue([]);
      setQueueIndex(0);
      resetEvidenceState();
      if (remainingAffected.length > 0) {
        setPrefill((prev) => prev ? {
          ...prev,
          affectedItems: remainingAffected,
          totalAffectedCount: remainingAffected.length,
        } : prev);
        setCheckedItemIds([]);
        setMismatchFilter('all');
        setTablePage(1);
        return;
      }
      onClose();
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.response?.data?.message || 'Không thể xử lý hàng loạt.');
    } finally {
      setSaving(false);
    }
  };

  // Show only the fields that are actually needed right now
  const visibleFields = useMemo(() => {
    const fields = prefill?.fields || [];
    const kind = prefill?.dialogKind || '';
    const isBatchSharedPerItem = isSharedBulk && actionQueue.length > 1 && [
      'create_cash_voucher',
      'create_sales_order',
      'create_purchase_order',
      'create_or_post_input_invoice',
    ].includes(kind);
    const hasShopSelectField = fields.some((f) => f.type === 'shop_select');
    return fields.filter((field) => {
      if (kind === 'fix_noncash_threshold_risk' && field.name === 'bankAccountId') {
        return (watchedFormValues.actionMode ?? metaValues.actionMode) === 'switch_to_bank';
      }
      if (isBatchSharedPerItem && PER_ITEM_UNIQUE_FIELD_NAMES.has(field.name)) {
        return false;
      }
      // Single unified Sản phẩm dropdown covers both shopId and productId
      if (hasShopSelectField && field.type === 'product_select') {
        return false;
      }
      if (kind === 'fix_sales_doc_buyer' && field.name === 'partnerName') {
        const mode = watchedFormValues.actionMode ?? metaValues.actionMode;
        if (mode === 'cancel_duplicate') return false;
      }
      if (kind === 'create_cash_voucher') {
        const vType = watchedFormValues.type ?? metaValues.type;
        if (vType === 'Chi' && (field.name === 'shopId' || field.name === 'productId')) return false;
        if (field.name === 'bankAccountId') {
          const pm = watchedFormValues.paymentMethod ?? metaValues.paymentMethod;
          if (pm === 'Tiền mặt' || pm === 'Đối soát nguồn thu / Phí dịch vụ' || pm === 'Ví trung gian / Phí sàn' || pm === 'Bù trừ công nợ') return false;
        }
      }
      if (kind === 'fix_cash_missing_statement') {
        const mode = String(watchedFormValues.actionMode ?? metaValues.actionMode ?? 'verify_source_and_product');
        const vType = String(watchedFormValues.voucherType ?? metaValues.voucherType ?? 'Thu');
        if (field.name === 'bankTxId' && mode !== 'link_bank_tx') return false;
        if ((field.name === 'shopId' || field.name === 'productId') && (mode !== 'verify_source_and_product' || vType === 'Chi')) return false;
        if (field.name === 'debtOffsetId' && mode !== 'mark_debt_offset') return false;
      }
      if (kind === 'record_einvoice_04ss_evidence') {
        const resMode = String(watchedFormValues.resolutionType ?? metaValues.resolutionType ?? 'auto_adjust_zero');
        if (resMode === 'auto_adjust_zero' && ['linkedAdjustmentInvoiceId', 'documentNumber', 'resolutionDate'].includes(field.name)) {
          return false;
        }
      }
      if (kind === 'declare_foreign_contractor_tax') {
        const mode = String(watchedFormValues.actionMode ?? metaValues.actionMode ?? 'create_fct_record');
        if (mode === 'not_foreign_fct' && ['country', 'businessType', 'amount', 'priceIncludesTax', 'vatApplicable', 'filingMode', 'paymentDate'].includes(field.name)) {
          return false;
        }
        if (mode === 'foreign_vendor_self_declared' && ['country', 'businessType', 'amount', 'priceIncludesTax', 'vatApplicable', 'filingMode'].includes(field.name)) {
          return false;
        }
      }
      if (kind === 'create_or_update_contract') {
        const mode = String(watchedFormValues.actionMode ?? metaValues.actionMode ?? 'create_labor_contract');
        if (mode !== 'create_labor_contract' && ['code', 'name', 'department', 'startDate', 'endDate', 'salary', 'status'].includes(field.name)) {
          return false;
        }
      }
      return true;
    });
  }, [prefill?.fields, prefill?.dialogKind, watchedFormValues, metaValues, isSharedBulk, actionQueue.length]);

  const renderFieldControl = (field: AlertPrefillField) => {
    const isBuyerField = ['partnerName', 'buyerName', 'counterparty', 'defaultBuyerName'].includes(field.name);
    if (field.type === 'number') {
      return (
        <InputNumber
          style={{ width: '100%' }}
          min={0}
          disabled={field.disabled}
          placeholder={field.placeholder}
        />
      );
    }
    if (field.type === 'date') {
      return (
        <DatePicker
          style={{ width: '100%' }}
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn ngày'}
        />
      );
    }
    if (field.type === 'select') {
      const isChiMissingStmt = prefill?.dialogKind === 'fix_cash_missing_statement'
        && field.name === 'actionMode'
        && String(watchedFormValues.voucherType ?? metaValues.voucherType ?? '') === 'Chi';
      const selectOpts = isChiMissingStmt
        ? (field.options || []).filter((o) => o.value !== 'verify_source_and_product')
        : (field.options || []);
      return (
        <Select
          disabled={field.disabled}
          placeholder={field.placeholder}
          options={selectOpts}
          onChange={(val: string) => {
            if (prefill?.dialogKind === 'create_cash_voucher' && field.name === 'type' && val === 'Chi') {
              form.setFieldsValue({ type: 'Chi', shopId: '', productId: '' });
              setWatchedFormValues((prev) => ({ ...prev, type: 'Chi', shopId: '', productId: '' }));
            } else {
              setWatchedFormValues((prev) => ({ ...prev, [field.name]: val }));
            }
          }}
        />
      );
    }
    if (field.type === 'department_select') {
      return (
        <DepartmentSelect
          valueKey={field.valueKey || 'id'}
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn đơn vị'}
          onSelectDepartment={(unit) => {
            setMetaValues((prev) => ({ ...prev, orgUnitName: unit?.name || '' }));
          }}
          onCreated={(unit) => {
            setMetaValues((prev) => ({ ...prev, orgUnitName: unit?.name || '' }));
          }}
        />
      );
    }
    if (field.type === 'shop_select' || field.type === 'product_select') {
      const currentShopId = String(watchedFormValues.shopId || metaValues.shopId || '');
      const currentProdId = String(watchedFormValues.productId || metaValues.productId || '');
      const isNonBankSettlement = prefill?.dialogKind === 'fix_cash_missing_statement';
      return (
        <UnifiedShopProductSelect
          shopId={currentShopId}
          productId={currentProdId}
          disabled={field.disabled}
          allowedItemTypes={isNonBankSettlement ? [...VN_SETTLEMENT_FEE_ITEM_TYPES, 'goods'] : undefined}
          defaultItemType={isNonBankSettlement ? 'transaction_fee' : undefined}
          placeholder="Chọn sản phẩm"
          onChange={(pid, sid) => {
            form.setFieldsValue({ shopId: sid || '', productId: pid || '' });
            setWatchedFormValues((prev) => ({ ...prev, shopId: sid || '', productId: pid || '' }));
          }}
        />
      );
    }
    if (field.type === 'debt_offset_select') {
      const mergedOpts = [...extraDebtOffsetOptions, ...(field.options || [])].filter(
        (opt, idx, arr) => arr.findIndex((x) => x.value === opt.value) === idx,
      );
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, width: '100%' }}>
          <Select
            showSearch
            allowClear
            optionFilterProp="label"
            disabled={field.disabled}
            placeholder={field.placeholder || 'Chọn chứng từ bù trừ công nợ'}
            style={{ flex: 1, minWidth: 0 }}
            options={mergedOpts}
            value={watchedFormValues[field.name] || undefined}
            onChange={(val: string) => {
              form.setFieldsValue({ [field.name]: val || '' });
              setWatchedFormValues((prev) => ({ ...prev, [field.name]: val || '' }));
            }}
          />
          {!field.disabled && (
            <Button
              className="ant-btn-square-icon"
              htmlType="button"
              aria-label="Tạo chứng từ bù trừ công nợ"
              title="Tạo chứng từ bù trừ công nợ"
              icon={<PlusOutlined />}
              style={{ width: 32, minWidth: 32, height: 32, padding: 0 }}
              onClick={(e: React.MouseEvent) => {
                e.preventDefault();
                e.stopPropagation();
                setDebtOffsetModalOpen(true);
              }}
            />
          )}
        </div>
      );
    }
    if (field.type === 'bank_select') {
      return (
        <BankAccountSelect
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn tài khoản ngân hàng'}
        />
      );
    }
    if (field.type === 'coa_select') {
      return (
        <CoaAccountSelect
          disabled={field.disabled}
          placeholder={field.placeholder || 'Chọn tài khoản kế toán'}
        />
      );
    }
    return (
      <Input
        disabled={field.disabled}
        placeholder={field.placeholder}
        onChange={isBuyerField ? (e) => setBuyerFieldWarning(isIntermediaryClient(e.target.value) ? e.target.value : '') : undefined}
      />
    );
  };

  const renderFormAndEvidenceBody = () => {
    if (!prefill) return null;
    const hasSavedEvidenceChoices = existingEvidenceOptions.length > 0;
    const isPurchaseInvoiceMode = prefill.dialogKind === 'create_purchase_order' || prefill.dialogKind === 'create_or_post_input_invoice';
    const headlineItem = currentQueueItem || (actionQueue.length === 1 ? actionQueue[0] : null);
    const itemHeadline = headlineItem
      ? (headlineItem.docLines && headlineItem.docLines.length > 0
        ? headlineItem.docLines.join(' / ')
        : (headlineItem.code || headlineItem.label))
      : '';
    const singleFormNote = !hasListMode ? (prefill.problemSummary || prefill.hint || prefill.alert.message) : '';
    const livePreviewProps = buildLiveTransformPreview(
      prefill,
      watchedFormValues,
      metaValues,
      headlineItem || sampleHelpItem,
    );
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0, maxWidth: '100%' }}>
        {headlineItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, lineHeight: 1.45 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div style={{ fontSize: 13.5, color: '#0F172A' }}>
                {itemHeadline}
                {headlineItem.date ? ` (${formatDateVnDisplay(headlineItem.date)})` : ''}
                {typeof headlineItem.amount === 'number' && headlineItem.amount > 0
                  ? ` - ${headlineItem.amount.toLocaleString('vi-VN')} đ`
                  : ''}
              </div>
              {(headlineItem.pdfApiPath || headlineItem.xmlApiPath) && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {headlineItem.pdfApiPath && (
                    <Button
                      icon={<EyeOutlined />}
                      onClick={() => void openApiBlobInNewTab(headlineItem.pdfApiPath!, 'application/pdf', 'PDF hóa đơn gốc')}
                    >
                      Xem PDF gốc
                    </Button>
                  )}
                  {headlineItem.xmlApiPath && (
                    <Button
                      icon={<ExportOutlined />}
                      onClick={() => void openApiBlobInNewTab(headlineItem.xmlApiPath!, 'application/xml', 'XML hóa đơn gốc')}
                    >
                      Tải XML gốc
                    </Button>
                  )}
                </div>
              )}
            </div>
            {headlineItem.issueText && (headlineItem.severity === 'error' || headlineItem.severity === 'blocker') && (
              <div style={{ fontSize: 12.5, color: '#B91C1C' }}>
                {headlineItem.issueText}
              </div>
            )}
          </div>
        )}

        {livePreviewProps && <LiveTransformSvgPreview {...livePreviewProps} />}

        {singleFormNote && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            {prefill.dialogKind === 'create_shop_source' ? (
              <Button
                htmlType="button"
                onClick={() => setNativeShopModalOpen(true)}
              >
                Mở đầy đủ cấu hình Nguồn thu
              </Button>
            ) : <span />}
            <HelpGuideButton
              guideKey={prefill.dialogKind}
              title={(prefill.dialogTitle || alert?.title || 'Hướng dẫn').replace(/\s*\([^)]*\)\s*$/, '').trim()}
              summary={singleFormNote}
              liveContext={dynamicHelpContext}
            />
          </div>
        )}

        {showEvidenceSection && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn: hasSavedEvidenceChoices ? undefined : '1 / -1' }}>
                <span style={{ fontSize: 13, color: '#334155' }}>
                  {requiresEvidence
                    ? (isPurchaseInvoiceMode
                        ? 'Hóa đơn mua hàng *'
                        : prefill?.dialogKind === 'record_einvoice_04ss_evidence'
                          ? 'Tệp Mẫu 04/SS hoặc HĐ điều chỉnh *'
                          : 'Tệp chứng từ *')
                    : 'Tệp Invoice / chứng từ (tùy chọn)'}
                </span>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <input
                    ref={evidenceFileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.xml,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.docx,.doc,.txt"
                    style={{ display: 'none' }}
                    onChange={(e) => void handleUploadEvidenceFiles(e)}
                  />
                  <Button
                    icon={<UploadOutlined />}
                    loading={uploadingEvidence}
                    onClick={() => evidenceFileInputRef.current?.click()}
                  >
                    Chọn tệp
                  </Button>
                  <span style={{ fontSize: 12, color: '#64748B' }}>
                    PDF, XML, ảnh (tối đa 10 MB)
                  </span>
                </div>
              </div>

              {hasSavedEvidenceChoices && (() => {
                const targetAmt = typeof headlineItem?.amount === 'number' && headlineItem.amount > 0 ? Math.round(headlineItem.amount) : 0;
                const sortedOpts = [...existingEvidenceOptions]
                  .map((opt) => {
                    const matched = Boolean(targetAmt > 0 && typeof opt.amount === 'number' && Math.round(opt.amount) === targetAmt);
                    return {
                      ...opt,
                      matched,
                      displayLabel: matched && !String(opt.label).startsWith('[Khớp tiền]') ? `[Khớp tiền] ${opt.label}` : opt.label,
                    };
                  })
                  .sort((a, b) => Number(b.matched) - Number(a.matched));
                const pickedOpt = sortedOpts.find((o) => o.value === linkedEvidenceId) || null;
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 13, color: '#334155' }}>Hoặc chọn hóa đơn / tệp có sẵn trên web</span>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <Select
                        allowClear
                        showSearch
                        optionFilterProp="label"
                        style={{ flex: 1, minWidth: 0 }}
                        value={linkedEvidenceId || undefined}
                        placeholder="Chọn hóa đơn hoặc tệp đã lưu"
                        options={sortedOpts.map((o) => ({ value: o.value, label: o.displayLabel }))}
                        onChange={(val: string) => {
                          const cleanVal = val || '';
                          setLinkedEvidenceId(cleanVal);
                          const hit = sortedOpts.find((o) => o.value === cleanVal);
                          if (hit?.autoFill) {
                            applyParsedDocumentToForm(hit.autoFill, hit.displayLabel);
                          }
                        }}
                      />
                      {pickedOpt?.downloadPath && (
                        <Button
                          icon={<EyeOutlined />}
                          onClick={() => void openApiBlobInNewTab(pickedOpt.downloadPath!, pickedOpt.mimeType || 'application/octet-stream', 'tệp đã chọn')}
                        >
                          Xem
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {!visibleFields.some((f) => ['documentNumber', 'invoiceNumber', 'contractNo', 'voucherCode', 'code', 'referenceCode'].includes(f.name)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13, color: '#334155' }}>Số hóa đơn</span>
                  <Input
                    value={evidenceDocumentNumber}
                    placeholder="Nhập số hóa đơn (nếu có)"
                    onChange={(e) => setEvidenceDocumentNumber(e.target.value)}
                  />
                </div>
              )}

              {!visibleFields.some((f) => ['note', 'description'].includes(f.name)) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13, color: '#334155' }}>Ghi chú</span>
                  <Input
                    value={evidenceNote}
                    placeholder="Ghi chú"
                    onChange={(e) => setEvidenceNote(e.target.value)}
                  />
                </div>
              )}
            </div>

            {uploadedAttachments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {uploadedAttachments.map((att) => (
                  <div
                    key={att.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '6px 10px',
                      borderRadius: 6,
                      border: '1px solid #E2E8F0',
                      background: '#FFFFFF',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <PaperClipOutlined style={{ color: '#0F766E' }} />
                      <span style={{ fontSize: 13, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {att.fileName}
                      </span>
                      <span style={{ fontSize: 12, color: '#64748B' }}>{formatFileSize(att.fileSize)}</span>
                    </div>
                    <Button
                      icon={<DeleteOutlined />}
                      danger
                      aria-label={`Xóa tệp ${att.fileName}`}
                      onClick={() => void handleRemoveEvidence(att.id)}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {buyerFieldWarning && (
          <Alert
            type="error"
            showIcon
            message={`Không dùng "${buyerFieldWarning}" làm khách hàng: đổi sang "Bán cho người tiêu dùng" hoặc tên khách hàng thật.`}
          />
        )}

        <Form
          form={form}
          layout="vertical"
          onFinish={handleSubmit}
        >
          {visibleFields.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              {visibleFields.map((field) => {
                const effectiveLabel = field.type === 'shop_select' ? 'Sản phẩm' : field.label;
                const isSelectLike = [
                  'select', 'date', 'shop_select', 'product_select', 'department_select',
                  'coa_select', 'bank_account_select', 'bank_tx_select', 'debt_offset_select', 'user_select',
                ].includes(field.type);
                return (
                  <Form.Item
                    key={field.name}
                    name={field.name}
                    label={effectiveLabel}
                    rules={field.required ? [{ required: true, message: `${isSelectLike ? 'Vui lòng chọn' : 'Vui lòng nhập'} ${effectiveLabel.toLowerCase()}` }] : undefined}
                    style={field.span === 2 ? { gridColumn: '1 / -1', marginBottom: 0 } : { marginBottom: 0 }}
                  >
                    {renderFieldControl(field)}
                  </Form.Item>
                );
              })}
            </div>
          )}
        </Form>
      </div>
    );
  };

  const targetRoute = prefill?.route || alert?.actionPayload?.route || '';
  const displayTitle = prefill?.dialogTitle || alert?.title || 'Xử lý cảnh báo';
  const selectedCount = checkedItemIds.length;

  const selectedReclassifyCount = useMemo(() => {
    if (!hasClassificationColumn) return 0;
    const idSet = new Set(checkedItemIds);
    return affectedItems.filter((it) => {
      if (!idSet.has(it.id)) return false;
      const clsVal = String(rowShopAssignments[it.id]?.classification || it.values?.classification || '').trim();
      return Boolean(clsVal && clsVal !== 'sale' && clsVal !== 'purchase_invoice');
    }).length;
  }, [hasClassificationColumn, checkedItemIds, affectedItems, rowShopAssignments]);

  const selectedWrongTransferCount = useMemo(() => {
    if (!hasClassificationColumn) return 0;
    const idSet = new Set(checkedItemIds);
    return affectedItems.filter((it) => {
      if (!idSet.has(it.id)) return false;
      const clsVal = String(rowShopAssignments[it.id]?.classification || it.values?.classification || '').trim();
      return clsVal === 'wrong_transfer';
    }).length;
  }, [hasClassificationColumn, checkedItemIds, affectedItems, rowShopAssignments]);

  const listPrimaryLabel = isNavOnly
    ? (prefill?.submitLabel || 'Mở danh sách')
    : isWrongTransferPendingMode
      ? (selectedCount > 1 ? `Mở mã QR (${selectedCount})` : 'Mở mã QR chuyển trả')
      : (selectedWrongTransferCount > 0 && selectedWrongTransferCount === selectedCount)
      ? (selectedCount > 1 ? `Tiếp theo (${selectedCount})` : 'Tiếp theo')
      : isInlineShopAssignMode
        ? (selectedCount > 0 ? `Lưu (${selectedCount})` : 'Lưu')
        : selectedReclassifyCount > 0 && selectedReclassifyCount === selectedCount
        ? `Lưu phân loại (${selectedCount})`
        : selectedReclassifyCount > 0
          ? `Xử lý (${selectedCount})`
          : selectedCount > 1
            ? `Sửa từng mục (${selectedCount})`
            : (prefill?.submitLabel || 'Sửa');

  const baseActionTitle = displayTitle.replace(/\s*\([^)]*\)\s*$/, '').trim() || displayTitle;
  const actionDialogTitle = actionQueue.length > 1
    ? `${baseActionTitle} (${queueIndex + 1}/${actionQueue.length})`
    : displayTitle;

  const currentIs04ssReplacement = Boolean(
    currentQueueItem?.values?.isReplacementInvoice ?? metaValues.isReplacementInvoice,
  );
  const auto04ssActionText = currentIs04ssReplacement ? 'Thay thế về 0' : 'Điều chỉnh giảm về 0';
  const actionSubmitLabel = is04ssAutoMode
    ? (actionQueue.length > 1
        ? (queueIndex + 1 < actionQueue.length
            ? `${auto04ssActionText} (${queueIndex + 1}/${actionQueue.length}) và tiếp`
            : `${auto04ssActionText} (${actionQueue.length}/${actionQueue.length})`)
        : auto04ssActionText)
    : actionQueue.length > 1
      ? (queueIndex + 1 < actionQueue.length
          ? `Lưu mục ${queueIndex + 1}/${actionQueue.length} và tiếp`
          : `Lưu mục cuối (${actionQueue.length}/${actionQueue.length})`)
      : (prefill?.submitLabel || 'Lưu');

  const hideSeparatePartyColumn = prefill?.dialogKind === 'fix_cross_doc_buyer_mismatch';
  const showPartyColumn = !hideSeparatePartyColumn && affectedItems.some((it) => Boolean(String(it.party || '').trim()));

  const sampleHelpItem = currentQueueItem || actionQueue[0] || affectedItems.find((it) => checkedItemIds.includes(it.id)) || affectedItems[0] || null;
  const dynamicHelpContext = useMemo(() => {
    if (!prefill) return undefined;
    const isUploadDialog = prefill.dialogKind === 'create_purchase_order' || prefill.dialogKind === 'create_or_post_input_invoice';
    const firstField = (prefill.fields || []).find((f) => !PER_ITEM_UNIQUE_FIELD_NAMES.has(f.name)) || (prefill.fields || [])[0];
    const firstOpt = firstField?.options?.[0]?.label;
    return {
      screenTitle: (prefill.dialogTitle || alert?.title || 'Xử lý cảnh báo').replace(/\s*\([^)]*\)\s*$/, '').trim(),
      docCode: sampleHelpItem?.docLines?.[0] || sampleHelpItem?.code || undefined,
      wrongLabel: sampleHelpItem?.party ? 'Đang ghi trên chứng từ' : 'Nội dung đang bị cảnh báo',
      wrongValue: sampleHelpItem?.summary || sampleHelpItem?.issueText || sampleHelpItem?.party || undefined,
      rightValue: sampleHelpItem?.fixPreview || firstOpt || undefined,
      amountText: typeof sampleHelpItem?.amount === 'number' && sampleHelpItem.amount > 0
        ? `${sampleHelpItem.amount.toLocaleString('vi-VN')} ₫`
        : undefined,
      fieldLabel: isUploadDialog ? 'Hóa đơn mua hàng' : (firstField?.label || undefined),
      fieldValue: isUploadDialog ? 'Chọn tệp PDF / XML hoặc ảnh hóa đơn' : (firstOpt || undefined),
      primaryActionLabel: actionDialogOpen ? actionSubmitLabel : listPrimaryLabel,
    };
  }, [prefill, alert?.title, sampleHelpItem, actionDialogOpen, actionSubmitLabel, listPrimaryLabel]);

  const tableColumns = [
    {
      title: 'Chứng từ',
      key: 'code',
      width: 195,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const lines = Array.isArray(row.docLines) && row.docLines.length > 0
          ? row.docLines
          : [row.code || row.id];
        const dateVn = formatDateVnDisplay(row.date);
        const subMeta = [dateVn, row.evidenceSummary].filter(Boolean).join(', ');
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' }}>
            {lines.map((line, idx) => (
              <span
                key={idx}
                style={{
                  color: idx === 0 ? '#009688' : '#334155',
                  fontSize: 13,
                  lineHeight: 1.35,
                }}
              >
                {line}
              </span>
            ))}
            {subMeta && (
              <span style={{ fontSize: 12, color: '#64748B', lineHeight: 1.3 }}>
                {subMeta}
              </span>
            )}
          </div>
        );
      },
    },
    ...(showPartyColumn ? [{
      title: 'Đối tượng',
      key: 'party',
      width: 130,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const badInter = isIntermediaryClient(row.party || '');
        const isUnset = !row.party || row.party === 'Chưa ghi tên người bán' || row.party === 'Chưa ghi' || row.party === 'Đối tác nhận tiền';
        return (
          <span style={{ color: badInter ? '#B91C1C' : isUnset ? '#64748B' : '#0F172A', fontSize: 13, lineHeight: 1.35, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal' }}>
            {!isUnset ? row.party : 'Chưa ghi'}
          </span>
        );
      },
    }] : []),
    {
      title: 'Nội dung',
      key: 'summary',
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const issue = String(row.issueText || '').trim();
        const fix = String(row.fixPreview || '').trim();
        const isRed = row.severity === 'error' || row.severity === 'blocker';
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 150, whiteSpace: 'normal', overflowWrap: 'break-word', wordBreak: 'normal', lineHeight: 1.4 }}>
            {row.summary && (
              <span style={{ fontSize: 13.5, color: '#0F172A' }}>{row.summary}</span>
            )}
            {issue && issue !== row.summary && (
              <span style={{ fontSize: 12.5, color: isRed ? '#B91C1C' : '#B45309' }}>
                {issue}
              </span>
            )}
            {fix && (
              <span style={{ fontSize: 12.5, color: '#0F766E' }}>
                {fix}
              </span>
            )}
          </div>
        );
      },
    },
    ...(hasAmountColumn ? [{
      title: 'Số tiền',
      dataIndex: 'amount',
      key: 'amount',
      width: 100,
      render: (v: number | undefined) => (
        <span style={{ fontSize: 13, color: '#0F172A', whiteSpace: 'nowrap' }}>
          {typeof v === 'number' && v > 0 ? `${v.toLocaleString('vi-VN')} đ` : '-'}
        </span>
      ),
    }] : []),
    ...(showInlineShopColumn ? [{
      title: hasClassificationColumn ? 'Phân loại xử lý' : 'Sản phẩm',
      key: 'inlineShopSource',
      width: hasClassificationColumn ? 255 : 220,
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const curAssign = rowShopAssignments[row.id] || {
          classification: String(row.values?.classification || (hasClassificationColumn ? '' : 'sale')),
          shopId: String(row.values?.shopId || ''),
          productId: String(row.values?.productId || ''),
        };
        if (hasClassificationColumn) {
          const isSaleSelected = curAssign.classification === 'sale';
          return (
            <div
              style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 225 }}
              onClick={(e) => e.stopPropagation()}
            >
              <Select
                allowClear
                value={curAssign.classification || undefined}
                placeholder="Chọn phân loại xử lý"
                style={{ width: '100%' }}
                options={classificationOptions.map((opt) => ({ value: opt.value, label: opt.label }))}
                onChange={(nextCls: string) => {
                  const cleanCls = String(nextCls || '').trim();
                  setRowShopAssignments((prev) => ({
                    ...prev,
                    [row.id]: {
                      classification: cleanCls,
                      shopId: cleanCls === 'sale' ? (prev[row.id]?.shopId || curAssign.shopId || '') : '',
                      productId: cleanCls === 'sale' ? (prev[row.id]?.productId || curAssign.productId || '') : '',
                    },
                  }));
                  if (cleanCls && cleanCls !== 'sale') {
                    setCheckedItemIds((prev) => (prev.includes(row.id) ? prev : [...prev, row.id]));
                  } else if (!cleanCls) {
                    setCheckedItemIds((prev) => prev.filter((id) => id !== row.id));
                  } else if (curAssign.shopId) {
                    setCheckedItemIds((prev) => (prev.includes(row.id) ? prev : [...prev, row.id]));
                  }
                }}
              />
              {isSaleSelected && prefill?.dialogKind !== 'create_purchase_order' && (
                <UnifiedShopProductSelect
                  shopId={curAssign.shopId || ''}
                  productId={curAssign.productId || ''}
                  placeholder="Chọn sản phẩm"
                  onChange={(nextProdId, nextShopId) => {
                    const cleanShop = String(nextShopId || '').trim();
                    const cleanProd = String(nextProdId || '').trim();
                    setRowShopAssignments((prev) => ({
                      ...prev,
                      [row.id]: { classification: 'sale', shopId: cleanShop, productId: cleanProd },
                    }));
                    if (cleanShop) {
                      setCheckedItemIds((prev) => (prev.includes(row.id) ? prev : [...prev, row.id]));
                    } else if (isInlineShopAssignMode) {
                      setCheckedItemIds((prev) => prev.filter((id) => id !== row.id));
                    }
                  }}
                />
              )}
            </div>
          );
        }
        if (row.values?.type === 'Chi' || row.values?.voucherType === 'Chi') {
          return <span style={{ color: '#94A3B8' }}>-</span>;
        }
        return (
          <div
            style={{ minWidth: 195 }}
            onClick={(e) => e.stopPropagation()}
          >
            <UnifiedShopProductSelect
              shopId={curAssign.shopId || ''}
              productId={curAssign.productId || ''}
              placeholder="Chọn sản phẩm"
              onChange={(nextProdId, nextShopId) => {
                const cleanShop = String(nextShopId || '').trim();
                const cleanProd = String(nextProdId || '').trim();
                setRowShopAssignments((prev) => ({
                  ...prev,
                  [row.id]: { classification: 'sale', shopId: cleanShop, productId: cleanProd },
                }));
                if (cleanShop) {
                  setCheckedItemIds((prev) => (prev.includes(row.id) ? prev : [...prev, row.id]));
                } else if (isInlineShopAssignMode) {
                  setCheckedItemIds((prev) => prev.filter((id) => id !== row.id));
                }
              }}
            />
          </div>
        );
      },
    }] : []),
    {
      title: 'Thao tác',
      key: 'actions',
      width: isNavOnly ? 168 : (prefill?.dialogKind === 'create_purchase_order' ? 242 : 148),
      render: (_: any, row: AlertPrefillAffectedItem) => {
        const rowBusy = inlineSavingIds.includes(row.id);
        const curCls = String(rowShopAssignments[row.id]?.classification || row.values?.classification || '').trim();
        const isRowWrongTransfer = isWrongTransferPendingMode || Boolean(hasClassificationColumn && curCls === 'wrong_transfer');
        const isRowNonPrimarySave = isInlineShopAssignMode || Boolean(hasClassificationColumn && curCls && curCls !== 'sale' && curCls !== 'purchase_invoice');
        const canSplitRow = prefill?.dialogKind === 'create_purchase_order' && row.entityType === 'cash_transaction';
        return (
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, whiteSpace: 'nowrap' }}>
            <Button
              icon={<EyeOutlined />}
              onClick={(e: any) => {
                e?.stopPropagation?.();
                setViewingItem(row);
              }}
            >
              Xem
            </Button>
            {canSplitRow && (
              <Button
                onClick={(e: any) => {
                  e?.stopPropagation?.();
                  setSplitTargetItem(row);
                }}
              >
                Tách đơn
              </Button>
            )}
            {isNavOnly && row.directRoute ? (
              <Button
                icon={<ExportOutlined />}
                onClick={(e: any) => {
                  e?.stopPropagation?.();
                  openRouteTarget(row.directRoute!);
                }}
              >
                Mở HĐ
              </Button>
            ) : !isNavOnly && (
              <Button
                type="primary"
                loading={rowBusy}
                icon={isRowWrongTransfer ? <ArrowRightOutlined /> : (isRowNonPrimarySave ? <SaveOutlined /> : <FormOutlined />)}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={(e: any) => {
                  e?.stopPropagation?.();
                  openActionDialogForItems([row]);
                }}
              >
                {isWrongTransferPendingMode ? 'Mở mã QR' : (isRowWrongTransfer ? 'Tiếp theo' : (isRowNonPrimarySave ? 'Lưu' : 'Sửa'))}
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <>
      {/* Modal 1: Clean List Modal (stays open underneath when Step 2 Action Dialog opens on top) */}
      <Modal
        open={open && !(prefill && !hasListMode && prefill.dialogKind === 'create_shop_source')}
        title={displayTitle}
        width={hasListMode ? 1180 : 780}
        autoCloseAfterSubmit={false}
        onCancel={onClose}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {prefill?.nativeDialogRoute && (
                <Button icon={<ExportOutlined />} onClick={() => openRouteTarget(prefill.nativeDialogRoute!)}>
                  {prefill.nativeDialogLabel || 'Mở giao diện thu chi NH'}
                </Button>
              )}
              {targetRoute && targetRoute !== prefill?.nativeDialogRoute && (
                <Button icon={<ExportOutlined />} onClick={() => openRouteTarget(targetRoute)}>
                  Mở trang chi tiết
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={onClose} disabled={saving}>
                {isWorkflowListEmpty ? 'Đóng' : 'Hủy'}
              </Button>
              {isWorkflowListEmpty ? null : hasListMode ? (
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  disabled={loading || !prefill || (!isNavOnly && selectedCount === 0)}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={handleOpenActionFromList}
                >
                  {listPrimaryLabel}
                </Button>
              ) : (
                <Button
                  type="primary"
                  icon={<SaveOutlined />}
                  loading={saving}
                  disabled={loading || !prefill || (!isNavOnly && Boolean(buyerFieldWarning))}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => void form.submit()}
                >
                  {prefill?.submitLabel || 'Lưu'}
                </Button>
              )}
            </div>
          </div>
        }
      >
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '28px 0' }}>
            <Spin />
          </div>
        ) : prefill ? (
          hasListMode ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0, maxWidth: '100%' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0, maxWidth: '100%' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Button onClick={toggleSelectAllFiltered}>
                    {allFilteredChecked ? `Bỏ chọn (${filteredItems.length})` : `Chọn tất cả (${filteredItems.length})`}
                  </Button>
                  <span style={{ fontSize: 13, color: '#475569' }}>
                    Đã chọn {selectedCount} / {totalAffectedCount}
                  </span>
                  <HelpGuideButton
                    guideKey={prefill.dialogKind}
                    title={baseActionTitle}
                    summary={prefill.problemSummary || prefill.alert.message}
                    liveContext={dynamicHelpContext}
                  />
                  {prefill.dialogKind === 'fix_einvoice_amount_mismatch' && mismatchCounts.tiny > 0 && mismatchCounts.other > 0 && (
                    <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                      {[
                        { key: 'all' as const, label: `Tất cả (${mismatchCounts.total})` },
                        { key: 'rounding_1d' as const, label: `Lệch ±1 đ (${mismatchCounts.tiny})` },
                        { key: 'other' as const, label: `Chênh lệch lớn (${mismatchCounts.other})` },
                      ].map((tab) => {
                        const active = mismatchFilter === tab.key;
                        return (
                          <Button
                            key={tab.key}
                            onClick={() => {
                              setMismatchFilter(tab.key);
                              setTablePage(1);
                              const nextIds = tab.key === 'rounding_1d'
                                ? affectedItems.filter(isTiny1VndMismatch).map((it) => it.id)
                                : tab.key === 'other'
                                  ? affectedItems.filter((it) => !isTiny1VndMismatch(it)).map((it) => it.id)
                                  : affectedItems.map((it) => it.id);
                              setCheckedItemIds(nextIds);
                            }}
                            style={{
                              backgroundColor: active ? '#E0F2F1' : '#FFFFFF',
                              borderColor: active ? '#009688' : '#CBD5E1',
                              color: active ? '#00796B' : '#475569',
                            }}
                          >
                            {tab.label}
                          </Button>
                        );
                      })}
                    </div>
                  )}
                </div>
                <Input
                  prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
                  placeholder="Tìm mã, khách hàng, nội dung..."
                  value={itemSearch}
                  onChange={(e) => { setItemSearch(e.target.value); setTablePage(1); }}
                  style={{ width: 260, maxWidth: '100%' }}
                  allowClear
                />
              </div>

              <div className="transparent-table-card modal-edge-to-edge" style={{ minWidth: 0 }}>
                <KTable
                  rowKey="id"
                  dataSource={pagedItems}
                  columns={tableColumns}
                  pagination={false}
                  scroll={{ x: hasClassificationColumn ? 940 : showInlineShopColumn ? 880 : 680 }}
                  enableFloatingActionBar={false}
                  enableExport={false}
                  rowSelection={{
                    selectedRowKeys: checkedItemIds,
                    onChange: (keys) => {
                      const pageIds = new Set(pagedItems.map((p) => p.id));
                      const keptOutsidePage = checkedItemIds.filter((id) => !pageIds.has(id));
                      setCheckedItemIds(Array.from(new Set([...keptOutsidePage, ...keys.map(String)])));
                    },
                  }}
                  locale={{ emptyText: 'Không có mục nào khớp.' }}
                />
              </div>

              {filteredItems.length > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13, color: '#64748B' }}>
                  <span>
                    {(safePage - 1) * tablePageSize + 1} - {Math.min(safePage * tablePageSize, filteredItems.length)} / {filteredItems.length} (Trang {safePage} / {totalPages})
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Button disabled={safePage <= 1} onClick={() => setTablePage((p) => Math.max(1, p - 1))}>Trang trước</Button>
                    <Button disabled={safePage >= totalPages} onClick={() => setTablePage((p) => Math.min(totalPages, p + 1))}>Trang sau</Button>
                    <Select
                      value={tablePageSize}
                      style={{ width: 144 }}
                      onChange={(val: number) => {
                        const next = Number(val);
                        if (!Number.isFinite(next) || next <= 0) return;
                        setTablePageSize(next);
                        setTablePage(1);
                      }}
                      options={[
                        ...[10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].map((n) => ({ value: n, label: `${n} / trang` })),
                        { value: 100000, label: 'Tất cả' },
                      ]}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : isWorkflowListEmpty ? (
            <div style={{ padding: '24px 12px', textAlign: 'center', fontSize: 14, color: '#00796B' }}>
              Đã xử lý xong, không còn mục nào cần thao tác. Danh sách cảnh báo đã được làm mới.
            </div>
          ) : (
            renderFormAndEvidenceBody()
          )
        ) : null}
      </Modal>

      {/* Modal 2: On-demand Action Dialog (stacks on top of Modal 1; steps 1-by-1 for per-item queues) */}
      <Modal
        open={open && actionDialogOpen}
        title={actionDialogTitle}
        width={isSharedBulk ? 660 : 780}
        autoCloseAfterSubmit={false}
        onCancel={() => {
          if (saving) return;
          setActionDialogOpen(false);
          resetEvidenceState();
        }}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <Button
                disabled={saving}
                onClick={() => {
                  setActionDialogOpen(false);
                  setStepMode(false);
                  resetEvidenceState();
                }}
              >
                Quay lại danh sách
              </Button>
              {prefill && (
                <HelpGuideButton
                  guideKey={prefill.dialogKind}
                  title={baseActionTitle}
                  summary={prefill.problemSummary || prefill.alert.message}
                  liveContext={dynamicHelpContext}
                />
              )}
              {prefill?.nativeDialogRoute && (
                <Button disabled={saving} icon={<ExportOutlined />} onClick={() => openRouteTarget(prefill.nativeDialogRoute!)}>
                  {prefill.nativeDialogLabel || 'Mở giao diện thu chi NH'}
                </Button>
              )}
              {currentQueueItem?.directRoute && (
                <Button disabled={saving} icon={<ExportOutlined />} onClick={() => openRouteTarget(currentQueueItem.directRoute!)}>
                  Mở hóa đơn
                </Button>
              )}
              {isSharedBulk && actionQueue.length > 1 && ['create_cash_voucher', 'create_sales_order', 'create_purchase_order', 'create_or_post_input_invoice'].includes(prefill?.dialogKind || '') && (
                <Button disabled={saving} onClick={() => { setQueueIndex(0); setStepMode(true); }}>
                  Sửa từng mục
                </Button>
              )}
              {!isSharedBulk && actionQueue.length > 1 && queueIndex + 1 < actionQueue.length && (
                <Button disabled={saving} onClick={handleSkipCurrentItem}>
                  Bỏ qua mục này
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                disabled={saving}
                onClick={() => {
                  setActionDialogOpen(false);
                  resetEvidenceState();
                }}
              >
                Hủy
              </Button>
              {['fix_einvoice_amount_mismatch', 'classify_purchase_purpose'].includes(prefill?.dialogKind || '') && actionQueue.length > 1 && (
                <Button
                  disabled={saving || Boolean(buyerFieldWarning)}
                  loading={saving}
                  onClick={() => void handleBatchSubmitQueue()}
                >
                  Áp dụng cả nhóm ({actionQueue.length})
                </Button>
              )}
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={saving}
                disabled={Boolean(buyerFieldWarning)}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                onClick={() => void form.submit()}
              >
                {actionSubmitLabel}
              </Button>
            </div>
          </div>
        }
      >
        {renderFormAndEvidenceBody()}
      </Modal>

      {/* Detail preview modal when clicking Xem */}
      <Modal
        open={Boolean(viewingItem)}
        title={viewingItem ? `Chi tiết: ${viewingItem.code || viewingItem.label}` : 'Chi tiết'}
        width={720}
        autoCloseAfterSubmit={false}
        onCancel={() => setViewingItem(null)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', gap: 8, flexWrap: 'wrap' }}>
            <div>
              {viewingItem?.entityType && viewingItem?.entityId && ['tax_hub_einvoice', 'cash_transaction', 'bank_transaction', 'finance_document'].includes(viewingItem.entityType) && (
                <Button
                  icon={<LinkOutlined />}
                  onClick={() => setInspectLinkTarget({
                    entityType: viewingItem.entityType!,
                    entityId: viewingItem.entityId!,
                    title: `Liên kết ${viewingItem.code || viewingItem.label}`,
                  })}
                >
                  Xem chứng từ liên kết
                </Button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {viewingItem?.pdfApiPath && (
                <Button
                  icon={<EyeOutlined />}
                  onClick={() => void openApiBlobInNewTab(viewingItem.pdfApiPath!, 'application/pdf', 'PDF hóa đơn')}
                >
                  PDF
                </Button>
              )}
              {viewingItem?.xmlApiPath && (
                <Button
                  icon={<ExportOutlined />}
                  onClick={() => void openApiBlobInNewTab(viewingItem.xmlApiPath!, 'application/xml', 'XML hóa đơn')}
                >
                  XML
                </Button>
              )}
              {viewingItem?.directRoute && (
                <Button
                  icon={<ExportOutlined />}
                  onClick={() => openRouteTarget(viewingItem.directRoute!)}
                >
                  Mở hóa đơn
                </Button>
              )}
              {viewingItem && !isNavOnly && (
                <Button
                  type="primary"
                  icon={<FormOutlined />}
                  style={{ backgroundColor: '#009688', borderColor: '#009688' }}
                  onClick={() => openActionDialogForItems([viewingItem])}
                >
                  Xử lý mục này
                </Button>
              )}
              <Button onClick={() => setViewingItem(null)}>
                Đóng
              </Button>
            </div>
          </div>
        }
      >
        {viewingItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              {(viewingItem.details || []).map((d, idx) => (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 12, color: '#64748B' }}>{d.label}</span>
                  <span style={{ fontSize: 13.5, color: '#0F172A', lineHeight: 1.45, overflowWrap: 'break-word', wordBreak: 'normal' }}>{d.value || '-'}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      {/* Reused REAL original module modals for per-item resolution (auto-advances through selected queue) */}
      <PurchaseVoucherModal
        open={open && nativePurchaseModal.open}
        initialPreset={nativePurchaseModal.preset || null}
        alertBridge={nativePurchaseModal.bridge || null}
        onCancel={() => {
          setNativePurchaseModal({ open: false });
          setNativeModalQueue([]);
        }}
        onSaved={() => {
          const doneId = nativePurchaseModal.item?.id;
          const nextQueue = [...nativeModalQueue];
          setNativePurchaseModal({ open: false });
          void dataService.refreshNotifications();
          onResolved();
          const remaining = doneId ? affectedItems.filter((it) => it.id !== doneId) : affectedItems;
          if (doneId) {
            setPrefill((prev) => prev ? { ...prev, affectedItems: remaining, totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1) } : prev);
            setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
          }
          if (nextQueue.length > 0) {
            const [nextItem, ...rest] = nextQueue;
            openNativeDialogForItem(nextItem, rest);
          } else if (remaining.length === 0) {
            onClose();
          }
        }}
      />

      <SplitCombinedPurchaseModal
        open={open && Boolean(splitTargetItem)}
        item={splitTargetItem}
        saving={saving}
        onCancel={() => {
          if (saving) return;
          setSplitTargetItem(null);
        }}
        onSubmit={async ({ splitOrders, evidenceNote }) => {
          if (!splitTargetItem || !prefill) return;
          const resolvedId = activeAlertId || prefill.alert.id;
          setSaving(true);
          try {
            const { data } = await alertsApi.quickResolve(resolvedId, {
              dialogKind: 'create_purchase_order',
              selectedItemIds: [splitTargetItem.id],
              evidenceNote,
              values: {
                sourceEntityType: 'cash_transaction',
                sourceEntityId: splitTargetItem.entityId,
                splitOrders,
              },
            });
            message.success(data?.message || 'Đã tách khoản thanh toán gộp thành nhiều đơn hàng.');
            void dataService.refreshNotifications();
            emitLocalDomainInvalidation(['alerts', 'purchasing', 'cash', 'ledger', 'overviews']);
            onResolved();
            const doneId = splitTargetItem.id;
            const remaining = affectedItems.filter((it) => it.id !== doneId);
            setPrefill((prev) => prev ? {
              ...prev,
              affectedItems: remaining,
              totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1),
            } : prev);
            setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
            setSplitTargetItem(null);
            if (remaining.length === 0) onClose();
          } catch (err: any) {
            message.error(err?.response?.data?.message || 'Không thể tách đơn hàng.');
          } finally {
            setSaving(false);
          }
        }}
      />

      <WrongTransferRefundQrModal
        open={open && wrongTransferQueue.length > 0 && Boolean(wrongTransferQueue[wrongTransferIndex])}
        item={wrongTransferQueue[wrongTransferIndex] || null}
        queueIndex={wrongTransferIndex}
        queueTotal={wrongTransferQueue.length}
        saving={saving}
        onCancel={() => {
          if (saving) return;
          setWrongTransferQueue([]);
          setWrongTransferIndex(0);
        }}
        onConfirmSave={(refundMeta: WrongTransferRefundMeta) => {
          const curItem = wrongTransferQueue[wrongTransferIndex];
          if (!curItem) return;
          if (isWrongTransferPendingMode) {
            const resolvedId = activeAlertId || prefill?.alert.id || '';
            setSaving(true);
            void alertsApi.quickResolve(resolvedId, {
              dialogKind: 'wrong_transfer_refund_pending',
              values: { note: refundMeta.refundNote },
              selectedItemIds: [curItem.id],
            }).then(({ data }) => {
              message.info(data?.message || 'Đang chờ webhook hoặc sao kê tiền ra khớp tự động.');
              void dataService.refreshNotifications();
              emitLocalDomainInvalidation(['alerts', 'cash', 'bank', 'ledger', 'overviews']);
              onResolved();
              const nextIdx = wrongTransferIndex + 1;
              if (nextIdx < wrongTransferQueue.length) {
                setWrongTransferIndex(nextIdx);
              } else {
                setWrongTransferQueue([]);
                setWrongTransferIndex(0);
              }
            }).catch((err: any) => {
              message.error(err?.response?.data?.message || 'Không thể kiểm tra trạng thái hoàn trả.');
            }).finally(() => {
              setSaving(false);
            });
            return;
          }
          const saver = isInlineShopAssignMode
            ? saveInlineShopAssignments([curItem], { [curItem.id]: refundMeta.refundNote })
            : saveInlineReclassifications([curItem], { [curItem.id]: refundMeta.refundNote });
          void saver.then((ok) => {
            if (!ok) return;
            const nextIdx = wrongTransferIndex + 1;
            if (nextIdx < wrongTransferQueue.length) {
              setWrongTransferIndex(nextIdx);
            } else {
              setWrongTransferQueue([]);
              setWrongTransferIndex(0);
            }
          });
        }}
      />

      <InputEInvoiceCreateModal
        open={open && nativeInputInvModal.open}
        initialPreset={nativeInputInvModal.preset}
        sourceHeadline={nativeInputInvModal.headline}
        onCancel={() => {
          setNativeInputInvModal({ open: false });
          setNativeModalQueue([]);
        }}
        onSaved={() => {
          const doneId = nativeInputInvModal.item?.id;
          const nextQueue = [...nativeModalQueue];
          setNativeInputInvModal({ open: false });
          void dataService.refreshNotifications();
          onResolved();
          const remaining = doneId ? affectedItems.filter((it) => it.id !== doneId) : affectedItems;
          if (doneId) {
            setPrefill((prev) => prev ? { ...prev, affectedItems: remaining, totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1) } : prev);
            setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
          }
          if (nextQueue.length > 0) {
            const [nextItem, ...rest] = nextQueue;
            openNativeDialogForItem(nextItem, rest);
          } else if (remaining.length === 0) {
            onClose();
          }
        }}
      />

      <SalesVoucherModal
        open={open && nativeSalesModal.open}
        initialPreset={nativeSalesModal.preset || null}
        alertBridge={nativeSalesModal.bridge || null}
        onCancel={() => {
          setNativeSalesModal({ open: false });
          setNativeModalQueue([]);
        }}
        onSaved={() => {
          const doneId = nativeSalesModal.item?.id;
          const nextQueue = [...nativeModalQueue];
          setNativeSalesModal({ open: false });
          void dataService.refreshNotifications();
          onResolved();
          const remaining = doneId ? affectedItems.filter((it) => it.id !== doneId) : affectedItems;
          if (doneId) {
            setPrefill((prev) => prev ? { ...prev, affectedItems: remaining, totalAffectedCount: Math.max(0, (prev.totalAffectedCount ?? prev.affectedItems.length) - 1) } : prev);
            setCheckedItemIds((prev) => prev.filter((id) => id !== doneId));
          }
          if (nextQueue.length > 0) {
            const [nextItem, ...rest] = nextQueue;
            openNativeDialogForItem(nextItem, rest);
          } else if (remaining.length === 0) {
            onClose();
          }
        }}
      />

      <ShopSourceFormModal
        open={open && (nativeShopModalOpen || Boolean(prefill && !hasListMode && prefill.dialogKind === 'create_shop_source'))}
        onCancel={() => {
          setNativeShopModalOpen(false);
          if (prefill && !hasListMode && prefill.dialogKind === 'create_shop_source') {
            onClose();
          }
        }}
        onSaved={async () => {
          setNativeShopModalOpen(false);
          await alertsApi.evaluate().catch(() => {});
          emitLocalDomainInvalidation(['alerts', 'shops', 'einvoices', 'cash', 'bank', 'sales', 'overviews']);
          void dataService.refreshNotifications();
          onResolved();
          onClose();
        }}
      />

      <DebtOffsetModal
        open={open && debtOffsetModalOpen}
        onCancel={() => setDebtOffsetModalOpen(false)}
        initialPartnerName={String(currentQueueItem?.party || sampleHelpItem?.party || '')}
        initialDate={String(currentQueueItem?.date || sampleHelpItem?.date || '') || undefined}
        initialAmount={Number(currentQueueItem?.amount || sampleHelpItem?.amount || 0)}
        initialNote={String(watchedFormValues.note || currentQueueItem?.summary || '')}
        onCreated={async (createdOffset) => {
          setDebtOffsetModalOpen(false);
          try {
            const { data } = await debtOffsetApi.listCandidates();
            const history = Array.isArray(data?.history) ? data.history : [];
            const opts = history.map((h: any) => ({
              value: String(h.id || h.key || ''),
              label: `${h.voucherCode || h.key || ''} - ${h.partnerName || 'Đối tác'} - ${Math.round(Number(h.amount || 0)).toLocaleString('vi-VN')} đ${h.offsetDate ? ` (${h.offsetDate})` : ''}`,
            })).filter((o) => o.value);
            const createdId = String(createdOffset?.id || createdOffset?.key || opts[0]?.value || '');
            if (createdId && !opts.some((o) => o.value === createdId)) {
              opts.unshift({
                value: createdId,
                label: `${createdOffset?.voucherCode || createdId} - ${createdOffset?.partnerName || 'Đối tác'} - ${Math.round(Number(createdOffset?.amount || 0)).toLocaleString('vi-VN')} đ`,
              });
            }
            setExtraDebtOffsetOptions(opts);
            if (createdId) {
              form.setFieldsValue({ debtOffsetId: createdId });
              setWatchedFormValues((prev) => ({ ...prev, debtOffsetId: createdId }));
            }
          } catch {
            // Keep existing options if refresh fails
          }
        }}
      />

      <DocumentLinkInspectorModal
        open={Boolean(inspectLinkTarget)}
        entityType={inspectLinkTarget?.entityType || ''}
        entityId={inspectLinkTarget?.entityId || ''}
        title={inspectLinkTarget?.title}
        onClose={() => setInspectLinkTarget(null)}
      />

      <InlineBankCashSyncModal
        open={bankSyncState.open}
        transferType={bankSyncState.transferType}
        bankAccountId={bankSyncState.bankAccountId}
        onClose={() => setBankSyncState((prev) => ({ ...prev, open: false }))}
        onPosted={() => {
          void dataService.refreshNotifications();
          onResolved();
        }}
        onOpenSettings={(tab) => {
          setBankSyncState((prev) => ({ ...prev, open: false }));
          const settingsRoute = tab ? `/admin/finance/cash/settings?tab=${tab}` : '/admin/finance/cash/settings';
          if (onOpenRoute) onOpenRoute(settingsRoute);
          else navigate(settingsRoute);
        }}
      />
    </>
  );
};
