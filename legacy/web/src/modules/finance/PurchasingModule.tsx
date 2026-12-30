import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ContextualAlertBanner } from '../../components/ContextualAlertBanner';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  DeleteOutlined,
  PaperClipOutlined,
  PlusOutlined,
  SearchOutlined,
  ReloadOutlined,
  ShoppingOutlined,
  SafetyCertificateOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { ExportMenuButton } from '../../components/common/ExportMenuButton';
import { Modal, Form, Input, Select, DatePicker, Button, message, Tag, Progress, Segmented, Checkbox, Switch, Alert } from '../../custom-ui';
import {
  alertsApi,
  documentLinksApi,
  financeDocumentsApi,
  financeLedgerPostingApi,
  financePaymentAccountsApi,
  inventoryApi,
  type AlertEvidenceAttachmentRecord,
  type FinanceDocument,
  type FinancePaymentAccount,
} from '../../api/endpoints';
import { LiveTransformSvgPreview } from '../../components/common/HelpVisualScene';
import { emitLocalDomainInvalidation } from '../../services/domainEvents';
import { ContactSelect } from '../crm/ContactSelect';
import { TradeTermsFields } from './TradeTermsFields';
import { TaxCodeLookupButton } from './TaxCodeLookupModal';
import { GrniLandedCostModal } from './TradeAndLoanDepthModals';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import { DocumentLinesEditor, DocumentLinesLink, DocumentLinesModal } from './DocumentLinesEditor';
import { linesDraftProblem, subtotalAfterEdit, linesPayload, type DocumentLineDraft } from './documentLines';
import { termsFromValues, vatOf } from './tradeTerms';
import { vatRateOptions, vatRateForDate } from './vatRateRules';
import { PurchaseRequestsModule } from './PurchaseRequestsModule';
import { TradeAdjustmentsModule } from './TradeAdjustmentsModule';
import { isAdjustment, netTradeTotals } from './tradeAdjustments';
import { LedgerPostingModal, isLedgerPosted, ledgerPostingColumn, useLedgerPostings } from './LedgerPostingModal';
import { BankAccountSelect, CoaAccountSelect } from './FinanceMasterSelects';
import { DocumentPaymentModal, documentPaymentColumn } from './DocumentPaymentModal';
import type { FinanceDocument as PayableDocument } from '../../api/endpoints';
import type { LedgerSourceKind } from '../../api/endpoints';
import { AccountingProcessFlow } from './AccountingProcessFlow';
import { useTradeDocuments } from '../../hooks/useTradeDocuments';
import { DebtReconciliationPanel } from './DebtReconciliationPanel';
import { InputEInvoiceCreateModal, InputEInvoicePanel } from './InputEInvoicePanel';
import { GuidedPurchaseWizardModal } from './GuidedPurchaseWizardModal';
import { CustomsImportExportPanel } from './CustomsImportExportPanel';
import { GoodsInTransit151Panel } from './AccountingDepthPanels';
import {
  allocatePurchaseFreightCosts,
  evaluateNonCashVatRule,
  suggestPurchaseVoucherAccounts,
  type PurchaseBusinessMode,
  type VoucherPaymentChannel,
  type VoucherPaymentMode,
} from './accountingVoucherRules.mts';

