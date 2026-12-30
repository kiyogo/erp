import React, { useEffect, useRef, useState } from 'react';
import { UploadOutlined, CheckCircleOutlined, ReloadOutlined, DownloadOutlined, CameraOutlined } from '@ant-design/icons';
import { Alert, Button, DatePicker, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { financeDocumentsApi, type FinanceDocument } from '../../api/endpoints';
import { extractInvoiceFieldsFromPdfFile } from '../../utils/invoicePdfParser';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { todayVietnamIso } from '../../utils/vnDate';
import { RustDiagnosticCard, type RustDiagnosticItem } from '../../components/common/RustDiagnosticCard';
import { PhoneCameraHandoffModal } from '../../components/common/PhoneCameraHandoffModal';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number | null | undefined) => `${Math.round(Number(v || 0)).toLocaleString('vi-VN')} đ`;

type WizardStep =
  | 'practice_home'
  | 'waiting_doc_overview'
  | 'has_invoice'
  | 'invoice_preview'
  | 'mismatch_compare'
  | 'payment_tranches'
  | 'who_seller'
  | 'seller_used_asset'
  | 'other_case'
  | 'branch_summary'
  | 'draft_saved'
  | 'attached_done'
  | 'network_unknown'
  | 'draft_found';

type InvoiceAnswer = 'xml' | 'pdf' | 'later' | 'none' | 'unknown';
type SellerType = 'personal_asset' | 'not_issued' | 'household_business' | 'import_foreign' | 'employee_proxy' | 'direct_producer' | 'unknown';
type UsedAssetAnswer = 'yes' | 'no' | 'unknown';

interface PaymentTranche {
  id: string;
  code: string;
  date: string;
  amount: number;
  method: string;
  reference: string;
}

interface MatchedCandidate {
  id: string;
  code: string;
  partnerName: string;
  taxCode: string;
  description: string;
  documentDate: string;
  status: string;
  amount: number;
  paidAmount: number;
  remainingAmount: number;
  payments: PaymentTranche[];
}

export interface GuidedPurchaseWizardModalProps {
  open: boolean;
  existingDocument?: FinanceDocument | null;
  initialFile?: File | null;
  practiceMode?: boolean;
  onCancel: () => void;
  onSaved?: (doc?: FinanceDocument) => void;
}

const OPTION_BTN_STYLE: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  justifyContent: 'center',
  width: '100%',
  padding: '12px 14px',
  borderRadius: 6,
  border: '1px solid var(--border-color, #E2E8F0)',
  background: 'var(--bg-surface, #FFFFFF)',
  cursor: 'pointer',
  textAlign: 'left',
  gap: 2,
};

