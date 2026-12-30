import React, { useEffect, useRef, useState } from 'react';
import { UploadOutlined, CheckCircleOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, Button, DatePicker, Input, Modal, Select, Tag, message } from '../../custom-ui';
import { financeDocumentsApi, type FinanceDocument } from '../../api/endpoints';
import { extractInvoiceFieldsFromPdfFile } from '../../utils/invoicePdfParser';
import { todayVietnamIso } from '../../utils/vnDate';
import { RustDiagnosticCard, type RustDiagnosticItem } from '../../components/common/RustDiagnosticCard';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number | null | undefined) => `${Math.round(Number(v || 0)).toLocaleString('vi-VN')} đ`;

type WizardStep =
  | 'has_invoice'
  | 'invoice_preview'
  | 'mismatch_compare'
  | 'who_seller'
  | 'seller_used_asset'
  | 'other_case'
  | 'branch_summary'
  | 'network_unknown'
  | 'draft_found';

type InvoiceAnswer = 'xml' | 'pdf' | 'later' | 'none' | 'unknown';
type SellerType = 'personal_asset' | 'not_issued' | 'household_business' | 'import_foreign' | 'employee_proxy' | 'direct_producer' | 'unknown';
type UsedAssetAnswer = 'yes' | 'no' | 'unknown';

export interface GuidedPurchaseWizardModalProps {
  open: boolean;
  existingDocument?: FinanceDocument | null;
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
  onCancel,
  onSaved,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<WizardStep>('has_invoice');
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
  const [amountText, setAmountText] = useState('');
  const [subtotalText, setSubtotalText] = useState('');
  const [vatText, setVatText] = useState('');
  const [grossInvoiceText, setGrossInvoiceText] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [invoiceSeries, setInvoiceSeries] = useState('');
  const [pickedFileName, setPickedFileName] = useState('');
  const [previousSubtotalSnapshot, setPreviousSubtotalSnapshot] = useState<string | null>(null);

  const [parsing, setParsing] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [evaluation, setEvaluation] = useState<any>(null);
  const [requestKey, setRequestKey] = useState('');
  const [recoveryResult, setRecoveryResult] = useState<any>(null);

  useEffect(() => {
    if (!open) return;
    setRequestKey(crypto.randomUUID());
    setRecoveryResult(null);
    setEvaluation(null);
    setPickedFileName('');
    setPreviousSubtotalSnapshot(null);
    setKeepCashFactual(false);
    if (existingDocument) {
      setPartnerName(existingDocument.partnerName || '');
      setTaxCode(existingDocument.taxCode || '');
      setDescription(existingDocument.description || '');
      setDocumentDate(existingDocument.documentDate || todayVietnamIso());
      setAmountText(String(Math.round(Number(existingDocument.amount || 0))));
      setGoodsReceived(existingDocument.status === 'Đã nhận hàng');
      setPaid(Number(existingDocument.paidAmount || 0) >= Number(existingDocument.amount || 0) && Number(existingDocument.amount || 0) > 0);
      setStep('has_invoice');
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
  }, [open, existingDocument]);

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
      return data;
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không kiểm tra được điều kiện hồ sơ.');
      return null;
    } finally {
      setEvaluating(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>, kind: 'xml' | 'pdf') => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setParsing(true);
    setInvoiceAnswer(kind);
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
        parsed = {
          invoiceSeries: tag('KHHDon'),
          invoiceNumber: tag('SHDon'),
          invoiceDate: tag('NLap').slice(0, 10),
          sellerName: nBan?.getElementsByTagName('Ten')[0]?.textContent?.trim() || '',
          sellerTaxCode: nBan?.getElementsByTagName('MST')[0]?.textContent?.trim() || '',
          subtotalAmount: sub > 0 ? sub : undefined,
          vatAmount: vat,
          totalAmount: tot > 0 ? tot : undefined,
        };
      } else {
        parsed = await extractInvoiceFieldsFromPdfFile(file).catch(() => null);
      }
      setPickedFileName(file.name);
      if (parsed?.invoiceSeries) setInvoiceSeries(parsed.invoiceSeries);
      if (parsed?.invoiceNumber) setInvoiceNumber(parsed.invoiceNumber);
      if (parsed?.invoiceDate) setDocumentDate(parsed.invoiceDate);
      if (parsed?.sellerName) setPartnerName(parsed.sellerName);
      if (parsed?.sellerTaxCode) setTaxCode(parsed.sellerTaxCode);
      const docGross = Number(existingDocument?.amount || parsed?.totalAmount || amountText || 0);
      if (docGross > 0) {
        setGrossInvoiceText(String(Math.round(docGross)));
        if (!amountText) setAmountText(String(Math.round(docGross)));
      }
      if (parsed?.subtotalAmount && parsed.subtotalAmount > 0) {
        setSubtotalText(String(Math.round(parsed.subtotalAmount)));
      }
      if (parsed?.vatAmount !== undefined) {
        setVatText(String(Math.round(Number(parsed.vatAmount || 0))));
      }
      if (parsed?.incompleteRead) {
        message.warning(`Tệp có trang ảnh chưa đọc hết chữ (${parsed.scannedPages?.join(', ')}). Vui lòng đối chiếu bản gốc.`);
      }
      // Check if existing gross accidentally equals subtotal while VAT > 0 (INV-04 double-VAT catch)
      const subVal = parsed?.subtotalAmount ? Math.round(parsed.subtotalAmount) : Math.round(Number(subtotalText || 0));
      const vatVal = parsed?.vatAmount !== undefined ? Math.round(Number(parsed.vatAmount || 0)) : Math.round(Number(vatText || 0));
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