const formatMoney = (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const currentBusinessDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const purchaseStatusOptions = [
  { label: 'Chờ xử lý', value: 'Chờ xử lý' },
  { label: 'Đang nhận hàng', value: 'Đang nhận hàng' },
  { label: 'Đã nhận hàng', value: 'Đã nhận hàng' },
  { label: 'Đã hủy', value: 'Đã hủy' },
];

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

export interface PurchaseVoucherAlertBridge {
  alertId: string;
  alertCode: string;
  sourceCashId?: string;
  sourceCashLabel?: string;
  requiresEvidence?: boolean;
  existingEvidenceOptions?: Array<{ value: string; label: string }>;
}

export interface PurchaseVoucherInitialPreset {
  subtype?: string;
  partnerName?: string;
  taxCode?: string;
  description?: string;
  documentDate?: string;
  dueDate?: string;
  subTotal?: number;
  vatRate?: number;
  expenseAccount?: string;
  purchaseMode?: PurchaseBusinessMode;
  invoiceMode?: 'with_invoice' | 'without_invoice' | 'pending_invoice';
  status?: string;
}

export interface PurchaseVoucherModalProps {
  open: boolean;
  editingDoc?: FinanceDocument | null;
  initialPreset?: PurchaseVoucherInitialPreset | null;
  alertBridge?: PurchaseVoucherAlertBridge | null;
  paymentAccounts?: FinancePaymentAccount[];
  onCancel: () => void;
  onSaved?: (doc?: FinanceDocument) => void;
}

/** Dialog gốc Chứng từ mua hàng hợp nhất (dùng chung tại Mua hàng và Cảnh báo thiếu hóa đơn mua hàng). */
export const PurchaseVoucherModal: React.FC<PurchaseVoucherModalProps> = ({
  open,
  editingDoc = null,
  initialPreset = null,
  alertBridge = null,
  paymentAccounts: externalPaymentAccounts,
  onCancel,
  onSaved,
}) => {
  const [form] = Form.useForm();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [uploadedAttachments, setUploadedAttachments] = useState<AlertEvidenceAttachmentRecord[]>([]);
  const [linkedEvidenceId, setLinkedEvidenceId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [internalPaymentAccounts, setInternalPaymentAccounts] = useState<FinancePaymentAccount[]>([]);
  const paymentAccounts = externalPaymentAccounts || internalPaymentAccounts;
  const [purchaseMode, setPurchaseMode] = useState<PurchaseBusinessMode>('domestic_stock');
  const [paymentMode, setPaymentMode] = useState<VoucherPaymentMode>('credit');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [invoiceMode, setInvoiceMode] = useState<'with_invoice' | 'without_invoice' | 'pending_invoice'>('with_invoice');
  const [freightCost, setFreightCost] = useState(0);
  const [expenseAccount, setExpenseAccount] = useState('6427');
  const [autoStockIn, setAutoStockIn] = useState(true);
  const [autoPostLedger, setAutoPostLedger] = useState(false);
  const [showAccounts, setShowAccounts] = useState(false);
  const [subTotal, setSubTotal] = useState(0);
  const [lines, setLines] = useState<DocumentLineDraft[]>([]);
  const [vatRate, setVatRate] = useState<number>();
  const [documentDate, setDocumentDate] = useState(currentBusinessDate());
  const [watchedPartner, setWatchedPartner] = useState('');
  const [stockInProgress, setStockInProgress] = useState<{ docCode: string; doneIds: string[]; failedNames: string[]; total: number } | null>(null);
  const [absenceReason, setAbsenceReason] = useState('');

  useEffect(() => {
    if (!open || externalPaymentAccounts) return;
    void financePaymentAccountsApi.getAccounts()
      .then((res) => setInternalPaymentAccounts(res.data?.accounts || []))
      .catch(() => setInternalPaymentAccounts([]));
  }, [open, externalPaymentAccounts]);

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    setUploadedAttachments([]);
    setLinkedEvidenceId('');
    if (editingDoc) {
      const net = Math.max(0, editingDoc.amount - (editingDoc.vatAmount || 0));
      setSupplierId('');
      setSubTotal(net);
      setDocumentDate(editingDoc.documentDate || currentBusinessDate());
      setLines(Array.isArray(editingDoc.lines) ? editingDoc.lines.map((l, idx) => ({
        id: `${editingDoc.key}-${idx}`,
        itemKey: l.itemKey,
        name: l.name,
        unit: l.unit || '',
        quantity: String(l.quantity),
        unitPrice: String(l.unitPrice),
        discount: l.discount ? String(l.discount) : '',
      })) : []);
      const termsMeta = (editingDoc.terms || {}) as Record<string, any>;
      const editRate = ['without_invoice', 'pending_invoice'].includes(termsMeta.invoiceMode) ? undefined : editingDoc.vatRate;
      setVatRate(editRate);
      setFreightCost(Number(termsMeta.freightCost || 0));
      setPurchaseMode(termsMeta.purchaseMode || 'domestic_stock');
      setInvoiceMode(termsMeta.invoiceMode || 'with_invoice');
      setAbsenceReason(String(termsMeta.invoiceAbsenceReason || ''));
      setStockInProgress(null);
      setExpenseAccount(termsMeta.expenseAccount || '6427');
      setPaymentMode('credit');
      setPaymentAccountId('');
      setAutoStockIn(false);
      setAutoPostLedger(false);
      setWatchedPartner(editingDoc.partnerName || '');
      form.setFieldsValue({
        subtype: editingDoc.subtype,
        partnerName: editingDoc.partnerName,
        taxCode: editingDoc.taxCode,
        description: editingDoc.description,
        documentDate: editingDoc.documentDate,
        dueDate: editingDoc.dueDate,
        subTotal: net,
        vatRate: editRate,
        status: editingDoc.status,
        ...(editingDoc.terms || {}),
      });
    } else {
      const p = initialPreset || {};
      const initDate = p.documentDate || currentBusinessDate();
      const initVat = vatRateForDate(p.vatRate, initDate);
      const initNet = Number(p.subTotal || 0);
      const initMode = p.purchaseMode || (alertBridge ? 'domestic_non_stock' : 'domestic_stock');
      setSupplierId('');
      setSubTotal(initNet);
      setLines([]);
      setFreightCost(0);
      setVatRate(initVat);
      setPurchaseMode(initMode);
      setPaymentMode('credit');
      setPaymentAccountId('');
      setInvoiceMode(p.invoiceMode || 'with_invoice');
      setExpenseAccount(p.expenseAccount || '6427');
      setAutoStockIn(initMode === 'domestic_stock' || initMode === 'import_stock');
      setAutoPostLedger(false);
      setDocumentDate(initDate);
      setWatchedPartner(p.partnerName || '');
      form.setFieldsValue({
        subtype: p.subtype || (alertBridge ? 'Hóa đơn đầu vào' : 'Đơn mua hàng'),
        partnerName: p.partnerName || '',
        taxCode: p.taxCode || '',
        description: p.description || '',
        documentDate: initDate,
        dueDate: p.dueDate || '',
        subTotal: initNet > 0 ? initNet : undefined,
        vatRate: initVat,
        status: p.status || 'Chờ xử lý',
      });
    }
  }, [open, editingDoc, initialPreset, alertBridge, form]);

  const missingInvoice = invoiceMode !== 'with_invoice';
  const vatAmount = missingInvoice || vatRate == null ? 0 : vatOf(subTotal, vatRate);
  const changeInvoiceMode = (mode: typeof invoiceMode) => {
    setInvoiceMode(mode);
    if (mode !== 'with_invoice' && form.getFieldValue('subtype') === 'Hóa đơn đầu vào') {
      form.setFieldValue('subtype', 'Đơn mua hàng');
    }
  };
  const selectedPaymentAccount = paymentAccounts.find((a) => a.key === paymentAccountId);
  const paymentChannel: VoucherPaymentChannel = paymentAccountId === 'petty:Quỹ tiền mặt' || selectedPaymentAccount?.source === 'petty' ? 'cash' : 'bank';
  const nonCashVatCheck = useMemo(
    () =>
      evaluateNonCashVatRule({
        totalAmount: subTotal + vatAmount,
        vatAmount,
        paymentMode: alertBridge ? 'immediate' : paymentMode,
        paymentChannel: alertBridge ? 'bank' : paymentChannel,
        documentDate,
      }),
    [subTotal, vatAmount, alertBridge, paymentMode, paymentChannel, documentDate],
  );
  const suggestedJournal = useMemo(
    () =>
      suggestPurchaseVoucherAccounts({
        mode: purchaseMode,
        paymentMode,
        paymentChannel,
        netAmount: subTotal,
        vatAmount,
        freightCost,
        expenseAccount,
        vatDeductible: invoiceMode === 'with_invoice' && nonCashVatCheck.eligible,
      }),
    [purchaseMode, paymentMode, paymentChannel, subTotal, vatAmount, freightCost, expenseAccount, invoiceMode, nonCashVatCheck.eligible],
  );
  const allocatedFreight = useMemo(
    () =>
      allocatePurchaseFreightCosts(
        lines.map((l) => ({
          id: l.id,
          name: l.name || 'Mặt hàng',
          amount: Math.max(0, (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) - (Number(l.discount) || 0)),
        })),
        freightCost,
      ),
    [lines, freightCost],
  );

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (!files.length || !alertBridge) return;
    setUploadingEvidence(true);
    try {
      const added: AlertEvidenceAttachmentRecord[] = [];
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
          message.error(`Tệp "${file.name}" vượt quá 10 MB.`);
          continue;
        }
        const b64 = await readFileAsBase64(file);
        const { data } = await alertsApi.uploadEvidence({
          alertId: alertBridge.alertId,
          alertCode: alertBridge.alertCode,
          entityType: alertBridge.sourceCashId ? 'cash_transaction' : undefined,
          entityId: alertBridge.sourceCashId || undefined,
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          contentBase64: b64,
        });
        if (data?.attachment) added.push(data.attachment);
      }
      if (added.length > 0) {
        setUploadedAttachments((prev) => [...prev, ...added]);
        message.success(`Đã đính kèm ${added.length} tệp hóa đơn.`);
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải lên được tệp hóa đơn.');
    } finally {
      setUploadingEvidence(false);
    }
  };

  const handleSave = async (values: any) => {
    if (saving) return;
    const net = Number(values.subTotal) || 0;
    const rate = missingInvoice ? 0 : (Number(values.vatRate) || 0);
    const vat = vatOf(net, rate);
    const amount = net + vat;
    const linesProblem = linesDraftProblem(lines);
    if (linesProblem) {
      message.error(linesProblem);
      return;
    }
    if (!editingDoc && paymentMode === 'immediate' && !paymentAccountId) {
      message.error('Chọn tài khoản tiền mặt hoặc ngân hàng để thanh toán ngay.');
      return;
    }
    if (!missingInvoice && alertBridge?.requiresEvidence && uploadedAttachments.length === 0 && !linkedEvidenceId) {
      message.error('Cần tải tệp hóa đơn mua hàng hoặc chọn hóa đơn đã lưu trước khi lưu.');
      return;
    }
    setSaving(true);
    try {
      const docDate = values.documentDate || currentBusinessDate();
      const nonCashEligible = invoiceMode === 'with_invoice' && nonCashVatCheck.eligible;
      const mergedTerms = {
        ...termsFromValues(values),
        freightCost,
        purchaseMode,
        invoiceMode,
        expenseAccount,
        nonCashVatEligible: nonCashEligible,
        invoiceAbsenceReason: invoiceMode === 'without_invoice' ? values.invoiceAbsenceReason : '',
        citNonDeductible: (editingDoc?.terms as Record<string, unknown> | undefined)?.citNonDeductible === true ? true : undefined,
        taxAdjustmentTag: String((editingDoc?.terms as Record<string, unknown> | undefined)?.taxAdjustmentTag || ''),
      };
      if (editingDoc) {
        await financeDocumentsApi.update(editingDoc.key, {
          subtype: values.subtype || editingDoc.subtype,
          partnerName: values.partnerName,
          description: values.description || '',
          amount,
          documentDate: docDate,
          dueDate: values.dueDate || '',
          status: values.status || editingDoc.status,
          taxCode: values.taxCode || '',
          vatRate: rate,
          vatAmount: vat,
          terms: mergedTerms,
          lines: lines.length ? linesPayload(lines) : [],
        });
        message.success(`Đã cập nhật chứng từ ${editingDoc.code}.`);
        onSaved?.(editingDoc);
        onCancel();
        return;
      }
      const createdRes = await financeDocumentsApi.create({
        documentType: 'purchase',
        subtype: values.subtype || (invoiceMode === 'with_invoice' ? 'Hóa đơn đầu vào' : 'Đơn mua hàng'),
        partnerName: values.partnerName,
        description: values.description || '',
        amount,
        paidAmount: 0,
        documentDate: docDate,
        dueDate: values.dueDate || '',
        status: values.status || 'Chờ xử lý',
        taxCode: values.taxCode || '',
        vatRate: rate,
        vatAmount: vat,
        ...(values.supplierId ? { supplierId: values.supplierId } : {}),
        ...(lines.length ? { lines: linesPayload(lines) } : {}),
        terms: mergedTerms,
      });
      const createdDoc = createdRes.data?.document;
      const completedSteps: string[] = [`Chứng từ ${createdDoc?.code || 'mua hàng'}`];
      const followUpErrors: string[] = [];

      if (createdDoc && alertBridge?.sourceCashId) {
        await documentLinksApi.confirm({
          direction: 'out',
          sourceType: 'cash_transaction',
          sourceId: alertBridge.sourceCashId,
          targetType: 'finance_document',
          targetId: createdDoc.key,
          linkType: 'payment_settlement',
          allocatedAmount: createdDoc.amount,
          certainty: 'confirmed',
          matchRule: 'manual_purchase_modal',
          note: `Bổ sung chứng từ mua hàng ${createdDoc.code} cho phiếu chi`,
         }).catch((error) => followUpErrors.push(error?.response?.data?.message || 'Chưa liên kết được chứng từ.'));
        if (linkedEvidenceId.includes(':')) {
          const sep = linkedEvidenceId.indexOf(':');
          const evType = linkedEvidenceId.slice(0, sep);
          const evId = linkedEvidenceId.slice(sep + 1);
          if (evType && evId) {
            await documentLinksApi.confirm({
              direction: 'out',
              sourceType: 'cash_transaction',
              sourceId: alertBridge.sourceCashId,
              targetType: evType,
              targetId: evId,
              linkType: 'input_invoice_settlement',
              allocatedAmount: createdDoc.amount,
              certainty: 'confirmed',
              matchRule: 'manual_purchase_modal',
              note: `Gắn hóa đơn đầu vào cho ${createdDoc.code}`,
             }).catch((error) => followUpErrors.push(error?.response?.data?.message || 'Chưa liên kết được chứng từ.'));
          }
        }
        let alertsRefreshFailed = false;
        await alertsApi.evaluate().catch(() => {
          alertsRefreshFailed = true;
          followUpErrors.push('Chưa cập nhật được danh sách cảnh báo. Bấm Tải lại ở mục Cảnh báo.');
        });
        emitLocalDomainInvalidation(['alerts', 'purchasing', 'cash', 'einvoices', 'overviews']);
        if (alertsRefreshFailed) {
          window.dispatchEvent(new CustomEvent('kiyovn-purchasing-alert-refresh-error'));
          message.warning('Đã lưu chứng từ nhưng chưa cập nhật được danh sách cảnh báo.');
        }
      }

      if (createdDoc && !alertBridge && paymentMode === 'immediate' && paymentAccountId && createdDoc.status !== 'Đã hủy') {
        try {
          const payRes = await financeDocumentsApi.pay(createdDoc.key, {
            amount: createdDoc.amount,
            date: docDate,
            sourceAccountId: paymentAccountId,
            reference: createdDoc.code,
            note: `Thanh toán ngay theo ${createdDoc.code}`,
          });
          completedSteps.push(`Phiếu chi ${payRes.data?.transaction?.code || ''}`.trim());
        } catch (err: any) {
          followUpErrors.push(`Thanh toán ngay: ${err?.response?.data?.message || 'chưa thực hiện được'}`);
        }
      }

      let stockInIncomplete = false;
      let stockInDoneCount = 0;
      let stockInTotalCount = 0;
      const isStockPurchase = purchaseMode === 'domestic_stock' || purchaseMode === 'import_stock';
      if (createdDoc && values.status === 'Đã nhận hàng' && isStockPurchase && autoStockIn && lines.some((l) => l.itemKey)) {
        const stockLines = lines.filter((l) => l.itemKey);
        stockInTotalCount = stockLines.length;
        const alreadyDone = stockInProgress?.docCode === createdDoc.code ? new Set(stockInProgress.doneIds) : new Set<string>();
        const nextDone = [...alreadyDone];
        const nextFailed: string[] = [];
        for (const line of stockLines) {
          if (alreadyDone.has(line.id)) continue;
          const alloc = allocatedFreight.find((a) => a.id === line.id);
          const qty = Number(line.quantity) || 1;
          const landedUnitPrice = alloc && qty > 0 ? Math.round(alloc.landedCost / qty) : Number(line.unitPrice) || 0;
          try {
            await inventoryApi.createTransaction({
              type: 'Nhập kho',
              itemKey: line.itemKey,
              quantity: qty,
              unitPrice: landedUnitPrice,
              date: docDate,
              partner: values.partnerName,
              reference: createdDoc.code,
              notes: `Nhập kho theo ${createdDoc.code}${alloc?.allocatedFreight ? ` (gồm phân bổ chi phí mua ${formatMoney(alloc.allocatedFreight)})` : ''}`,
            });
            nextDone.push(line.id);
            completedSteps.push(`Nhập kho ${line.name}`);
          } catch (err: any) {
            stockInIncomplete = true;
            nextFailed.push(line.name);
            followUpErrors.push(`Nhập kho ${line.name}: ${err?.response?.data?.message || 'chưa tạo được phiếu'}`);
          }
        }
        stockInDoneCount = nextDone.length;
        if (stockInIncomplete) {
          setStockInProgress({ docCode: createdDoc.code, doneIds: nextDone, failedNames: nextFailed, total: stockLines.length });
        } else {
          setStockInProgress(null);
        }
      }

      if (createdDoc && autoPostLedger && !missingInvoice && values.status === 'Đã nhận hàng' && !stockInIncomplete) {
        try {
          const accountMap: Record<string, string> = {};
          if (!isStockPurchase && expenseAccount) accountMap['156'] = expenseAccount;
          if (!nonCashEligible) accountMap['1331'] = isStockPurchase ? '1561' : (expenseAccount || '6427');
          await financeLedgerPostingApi.post('documents', createdDoc.key, Object.keys(accountMap).length ? accountMap : undefined);
          completedSteps.push('Đã ghi Sổ cái');
        } catch (err: any) {
          followUpErrors.push(`Ghi sổ cái: ${err?.response?.data?.message || 'chưa ghi được'}`);
        }
      }

      if (stockInIncomplete) {
        message.warning(`Đã nhập ${stockInDoneCount}/${stockInTotalCount} dòng. Giữ mở cửa sổ để tiếp tục các dòng còn thiếu.`);
        onSaved?.(createdDoc);
        return;
      }
      if (followUpErrors.length > 0) {
        message.warning(`Đã lưu ${completedSteps.join(', ')}. Còn bước cần xử lý lại: ${followUpErrors.join('; ')}.`);
      } else {
        message.success(`Đã hoàn tất đồng bộ: ${completedSteps.join(' - ')}.`);
      }
      setStockInProgress(null);
      onSaved?.(createdDoc);
      onCancel();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu chứng từ mua hàng.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={editingDoc ? `Cập nhật chứng từ mua hàng: ${editingDoc.code}` : 'Thêm chứng từ mua'}
      open={open}
      onCancel={() => !saving && onCancel()}
      footer={null}
      width={1000}
      destroyOnClose
    >
      <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 10 }}>
        {stockInProgress && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 14 }}
            message={`Đã nhập ${stockInProgress.doneIds.length}/${stockInProgress.total} dòng vào kho cho ${stockInProgress.docCode}`}
            description={`Chưa nhập được: ${stockInProgress.failedNames.join(', ')}. Cửa sổ vẫn giữ mở để bạn bấm Lưu tiếp tục riêng các dòng còn thiếu.`}
          />
        )}
        {alertBridge && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 14 }}>
            {alertBridge.sourceCashLabel && (
              <div style={{ fontSize: 13.5, color: '#0F172A' }}>{alertBridge.sourceCashLabel}</div>
            )}
            <LiveTransformSvgPreview
              beforeTitle="Hiện tại"
              beforeRows={[
                { label: 'Phiếu chi', value: alertBridge.sourceCashLabel || 'Khoản chi mua hàng', isError: false },
                { label: 'Hóa đơn mua hàng', value: 'Chưa gắn chứng từ hợp lệ', isError: true },
              ]}
              afterTitle="Sau khi lưu"
              afterRows={[
                { label: 'Phiếu chi', value: `${watchedPartner || 'Nhà cung cấp'} (${formatMoney(subTotal + vatAmount)})`, isSuccess: true },
                {
                  label: 'Hóa đơn mua hàng',
                  value: missingInvoice
                    ? 'Chờ kiểm tra chứng từ'
                    : uploadedAttachments.length > 0
                      ? `Đã đính kèm ${uploadedAttachments.length} tệp`
                      : linkedEvidenceId
                        ? 'Gắn hóa đơn đã lưu'
                        : 'Cần đính kèm hóa đơn gốc',
                  isSuccess: !missingInvoice && (uploadedAttachments.length > 0 || Boolean(linkedEvidenceId)),
                },
              ]}
            />
            {alertBridge.requiresEvidence && !missingInvoice && (
              <div style={{ display: 'grid', gridTemplateColumns: (alertBridge.existingEvidenceOptions?.length || 0) > 0 ? '1fr 1fr' : '1fr', gap: 14 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <span style={{ fontSize: 13, color: '#334155' }}>Hóa đơn mua hàng *</span>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,.xml,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.docx,.doc,.txt"
                      style={{ display: 'none' }}
                      onChange={(e) => void handleUploadFiles(e)}
                    />
                    <Button htmlType="button" icon={<UploadOutlined />} loading={uploadingEvidence} onClick={() => fileInputRef.current?.click()}>
                      Chọn tệp
                    </Button>
                    <Button
                      htmlType="button"
                      onClick={() => changeInvoiceMode('without_invoice')}
                    >
                      Không có hóa đơn
                    </Button>
                    <span style={{ fontSize: 12, color: '#64748B' }}>PDF, XML, ảnh tối đa 10 MB</span>
                  </div>
                </div>
                {(alertBridge.existingEvidenceOptions?.length || 0) > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: 13, color: '#334155' }}>Hoặc chọn hóa đơn đã lưu</span>
                    <Select
                      allowClear
                      showSearch
                      optionFilterProp="label"
                      value={linkedEvidenceId || undefined}
                      placeholder="Chọn hóa đơn"
                      options={alertBridge.existingEvidenceOptions || []}
                      onChange={(val: string) => setLinkedEvidenceId(val || '')}
                    />
                  </div>
                )}
              </div>
            )}
            {uploadedAttachments.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {uploadedAttachments.map((att) => (
                  <div
                    key={att.id}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '6px 10px', borderRadius: 6, border: '1px solid #E2E8F0', background: '#FFFFFF' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                      <PaperClipOutlined style={{ color: '#0F766E' }} />
                      <span style={{ fontSize: 13, color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{att.fileName}</span>
                    </div>
                    <Button
                      htmlType="button"
                      danger
                      icon={<DeleteOutlined />}
                      aria-label={`Xóa tệp ${att.fileName}`}
                      onClick={async () => {
                        try {
                          await alertsApi.deleteEvidence(att.id);
                        } catch (delErr: any) {
                          message.warning(delErr?.response?.data?.message || 'Không thể xóa tệp đính kèm trên máy chủ.');
                        }
                        setUploadedAttachments((prev) => prev.filter((a) => a.id !== att.id));
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14, marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Mua hàng</div>
            <Select
              value={purchaseMode}
              style={{ width: '100%' }}
              onChange={(val) => setPurchaseMode(val as PurchaseBusinessMode)}
              options={[
                { value: 'domestic_stock', label: 'Trong nước, nhập kho' },
                { value: 'domestic_non_stock', label: 'Trong nước, không qua kho' },
                { value: 'import_stock', label: 'Nhập khẩu, nhập kho' },
                { value: 'import_non_stock', label: 'Nhập khẩu, không qua kho' },
              ]}
            />
          </div>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Hóa đơn đầu vào</div>
            <Select
              value={invoiceMode}
              style={{ width: '100%' }}
              onChange={changeInvoiceMode}
              options={[
                { value: 'with_invoice', label: 'Nhận kèm hóa đơn' },
                { value: 'pending_invoice', label: 'Chờ hóa đơn' },
                { value: 'without_invoice', label: 'Không có hóa đơn' },
              ]}
            />
            {invoiceMode === 'without_invoice' && (
              <>
                <Form.Item name="invoiceAbsenceReason" label="Bạn mua của ai?" rules={[{ required: true, message: 'Chọn người bán hoặc Chưa rõ.' }]}>
                  <Select
                    placeholder="Chọn nhóm người bán"
                    onChange={(val: string) => setAbsenceReason(val)}
                    options={[
                      { value: 'personal_asset', label: 'Cá nhân bán lại đồ dùng hoặc tài sản họ từng dùng' },
                      { value: 'household_business', label: 'Hộ hoặc cá nhân kinh doanh (cần kiểm tra ngưỡng doanh thu)' },
                      { value: 'direct_producer', label: 'Người trực tiếp sản xuất, đánh bắt, thu nhặt' },
                      { value: 'not_issued', label: 'Cửa hàng có nghĩa vụ xuất hóa đơn nhưng chưa gửi' },
                      { value: 'import_foreign', label: 'Bên bán ở nước ngoài hoặc nhập khẩu' },
                      { value: 'employee_proxy', label: 'Nhân viên mua hộ' },
                      { value: 'alternative_document', label: 'Có chứng từ hợp lệ khác thay thế' },
                      { value: 'unknown', label: 'Chưa rõ trường hợp nào' },
                    ]}
                  />
                </Form.Item>
                {absenceReason === 'personal_asset' && (
                  <Form.Item name="sellerUsedAsset" label="Máy hoặc đồ này người bán từng dùng trực tiếp?" rules={[{ required: true, message: 'Chọn có, không hoặc chưa rõ.' }]}>
                    <Select
                      placeholder="Chọn tình trạng sử dụng của người bán"
                      options={[
                        { value: 'yes', label: 'Có, họ bán lại tài sản từng dùng' },
                        { value: 'no', label: 'Không, họ mua đi bán lại thường xuyên' },
                        { value: 'unknown', label: 'Chưa rõ, cần hỏi lại người bán' },
                      ]}
                    />
                  </Form.Item>
                )}
              </>
            )}
          </div>
          {!alertBridge && (
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Thanh toán</div>
              <Segmented
                value={paymentMode}
                onChange={(val) => setPaymentMode(val as VoucherPaymentMode)}
                options={[
                  { value: 'credit', label: 'Chưa thanh toán' },
                  { value: 'immediate', label: 'Thanh toán ngay' },
                ]}
              />
            </div>
          )}
          {!alertBridge && paymentMode === 'immediate' && !editingDoc && (
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>Tài khoản chi tiền</div>
              <BankAccountSelect
                includePettyCash
                value={paymentAccountId || undefined}
                placeholder="Chọn quỹ tiền mặt hoặc ngân hàng"
                onChange={(val) => setPaymentAccountId(val)}
              />
            </div>
          )}
        </div>

        {nonCashVatCheck.warning && (
          <Alert
            type={nonCashVatCheck.eligible ? 'info' : 'warning'}
            showIcon
            style={{ marginBottom: 14 }}
            message={nonCashVatCheck.warning}
          />
        )}

        {(purchaseMode === 'import_stock' || purchaseMode === 'import_non_stock') && (
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 14 }}
            message="Mua hàng, dịch vụ từ nhà cung cấp nước ngoài: kiểm tra nghĩa vụ thuế nhà thầu (01/NTNN theo TT 103/2014/TT-BTC) hoặc tờ khai hải quan."
          />
        )}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', marginBottom: 14 }}>
          <Form.Item name="status" label="Tình trạng nhận hàng" initialValue="Chờ xử lý" style={{ marginBottom: 0, minWidth: 176 }}>
            <Select options={purchaseStatusOptions} />
          </Form.Item>
          {(purchaseMode === 'domestic_stock' || purchaseMode === 'import_stock') && (
            <Checkbox checked={autoStockIn} onChange={(e) => setAutoStockIn(Boolean(e.target.checked))}>Nhập kho khi đã nhận hàng</Checkbox>
          )}
          <Checkbox disabled={missingInvoice} checked={!missingInvoice && autoPostLedger} onChange={(e) => setAutoPostLedger(Boolean(e.target.checked))}>Ghi sổ khi đã nhận hàng</Checkbox>
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Xem định khoản</span>
            <Switch checked={showAccounts} onChange={(checked) => setShowAccounts(Boolean(checked))} />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 14 }}>
          <Form.Item name="subtype" label="Loại chứng từ" rules={[{ required: true }]}>
            <Select options={[{ label: 'Đơn mua hàng', value: 'Đơn mua hàng' }, { label: 'Hợp đồng mua', value: 'Hợp đồng mua' }, { label: 'Hóa đơn đầu vào', value: 'Hóa đơn đầu vào' }]} />
          </Form.Item>
          <Form.Item name="supplierId" label="Chọn từ danh bạ">
            <ContactSelect
              type="supplier"
              allowClear
              onSelectContact={(selected) => {
                setSupplierId(selected?.key || '');
                if (selected) {
                  setWatchedPartner(selected.name);
                  form.setFieldsValue({ partnerName: selected.name, taxCode: selected.taxCode || '' });
                } else {
                  setWatchedPartner('');
                  form.setFieldsValue({ partnerName: '', taxCode: '' });
                }
              }}
            />
          </Form.Item>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 14, alignItems: 'start' }}>
          <Form.Item name="partnerName" label="Tên nhà cung cấp" rules={[{ required: true, whitespace: true }]}>
            <Input disabled={!!supplierId} onChange={(e) => setWatchedPartner(e.target.value)} />
          </Form.Item>
          <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end' }}>
            <Form.Item name="taxCode" label="Mã số thuế" style={{ flex: 1 }}>
              <Input placeholder="10 số, 13 số hoặc số định danh 12 số" />
            </Form.Item>
            <div style={{ marginBottom: 14 }}>
              <TaxCodeLookupButton
                getTaxCode={() => String(form.getFieldValue('taxCode') || '')}
                onApply={(found) => {
                  if (found.name && !supplierId) setWatchedPartner(found.name);
                  form.setFieldsValue({
                    taxCode: found.mst,
                    ...(found.name && !supplierId ? { partnerName: found.name } : {}),
                  });
                }}
              />
            </div>
          </div>
        </div>
        <Form.Item name="description" label="Nội dung hàng hóa, dịch vụ">
          <Input.TextArea rows={2} />
        </Form.Item>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 14, alignItems: 'start' }}>
          <Form.Item name="documentDate" label="Ngày chứng từ" rules={[{ required: true }]}>
            <DatePicker placeholder="Chọn ngày chứng từ" onChange={(dateStr) => { setDocumentDate(dateStr); if (vatRateForDate(form.getFieldValue('vatRate'), dateStr) === undefined) { form.setFieldValue('vatRate', undefined); setVatRate(undefined); } }} />
          </Form.Item>
          <Form.Item name="dueDate" label="Hạn thanh toán">
            <DatePicker placeholder="Chọn hạn thanh toán" />
          </Form.Item>
        </div>
        <DocumentLinesEditor value={lines} onChange={(next) => {
          setLines(next);
          const updated = subtotalAfterEdit(next);
          setSubTotal(updated ?? 0);
          form.setFieldValue('subTotal', updated);
        }} />
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 14, alignItems: 'start' }}>
          <Form.Item name="subTotal" label={missingInvoice ? 'Tiền mua hàng' : lines.length ? 'Tiền trước thuế theo dòng' : 'Tiền hàng chưa thuế'} rules={[{ required: true }]}>
            <Input type="number" min={1} disabled={lines.length > 0} onChange={(event: React.ChangeEvent<HTMLInputElement>) => setSubTotal(Number(event.target.value) || 0)} />
          </Form.Item>
          {missingInvoice ? (
            <div style={{ alignSelf: 'center' }}>Chưa khấu trừ GTGT. Cần kiểm tra hồ sơ chi phí.</div>
          ) : <Form.Item name="vatRate"  label="Thuế suất GTGT" rules={[{ required: true, message: 'Chọn thuế suất.' }, { enum: vatRateOptions(documentDate).map(o => o.value), message: 'Chọn lại thuế suất theo ngày chứng từ.' }]}>
            <Select placeholder="Chọn theo hóa đơn" options={vatRateOptions(documentDate)} onChange={(value: number) => setVatRate(Number(value) || 0)} />
          </Form.Item>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))', gap: 14, alignItems: 'start', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Phí vận chuyển, bốc dỡ</div>
            <Input type="number" min={0} value={freightCost} onChange={(e) => setFreightCost(Math.max(0, Number(e.target.value) || 0))} />
          </div>
          {(purchaseMode === 'domestic_non_stock' || purchaseMode === 'import_non_stock') && (
            <div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>Tài khoản chi phí hoặc tài sản</div>
              <CoaAccountSelect
                value={expenseAccount}
                onChange={(val) => setExpenseAccount(val || '6427')}
              />
            </div>
          )}
        </div>
        {freightCost > 0 && allocatedFreight.length > 0 && (
          <div style={{ marginBottom: 14, fontSize: 12.5 }}>
            <div style={{ color: 'var(--text-primary, #0F172A)', marginBottom: 6 }}>Phân bổ chi phí mua hàng vào giá trị nhập kho</div>
            {allocatedFreight.map((row) => (
              <div key={row.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '2px 0', color: 'var(--text-secondary, #475569)' }}>
                <span>{row.name}</span>
                <span>Giá mua {formatMoney(row.baseAmount)} + Phí {formatMoney(row.allocatedFreight)} = Giá nhập {formatMoney(row.landedCost)}</span>
              </div>
            ))}
          </div>
        )}
        <div style={{ marginBottom: 14, color: 'var(--text-muted, #64748B)' }}>
          {!missingInvoice && vatRate != null && <>Thuế GTGT {formatMoney(vatAmount)}. </>}
          {freightCost > 0 && <>Phí mua {formatMoney(freightCost)}. </>}
          {missingInvoice || vatRate == null ? 'Tạm tính' : 'Tổng cộng'} <span style={{ color: 'var(--text-primary, #0F172A)' }}>{formatMoney(subTotal + vatAmount + freightCost)}</span>
        </div>
        {showAccounts && suggestedJournal.lines.length > 0 && (
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12.5, color: 'var(--text-primary, #0F172A)', marginBottom: 8 }}>Xem trước định khoản kế toán (TT133 / TT99)</div>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
              <thead>
                <tr style={{ color: 'var(--text-muted, #64748B)', textAlign: 'left', borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                  <th style={{ padding: '4px 0', fontWeight: 400 }}>Tài khoản</th>
                  <th style={{ padding: '4px 0', fontWeight: 400 }}>Diễn giải</th>
                  <th style={{ padding: '4px 0', fontWeight: 400, textAlign: 'right' }}>Nợ</th>
                  <th style={{ padding: '4px 0', fontWeight: 400, textAlign: 'right' }}>Có</th>
                </tr>
              </thead>
              <tbody>
                {suggestedJournal.lines.map((line, idx) => (
                  <tr key={`${line.account}-${idx}`} style={{ borderBottom: '1px solid var(--border-color, #E2E8F0)' }}>
                    <td style={{ padding: '5px 0', color: '#009688' }}>{line.account}</td>
                    <td style={{ padding: '5px 0', color: 'var(--text-secondary, #475569)' }}>{line.label}</td>
                    <td style={{ padding: '5px 0', textAlign: 'right' }}>{line.debit ? formatMoney(line.debit) : '-'}</td>
                    <td style={{ padding: '5px 0', textAlign: 'right' }}>{line.credit ? formatMoney(line.credit) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <TradeTermsFields withInvoice={invoiceMode === 'with_invoice'} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 18 }}>
          <HelpGuideButton guideKey="purchasing_form" />
          <div style={{ display: 'flex', gap: 8 }}>
            <Button htmlType="button" disabled={saving} onClick={onCancel}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu chứng từ
            </Button>
          </div>
        </div>
      </Form>
    </Modal>
  );
};

const PurchasingDocumentsModule: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const currentPath = location.pathname.replace(/^\/admin/, '');
  const resolvePurchaseViewMode = (path: string): 'list' | 'process' | 'debt' | 'customs' => {
    if (path === '/finance/purchasing/process') return 'process';
    if (path === '/finance/purchasing/debt') return 'debt';
    if (path === '/finance/purchasing/customs') return 'customs';
    return 'list';
  };
  const [viewMode, setViewMode] = useState<'list' | 'process' | 'debt' | 'customs' | 'goods151'>(() => resolvePurchaseViewMode(currentPath));
  useEffect(() => {
    setViewMode(resolvePurchaseViewMode(currentPath));
  }, [currentPath]);

  const { data, loading, error, loadData } = useTradeDocuments('purchase', viewMode === 'debt');
  const [searchText, setSearchText] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [paymentAccounts, setPaymentAccounts] = useState<FinancePaymentAccount[]>([]);
  const [createPreset, setCreatePreset] = useState<PurchaseVoucherInitialPreset | null>(null);
  const [linesTarget, setLinesTarget] = useState<FinanceDocument | null>(null);
  const { posted: ledgerPosted, reload: reloadLedgerPostings } = useLedgerPostings();
  const [ledgerTarget, setLedgerTarget] = useState<{ kind: LedgerSourceKind; key: string; title: string } | null>(null);
  const [payTarget, setPayTarget] = useState<PayableDocument | null>(null);
  const [editingDoc, setEditingDoc] = useState<FinanceDocument | null>(null);
  const [attachInvTarget, setAttachInvTarget] = useState<FinanceDocument | null>(null);
  const [guidedWizardOpen, setGuidedWizardOpen] = useState(false);
  const [guidedWizardDoc, setGuidedWizardDoc] = useState<FinanceDocument | null>(null);
  const [cancelTarget, setCancelTarget] = useState<FinanceDocument | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [alertRefreshError, setAlertRefreshError] = useState(false);
  const [retryingAlerts, setRetryingAlerts] = useState(false);

  useEffect(() => {
    const onRefreshErr = () => setAlertRefreshError(true);
    window.addEventListener('kiyovn-purchasing-alert-refresh-error', onRefreshErr);
    return () => window.removeEventListener('kiyovn-purchasing-alert-refresh-error', onRefreshErr);
  }, []);

  const retryAlertsEvaluation = async () => {
    setRetryingAlerts(true);
    try {
      await alertsApi.evaluate();
      setAlertRefreshError(false);
      emitLocalDomainInvalidation(['alerts']);
      message.success('Đã cập nhật lại danh sách cảnh báo.');
    } catch {
      message.error('Chưa cập nhật được danh sách cảnh báo. Vui lòng thử lại.');
    } finally {
      setRetryingAlerts(false);
    }
  };
  const [landedCostOpen, setLandedCostOpen] = useState(false);

  const isCharts = currentPath === '/finance/purchasing/charts';
  const isContracts = currentPath === '/finance/purchasing/contracts';
  const isInputInvoices = currentPath === '/finance/purchasing/input-invoices';

  useEffect(() => {
    void financePaymentAccountsApi.getAccounts()
      .then((res) => setPaymentAccounts(res.data?.accounts || []))
      .catch(() => {
        setPaymentAccounts([]);
      });
  }, []);

  const filteredData = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return data.filter((item) => {
      const matchSearch =
        !keyword ||
        (item.code || '').toLowerCase().includes(keyword) ||
        (item.partnerName || '').toLowerCase().includes(keyword) ||
        (item.description || '').toLowerCase().includes(keyword);
      if (isAdjustment(item)) return false;
      if (isContracts) return matchSearch && item.subtype === 'Hợp đồng mua';
      if (isInputInvoices) return matchSearch && item.subtype === 'Hóa đơn đầu vào';
      return matchSearch;
    });
  }, [data, searchText, isContracts, isInputInvoices]);

  const validData = data.filter((item) => item.status !== 'Đã hủy' && !isAdjustment(item));
  const { total: totalSpend, paid: totalPaid, remaining: totalPayable } = netTradeTotals(data);

  const bySubtype = useMemo(() => {
    const totals = new Map<string, number>();
    validData.forEach((item) => totals.set(item.subtype, (totals.get(item.subtype) || 0) + item.amount - (item.adjustedAmount || 0)));
    return Array.from(totals, ([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount);
  }, [validData]);

  const columns = [
    {
      title: 'Mã chứng từ',
      dataIndex: 'code',
      key: 'code',
      render: (code: string, record: FinanceDocument) => (
        <span style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
          {record.subtype === 'Hóa đơn đầu vào' ? <SafetyCertificateOutlined /> : <ShoppingOutlined />} {code}
        </span>
      ),
    },
    {
      title: 'Nhà cung cấp và nội dung',
      key: 'partnerName',
      render: (_: any, record: FinanceDocument) => (
        <div>
          <div style={{ color: 'var(--text-primary, #0F172A)' }}>{record.partnerName}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{record.description || 'Không có diễn giải'}</div>
          <DocumentLinesLink document={record} onOpen={setLinesTarget} />
          {record.terms?.contractNo && <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Hợp đồng {record.terms.contractNo}</div>}
          {(record.termWarnings || []).map((warning) => <div key={warning} style={{ fontSize: 12, color: '#D97706' }}>{warning}</div>)}
        </div>
      ),
    },
    { title: 'Phân loại', dataIndex: 'subtype', key: 'subtype', render: (value: string) => <Tag color={value === 'Hợp đồng mua' ? 'processing' : 'purple'}>{value}</Tag> },
    { title: 'Ngày', dataIndex: 'documentDate', key: 'documentDate', width: 120 },
    { title: 'Thuế GTGT', dataIndex: 'vatAmount', key: 'vatAmount', width: 140, render: (value: number, record: FinanceDocument) => ['without_invoice', 'pending_invoice'].includes(String((record.terms as Record<string, unknown> | undefined)?.invoiceMode)) ? 'Chưa có hóa đơn' : <span>{formatMoney(value)} ({record.vatRate}%)</span> },
    { title: 'Tổng tiền', dataIndex: 'amount', key: 'amount', width: 150, render: (value: number) => <span>{formatMoney(value)}</span> },
    { title: 'Đã trả', dataIndex: 'paidAmount', key: 'paidAmount', width: 150, render: (value: number) => <span style={{ color: '#16A34A' }}>{formatMoney(value)}</span> },
    { title: 'Còn phải trả', dataIndex: 'remainingAmount', key: 'remainingAmount', width: 150, render: (value: number) => <span style={{ color: value > 0 ? '#DC2626' : '#16A34A' }}>{formatMoney(value)}</span> },
    { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 140, render: (value: string) => <Tag color={value === 'Đã hủy' ? 'error' : value === 'Đã nhận hàng' ? 'success' : 'warning'}>{value}</Tag> },
    documentPaymentColumn((record) => setPayTarget(record)),
    ledgerPostingColumn('documents', ledgerPosted, (key, title) => setLedgerTarget({ kind: 'documents', key, title }), (record) => record.code),
    {
      title: 'Thao tác',
      key: 'actions',
      width: 196,
      render: (_: unknown, record: FinanceDocument) => {
        const invMode = String((record.terms as Record<string, unknown> | undefined)?.invoiceMode || '');
        const needsInvUpgrade = record.status !== 'Đã hủy' && (invMode === 'without_invoice' || invMode === 'pending_invoice');
        const locked = record.status === 'Đã hủy' || record.paidAmount > 0 || isLedgerPosted(ledgerPosted, 'documents', record.key);
        if (locked && !needsInvUpgrade) return '-';
        return (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'nowrap' }}>
            {needsInvUpgrade && (
              <>
                <Button onClick={() => setAttachInvTarget(record)}>Bổ sung HĐ</Button>
                <Button onClick={() => { setGuidedWizardDoc(record); setGuidedWizardOpen(true); }}>Gắn hướng dẫn</Button>
              </>
            )}
            {!locked && (
              <>
                <Button onClick={() => openEditModal(record)}>Sửa</Button>
                <Button danger onClick={() => { setCancelReason(''); setCancelTarget(record); }}>Hủy</Button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  const openEditModal = (record: FinanceDocument) => {
    setEditingDoc(record);
    setCreatePreset(null);
    setModalOpen(true);
  };

  const openCreateModal = (defaultSubtype?: string) => {
    setEditingDoc(null);
    setCreatePreset({
      subtype: defaultSubtype || (isContracts ? 'Hợp đồng mua' : isInputInvoices ? 'Hóa đơn đầu vào' : 'Đơn mua hàng'),
      documentDate: currentBusinessDate(),
      vatRate: undefined,
    });
    setModalOpen(true);
  };

  useLayoutEffect(() => {
    const sp = new URLSearchParams(location.search || '');
    if (sp.get('openCreate') === '1') {
      openCreateModal();
      sp.delete('openCreate');
      const nextSearch = sp.toString();
      navigate(`${location.pathname}${nextSearch ? `?${nextSearch}` : ''}`, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ marginBottom: 12 }}><ContextualAlertBanner moduleKey="purchasing" /></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <Segmented
          value={viewMode === 'process' ? 'process' : viewMode === 'debt' ? 'debt' : viewMode === 'customs' ? 'customs' : viewMode === 'goods151' ? 'goods151' : isContracts ? 'contracts' : isInputInvoices ? 'invoices' : isCharts ? 'charts' : 'orders'}
          onChange={(val) => {
            const v = String(val);
            if (v === 'process') { setViewMode('process'); navigate('/admin/finance/purchasing/process'); return; }
            if (v === 'debt') { setViewMode('debt'); navigate('/admin/finance/purchasing/debt'); return; }
            if (v === 'customs') { setViewMode('customs'); navigate('/admin/finance/purchasing/customs'); return; }
            if (v === 'goods151') { setViewMode('goods151'); return; }
            setViewMode('list');
            if (v === 'contracts') navigate('/admin/finance/purchasing/contracts');
            else if (v === 'invoices') navigate('/admin/finance/purchasing/input-invoices');
            else if (v === 'charts') navigate('/admin/finance/purchasing/charts');
            else navigate('/admin/finance/purchasing/orders');
          }}
          options={[
            { value: 'process', label: 'Quy trình mua hàng' },
            { value: 'orders', label: 'Chứng từ mua hàng' },
            { value: 'goods151', label: 'Hàng đi đường 151' },
            { value: 'contracts', label: 'Hợp đồng mua' },
            { value: 'invoices', label: 'Hóa đơn đầu vào' },
            { value: 'customs', label: 'Xuất Nhập Khẩu và TTĐB' },
            { value: 'debt', label: 'Đối chiếu công nợ' },
            { value: 'charts', label: 'Biểu đồ' },
          ]}
        />
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <ExportMenuButton
            label="Xuất"
            fileName="Danh_sach_chung_tu_mua_hang"
            title="Danh sách chứng từ mua hàng"
            disabled={filteredData.length === 0}
            getMatrix={() => ({
              headers: ['Số CT', 'Phân loại', 'Ngày CT', 'Nhà cung cấp', 'MST', 'Nội dung', 'Thuế suất (%)', 'Tiền thuế', 'Tổng cộng', 'Đã chi', 'Trạng thái'],
              rows: filteredData.map((d) => [
                d.code, d.subtype, d.documentDate, d.partnerName, d.taxCode || '', d.description || '',
                ...(['without_invoice', 'pending_invoice'].includes(String(d.terms?.invoiceMode))
                  ? ['Chưa có hóa đơn', ''] : [d.vatRate ?? '', d.vatAmount ?? '']), d.amount || 0, d.paidAmount || 0, d.status,
              ]),
            })}
          />
          <Button onClick={() => setLandedCostOpen(true)}>Phân bổ chi phí mua và hàng về chưa có HĐ</Button>
          <Button onClick={() => navigate('/admin/finance/purchasing/requests')}>Đề nghị mua sắm</Button>
          <Button onClick={() => navigate('/admin/finance/purchasing/returns')}>Trả lại hàng mua</Button>
          <Button onClick={() => navigate('/admin/finance/purchasing/discounts')}>Giảm giá hàng mua</Button>
          <HelpGuideButton guideKey="purchasing_orders" />
        </div>
      </div>

      {alertRefreshError && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', marginBottom: 14, borderRadius: 6, background: '#FFFBEB', color: '#B45309', fontSize: 13.5 }}>
          <span>Chưa cập nhật cảnh báo sau khi lưu chứng từ. Không cần lưu lại phiếu mua, chỉ cần tải lại cảnh báo.</span>
          <Button loading={retryingAlerts} onClick={() => void retryAlertsEvaluation()}>Tải lại</Button>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng mua hàng đã ghi nhận</div>
          <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{formatMoney(totalSpend)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đã thanh toán NCC</div>
          <div style={{ fontSize: 22, color: '#16A34A', marginTop: 4 }}>{formatMoney(totalPaid)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Còn phải trả (TK 331)</div>
          <div style={{ fontSize: 22, color: '#DC2626', marginTop: 4 }}>{formatMoney(totalPayable)}</div>
        </div>
      </div>

      {viewMode === 'process' ? (
        <AccountingProcessFlow
          title="Quy trình mua hàng, nhập kho, nhận hóa đơn đầu vào và thanh toán"
          subtitle="Luồng mua hàng, nhập kho, nhận hóa đơn và thanh toán."
          steps={[
            {
              key: 'req',
              stepNo: 1,
              title: 'Đề nghị mua sắm',
              description: 'Phòng ban gửi nhu cầu mua hàng hóa, dịch vụ, thiết bị và trình duyệt.',
              actionLabel: 'Mở Đề nghị mua',
              onClick: () => navigate('/admin/finance/purchasing/requests'),
            },
            {
              key: 'po',
              stepNo: 2,
              title: 'Thêm chứng từ mua',
              description: 'Chọn nhập kho hay không qua kho, thanh toán ngay hay công nợ TK 331, phân bổ chi phí mua.',
              count: validData.length,
              actionLabel: 'Lập chứng từ mua',
              onClick: () => openCreateModal('Đơn mua hàng'),
            },
            {
              key: 'inv',
              stepNo: 3,
              title: 'Kiểm tra hóa đơn đầu vào',
              description: 'Đối chiếu số hóa đơn, ký hiệu, MST NCC và ngưỡng thanh toán chuyển khoản 5 triệu.',
              count: validData.filter((d) => d.subtype === 'Hóa đơn đầu vào').length,
              actionLabel: 'Nhập hóa đơn đầu vào',
              onClick: () => openCreateModal('Hóa đơn đầu vào'),
            },
            {
              key: 'pay',
              stepNo: 4,
              title: 'Chi tiền thanh toán NCC',
              description: 'Lập ủy nhiệm chi hoặc phiếu chi theo từng hóa đơn để đủ chứng từ khấu trừ VAT.',
              actionLabel: 'Mở Thu, chi tiền',
              onClick: () => navigate('/admin/finance/cash/transactions'),
            },
            {
              key: 'tax',
              stepNo: 5,
              title: 'Khấu trừ VAT và Sổ cái',
              description: 'Tổng hợp TK 1331 đủ điều kiện khấu trừ lên tờ khai 01/GTGT và đối chiếu TK 331.',
              actionLabel: 'Mở Khai thuế',
              onClick: () => navigate('/admin/finance/tax/declaration'),
            },
          ]}
          masterLinks={[
            { label: 'Nhà cung cấp (CRM)', path: '/admin/crm/suppliers' },
            { label: 'Danh mục hàng hóa', path: '/admin/finance/inventory/catalog' },
            { label: 'NCC rủi ro về thuế', path: '/admin/finance/tax/risky' },
            { label: 'Thuế nhà thầu (NTNN)', path: '/admin/finance/tax/contractor' },
          ]}
          reportLinks={[
            { label: 'Đối chiếu sổ cái', path: '/admin/finance/general/ledger?tab=reconcile' },
            { label: 'Sổ kho nhập xuất tồn', path: '/admin/finance/inventory/reports' },
            { label: 'Khai thuế GTGT', path: '/admin/finance/tax/declaration' },
          ]}
        />
      ) : viewMode === 'goods151' ? (
        <GoodsInTransit151Panel />
      ) : viewMode === 'customs' ? (
        <CustomsImportExportPanel />
      ) : viewMode === 'debt' ? (
        <DebtReconciliationPanel side="payable" documents={data} loading={loading} error={error} onReload={loadData} />
      ) : isInputInvoices ? (
        <InputEInvoicePanel />
      ) : isCharts ? (
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
          <h3 style={{ margin: '0 0 14px', fontSize: 16 }}>Cơ cấu chi phí mua hàng theo chứng từ đã lưu</h3>
          {bySubtype.length ? bySubtype.map((item) => {
            const percent = totalSpend > 0 ? Math.round((item.amount / totalSpend) * 1000) / 10 : 0;
            return (
              <div key={item.name} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 14, marginBottom: 4, fontSize: 13 }}>
                  <span>{item.name}</span>
                  <span style={{ color: '#009688' }}>{formatMoney(item.amount)} ({percent}%)</span>
                </div>
                <Progress percent={percent} strokeColor="#009688" showInfo={false} />
              </div>
            );
          }) : <div style={{ color: 'var(--text-muted, #64748B)' }}>Chưa có chứng từ mua hàng để phân tích.</div>}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <Input
              prefix={<SearchOutlined style={{ color: '#bbb' }} />}
              placeholder="Tìm mã chứng từ, nhà cung cấp, nội dung..."
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              style={{ width: 340, borderRadius: 6 }}
              allowClear
            />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Làm mới</Button>
              <Button onClick={() => { setGuidedWizardDoc(null); setGuidedWizardOpen(true); }}>Thêm có hướng dẫn</Button>
              <Button
                type="primary"
                icon={<PlusOutlined />}
                onClick={() => openCreateModal()}
                style={{ backgroundColor: '#009688', borderColor: '#009688' }}
              >
                Thêm chứng từ mua
              </Button>
            </div>
          </div>

          <div className="transparent-table-card">
            <KTable dataSource={filteredData} columns={columns} loading={loading} enableExport={false} pagination={{ pageSize: 10 }} locale={{ emptyText: 'Chưa có chứng từ mua hàng.' }} />
          </div>
        </div>
      )}

      <DocumentLinesModal document={linesTarget} onClose={() => setLinesTarget(null)} />
      <DocumentPaymentModal target={payTarget} onClose={() => setPayTarget(null)} onPaid={() => void loadData()} />
      <LedgerPostingModal target={ledgerTarget} onClose={() => setLedgerTarget(null)} onPosted={() => void reloadLedgerPostings()} />
      <PurchaseVoucherModal
        open={modalOpen}
        editingDoc={editingDoc}
        initialPreset={createPreset}
        paymentAccounts={paymentAccounts}
        onCancel={() => { setModalOpen(false); setEditingDoc(null); setCreatePreset(null); }}
        onSaved={() => {
          void loadData();
          void reloadLedgerPostings();
        }}
      />
      <GuidedPurchaseWizardModal
        open={guidedWizardOpen}
        existingDocument={guidedWizardDoc}
        onCancel={() => { setGuidedWizardOpen(false); setGuidedWizardDoc(null); }}
        onSaved={() => {
          void loadData();
          void reloadLedgerPostings();
        }}
      />
      <InputEInvoiceCreateModal
        open={Boolean(attachInvTarget)}
        purchaseDocumentId={attachInvTarget?.key}
        purchaseDocumentCode={attachInvTarget?.code}
        sourceHeadline={attachInvTarget ? `${attachInvTarget.code} - ${attachInvTarget.partnerName} - ${formatMoney(attachInvTarget.amount)}` : undefined}
        initialPreset={attachInvTarget ? {
          invoiceDate: attachInvTarget.documentDate,
          sellerName: attachInvTarget.partnerName,
          sellerTaxCode: attachInvTarget.taxCode || '',
          // Do not pre-fill gross document amount as pre-tax subtotal (prevents double VAT).
          subtotalAmount: undefined,
          grossHintAmount: attachInvTarget.amount,
          vatRate: undefined,
          paymentMethod: 'CK',
          expenseAccount: String((attachInvTarget.terms as Record<string, unknown> | undefined)?.expenseAccount || '6427'),
          notes: attachInvTarget.description || `Bổ sung HĐ cho ${attachInvTarget.code}`,
        } : undefined}
        onCancel={() => setAttachInvTarget(null)}
        onSaved={() => {
          setAttachInvTarget(null);
          void loadData();
          void reloadLedgerPostings();
        }}
      />
      <Modal
        title={`Hủy chứng từ ${cancelTarget?.code || ''}`}
        open={Boolean(cancelTarget)}
        onCancel={() => !saving && setCancelTarget(null)}
        onOk={async () => {
          if (!cancelTarget || !cancelReason.trim()) {
            message.error('Nhập lý do hủy chứng từ.');
            return;
          }
          setSaving(true);
          try {
            await financeDocumentsApi.cancel(cancelTarget.key, cancelReason.trim());
            message.success(`Đã hủy chứng từ ${cancelTarget.code}.`);
            setCancelTarget(null);
            await loadData();
          } catch (err: any) {
            message.error(err?.response?.data?.message || 'Không thể hủy chứng từ.');
          } finally {
            setSaving(false);
          }
        }}
        okText="Xác nhận hủy"
        okButtonProps={{ danger: true }}
        confirmLoading={saving}
      >
        <div style={{ marginBottom: 10 }}>Chứng từ {cancelTarget?.code} ({cancelTarget?.partnerName}) sẽ chuyển sang trạng thái Đã hủy và lưu lịch sử kiểm toán.</div>
        <Input.TextArea rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Nhập lý do hủy chứng từ..." />
      </Modal>
      <GrniLandedCostModal open={landedCostOpen} onClose={() => setLandedCostOpen(false)} onPosted={() => void loadData()} />
    </div>
  );
};

export const PurchasingModule: React.FC = () => {
  const location = useLocation();
  const currentPath = location.pathname.replace(/^\/admin/, '');
  if (currentPath === '/finance/purchasing/requests') return <PurchaseRequestsModule />;
  if (currentPath === '/finance/purchasing/returns') return <TradeAdjustmentsModule side="purchase" kind="return" />;
  if (currentPath === '/finance/purchasing/discounts') return <TradeAdjustmentsModule side="purchase" kind="discount" />;
  return <PurchasingDocumentsModule />;
};