export const GuidedPurchaseWizardModal: React.FC<GuidedPurchaseWizardModalProps> = ({
  open,
  existingDocument = null,
  initialFile = null,
  practiceMode = false,
  onCancel,
  onSaved,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<WizardStep>(practiceMode ? 'practice_home' : 'has_invoice');
  const [phoneCaptureOpen, setPhoneCaptureOpen] = useState(false);
  const [phonePhotos, setPhonePhotos] = useState<Array<{ id: string; fileName: string; fileSize: number }>>([]);
  const [prevStepForTranches, setPrevStepForTranches] = useState<WizardStep>('invoice_preview');
  const [invoiceAnswer, setInvoiceAnswer] = useState<InvoiceAnswer>('unknown');
  const [sellerType, setSellerType] = useState<SellerType>('unknown');
  const [sellerUsedAsset, setSellerUsedAsset] = useState<UsedAssetAnswer>('unknown');
  const [goodsReceived, setGoodsReceived] = useState(false);
  const [paid, setPaid] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'CK' | 'TM' | 'unknown'>('unknown');
  const [keepCashFactual, setKeepCashFactual] = useState(false);

  const [partnerName, setPartnerName] = useState('');
  const [taxCode, setTaxCode] = useState('');
  const [description, setDescription] = useState('');
  const [documentDate, setDocumentDate] = useState(() => todayVietnamIso());
  const [invoiceDueDate, setInvoiceDueDate] = useState('');
  const [sellerIdNumber, setSellerIdNumber] = useState('');
  const [sellerAddress, setSellerAddress] = useState('');
  const [assetSerialNumber, setAssetSerialNumber] = useState('');
  const [amountText, setAmountText] = useState('');
  const [subtotalText, setSubtotalText] = useState('');
  const [vatText, setVatText] = useState('');
  const [vatRateNum, setVatRateNum] = useState<number>(8);
  const [grossInvoiceText, setGrossInvoiceText] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceSeries, setInvoiceSeries] = useState('');
  const [cqtCode, setCqtCode] = useState('');
  const [pickedFileName, setPickedFileName] = useState('');
  const [previousSubtotalSnapshot, setPreviousSubtotalSnapshot] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const [parsing, setParsing] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [evaluation, setEvaluation] = useState<any>(null);
  const [selectedAttachDoc, setSelectedAttachDoc] = useState<MatchedCandidate | null>(null);
  const [tranches, setTranches] = useState<PaymentTranche[]>([]);
  const [tranchesSummary, setTranchesSummary] = useState<{ totalAmount: number; totalPaid: number; remainingAmount: number } | null>(null);
  const [attachDryRun, setAttachDryRun] = useState<any>(null);
  const [savedDocResult, setSavedDocResult] = useState<any>(null);
  const [requestKey, setRequestKey] = useState('');
  const [recoveryResult, setRecoveryResult] = useState<any>(null);

  const resetWizard = (doc: FinanceDocument | null) => {
    setRequestKey(crypto.randomUUID());
    setRecoveryResult(null);
    setEvaluation(null);
    setPickedFileName('');
    setPreviousSubtotalSnapshot(null);
    setKeepCashFactual(false);
    setSelectedAttachDoc(null);
    setAttachDryRun(null);
    setSavedDocResult(null);
    setTranches([]);
    setTranchesSummary(null);
    setInvoiceDueDate('');
    setSellerIdNumber('');
    setSellerAddress('');
    setAssetSerialNumber('');
    setCqtCode('');
    setVatRateNum(8);
    setPhonePhotos([]);
    setPhoneCaptureOpen(false);
    if (practiceMode) {
      setPartnerName('Máy tính A');
      setTaxCode('0101234567');
      setDescription('Máy chủ cũ (dữ liệu tập thử)');
      setDocumentDate(todayVietnamIso());
      setAmountText('5400000');
      setSubtotalText('5000000');
      setVatText('400000');
      setGrossInvoiceText('5400000');
      setInvoiceNumber('0084');
      setInvoiceSeries('C26TAA');
      setGoodsReceived(true);
      setPaid(true);
      setPaymentMethod('CK');
      setInvoiceAnswer('unknown');
      setSellerType('unknown');
      setSellerUsedAsset('unknown');
      setStep('practice_home');
      return;
    }
    if (doc) {
      setPartnerName(doc.partnerName || '');
      setTaxCode(doc.taxCode || '');
      setDescription(doc.description || '');
      setDocumentDate(doc.documentDate || todayVietnamIso());
      setAmountText(String(Math.round(Number(doc.amount || 0))));
      setGoodsReceived(doc.status === 'Đã nhận hàng');
      setPaid(Number(doc.paidAmount || 0) >= Number(doc.amount || 0) && Number(doc.amount || 0) > 0);
      setInvoiceAnswer('unknown');
      setSellerType('unknown');
      setSellerUsedAsset('unknown');
      setStep('waiting_doc_overview');
      void financeDocumentsApi.getPaymentTranches(doc.key)
        .then(({ data }) => {
          setTranches(data.tranches || []);
          setTranchesSummary({ totalAmount: data.totalAmount, totalPaid: data.totalPaid, remainingAmount: data.remainingAmount });
        })
        .catch(() => {
          setTranchesSummary({ totalAmount: Math.round(Number(doc.amount || 0)), totalPaid: Math.round(Number(doc.paidAmount || 0)), remainingAmount: Math.max(0, Math.round(Number(doc.amount || 0)) - Math.round(Number(doc.paidAmount || 0))) });
        });
    } else {
      setPartnerName('');
      setTaxCode('');
      setDescription('');
      setDocumentDate(todayVietnamIso());
      setAmountText('');
      setSubtotalText('');
      setVatText('');
      setGrossInvoiceText('');
      setInvoiceNumber('');
      setInvoiceSeries('');
      setGoodsReceived(false);
      setPaid(false);
      setPaymentMethod('unknown');
      setInvoiceAnswer('unknown');
      setSellerType('unknown');
      setSellerUsedAsset('unknown');
      setStep('has_invoice');
    }
  };

  useEffect(() => {
    if (!open) return;
    resetWizard(existingDocument);
  }, [open, existingDocument]);

  useEffect(() => {
    if (!open || !initialFile) return;
    const kind: 'xml' | 'pdf' = /\.xml$/i.test(initialFile.name) ? 'xml' : 'pdf';
    void processPickedFile(initialFile, kind);
  }, [open, initialFile]);

  const runEvaluation = async (override: Partial<Record<string, any>> = {}) => {
    setEvaluating(true);
    try {
      const payload = {
        invoiceAnswer,
        sellerType,
        sellerUsedAsset,
        goodsReceived,
        paid,
        paymentMethod: keepCashFactual ? 'TM' : (paymentMethod === 'unknown' ? '' : paymentMethod),
        partnerName,
        taxCode,
        description,
        sellerIdNumber,
        sellerAddress,
        assetSerialNumber,
        documentDate,
        amount: Math.round(Number(amountText || 0)),
        subtotalAmount: subtotalText !== '' ? Math.round(Number(subtotalText)) : undefined,
        vatAmount: vatText !== '' ? Math.round(Number(vatText)) : 0,
        grossInvoiceAmount: grossInvoiceText !== '' ? Math.round(Number(grossInvoiceText)) : undefined,
        excludeDocId: existingDocument?.key,
        ...override,
      };
      const { data } = await financeDocumentsApi.evaluatePurchaseDecision(payload);
      setEvaluation(data);
      if (!existingDocument && data?.autoSelectedCandidate) {
        setSelectedAttachDoc(data.autoSelectedCandidate);
        setTranches(data.autoSelectedCandidate.payments || []);
        setTranchesSummary({
          totalAmount: data.autoSelectedCandidate.amount,
          totalPaid: data.autoSelectedCandidate.paidAmount,
          remainingAmount: data.autoSelectedCandidate.remainingAmount,
        });
      }
      return data;
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không kiểm tra được điều kiện hồ sơ.');
      return null;
    } finally {
      setEvaluating(false);
    }
  };

  const processPickedFile = async (file: File, kind: 'xml' | 'pdf') => {
    setParsing(true);
    setInvoiceAnswer(kind);
    setAttachDryRun(null);
    try {
      let parsed: Record<string, any> | null = null;
      if (kind === 'xml' || /\.xml$/i.test(file.name)) {
        const txt = await file.text();
        const doc = new DOMParser().parseFromString(txt, 'text/xml');
        const tag = (n: string) => doc.getElementsByTagName(n)[0]?.textContent?.trim() || '';
        const nBan = doc.getElementsByTagName('NBan')[0];
        const sub = Math.round(Number((tag('TgTCThue') || '0').replace(/,/g, '')));
        const vat = Math.round(Number((tag('TgTThue') || '0').replace(/,/g, '')));
        const tot = Math.round(Number((tag('TgTTTBSo') || String(sub + vat)).replace(/,/g, '')));
        const rawRate = (doc.getElementsByTagName('TSuat')[0]?.textContent || '').trim().toUpperCase();
        const parsedRate = rawRate === 'KCT' ? -2 : rawRate === 'KKKNT' ? -1 : Number(rawRate.replace('%', '').replace(',', '.'));
        parsed = {
          invoiceSeries: tag('KHHDon'),
          invoiceNumber: tag('SHDon'),
          invoiceDate: tag('NLap').slice(0, 10),
          cqtCode: tag('MCCQT'),
          sellerName: nBan?.getElementsByTagName('Ten')[0]?.textContent?.trim() || '',
          sellerTaxCode: nBan?.getElementsByTagName('MST')[0]?.textContent?.trim() || '',
          subtotalAmount: sub > 0 ? sub : undefined,
          vatAmount: vat,
          vatRate: Number.isFinite(parsedRate) ? parsedRate : (sub > 0 && vat > 0 ? Math.round((vat * 100) / sub) : 0),
          totalAmount: tot > 0 ? tot : undefined,
        };
      } else {
        parsed = await extractInvoiceFieldsFromPdfFile(file).catch(() => null);
      }
      setPickedFileName(file.name);
      if (parsed?.invoiceSeries) setInvoiceSeries(parsed.invoiceSeries);
      if (parsed?.invoiceNumber) setInvoiceNumber(parsed.invoiceNumber);
      if (parsed?.invoiceDate) setDocumentDate(parsed.invoiceDate);
      if (parsed?.cqtCode) setCqtCode(parsed.cqtCode);
      if (parsed?.sellerName) setPartnerName(parsed.sellerName);
      if (parsed?.sellerTaxCode) setTaxCode(parsed.sellerTaxCode);
      const docGross = Number(parsed?.totalAmount || existingDocument?.amount || amountText || 0);
      if (docGross > 0) {
        setGrossInvoiceText(String(Math.round(docGross)));
        if (!amountText) setAmountText(String(Math.round(docGross)));
      }
      const subVal = parsed?.subtotalAmount && parsed.subtotalAmount > 0
        ? Math.round(parsed.subtotalAmount)
        : Math.round(Number(subtotalText || 0));
      const vatVal = parsed?.vatAmount !== undefined
        ? Math.round(Number(parsed.vatAmount || 0))
        : Math.round(Number(vatText || 0));
      if (subVal > 0) setSubtotalText(String(subVal));
      if (parsed?.vatAmount !== undefined) setVatText(String(vatVal));
      if (parsed?.vatRate !== undefined && Number.isFinite(Number(parsed.vatRate))) {
        setVatRateNum(Number(parsed.vatRate));
      } else if (subVal > 0 && vatVal > 0) {
        setVatRateNum(Math.round((vatVal * 100) / subVal));
      }
      if (parsed?.incompleteRead) {
        message.warning(`Tệp có trang ảnh chưa đọc hết chữ (${parsed.scannedPages?.join(', ')}). Vui lòng đối chiếu bản gốc.`);
      }
      const totVal = Math.round(Number(parsed?.totalAmount || docGross || 0));
      if (subVal > 0 && vatVal > 0 && totVal > 0 && subVal === totVal) {
        setStep('mismatch_compare');
      } else {
        setStep('invoice_preview');
      }
      await runEvaluation({
        invoiceAnswer: kind,
        partnerName: parsed?.sellerName || partnerName,
        taxCode: parsed?.sellerTaxCode || taxCode,
        documentDate: parsed?.invoiceDate || documentDate,
        amount: totVal || Math.round(Number(amountText || 0)),
        subtotalAmount: subVal > 0 ? subVal : undefined,
        vatAmount: vatVal,
        grossInvoiceAmount: totVal > 0 ? totVal : undefined,
      });
    } catch {
      message.error(`Không đọc được tệp ${file.name}. Bạn vẫn có thể giữ nháp để kiểm tra lại.`);
    } finally {
      setParsing(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>, kind: 'xml' | 'pdf') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processPickedFile(file, kind);
  };

  const handleDropFile = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const kind: 'xml' | 'pdf' = /\.xml$/i.test(file.name) ? 'xml' : 'pdf';
    void processPickedFile(file, kind);
  };

  const attachTargetId = existingDocument?.key || selectedAttachDoc?.id || '';
  const attachTargetCode = existingDocument?.code || selectedAttachDoc?.code || '';

  const buildAttachPayload = (dryRun: boolean) => {
    const sub = Math.round(Number(subtotalText || 0));
    const vat = Math.round(Number(vatText || 0));
    const tot = Math.round(Number(grossInvoiceText || (sub + vat)));
    return {
      templateCode: '1',
      invoiceSeries: invoiceSeries.trim(),
      invoiceNumber: invoiceNumber.trim(),
      invoiceDate: documentDate,
      cqtCode: cqtCode.trim(),
      sellerTaxCode: taxCode.trim(),
      sellerName: partnerName.trim() || existingDocument?.partnerName || selectedAttachDoc?.partnerName || '',
      paymentMethod: keepCashFactual ? 'TM' : (paymentMethod === 'unknown' ? 'CK' : paymentMethod),
      subtotalAmount: sub > 0 ? sub : Math.max(0, tot - vat),
      vatRate: vat > 0 ? vatRateNum : 0,
      vatAmount: vat,
      totalAmount: tot,
      expenseAccount: '6427',
      notes: description.trim() || `Bổ sung HĐ từ luồng hướng dẫn (${pickedFileName || 'nhập tay'})`,
      dryRun,
    };
  };

  const handleAttachPreview = async () => {
    if (!attachTargetId) return;
    if (!invoiceNumber.trim()) {
      message.warning('Nhập số hóa đơn trước khi xem trước gắn phiếu.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await financeDocumentsApi.attachInvoice(attachTargetId, buildAttachPayload(true));
      setAttachDryRun(data);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xem trước được gắn hóa đơn.');
    } finally {
      setSaving(false);
    }
  };

  const handleAttachToExisting = async () => {
    if (practiceMode) {
      setSavedDocResult({ document: { code: 'MH-052 (mẫu)' }, practiceOnly: true });
      setStep('attached_done');
      return;
    }
    if (!attachTargetId) return;
    if (!invoiceNumber.trim()) {
      message.warning('Nhập số hóa đơn trước khi gắn vào phiếu.');
      return;
    }
    setSaving(true);
    try {
      const { data } = await financeDocumentsApi.attachInvoice(attachTargetId, buildAttachPayload(false));
      setSavedDocResult(data);
      setStep('attached_done');
      onSaved?.(data?.document);
    } catch (err: any) {
      if (!err?.response) {
        setStep('network_unknown');
        return;
      }
      message.error(err?.response?.data?.message || 'Chưa gắn được hóa đơn vào phiếu.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    if (practiceMode) {
      setSavedDocResult({ document: { code: 'MH-052 (mẫu)' }, practiceOnly: true });
      setStep('draft_saved');
      return;
    }
    const cleanPartner = partnerName.trim() || 'Chưa rõ người bán';
    const cleanAmount = Math.round(Number(amountText || grossInvoiceText || (Number(subtotalText || 0) + Number(vatText || 0)) || 0));
    if (!(cleanAmount > 0)) {
      message.warning('Nhập số tiền mua hàng lớn hơn 0 trước khi lưu nháp.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        documentType: 'purchase' as const,
        subtype: 'Đơn mua hàng',
        partnerName: cleanPartner,
        taxCode: taxCode.trim(),
        description: description.trim() || (pickedFileName ? `Phiếu mua từ ${pickedFileName}` : 'Phiếu mua hàng nháp'),
        amount: cleanAmount,
        paidAmount: 0,
        documentDate,
        dueDate: invoiceDueDate || documentDate,
        status: 'Nháp',
        vatRate: 0,
        vatAmount: 0,
        requestKey,
        terms: {
          invoiceMode: invoiceAnswer === 'later' ? 'pending_invoice' : (invoiceAnswer === 'none' || invoiceAnswer === 'unknown' ? 'without_invoice' : 'with_invoice'),
          invoiceAbsenceReason: invoiceAnswer === 'none' ? sellerType : '',
          sellerUsedAsset: sellerType === 'personal_asset' ? sellerUsedAsset : '',
          invoiceNo: invoiceNumber,
          invoiceSymbol: invoiceSeries,
          invoiceDueDate: invoiceDueDate || undefined,
          sellerIdNumber: sellerIdNumber.trim() || undefined,
          sellerAddress: sellerAddress.trim() || undefined,
          assetSerialNumber: assetSerialNumber.trim() || undefined,
          keepCashFactual,
          requestKey,
        },
      };
      const res = await financeDocumentsApi.create(payload);
      setSavedDocResult(res.data);
      setStep('draft_saved');
      onSaved?.(res.data?.document);
    } catch (err: any) {
      if (!err?.response) {
        setStep('network_unknown');
        return;
      }
      message.error(err?.response?.data?.message || 'Chưa lưu được bản nháp.');
    } finally {
      setSaving(false);
    }
  };

  const handleCheckRecovery = async () => {
    if (practiceMode) {
      setRecoveryResult({
        found: true,
        document: { code: 'MH-052 (mẫu)' },
        draftCount: 1,
        duplicateInvoiceCount: 0,
        glPostingCount: 0,
      });
      setStep('draft_found');
      return;
    }
    setSaving(true);
    try {
      const { data } = await financeDocumentsApi.findByRequestKey(requestKey);
      setRecoveryResult(data);
      if (data.found) {
        setStep('draft_found');
      } else {
        message.info('Máy chủ chưa ghi nhận bản nháp này. Bạn có thể bấm Lưu nháp lại bằng cùng mã thao tác.');
        setStep('branch_summary');
      }
    } catch {
      message.error('Vẫn chưa kết nối được máy chủ. Bản nhập vẫn được giữ nguyên trên máy.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportList02Draft = () => {
    const draft = evaluation?.list02TndnDraft;
    if (!draft) return;
    const rows = [
      ['MẪU 02/TNDN - BẢNG KÊ THU MUA HÀNG HÓA, DỊCH VỤ KHÔNG CÓ HÓA ĐƠN (DỰ THẢO CHỜ KẾ TOÁN DUYỆT)'],
      ['Căn cứ pháp lý', draft.legalBasis],
      ['Doanh nghiệp', draft.companyName || 'Chưa cập nhật', 'MST', draft.companyTaxCode || 'Chưa cập nhật'],
      [],
      ['Ngày mua', 'Người bán', 'Địa chỉ', 'Số định danh (đã che)', 'Tên hàng hóa, tài sản', 'Số sê-ri', 'Số lượng', 'Đơn giá', 'Thành tiền', 'Thuế GTGT khấu trừ', 'Tình trạng chứng từ trả tiền'],
      [
        draft.purchaseDate,
        draft.sellerName || partnerName,
        draft.sellerAddress || sellerAddress,
        draft.sellerIdMasked || '-',
        draft.itemName || description,
        draft.assetSerialNumber || assetSerialNumber,
        draft.quantity,
        draft.unitPrice,
        draft.totalAmount,
        0,
        draft.paymentProofStatus,
      ],
    ];
    downloadFile(`du_thao_02_tndn_${draft.purchaseDate || todayVietnamIso()}.xlsx`, generateValidXlsxBlob(rows));
    message.success('Đã tải dự thảo Bảng kê 02/TNDN để kế toán kiểm tra.');
  };

  const handleDiagnosticAction = (act: { id: string; label: string; value?: unknown }) => {
    if (act.id === 'use_expected_subtotal' && act.value != null) {
      setPreviousSubtotalSnapshot(subtotalText);
      setSubtotalText(String(act.value));
      setStep('invoice_preview');
      void runEvaluation({ subtotalAmount: Number(act.value) });
    } else if (act.id === 'keep_cash_factual') {
      setKeepCashFactual(true);
      setPaymentMethod('TM');
      message.info('Đã giữ nguyên sự thật chi tiền mặt và đánh dấu chưa đề nghị khấu trừ GTGT.');
    } else if (act.id === 'attach_bank_proof') {
      setKeepCashFactual(false);
      setPaymentMethod('CK');
      void runEvaluation({ paymentMethod: 'CK' });
    } else if (act.id === 'save_draft_for_review') {
      void handleSaveDraft();
    }
  };

  const expectedSub = Number(grossInvoiceText || 0) > 0 && Number(vatText || 0) > 0
    ? Math.max(0, Math.round(Number(grossInvoiceText)) - Math.round(Number(vatText)))
    : null;
  const currentTotalCalc = Math.round(Number(subtotalText || 0)) + Math.round(Number(vatText || 0));
  const diffCalc = grossInvoiceText ? currentTotalCalc - Math.round(Number(grossInvoiceText)) : 0;
  const matchedList: MatchedCandidate[] = Array.isArray(evaluation?.matchedCandidates) ? evaluation.matchedCandidates : [];

  const launchPracticeScenario = (scenario: 'mismatch_308' | 'waiting_052' | 'network_drop' | 'new_purchase') => {
    setPreviousSubtotalSnapshot(null);
    if (scenario === 'mismatch_308') {
      setPartnerName('Máy tính A');
      setDescription('Máy chủ cũ (MH-308)');
      setInvoiceNumber('0084');
      setInvoiceSeries('C26TAA');
      setPickedFileName('0084_scan.pdf');
      setGrossInvoiceText('5400000');
      setSubtotalText('5400000');
      setVatText('432000');
      setAmountText('5400000');
      setInvoiceAnswer('pdf');
      setStep('mismatch_compare');
      return;
    }
    if (scenario === 'waiting_052') {
      setPartnerName('Máy tính A');
      setDescription('Máy chủ cũ (MH-052)');
      setInvoiceNumber('0084');
      setInvoiceSeries('C26TAA');
      setPickedFileName('0084.xml');
      setGrossInvoiceText('5400000');
      setSubtotalText('5000000');
      setVatText('400000');
      setAmountText('5400000');
      setTranches([
        { id: 'p1', code: 'PCNH-M01', date: todayVietnamIso(), amount: 2000000, method: 'Chuyển khoản ngân hàng', reference: 'Lần 1' },
        { id: 'p2', code: 'PCNH-M02', date: todayVietnamIso(), amount: 3400000, method: 'Chuyển khoản ngân hàng', reference: 'Lần 2' },
      ]);
      setTranchesSummary({ totalAmount: 5400000, totalPaid: 5400000, remainingAmount: 0 });
      setInvoiceAnswer('xml');
      setStep('invoice_preview');
      return;
    }
    if (scenario === 'network_drop') {
      setPartnerName('Máy tính A');
      setPickedFileName('0084.xml');
      setAmountText('5400000');
      setStep('network_unknown');
      return;
    }
    setPartnerName('Máy tính A');
    setDescription('Máy chủ cũ');
    setAmountText('5400000');
    setPickedFileName('');
    setStep('has_invoice');
  };

  return (
    <Modal
      title={practiceMode ? 'Thử với mẫu - Không ghi vào sổ thật' : (existingDocument ? `Phiếu mua ${existingDocument.code}` : 'Thêm phiếu mua có hướng dẫn')}
      open={open}
      onCancel={() => !saving && onCancel()}
      footer={null}
      width={660}
      destroyOnClose
    >
      <input
        ref={fileRef}
        type="file"
        accept=".xml,.pdf,.png,.jpg,.jpeg,.webp"
        style={{ display: 'none' }}
        onChange={(e) => void handleFileSelected(e, invoiceAnswer === 'xml' ? 'xml' : 'pdf')}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
        {practiceMode && (
          <div style={{ padding: '8px 12px', borderRadius: 6, background: '#F0FDFA', color: '#0F766E', fontSize: 12.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>BẢN BẤM THỬ - Dữ liệu mẫu - Thoát là bỏ mẫu, không ghi vào sổ thật</span>
            {step !== 'practice_home' && (
              <Button onClick={() => setStep('practice_home')}>Về màn hình thử</Button>
            )}
          </div>
        )}

        {step === 'practice_home' && practiceMode && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Chọn tình huống bấm thử</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Thử từng luồng mua hàng của KiyoERP mà không chạm vào sổ sách thật. Thoát ra là xóa sạch bản tập.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => launchPracticeScenario('mismatch_308')}>
                <span style={{ fontSize: 14, color: '#B91C1C' }}>Lệch 432.000 đ (MH-308)</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Bản đọc thử dùng nhầm 5.400.000 đ đã gồm thuế làm tiền trước thuế - So đúng 1 ô</span>
              </button>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => launchPracticeScenario('waiting_052')}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Đợi hóa đơn (MH-052 - Máy chủ đã nhận)</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Gắn hóa đơn về sau, giữ nguyên 2 lần trả 2.000.000 đ và 3.400.000 đ, không chi thêm</span>
              </button>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => launchPracticeScenario('network_drop')}>
                <span style={{ fontSize: 14, color: '#0F766E' }}>Thử mất mạng khi lưu</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Xem cách tra lại kết quả bằng mã thao tác cũ để tránh tạo phiếu hoặc hóa đơn trùng</span>
              </button>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => launchPracticeScenario('new_purchase')}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Thêm phiếu mua (11 nhánh có hoặc không hóa đơn)</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Thử mua máy chủ cũ từ cá nhân, cửa hàng, hộ kinh doanh, nhập khẩu hoặc nhân viên mua hộ</span>
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button onClick={onCancel}>Thoát bản tập thử</Button>
            </div>
          </>
        )}

        {!['practice_home', 'waiting_doc_overview', 'has_invoice', 'network_unknown', 'draft_found', 'draft_saved', 'attached_done'].includes(step) && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <Button onClick={() => setStep(existingDocument ? 'waiting_doc_overview' : 'has_invoice')}>Chọn lại</Button>
            {pickedFileName && <Tag color="cyan">{pickedFileName}</Tag>}
          </div>
        )}

        {step === 'waiting_doc_overview' && existingDocument && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Đợi hóa đơn</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              {existingDocument.code} đã có thông tin giao nhận và thanh toán. Khi bên bán gửi tệp, gắn thẳng vào phiếu này để không tạo thêm phiếu hay chi thêm tiền.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 13.5, color: '#0F172A' }}>
              <div>Người bán: {existingDocument.partnerName}</div>
              <div>Tổng tiền: {money(existingDocument.amount)}</div>
              <div>Trạng thái hàng: {existingDocument.status}</div>
              <div>Đã trả: {money(tranchesSummary?.totalPaid ?? existingDocument.paidAmount)} ({tranches.length} lần)</div>
              <div>Còn phải trả: {money(tranchesSummary?.remainingAmount ?? Math.max(0, Number(existingDocument.amount || 0) - Number(existingDocument.paidAmount || 0)))}</div>
              <div>Ngày chứng từ: {existingDocument.documentDate}</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Button onClick={() => { setPrevStepForTranches('waiting_doc_overview'); setStep('payment_tranches'); }}>
                Xem các lần chuyển tiền ({tranches.length})
              </Button>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button onClick={() => setStep('has_invoice')}>Chọn nhánh khác</Button>
                <Button type="primary" style={PRIMARY_BTN} icon={<UploadOutlined />} onClick={() => { setInvoiceAnswer('xml'); fileRef.current?.click(); }}>
                  Tải tệp hóa đơn vừa nhận
                </Button>
              </div>
            </div>
          </>
        )}

        {step === 'has_invoice' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Có hóa đơn chưa?</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              {existingDocument
                ? `${existingDocument.description || existingDocument.partnerName} - ${money(existingDocument.amount)}. Đã lấy số tiền từ phiếu mua nên không cần nhập lại.`
                : 'Chọn đúng tình trạng chứng từ hiện có hoặc thả tệp XML, PDF, ảnh hóa đơn vào khung bên dưới.'}
            </div>
            <div
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDropFile}
              onClick={() => { setInvoiceAnswer('xml'); fileRef.current?.click(); }}
              style={{
                padding: '16px 14px',
                borderRadius: 6,
                border: `1px dashed ${dragActive ? '#009688' : '#CBD5E1'}`,
                background: dragActive ? '#F0FDFA' : '#FFFFFF',
                cursor: 'pointer',
                textAlign: 'center',
                fontSize: 13.5,
                color: '#334155',
              }}
            >
              <UploadOutlined style={{ color: '#009688', marginRight: 6 }} />
              Thả tệp XML, PDF hoặc ảnh hóa đơn vào đây để đọc tự động
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => { setInvoiceAnswer('xml'); fileRef.current?.click(); }}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Có tệp XML</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Đọc trực tiếp tệp gốc từ nhà cung cấp và tự tìm phiếu mua khớp</span>
              </button>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => { setInvoiceAnswer('pdf'); fileRef.current?.click(); }}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Có ảnh hoặc PDF</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Đọc toàn bộ trang và so lại nếu có ô lệch</span>
              </button>
              {!practiceMode && (
                <button type="button" style={OPTION_BTN_STYLE} onClick={() => setPhoneCaptureOpen(true)}>
                  <span style={{ fontSize: 14, color: '#0F766E' }}>
                    <CameraOutlined style={{ marginRight: 6 }} />
                    Chụp bằng điện thoại
                  </span>
                  <span style={{ fontSize: 12.5, color: '#64748B' }}>Quét mã QR dùng một lần để chụp nhiều trang hóa đơn gửi thẳng vào nháp này</span>
                </button>
              )}
              {phonePhotos.length > 0 && (
                <div style={{ fontSize: 12.5, color: '#0F766E' }}>
                  Đã nhận {phonePhotos.length} ảnh từ điện thoại: {phonePhotos.map((p) => p.fileName).join(', ')}
                </div>
              )}
              <button
                type="button"
                style={OPTION_BTN_STYLE}
                onClick={async () => {
                  setInvoiceAnswer('later');
                  await runEvaluation({ invoiceAnswer: 'later' });
                  setStep('branch_summary');
                }}
              >
                <span style={{ fontSize: 14, color: '#0F172A' }}>Sẽ nhận sau</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Giữ phiếu và nhắc bổ sung khi bên bán gửi hóa đơn</span>
              </button>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => { setInvoiceAnswer('none'); setStep('who_seller'); }}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Không có</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Xem hồ sơ cần chuẩn bị theo từng loại người bán</span>
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={parsing} onClick={onCancel}>Đóng</Button>
              <Button
                type="primary"
                style={PRIMARY_BTN}
                loading={parsing}
                onClick={async () => {
                  setInvoiceAnswer('unknown');
                  await runEvaluation({ invoiceAnswer: 'unknown' });
                  setStep('branch_summary');
                }}
              >
                Chưa rõ, để sau
              </Button>
            </div>
          </>
        )}

        {step === 'invoice_preview' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>
              {attachTargetCode ? `Khớp phiếu ${attachTargetCode}` : 'Đã đọc hóa đơn'}
            </div>
            {previousSubtotalSnapshot !== null && diffCalc === 0 && (
              <Alert
                type="success"
                showIcon
                message="Đã khớp tổng (chênh lệch còn 0 đ). Bản gốc vẫn được giữ nguyên."
                action={
                  <Button onClick={() => { setSubtotalText(previousSubtotalSnapshot); setPreviousSubtotalSnapshot(null); }}>
                    Hoàn tác sửa ô
                  </Button>
                }
              />
            )}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Số hóa đơn</div>
                <Input value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} placeholder="00000084" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Ký hiệu</div>
                <Input value={invoiceSeries} onChange={(e) => setInvoiceSeries(e.target.value)} placeholder="C26TAA" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Người bán</div>
                <Input value={partnerName} onChange={(e) => setPartnerName(e.target.value)} placeholder="Tên nhà cung cấp" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>MST người bán</div>
                <Input value={taxCode} onChange={(e) => setTaxCode(e.target.value)} placeholder="0101234567" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Tiền trước thuế</div>
                <Input type="number" value={subtotalText} onChange={(e) => setSubtotalText(e.target.value)} placeholder="5000000" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Thuế GTGT trên bản gốc</div>
                <Input type="number" value={vatText} onChange={(e) => setVatText(e.target.value)} placeholder="400000" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Tổng trên hóa đơn</div>
                <Input type="number" value={grossInvoiceText} onChange={(e) => setGrossInvoiceText(e.target.value)} placeholder="5400000" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Ngày lập</div>
                <DatePicker value={documentDate} onChange={(d) => setDocumentDate(d || todayVietnamIso())} />
              </div>
            </div>
            {diffCalc !== 0 && expectedSub !== null && (
              <Alert
                type="warning"
                showIcon
                message={`Lệch ${money(Math.abs(diffCalc))} giữa tổng tạm tính (${money(currentTotalCalc)}) và tổng hóa đơn (${money(Number(grossInvoiceText))})`}
                action={<Button onClick={() => setStep('mismatch_compare')}>So hai số</Button>}
              />
            )}
            {!existingDocument && matchedList.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ fontSize: 13, color: '#0F172A' }}>
                  {matchedList.length === 1
                    ? `Tự chọn đúng một phiếu mua khớp: ${matchedList[0].code} (${money(matchedList[0].amount)})`
                    : `Tìm thấy ${matchedList.length} phiếu mua cùng tổng tiền. Hãy chọn đúng phiếu để gắn hoặc tạo nháp mới:`}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {matchedList.map((cand) => (
                    <Button
                      key={cand.id}
                      type={selectedAttachDoc?.id === cand.id ? 'primary' : 'default'}
                      style={selectedAttachDoc?.id === cand.id ? PRIMARY_BTN : undefined}
                      onClick={() => {
                        setSelectedAttachDoc(cand);
                        setTranches(cand.payments || []);
                        setTranchesSummary({ totalAmount: cand.amount, totalPaid: cand.paidAmount, remainingAmount: cand.remainingAmount });
                        setAttachDryRun(null);
                      }}
                    >
                      {cand.code} - {cand.documentDate}
                    </Button>
                  ))}
                  {selectedAttachDoc && (
                    <Button onClick={() => { setSelectedAttachDoc(null); setAttachDryRun(null); }}>
                      Không gắn, tạo nháp mới
                    </Button>
                  )}
                </div>
              </div>
            )}
            {attachTargetId && (
              <Alert
                type="info"
                showIcon
                message={`Phiếu ${attachTargetCode}: Đã trả ${money(tranchesSummary?.totalPaid ?? existingDocument?.paidAmount ?? selectedAttachDoc?.paidAmount)} - Chi thêm 0 đ - Nhập thêm 0 máy`}
                action={
                  <Button onClick={() => { setPrevStepForTranches('invoice_preview'); setStep('payment_tranches'); }}>
                    Xem các lần trả
                  </Button>
                }
              />
            )}
            {attachDryRun?.after && (
              <Alert
                type={attachDryRun.after.duplicateDetected ? 'error' : 'info'}
                showIcon
                message={`Xem trước gắn HĐ: VAT ${money(attachDryRun.before?.vatAmount)} -> ${money(attachDryRun.after?.vatAmount)} | ${attachDryRun.after?.vatDeductionLabel || ''}`}
              />
            )}
            {(evaluation?.diagnostics || []).map((diag: RustDiagnosticItem, i: number) => (
              <RustDiagnosticCard key={`${diag.code}-${i}`} diagnostic={diag} onAction={handleDiagnosticAction} />
            ))}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              <Button icon={<UploadOutlined />} onClick={() => fileRef.current?.click()}>Đổi tệp</Button>
              <Button onClick={() => void runEvaluation()} loading={evaluating}>Kiểm tra lại</Button>
              {attachTargetId ? (
                <>
                  <Button onClick={() => void handleAttachPreview()} loading={saving}>Xem trước ảnh hưởng</Button>
                  <Button type="primary" style={PRIMARY_BTN} loading={saving} onClick={() => void handleAttachToExisting()}>
                    Gắn vào phiếu {attachTargetCode}
                  </Button>
                </>
              ) : (
                <Button type="primary" style={PRIMARY_BTN} loading={saving} onClick={() => void handleSaveDraft()}>
                  Lưu nháp
                </Button>
              )}
            </div>
          </>
        )}

        {step === 'payment_tranches' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>
              Các lần chuyển tiền {attachTargetCode ? `của ${attachTargetCode}` : ''}
            </div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Giữ nguyên tất cả các liên kết thanh toán đã xác nhận. Không sinh lệnh chi mới khi gắn hóa đơn.
            </div>
            {tranches.length === 0 ? (
              <Alert type="info" showIcon message="Chưa có phiếu chi hoặc giao dịch ngân hàng gắn với phiếu mua này." />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {tranches.map((t, idx) => (
                  <div key={t.id || idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13.5, padding: '8px 0' }}>
                    <span>Lần {idx + 1}: {t.code || t.date} ({t.date} - {t.method})</span>
                    <span>{money(t.amount)}</span>
                  </div>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#0F172A' }}>
              <span>Tổng đã trả: {money(tranchesSummary?.totalPaid ?? 0)}</span>
              <span>Còn phải trả: {money(tranchesSummary?.remainingAmount ?? 0)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="primary" style={PRIMARY_BTN} onClick={() => setStep(prevStepForTranches)}>
                Trở lại hóa đơn
              </Button>
            </div>
          </>
        )}

        {step === 'mismatch_compare' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Lệch {money(Math.abs(diffCalc))}</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Bản đọc thử dùng nhầm tiền đã gồm thuế làm tiền trước thuế. Chọn đúng số trước thuế để không cộng thuế hai lần.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div style={{ padding: 12, borderRadius: 6, background: '#FEF2F2' }}>
                <div style={{ fontSize: 12.5, color: '#64748B' }}>Bản đọc thử</div>
                <div style={{ fontSize: 18, color: '#B91C1C' }}>{money(Number(subtotalText || 0))}</div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 4 }}>Tổng tạm tính: {money(currentTotalCalc)}</div>
              </div>
              <div style={{ padding: 12, borderRadius: 6, background: '#F0FDF4' }}>
                <div style={{ fontSize: 12.5, color: '#64748B' }}>Trên hóa đơn</div>
                <div style={{ fontSize: 18, color: '#15803D' }}>{money(expectedSub ?? Number(subtotalText || 0))}</div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginTop: 4 }}>Tổng đúng: {money(Number(grossInvoiceText || 0))}</div>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setStep('invoice_preview')}>Chưa chắc, để sau</Button>
              {expectedSub !== null && (
                <Button
                  type="primary"
                  style={PRIMARY_BTN}
                  onClick={() => {
                    setPreviousSubtotalSnapshot(subtotalText);
                    setSubtotalText(String(expectedSub));
                    setStep('invoice_preview');
                    void runEvaluation({ subtotalAmount: expectedSub });
                  }}
                >
                  Dùng {money(expectedSub)}
                </Button>
              )}
            </div>
          </>
        )}

        {step === 'who_seller' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Mua của ai?</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Người bán quyết định loại hồ sơ cần chuẩn bị. Không tự suy ra từ giá tiền món hàng.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => { setSellerType('personal_asset'); setStep('seller_used_asset'); }}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Cá nhân</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Người bán lại máy hoặc đồ dùng của họ</span>
              </button>
              <button
                type="button"
                style={OPTION_BTN_STYLE}
                onClick={async () => {
                  setSellerType('not_issued');
                  await runEvaluation({ invoiceAnswer: 'none', sellerType: 'not_issued' });
                  setStep('branch_summary');
                }}
              >
                <span style={{ fontSize: 14, color: '#0F172A' }}>Cửa hàng</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Chưa nhận được hóa đơn từ cửa hàng có nghĩa vụ xuất</span>
              </button>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => setStep('other_case')}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Trường hợp khác</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Hộ kinh doanh, nhập khẩu, nhân viên mua hộ, người trực tiếp sản xuất</span>
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setStep('has_invoice')}>Quay lại</Button>
              <Button
                type="primary"
                style={PRIMARY_BTN}
                onClick={async () => {
                  setSellerType('unknown');
                  await runEvaluation({ invoiceAnswer: 'none', sellerType: 'unknown' });
                  setStep('branch_summary');
                }}
              >
                Chưa rõ, để sau
              </Button>
            </div>
          </>
        )}

        {step === 'seller_used_asset' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Máy hoặc đồ họ từng dùng?</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Chọn theo nguồn gốc thực tế của tài sản. Nếu chưa rõ vẫn giữ được nháp.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                style={OPTION_BTN_STYLE}
                onClick={async () => {
                  setSellerUsedAsset('yes');
                  await runEvaluation({ invoiceAnswer: 'none', sellerType: 'personal_asset', sellerUsedAsset: 'yes' });
                  setStep('branch_summary');
                }}
              >
                <span style={{ fontSize: 14, color: '#0F172A' }}>Đúng, họ bán máy của mình</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Xem hồ sơ chuyển giao tài sản và xét điều kiện bảng kê 02/TNDN</span>
              </button>
              <button
                type="button"
                style={OPTION_BTN_STYLE}
                onClick={async () => {
                  setSellerUsedAsset('no');
                  await runEvaluation({ invoiceAnswer: 'none', sellerType: 'personal_asset', sellerUsedAsset: 'no' });
                  setStep('branch_summary');
                }}
              >
                <span style={{ fontSize: 14, color: '#0F172A' }}>Họ mua để bán lại</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Xem cách xử lý theo diện cửa hàng hoặc hộ kinh doanh</span>
              </button>
              <button
                type="button"
                style={OPTION_BTN_STYLE}
                onClick={async () => {
                  setSellerUsedAsset('unknown');
                  await runEvaluation({ invoiceAnswer: 'none', sellerType: 'personal_asset', sellerUsedAsset: 'unknown' });
                  setStep('branch_summary');
                }}
              >
                <span style={{ fontSize: 14, color: '#0F172A' }}>Tôi chưa biết</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Giao người phụ trách kiểm tra, giữ nguyên bản nháp</span>
              </button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button onClick={() => setStep('who_seller')}>Quay lại chọn người bán</Button>
            </div>
          </>
        )}

        {step === 'other_case' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Trường hợp nào?</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Mỗi lựa chọn chuẩn bị một bộ hồ sơ riêng để kế toán kiểm tra.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { key: 'household_business' as SellerType, title: 'Hộ kinh doanh', sub: 'Kiểm tra tư cách và điều kiện doanh thu năm của người bán' },
                { key: 'import_foreign' as SellerType, title: 'Nhập khẩu', sub: 'Kiểm tra tờ khai, Invoice thương mại và chứng từ nộp thuế' },
                { key: 'employee_proxy' as SellerType, title: 'Nhân viên mua hộ', sub: 'Kiểm tra ủy quyền, thanh toán hai chặng và hoàn ứng' },
                { key: 'direct_producer' as SellerType, title: 'Người sản xuất trực tiếp', sub: 'Kiểm tra nhóm mặt hàng và tư cách người trực tiếp sản xuất' },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  style={OPTION_BTN_STYLE}
                  onClick={async () => {
                    setSellerType(opt.key);
                    await runEvaluation({ invoiceAnswer: 'none', sellerType: opt.key });
                    setStep('branch_summary');
                  }}
                >
                  <span style={{ fontSize: 14, color: '#0F172A' }}>{opt.title}</span>
                  <span style={{ fontSize: 12.5, color: '#64748B' }}>{opt.sub}</span>
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setStep('who_seller')}>Quay lại</Button>
              <Button
                type="primary"
                style={PRIMARY_BTN}
                onClick={async () => {
                  setSellerType('unknown');
                  await runEvaluation({ invoiceAnswer: 'none', sellerType: 'unknown' });
                  setStep('branch_summary');
                }}
              >
                Chưa rõ, để sau
              </Button>
            </div>
          </>
        )}

        {step === 'branch_summary' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>{evaluation?.branchLabel || 'Hồ sơ bổ sung'}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Tên người bán</div>
                <Input value={partnerName} onChange={(e) => setPartnerName(e.target.value)} placeholder="Tên cá nhân hoặc đơn vị bán" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Số tiền mua</div>
                <Input type="number" value={amountText} onChange={(e) => setAmountText(e.target.value)} placeholder="5400000" />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Ngày mua</div>
                <DatePicker value={documentDate} onChange={(d) => setDocumentDate(d || todayVietnamIso())} />
              </div>
              <div>
                <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Cách trả tiền</div>
                <Select
                  value={paymentMethod}
                  onChange={(v: any) => setPaymentMethod(v)}
                  options={[
                    { value: 'unknown', label: 'Chưa xác định' },
                    { value: 'CK', label: 'Chuyển khoản ngân hàng' },
                    { value: 'TM', label: 'Tiền mặt' },
                  ]}
                />
              </div>
              {invoiceAnswer === 'later' && (
                <div>
                  <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Hạn nhắc bổ sung hóa đơn</div>
                  <DatePicker value={invoiceDueDate} onChange={(d) => setInvoiceDueDate(d || '')} placeholder="Chọn hạn theo hợp đồng" />
                </div>
              )}
              {evaluation?.list02TndnEligible && (
                <>
                  <div>
                    <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Số định danh người bán</div>
                    <Input value={sellerIdNumber} onChange={(e) => setSellerIdNumber(e.target.value)} placeholder="CCCD 12 số (được che khi xuất)" />
                  </div>
                  <div>
                    <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Địa chỉ người bán</div>
                    <Input value={sellerAddress} onChange={(e) => setSellerAddress(e.target.value)} placeholder="Địa chỉ theo giấy tờ" />
                  </div>
                  <div>
                    <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Số sê-ri tài sản</div>
                    <Input value={assetSerialNumber} onChange={(e) => setAssetSerialNumber(e.target.value)} placeholder="Serial thiết bị nếu có" />
                  </div>
                </>
              )}
            </div>
            <div>
              <div style={{ fontSize: 12.5, color: '#64748B', marginBottom: 4 }}>Nội dung mua hàng</div>
              <Input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ví dụ: Máy chủ cũ, linh kiện RAM..." />
            </div>
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={goodsReceived} onChange={(e) => setGoodsReceived(e.target.checked)} />
                <span>Đã nhận hàng (sự kiện độc lập)</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
                <span>Đã trả tiền (sự kiện độc lập)</span>
              </label>
            </div>
            {invoiceAnswer === 'later' && (
              <Alert
                type="info"
                showIcon
                message="Chưa kết luận có được khấu trừ hoặc tính vào chi phí được trừ. Hệ thống không tự gửi tin cho người bán."
              />
            )}
            {evaluation && (
              <>
                <div style={{ fontSize: 13, color: '#334155', display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div>GTGT khấu trừ từ bảng kê: 0 đ</div>
                  <div>{evaluation.vatPolicy}</div>
                  <div>{evaluation.citPolicy}</div>
                  <div style={{ marginTop: 4 }}>Hồ sơ cần xem:</div>
                  <ul style={{ margin: '2px 0', paddingLeft: 18 }}>
                    {(evaluation.checklist || []).map((line: string, idx: number) => <li key={idx}>{line}</li>)}
                  </ul>
                </div>
                {(evaluation.diagnostics || []).map((diag: RustDiagnosticItem, i: number) => (
                  <RustDiagnosticCard key={`${diag.code}-${i}`} diagnostic={diag} onAction={handleDiagnosticAction} />
                ))}
              </>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
              {evaluation?.list02TndnEligible && evaluation?.list02TndnDraft && (
                <Button icon={<DownloadOutlined />} onClick={handleExportList02Draft}>
                  Tải dự thảo 02/TNDN
                </Button>
              )}
              <Button icon={<ReloadOutlined />} loading={evaluating} onClick={() => void runEvaluation()}>Kiểm tra lại</Button>
              <Button type="primary" style={PRIMARY_BTN} loading={saving} onClick={() => void handleSaveDraft()}>Lưu nháp để bổ sung</Button>
            </div>
          </>
        )}

        {step === 'draft_saved' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircleOutlined style={{ color: '#009688' }} />
              {savedDocResult?.replayed ? 'Đã tìm thấy bản nháp trước đó' : 'Đã lưu nháp'}
            </div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Phiếu và dữ kiện đã nằm cùng một chỗ. Người có quyền sẽ kiểm tra trước khi ghi sổ.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13.5, color: '#0F172A' }}>
              <div>Mã phiếu: {savedDocResult?.document?.code || '-'}</div>
              <div>Tổng tiền: {money(savedDocResult?.document?.amount)}</div>
              <div>Chi thêm: 0 đ</div>
              <div>Ghi sổ: Chưa ghi</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => resetWizard(null)}>Thêm nhánh khác</Button>
              <Button type="primary" style={PRIMARY_BTN} onClick={onCancel}>Về Hôm nay</Button>
            </div>
          </>
        )}

        {step === 'attached_done' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircleOutlined style={{ color: '#009688' }} /> Đã gắn hóa đơn
            </div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Mọi thông tin giao nhận, thanh toán và hóa đơn thuộc cùng một phiếu. Không tạo thêm phiếu mới.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13.5, color: '#0F172A' }}>
              <div>Phiếu mua: {savedDocResult?.document?.code || attachTargetCode}</div>
              <div>Hóa đơn: {savedDocResult?.invoice?.invoiceSeries ? `${savedDocResult.invoice.invoiceSeries}-` : ''}{savedDocResult?.invoice?.invoiceNumber || invoiceNumber}</div>
              <div>Chi thêm: 0 đ</div>
              <div>Nhập kho thêm: 0 máy</div>
              <div>Điều kiện thuế: {savedDocResult?.beforeAfter?.after?.vatDeductionLabel || 'Đã cập nhật'}</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => resetWizard(null)}>Thêm nhánh khác</Button>
              <Button type="primary" style={PRIMARY_BTN} onClick={onCancel}>Hoàn tất</Button>
            </div>
          </>
        )}

        {step === 'network_unknown' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Chưa rõ đã lưu chưa</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Mất mạng ngay sau khi bấm Lưu. Hệ thống sẽ tra lại kết quả bằng mã thao tác cũ để tránh tạo nháp trùng.
            </div>
            <Alert type="warning" showIcon message={`Mã thao tác đang kiểm tra: ${requestKey}`} description="Chưa gửi lại phiếu mới. Nếu máy chủ đã nhận lần trước, hệ thống sẽ mở đúng phiếu đó." />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button onClick={() => setStep('branch_summary')}>Quay lại sửa</Button>
              <Button type="primary" style={PRIMARY_BTN} loading={saving} onClick={() => void handleCheckRecovery()}>Có mạng lại, kiểm tra</Button>
            </div>
          </>
        )}

        {step === 'draft_found' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A', display: 'flex', alignItems: 'center', gap: 8 }}>
              <CheckCircleOutlined style={{ color: '#009688' }} /> Đã tìm thấy nháp
            </div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              Máy chủ đã nhận lần lưu trước. Không cần nhập lại hoặc gửi thêm tệp.
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13.5, color: '#0F172A' }}>
              <div>Mã phiếu: {recoveryResult?.document?.code || '-'}</div>
              <div>Số bản nháp: {recoveryResult?.draftCount ?? 1}</div>
              <div>Hóa đơn trùng: {recoveryResult?.duplicateInvoiceCount ?? 0}</div>
              <div>Số lần ghi sổ: {recoveryResult?.glPostingCount ?? 0}</div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                type="primary"
                style={PRIMARY_BTN}
                onClick={() => {
                  onSaved?.(recoveryResult?.document);
                  onCancel();
                }}
              >
                Mở nháp đã lưu
              </Button>
            </div>
          </>
        )}
      </div>
      <PhoneCameraHandoffModal
        open={phoneCaptureOpen}
        docType="finance_document"
        docId={existingDocument?.key || requestKey}
        docCode={existingDocument?.code || 'Phiếu mua nháp'}
        onCancel={() => setPhoneCaptureOpen(false)}
        onPhotoReceived={(att) => {
          setPhonePhotos((prev) => [...prev, { id: att.id, fileName: att.fileName, fileSize: att.fileSize }]);
          if (!pickedFileName) setPickedFileName(att.fileName);
        }}
      />
    </Modal>
  );
};