  const handleSaveDraft = async () => {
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
        dueDate: documentDate,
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
          keepCashFactual,
          requestKey,
        },
      };
      const res = await financeDocumentsApi.create(payload);
      message.success(res.data?.replayed ? 'Đã tìm thấy bản nháp trước đó. Không tạo trùng.' : `Đã lưu nháp ${res.data?.document?.code || ''}. Chưa ghi sổ, chưa chi thêm tiền.`);
      onSaved?.(res.data?.document);
      onCancel();
    } catch (err: any) {
      // Network loss or uncertain server response -> go to "Chưa rõ đã lưu chưa" recovery screen (PDF p.15)!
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

  return (
    <Modal
      title={existingDocument ? `Phiếu mua ${existingDocument.code}` : 'Thêm phiếu mua có hướng dẫn'}
      open={open}
      onCancel={() => !saving && onCancel()}
      footer={null}
      width={620}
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
        {step !== 'has_invoice' && step !== 'network_unknown' && step !== 'draft_found' && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Button onClick={() => setStep('has_invoice')}>Chọn lại</Button>
            {pickedFileName && <Tag color="cyan">{pickedFileName}</Tag>}
          </div>
        )}

        {step === 'has_invoice' && (
          <>
            <div style={{ fontSize: 18, color: '#0F172A' }}>Có hóa đơn chưa?</div>
            <div style={{ fontSize: 13.5, color: '#64748B' }}>
              {existingDocument
                ? `${existingDocument.description || existingDocument.partnerName} - ${money(existingDocument.amount)}. Đã lấy số tiền từ phiếu mua nên không cần nhập lại.`
                : 'Chọn đúng tình trạng chứng từ hiện có. Chưa nhận hàng, đã trả tiền và hóa đơn luôn được giữ tách biệt.'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => { setInvoiceAnswer('xml'); fileRef.current?.click(); }}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Có tệp XML</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Đọc trực tiếp tệp gốc từ nhà cung cấp</span>
              </button>
              <button type="button" style={OPTION_BTN_STYLE} onClick={() => { setInvoiceAnswer('pdf'); fileRef.current?.click(); }}>
                <span style={{ fontSize: 14, color: '#0F172A' }}>Có ảnh hoặc PDF</span>
                <span style={{ fontSize: 12.5, color: '#64748B' }}>Đọc toàn bộ trang và so lại nếu có ô lệch</span>
              </button>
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
            <div style={{ fontSize: 18, color: '#0F172A' }}>Đã đọc hóa đơn</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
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
            {previousSubtotalSnapshot !== null && (
              <Button onClick={() => { setSubtotalText(previousSubtotalSnapshot); setPreviousSubtotalSnapshot(null); }}>
                Hoàn tác sửa ô trước thuế
              </Button>
            )}
            {existingDocument && (
              <Alert
                type="info"
                showIcon
                message={`Khớp phiếu ${existingDocument.code}: Đã trả ${money(existingDocument.paidAmount)} - Chi thêm 0 đ - Nhập thêm 0 máy`}
              />
            )}
            {(evaluation?.diagnostics || []).map((diag: RustDiagnosticItem, i: number) => (
              <RustDiagnosticCard key={`${diag.code}-${i}`} diagnostic={diag} onAction={handleDiagnosticAction} />
            ))}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button icon={<UploadOutlined />} onClick={() => fileRef.current?.click()}>Đổi tệp</Button>
              <Button onClick={() => void runEvaluation()} loading={evaluating}>Kiểm tra lại</Button>
              <Button type="primary" style={PRIMARY_BTN} loading={saving} onClick={() => void handleSaveDraft()}>Lưu nháp</Button>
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
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button icon={<ReloadOutlined />} loading={evaluating} onClick={() => void runEvaluation()}>Kiểm tra lại</Button>
              <Button type="primary" style={PRIMARY_BTN} loading={saving} onClick={() => void handleSaveDraft()}>Lưu nháp để bổ sung</Button>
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
    </Modal>
  );
};
