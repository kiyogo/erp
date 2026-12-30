import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircleOutlined,
  DeleteOutlined,
  DownloadOutlined,
  FileExcelOutlined,
  LinkOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { read, utils } from 'xlsx';
import { vatRateForDate, vatRateOptions } from './vatRateRules';
import { KTable } from '../../components/KTable';
import { CoaAccountSelect, PartnerNameField } from './FinanceMasterSelects';
import {
  Alert,
  Button,
  DatePicker,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Tag,
  message,
} from '../../custom-ui';
import { alertsApi, documentLinksApi, financeDocumentsApi, inputEInvoicesApi } from '../../api/endpoints';
import { downloadFile, generateValidXlsxBlob } from '../../utils/fileExporter';
import { extractInvoiceFieldsFromPdfFile } from '../../utils/invoicePdfParser';
import { LiveTransformSvgPreview } from '../../components/common/HelpVisualScene';
import { emitLocalDomainInvalidation } from '../../services/domainEvents';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;

function pickField(row: Record<string, any>, candidates: string[]): string {
  const keys = Object.keys(row);
  const names = candidates.map(name => name.toLowerCase());
  const exact = keys.find(key => names.includes(key.trim().toLowerCase()));
  // Do not mistake "vat_rate" for "vat", or the buyer's tax code for the seller's.
  const key = exact || keys.find(key => names.some(name => name.length > 4 && key.trim().toLowerCase().startsWith(name + ' (')));
  return key ? String(row[key] ?? '').trim() : '';
}

function parseExcelMoney(raw: string): number | undefined {
  if (!raw) return undefined;
  const text = raw.replace(/\s/g, '').replace(/(₫|VND)$/i, '');
  const amount = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text) || /^-?\d+,\d{1,2}$/.test(text)
    ? Number(text.replace(/\./g, '').replace(',', '.'))
    : /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text) ? Number(text.replace(/,/g, ''))
    : /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
  return Math.round(amount);
}

type InvoiceTaxGroup = { vatRate: number; subtotalAmount: number; vatAmount: number; discountAmount: number };

function taxGroupLabel(rate: number | null | undefined) {
  if (rate == null || !Number.isFinite(Number(rate))) return 'Chưa rõ';
  const n = Number(rate);
  if (n === -2) return 'KCT';
  if (n === -1) return 'KKKNT';
  return `${n}%`;
}

export interface InputEInvoiceCreateModalProps {
  open: boolean;
  initialPreset?: {
    templateCode?: string;
    invoiceSeries?: string;
    invoiceNumber?: string;
    invoiceDate?: string;
    sellerTaxCode?: string;
    sellerName?: string;
    subtotalAmount?: number;
    grossHintAmount?: number;
    vatRate?: number;
    paymentMethod?: string;
    expenseAccount?: string;
    cqtCode?: string;
    notes?: string;
    assetId?: string;
    cashTransactionId?: string;
    bankTxId?: string;
  };
  sourceHeadline?: string;
  purchaseDocumentId?: string;
  purchaseDocumentCode?: string;
  initialFile?: File | null;
  onCancel: () => void;
  onSaved?: (created?: any) => void;
}

/** Dialog gốc dùng chung cho nhập Hóa đơn điện tử đầu vào (dùng tại Hóa đơn đầu vào, Chứng từ mua và Cảnh báo). */
export const InputEInvoiceCreateModal: React.FC<InputEInvoiceCreateModalProps> = ({
  open,
  initialPreset,
  sourceHeadline,
  purchaseDocumentId,
  purchaseDocumentCode,
  initialFile = null,
  onCancel,
  onSaved,
}) => {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [uploadedAttachmentId, setUploadedAttachmentId] = useState('');
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [stagedReplaceError, setStagedReplaceError] = useState<{ fileName: string; patch: Record<string, any>; reason: string } | null>(null);
  const [unlinkedCreated, setUnlinkedCreated] = useState<{ invoiceId: string; invoiceLabel: string; cashId: string; total: number } | null>(null);
  const [attachPreview, setAttachPreview] = useState<any>(null);
  const [watched, setWatched] = useState<Record<string, any>>({});
  const pdfInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setUploadedAttachmentId('');
    setUploadedFileName('');
    setStagedReplaceError(null);
    setUnlinkedCreated(null);
    const invoiceDate = initialPreset?.invoiceDate || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
    const defaults = {
      templateCode: initialPreset?.templateCode || '1',
      invoiceSeries: initialPreset?.invoiceSeries || '',
      invoiceNumber: initialPreset?.invoiceNumber || '',
      invoiceDate,
      sellerTaxCode: initialPreset?.sellerTaxCode || '',
      sellerName: initialPreset?.sellerName || '',
      subtotalAmount: initialPreset?.subtotalAmount && initialPreset.subtotalAmount > 0 ? initialPreset.subtotalAmount : undefined,
      vatRate: vatRateForDate(initialPreset?.vatRate, invoiceDate, true),
      paymentMethod: initialPreset?.paymentMethod || 'CK',
      expenseAccount: initialPreset?.expenseAccount || '6427',
      cqtCode: initialPreset?.cqtCode || '',
      notes: initialPreset?.notes || '',
    };
    form.resetFields();
    form.setFieldsValue(defaults);
    setWatched(defaults);
  }, [open, initialPreset, form]);

  useEffect(() => {
    if (!form || typeof (form as any).subscribe !== 'function') return;
    return (form as any).subscribe(() => {
      try {
        setWatched({ ...(form.getFieldsValue() || {}) });
      } catch {}
    });
  }, [form]);

  const processPickedInvoiceFile = async (file: File) => {
    const prevSnapshot = {
      values: { ...(form.getFieldsValue() || {}) },
      watched: { ...watched },
      attachmentId: uploadedAttachmentId,
      fileName: uploadedFileName,
      preview: attachPreview,
    };
    let nextPatch: Record<string, any> = {};
    let parsed: Record<string, any> | null = null;
    setParsingPdf(true);
    setStagedReplaceError(null);
    try {
      if (/\.xml$/i.test(file.name) || /xml/i.test(file.type || '')) {
        const xmlText = await file.text();
        const xmlDoc = new DOMParser().parseFromString(xmlText, 'text/xml');
        const txt = (tag: string) => xmlDoc.getElementsByTagName(tag)[0]?.textContent?.trim() || '';
        const nBan = xmlDoc.getElementsByTagName('NBan')[0];
        const rawRate = (xmlDoc.getElementsByTagName('TSuat')[0]?.textContent || '').trim().toUpperCase();
        const vatRateVal = rawRate === 'KCT' ? -2 : rawRate === 'KKKNT' ? -1 : (rawRate ? Number(rawRate.replace('%', '').replace(',', '.')) : NaN);
        parsed = {
          templateCode: txt('KHMSHDon') || '1',
          invoiceSeries: txt('KHHDon'),
          invoiceNumber: txt('SHDon'),
          invoiceDate: txt('NLap').slice(0, 10),
          cqtCode: txt('MCCQT'),
          sellerTaxCode: nBan?.getElementsByTagName('MST')[0]?.textContent?.trim() || '',
          sellerName: nBan?.getElementsByTagName('Ten')[0]?.textContent?.trim() || '',
          subtotalAmount: Math.round(Number((txt('TgTCThue') || '0').replace(/,/g, ''))),
          vatRate: Number.isFinite(vatRateVal) ? vatRateVal : undefined,
        };
      } else {
        parsed = await extractInvoiceFieldsFromPdfFile(file).catch(() => null);
      }
      if (parsed) {
        if (parsed.invoiceSeries) nextPatch.invoiceSeries = parsed.invoiceSeries;
        if (parsed.invoiceNumber) nextPatch.invoiceNumber = parsed.invoiceNumber;
        if (parsed.invoiceDate) nextPatch.invoiceDate = parsed.invoiceDate;
        if (parsed.sellerTaxCode) nextPatch.sellerTaxCode = parsed.sellerTaxCode;
        if (parsed.sellerName) nextPatch.sellerName = parsed.sellerName;
        if (parsed.cqtCode) nextPatch.cqtCode = parsed.cqtCode;
        if (parsed.subtotalAmount && parsed.subtotalAmount > 0) nextPatch.subtotalAmount = parsed.subtotalAmount;
        if (parsed.vatRate !== undefined && Number.isFinite(parsed.vatRate)) nextPatch.vatRate = parsed.vatRate;
      }
      const b64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Không đọc được tệp.'));
        reader.onload = () => {
          const s = String(reader.result || '');
          const idx = s.indexOf(',');
          resolve(idx >= 0 ? s.slice(idx + 1) : s);
        };
        reader.readAsDataURL(file);
      });
      const upRes = await alertsApi.uploadEvidence({
        alertCode: 'INPUT_EINVOICE_ATTACH',
        entityType: purchaseDocumentId ? 'finance_document' : 'cash_transaction',
        entityId: purchaseDocumentId || initialPreset?.cashTransactionId || '',
        evidenceType: 'input_invoice',
        fileName: file.name,
        mimeType: file.type || 'application/pdf',
        contentBase64: b64,
      });
      const attId = String(upRes.data?.attachment?.id || '').trim();
      if (!attId) throw new Error('Máy chủ chưa xác nhận tệp đính kèm.');
      // Commit atomically ONLY after upload succeeds (prevents mixing PDF A and B fields).
      if (Object.keys(nextPatch).length > 0) {
        form.setFieldsValue(nextPatch);
        setWatched((prev) => ({ ...prev, ...nextPatch }));
        setAttachPreview(null);
      }
      setUploadedAttachmentId(attId);
      setUploadedFileName(file.name);
      message.success(parsed?.invoiceNumber ? `Đã đọc HĐ số ${parsed.invoiceNumber} từ ${file.name}.` : `Đã đính kèm tệp ${file.name}.`);
    } catch (err: any) {
      // Restore previous confirmed snapshot A atomically; keep B isolated in staged banner.
      form.setFieldsValue(prevSnapshot.values);
      setWatched(prevSnapshot.watched);
      setUploadedAttachmentId(prevSnapshot.attachmentId);
      setUploadedFileName(prevSnapshot.fileName);
      setAttachPreview(prevSnapshot.preview);
      const reason = err?.response?.data?.message || err?.message || 'Không đọc hoặc tải lên được tệp hóa đơn.';
      if (Object.keys(nextPatch).length > 0) {
        setStagedReplaceError({ fileName: file.name, patch: nextPatch, reason });
      }
      message.error(`Chưa gắn bản mới (${file.name}). Giữ nguyên dữ liệu trước đó.`);
    } finally {
      setParsingPdf(false);
    }
  };

  useEffect(() => {
    if (!open || !initialFile) return;
    void processPickedInvoiceFile(initialFile);
  }, [open, initialFile]);

  const handlePdfPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await processPickedInvoiceFile(file);
  };

  const handleManualCreate = async (values: any) => {
    setBusy(true);
    try {
      const subtotal = Math.round(Number(values.subtotalAmount || 0));
      const rate = Number(values.vatRate);
      const vat = values.vatAmount !== undefined && values.vatAmount !== ''
        ? Math.round(Number(values.vatAmount))
        : (rate > 0 ? Math.round((subtotal * rate) / 100) : 0);
      const total = subtotal + vat;
      if (purchaseDocumentId) {
        const attachRes = await financeDocumentsApi.attachInvoice(purchaseDocumentId, {
          templateCode: values.templateCode || '1',
          invoiceSeries: values.invoiceSeries || '',
          invoiceNumber: values.invoiceNumber,
          invoiceDate: values.invoiceDate,
          cqtCode: values.cqtCode || '',
          sellerTaxCode: values.sellerTaxCode || '',
          sellerName: values.sellerName,
          paymentMethod: values.paymentMethod || 'CK',
          subtotalAmount: subtotal,
          vatRate: rate,
          vatAmount: vat,
          totalAmount: total,
          expenseAccount: values.expenseAccount || '6427',
          notes: values.notes || '',
          ...(uploadedAttachmentId ? { attachmentId: uploadedAttachmentId } : {}),
        });
        await alertsApi.evaluate().catch(() => {});
        emitLocalDomainInvalidation(['alerts', 'purchasing', 'cash', 'einvoices', 'tax', 'ledger', 'overviews']);
        message.success(`Đã bổ sung hóa đơn ${values.invoiceNumber} cho ${purchaseDocumentCode || 'chứng từ mua'}.`);
        form.resetFields();
        if (onSaved) onSaved(attachRes.data);
        else onCancel();
        return;
      }
      const res = await inputEInvoicesApi.create({
        templateCode: values.templateCode || '1',
        invoiceSeries: values.invoiceSeries || '',
        invoiceNumber: values.invoiceNumber,
        invoiceDate: values.invoiceDate,
        cqtCode: values.cqtCode || '',
        sellerTaxCode: values.sellerTaxCode || '',
        sellerName: values.sellerName,
        paymentMethod: values.paymentMethod || 'CK',
        subtotalAmount: subtotal,
        vatRate: rate,
        vatAmount: vat,
        totalAmount: total,
        expenseAccount: values.expenseAccount || '6427',
        notes: values.notes || '',
        ...(initialPreset?.assetId ? { assetId: initialPreset.assetId } : {}),
        ...(initialPreset?.bankTxId ? { bankTxId: initialPreset.bankTxId } : {}),
      });
      const created = (res.data as any)?.data || (res.data as any)?.invoice || res.data;
      const createdId = String(created?.id || '').trim();
      const invLabel = `${values.invoiceSeries ? `${values.invoiceSeries}-` : ''}${values.invoiceNumber}`;
      let linkFailed = false;
      if (createdId && initialPreset?.cashTransactionId) {
        try {
          await documentLinksApi.confirm({
            direction: 'out',
            sourceType: 'cash_transaction',
            sourceId: initialPreset.cashTransactionId,
            targetType: 'finance_input_einvoice',
            targetId: createdId,
            linkType: 'payment_settlement',
            allocatedAmount: total,
            certainty: 'confirmed',
            matchRule: 'manual_input_invoice_modal',
            note: `HĐ đầu vào ${invLabel}`,
          });
        } catch {
          linkFailed = true;
        }
      }
      if (linkFailed && createdId && initialPreset?.cashTransactionId) {
        setUnlinkedCreated({ invoiceId: createdId, invoiceLabel: invLabel, cashId: initialPreset.cashTransactionId, total });
        message.warning('Đã lưu hóa đơn nhưng chưa ghép được với phiếu chi. Bấm Ghép lại để hoàn tất.');
        return;
      }
      if (sourceHeadline || initialPreset?.cashTransactionId) {
        await alertsApi.evaluate().catch(() => message.warning('Đã lưu hóa đơn. Tải lại danh sách cảnh báo để kiểm tra.'));
        emitLocalDomainInvalidation(['alerts', 'purchasing', 'cash', 'einvoices', 'overviews']);
      }
      setUnlinkedCreated(null);
      message.success('Đã thêm hóa đơn đầu vào.');
      form.resetFields();
      if (onSaved) onSaved(created);
      else onCancel();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thêm được hóa đơn đầu vào.');
    } finally {
      setBusy(false);
    }
  };

  const previewSub = Math.round(Number(watched.subtotalAmount || 0));
  const previewRate = Number(watched.vatRate);
  const previewVat = previewRate > 0 ? Math.round((previewSub * previewRate) / 100) : 0;
  const previewTotal = previewSub + previewVat;
  const previewDate = String(watched.invoiceDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const nonCashLimit = previewDate >= '2025-07-01' ? 5_000_000 : 20_000_000;
  const isCashOverLimit = previewTotal >= nonCashLimit && String(watched.paymentMethod || 'CK').toUpperCase() === 'TM';

  return (
    <Modal
      title={purchaseDocumentCode ? `Bổ sung hóa đơn cho ${purchaseDocumentCode}` : 'Nhập hóa đơn điện tử đầu vào'}
      open={open}
      onCancel={() => !busy && onCancel()}
      footer={null}
      width={760}
      destroyOnClose
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <input
            ref={pdfInputRef}
            type="file"
            accept=".pdf,.xml,.png,.jpg,.jpeg,.webp"
            style={{ display: 'none' }}
            onChange={(e) => void handlePdfPick(e)}
          />
          <Button htmlType="button" icon={<UploadOutlined />} loading={parsingPdf} onClick={() => pdfInputRef.current?.click()}>
            Chọn tệp hóa đơn XML, PDF hoặc ảnh
          </Button>
          <span style={{ fontSize: 12.5, color: uploadedFileName ? '#059669' : '#64748B' }}>
            {uploadedFileName || 'Tự động trích xuất ký hiệu, số hóa đơn, MST và tiền thuế'}
          </span>
        </div>
        {unlinkedCreated && (
          <Alert
            type="warning"
            showIcon
            message={`Đã lưu hóa đơn ${unlinkedCreated.invoiceLabel}, chưa ghép với phiếu chi`}
            description="Không tạo thêm hóa đơn mới. Bấm Ghép lại để chỉ thực hiện bước liên kết với phiếu chi."
            action={(
              <Button
                type="primary"
                style={PRIMARY_BTN}
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await documentLinksApi.confirm({
                      direction: 'out',
                      sourceType: 'cash_transaction',
                      sourceId: unlinkedCreated.cashId,
                      targetType: 'finance_input_einvoice',
                      targetId: unlinkedCreated.invoiceId,
                      linkType: 'payment_settlement',
                      allocatedAmount: unlinkedCreated.total,
                      certainty: 'confirmed',
                      matchRule: 'manual_input_invoice_modal_retry',
                      note: `HĐ đầu vào ${unlinkedCreated.invoiceLabel}`,
                    });
                    await alertsApi.evaluate().catch(() => message.warning('Đã ghép hóa đơn nhưng chưa cập nhật được cảnh báo.'));
                    emitLocalDomainInvalidation(['alerts', 'purchasing', 'cash', 'einvoices', 'overviews']);
                    setUnlinkedCreated(null);
                    message.success(`Đã ghép hóa đơn ${unlinkedCreated.invoiceLabel} với phiếu chi.`);
                    form.resetFields();
                    if (onSaved) onSaved();
                    else onCancel();
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Chưa ghép lại được hóa đơn. Thử lại sau.');
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Ghép lại
              </Button>
            )}
          />
        )}
        {stagedReplaceError && (
          <Alert
            type="warning"
            showIcon
            message={`Chưa gắn tệp mới ${stagedReplaceError.fileName}`}
            description={`${stagedReplaceError.reason} Đang giữ nguyên biểu mẫu trước đó để không lẫn dữ liệu giữa hai tệp.`}
            action={(
              <div style={{ display: 'flex', gap: 6 }}>
                <Button onClick={() => {
                  const next = { ...stagedReplaceError.patch };
                  form.resetFields();
                  form.setFieldsValue(next);
                  setWatched(next);
                  setUploadedAttachmentId('');
                  setUploadedFileName('');
                  setStagedReplaceError(null);
                }}>
                  Dùng riêng tệp mới để sửa
                </Button>
                <Button onClick={() => setStagedReplaceError(null)}>Giữ bản cũ</Button>
              </div>
            )}
          />
        )}
        {initialPreset?.grossHintAmount && initialPreset.grossHintAmount > 0 && !watched.subtotalAmount && (
          <Alert
            type="info"
            showIcon
            message={`Tổng chứng từ mua là ${money(initialPreset.grossHintAmount)}. Số này chưa tách thuế, hãy nhập tiền chưa thuế theo hóa đơn gốc để tránh cộng thuế hai lần.`}
          />
        )}
        {sourceHeadline && (
          <div style={{ fontSize: 13.5, color: '#0F172A' }}>{sourceHeadline}</div>
        )}
        {sourceHeadline && (
          <LiveTransformSvgPreview
            beforeTitle="Hiện tại"
            beforeRows={[
              { label: 'Khoản chi', value: sourceHeadline, isError: false },
              { label: 'Hóa đơn đầu vào', value: 'Chưa gắn hóa đơn người bán', isError: true },
            ]}
            afterTitle="Sau khi lưu"
            afterRows={[
              { label: 'Khoản chi', value: `${watched.invoiceNumber || 'Số HĐ'} - ${watched.sellerName || 'Nhà cung cấp'}`, isSuccess: true },
              { label: 'Hóa đơn đầu vào', value: `${money(previewTotal)} (VAT ${taxGroupLabel(previewRate)})`, isSuccess: true },
            ]}
          />
        )}
        <Form form={form} layout="vertical" onFinish={handleManualCreate}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 14 }}>
            <Form.Item name="templateCode" label="Mẫu số" style={{ marginBottom: 0 }}>
              <Input placeholder="1" />
            </Form.Item>
            <Form.Item name="invoiceSeries" label="Ký hiệu" style={{ marginBottom: 0 }}>
              <Input placeholder="C26TAA" />
            </Form.Item>
            <Form.Item name="invoiceNumber" label="Số hóa đơn" rules={[{ required: true, message: 'Nhập số hóa đơn' }]} style={{ marginBottom: 0 }}>
              <Input placeholder="00001234" />
            </Form.Item>
            <Form.Item name="invoiceDate" label="Ngày lập" rules={[{ required: true, message: 'Chọn ngày lập' }]} style={{ marginBottom: 0 }}>
              <DatePicker placeholder="Chọn ngày lập" onChange={(date) => {
                if (vatRateForDate(form.getFieldValue('vatRate'), date, true) === undefined) form.setFieldValue('vatRate', undefined);
              }} />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14, marginTop: 14 }}>
            <Form.Item
              name="sellerTaxCode"
              label="MST người bán"
              rules={[
                {
                  validator: async (_: unknown, val: string) => {
                    const clean = String(val || '').trim();
                    if (!clean) return;
                    if (!/^\d{10}(-\d{3})?$/.test(clean)) {
                      throw new Error('MST Việt Nam phải gồm 10 số hoặc 13 số (VD: 0101234567 hoặc 0101234567-001).');
                    }
                  },
                },
              ]}
              style={{ marginBottom: 0 }}
            >
              <Input placeholder="0101234567" />
            </Form.Item>
            <Form.Item name="sellerName" label="Tên người bán" rules={[{ required: true, message: 'Nhập tên người bán' }]} style={{ marginBottom: 0 }}>
              <PartnerNameField
                type="supplier"
                placeholder="Chọn hoặc thêm nhà cung cấp"
                onSelectContact={(contact) => {
                  if (contact?.taxCode) form.setFieldsValue({ sellerTaxCode: contact.taxCode });
                }}
              />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1fr', gap: 14, marginTop: 14 }}>
            <Form.Item name="subtotalAmount" label="Tiền chưa thuế (VND)" rules={[{ required: true, message: 'Nhập tiền hàng' }]} style={{ marginBottom: 0 }}>
              <Input type="number" placeholder="1000000" />
            </Form.Item>
            <Form.Item name="vatRate" label="Thuế suất GTGT" rules={[{ required: true, message: 'Chọn thuế suất theo hóa đơn.' }]} style={{ marginBottom: 0 }}>
              <Select
                options={[
                  ...vatRateOptions(previewDate),
                  { value: -1, label: 'Không kê khai, tính thuế' },
                  { value: -2, label: 'Không chịu thuế' },
                ]}
              />
            </Form.Item>
            <Form.Item name="paymentMethod" label="Hình thức thanh toán" style={{ marginBottom: 0 }}>
              <Select
                options={[
                  { value: 'CK', label: 'Chuyển khoản' },
                  { value: 'TM/CK', label: 'Tiền mặt / Chuyển khoản' },
                  { value: 'TM', label: 'Tiền mặt' },
                ]}
              />
            </Form.Item>
            <Form.Item name="expenseAccount" label="TK chi phí / kho" style={{ marginBottom: 0 }}>
              <CoaAccountSelect placeholder="Chọn TK chi phí hoặc kho (VD: 6427, 1561, 153, 242, 211)" />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 14, marginTop: 14 }}>
            <Form.Item name="cqtCode" label="Mã CQT" style={{ marginBottom: 0 }}>
              <Input placeholder="Mã cơ quan thuế nếu có" />
            </Form.Item>
            <Form.Item name="notes" label="Ghi chú" style={{ marginBottom: 0 }}>
              <Input placeholder="Nội dung dịch vụ, hàng hóa mua vào" />
            </Form.Item>
          </div>
          {isCashOverLimit && (
            <div style={{ marginTop: 14 }}>
              <Alert
                type="error"
                showIcon
                message={`Cảnh báo Luật Thuế GTGT 48/2024/QH15 và NĐ 181/2025/NĐ-CP: Hóa đơn từ ${nonCashLimit.toLocaleString('vi-VN')} đ thanh toán bằng Tiền mặt không đủ điều kiện khấu trừ thuế GTGT đầu vào và dễ bị loại chi phí được trừ TNDN. Hãy chuyển sang Chuyển khoản nếu thanh toán qua ngân hàng.`}
              />
            </div>
          )}
          {attachPreview?.after && (
            <div style={{ marginTop: 14 }}>
              <Alert
                type={attachPreview.after.duplicateDetected ? 'error' : (attachPreview.after.requiresSupplementaryFiling ? 'warning' : 'info')}
                showIcon
                message={`Xem trước trước và sau: VAT ${Number(attachPreview.before?.vatAmount || 0).toLocaleString('vi-VN')} đ -> ${Number(attachPreview.after?.vatAmount || 0).toLocaleString('vi-VN')} đ | Trạng thái: ${attachPreview.after.vatDeductionLabel}`}
                description={
                  attachPreview.after.duplicateDetected
                    ? 'Cảnh báo: Hóa đơn này đã tồn tại trên hệ thống.'
                    : `${attachPreview.after.requiresSupplementaryFiling ? 'Kỳ này đã khóa - có thể cần khai bổ sung. ' : ''}${Array.isArray(attachPreview.after.journalLines) && attachPreview.after.journalLines.length > 0 ? `Bút toán: ${attachPreview.after.journalLines.map((l: any) => `${l.debit > 0 ? 'Nợ' : 'Có'} ${l.account}: ${Number(l.debit || l.credit).toLocaleString('vi-VN')} đ`).join(' | ')}` : 'Không phát sinh bút toán mới.'}`
                }
              />
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button htmlType="button" disabled={busy} onClick={onCancel}>Hủy</Button>
            {purchaseDocumentId && (
              <Button
                htmlType="button"
                disabled={busy}
                onClick={async () => {
                  try {
                    const v = form.getFieldsValue();
                    const sub = Math.round(Number(v.subtotalAmount || 0));
                    const rate = Number(v.vatRate);
                    const vat = v.vatAmount !== undefined && v.vatAmount !== '' ? Math.round(Number(v.vatAmount)) : (rate > 0 ? Math.round((sub * rate) / 100) : 0);
                    const { data } = await financeDocumentsApi.attachInvoice(purchaseDocumentId, {
                      templateCode: v.templateCode || '1',
                      invoiceSeries: v.invoiceSeries || '',
                      invoiceNumber: v.invoiceNumber || '',
                      invoiceDate: v.invoiceDate || previewDate,
                      cqtCode: v.cqtCode || '',
                      sellerTaxCode: v.sellerTaxCode || '',
                      sellerName: v.sellerName || '',
                      paymentMethod: v.paymentMethod || 'CK',
                      subtotalAmount: sub,
                      vatRate: rate,
                      vatAmount: vat,
                      totalAmount: sub + vat,
                      expenseAccount: v.expenseAccount || '6427',
                      dryRun: true,
                    });
                    setAttachPreview(data);
                  } catch (err: any) {
                    message.error(err?.response?.data?.message || 'Không xem trước được ảnh hưởng hóa đơn.');
                  }
                }}
              >
                Xem trước ảnh hưởng
              </Button>
            )}
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN} loading={busy}>Lưu hóa đơn đầu vào</Button>
          </div>
        </Form>
      </div>
    </Modal>
  );
};

export const InputEInvoicePanel: React.FC = () => {
  const [rows, setRows] = useState<any[]>([]);
  const [summary, setSummary] = useState({
    totalCount: 0,
    totalSubtotal: 0,
    totalVat: 0,
    deductibleVatTotal: 0,
    totalAmount: 0,
    riskNonCashCount: 0,
    postedCount: 0,
  });
  const [bankOutCandidates, setBankOutCandidates] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [complianceFilter, setComplianceFilter] = useState<'all' | 'risk_non_cash' | 'deductible' | 'unposted'>('all');

  const [createOpen, setCreateOpen] = useState(false);
  const [droppedPdfFile, setDroppedPdfFile] = useState<File | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [conflictDiffs, setConflictDiffs] = useState<Array<{ fileName: string; conflict: any }>>([]);
  const [activeConflict, setActiveConflict] = useState<{ fileName: string; conflict: any } | null>(null);

  const [linkTarget, setLinkTarget] = useState<any>(null);
  const [selectedBankTxId, setSelectedBankTxId] = useState('');
  const [allocationAmount, setAllocationAmount] = useState('');
  const [removingLink, setRemovingLink] = useState('');
  const [unlinkReason, setUnlinkReason] = useState('');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState('CK');

  const [postTarget, setPostTarget] = useState<any>(null);
  const [postExpenseAccount, setPostExpenseAccount] = useState('6427');
  const [postPayableAccount, setPostPayableAccount] = useState('331');
  const [postSplitFromPaid, setPostSplitFromPaid] = useState(false);

  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importProgress, setImportProgress] = useState('');
  const [importBatches, setImportBatches] = useState<Array<{
    id: string;
    kind: 'xml' | 'excel';
    createdAt: string;
    totalInputCount?: number;
    createdCount: number;
    skippedCount: number;
    pendingCount?: number;
    matchedBankCount: number;
    errors: string[];
  }>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kiyovn_input_einv_batches_v1') || '[]');
      return Array.isArray(saved) ? saved.slice(0, 15) : [];
    } catch {
      return [];
    }
  });
  const [selectedHistoryBatchId, setSelectedHistoryBatchId] = useState<string | null>(null);
  const [failedXmlFiles, setFailedXmlFiles] = useState<Array<{ fileName: string; xmlText: string }>>([]);
  const [failedExcelChunks, setFailedExcelChunks] = useState<Array<Array<Record<string, any>>>>([]);
  const abortImportRef = useRef(false);
  const xmlInputRef = useRef<HTMLInputElement>(null);
  const excelInputRef = useRef<HTMLInputElement>(null);

  const persistBatch = (entry: {
    id: string;
    kind: 'xml' | 'excel';
    createdAt: string;
    totalInputCount?: number;
    createdCount: number;
    skippedCount: number;
    pendingCount?: number;
    matchedBankCount: number;
    errors: string[];
  }) => {
    setImportBatches((prev) => {
      const next = [entry, ...prev].slice(0, 15);
      try { localStorage.setItem('kiyovn_input_einv_batches_v1', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const exportBatchErrorsXlsx = (batchLabel: string, errors: string[]) => {
    if (!errors.length) return;
    const rowsData: Array<Array<string | number | boolean>> = [['STT', 'Mã lô', 'Chi tiết lỗi cần kiểm tra']];
    errors.forEach((errText, idx) => rowsData.push([idx + 1, batchLabel, errText]));
    downloadFile(`loi_nhap_hoa_don_${batchLabel}.xlsx`, generateValidXlsxBlob(rowsData));
    message.success(`Đã tải danh sách ${errors.length} lỗi của lô ${batchLabel}.`);
  };

  const load = async (nextCompliance = complianceFilter, nextSearch = search) => {
    setLoading(true);
    try {
      const { data } = await inputEInvoicesApi.list({
        compliance: nextCompliance !== 'all' ? nextCompliance : undefined,
        search: nextSearch.trim() || undefined,
      });
      setRows(Array.isArray(data?.data) ? data.data : []);
      if (data?.summary) setSummary(data.summary);
      setBankOutCandidates(Array.isArray(data?.bankOutCandidates) ? data.bankOutCandidates : []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách hóa đơn điện tử đầu vào.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(complianceFilter, search);
  }, [complianceFilter]);

  const runXmlBatches = async (items: Array<{ fileName: string; xmlText: string }>) => {
    if (!items.length) return;
    setBusy(true);
    setImportErrors([]);
    // Auto-chunk XML by both file count (<=100) and payload size (<=12 MB), preserving original order.
    const MAX_FILES = 100;
    const MAX_BYTES = 12 * 1024 * 1024;
    const chunks: Array<Array<{ fileName: string; xmlText: string }>> = [];
    let current: Array<{ fileName: string; xmlText: string }> = [];
    let currentBytes = 0;
    for (const item of items) {
      const sz = item.xmlText.length * 2;
      if (current.length > 0 && (current.length >= MAX_FILES || currentBytes + sz > MAX_BYTES)) {
        chunks.push(current);
        current = [];
        currentBytes = 0;
      }
      current.push(item);
      currentBytes += sz;
    }
    if (current.length) chunks.push(current);

    let totalCreated = 0;
    let totalSkipped = 0;
    let totalMatched = 0;
    let pendingStoppedCount = 0;
    const allErrors: string[] = [];
    const foundConflicts: Array<{ fileName: string; conflict: any }> = [];
    const retryPool: Array<{ fileName: string; xmlText: string }> = [];
    abortImportRef.current = false;
    try {
      for (let i = 0; i < chunks.length; i += 1) {
        if (abortImportRef.current) {
          for (let j = i; j < chunks.length; j += 1) {
            pendingStoppedCount += chunks[j].length;
            retryPool.push(...chunks[j]);
          }
          break;
        }
        setImportProgress(`Đang đọc lô XML ${i + 1}/${chunks.length} (${chunks[i].length} tệp)...`);
        try {
          const { data } = await inputEInvoicesApi.importXml(chunks[i]);
          totalCreated += Number(data.createdCount || 0);
          totalSkipped += Number(data.skippedCount || 0);
          totalMatched += Number(data.matchedBankCount || 0);
          const errNames = new Set((data.errors || []).map((e: any) => e.fileName));
          for (const e of data.errors || []) {
            allErrors.push(`${e.fileName} - ${e.error}`);
            if (e.conflict) foundConflicts.push({ fileName: e.fileName, conflict: e.conflict });
          }
          for (const f of chunks[i]) if (errNames.has(f.fileName)) retryPool.push(f);
        } catch (err: any) {
          const msg = err?.response?.data?.message || 'Lỗi mạng khi gửi lô XML.';
          allErrors.push(`Lô ${i + 1}/${chunks.length} - ${msg}`);
          retryPool.push(...chunks[i]);
        }
      }
      setFailedXmlFiles(retryPool);
      setImportErrors(allErrors);
      setConflictDiffs(foundConflicts);
      persistBatch({
        id: `XML-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        kind: 'xml',
        createdAt: new Date().toISOString(),
        totalInputCount: items.length,
        createdCount: totalCreated,
        skippedCount: totalSkipped,
        pendingCount: pendingStoppedCount,
        matchedBankCount: totalMatched,
        errors: allErrors.slice(0, 100),
      });
      const summaryMsg = `Tổng ${items.length} tệp: đã xử lý ${totalCreated}, trùng ${totalSkipped}, cần xem ${allErrors.length}, đang chờ ${pendingStoppedCount}. Khớp ngân hàng ${totalMatched}.${chunks.length > 1 ? ` (${chunks.length} lô)` : ''}`;
      if (allErrors.length || pendingStoppedCount > 0) message.warning(summaryMsg);
      else message.success(summaryMsg);
      await load();
    } finally {
      abortImportRef.current = false;
      setImportProgress('');
      setBusy(false);
    }
  };

  const handleXmlUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files: Array<{ fileName: string; xmlText: string }> = [];
    for (let i = 0; i < fileList.length; i += 1) {
      const f = fileList[i];
      files.push({ fileName: f.name, xmlText: await f.text() });
    }
    if (xmlInputRef.current) xmlInputRef.current.value = '';
    await runXmlBatches(files);
  };

  const runExcelChunks = async (chunks: Array<Array<Record<string, any>>>, problems: string[], skippedSheets: string[]) => {
    setBusy(true);
    let totalCreated = 0;
    let totalSkipped = 0;
    let totalMatched = 0;
    let pendingStoppedRows = 0;
    const totalRowsInput = chunks.reduce((s, c) => s + c.length, 0);
    const allErrors: string[] = [...problems];
    const retryChunks: Array<Array<Record<string, any>>> = [];
    abortImportRef.current = false;
    try {
      for (let i = 0; i < chunks.length; i += 1) {
        if (abortImportRef.current) {
          for (let j = i; j < chunks.length; j += 1) {
            pendingStoppedRows += chunks[j].length;
            retryChunks.push(chunks[j]);
          }
          break;
        }
        setImportProgress(`Đang nhập bảng kê lô ${i + 1}/${chunks.length} (${chunks[i].length} dòng)...`);
        try {
          const { data } = await inputEInvoicesApi.importRows(chunks[i]);
          totalCreated += Number(data.createdCount || 0);
          totalSkipped += Number(data.skippedCount || 0);
          totalMatched += Number(data.matchedBankCount || 0);
          for (const e of data.errors || []) {
            const srcRow = chunks[i][e.row - 1];
            allErrors.push(`${srcRow?.sheetName ? `[${srcRow.sheetName}] ` : ''}Dòng ${srcRow?.sourceRow ?? e.row} - ${e.error}`);
          }
        } catch (err: any) {
          allErrors.push(`Lô bảng kê ${i + 1}/${chunks.length} - ${err?.response?.data?.message || 'Lỗi mạng khi nhập bảng kê.'}`);
          retryChunks.push(chunks[i]);
        }
      }
      setFailedExcelChunks(retryChunks);
      setImportErrors(allErrors);
      persistBatch({
        id: `XLSX-${crypto.randomUUID().slice(0, 6).toUpperCase()}`,
        kind: 'excel',
        createdAt: new Date().toISOString(),
        totalInputCount: totalRowsInput,
        createdCount: totalCreated,
        skippedCount: totalSkipped,
        pendingCount: pendingStoppedRows,
        matchedBankCount: totalMatched,
        errors: allErrors.slice(0, 100),
      });
      const sheetNote = skippedSheets.length ? ` Đã bỏ qua trang không có cột hóa đơn: ${skippedSheets.join(', ')}.` : '';
      const result = `Tổng ${totalRowsInput} dòng: đã xử lý ${totalCreated}, trùng ${totalSkipped}, cần xem ${allErrors.length}, đang chờ ${pendingStoppedRows}. Khớp NH ${totalMatched}.${sheetNote}`;
      if (allErrors.length || pendingStoppedRows > 0) message.warning(result);
      else message.success(result);
      await load();
    } finally {
      abortImportRef.current = false;
      setImportProgress('');
      setBusy(false);
    }
  };

  const handleExcelUpload = async (fileList: FileList | null) => {
    const file = fileList?.[0];
    if (!file) return;
    setImportErrors([]);
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const wb = read(buf, { type: 'array' });
      const problems: string[] = [];
      const skippedSheets: string[] = [];
      const seenSheetKeys = new Set<string>();
      const normalized: Array<Record<string, any>> = [];
      // Scan ALL sheets so instruction sheet #1 never hides invoice data on sheet #2+.
      for (const sheetName of wb.SheetNames) {
        const sheet = wb.Sheets[sheetName];
        if (!sheet) continue;
        const rawJson: Array<Record<string, any>> = utils.sheet_to_json(sheet, { defval: '', raw: false, dateNF: 'yyyy-mm-dd' });
        if (!rawJson.length) {
          skippedSheets.push(sheetName);
          continue;
        }
        const sampleKeys = Object.keys(rawJson[0] || {}).map((k) => k.trim().toLowerCase());
        const hasInvoiceHeader = sampleKeys.some((k) => ['số hóa đơn', 'số hđ', 'shdon', 'invoice_number'].includes(k) || k.startsWith('số hóa đơn ('));
        if (!hasInvoiceHeader) {
          skippedSheets.push(sheetName);
          continue;
        }
        rawJson.forEach((r, index) => {
          const sourceRow = Number(r.__rowNum__ ?? (index + 1)) + 1;
          const invoiceNumber = String(pickField(r, ['Số hóa đơn', 'Số HĐ', 'SHDon', 'invoice_number'])).trim();
          const sellerName = String(pickField(r, ['Tên người bán', 'Đơn vị bán', 'Nhà cung cấp', 'seller_name'])).trim();
          const sellerTaxCode = String(pickField(r, ['MST người bán', 'Mã số thuế người bán', 'MST', 'seller_tax_code'])).trim();
          const buyerTaxCode = pickField(r, ['MST người mua', 'Mã số thuế người mua', 'buyer_tax_code']);
          const invoiceSeries = String(pickField(r, ['Ký hiệu hóa đơn', 'Ký hiệu', 'KHHDon', 'invoice_series'])).trim();
          const templateCode = String(pickField(r, ['Ký hiệu mẫu số', 'Mẫu số', 'KHMSHDon', 'template_code']) || '1').trim();
          const invoiceDate = String(pickField(r, ['Ngày lập', 'Ngày hóa đơn', 'NLap', 'invoice_date'])).trim();
          const cqtCode = String(pickField(r, ['Mã CQT', 'Mã của cơ quan thuế', 'MCCQT', 'cqt_code'])).trim();
          const paymentMethod = String(pickField(r, ['Hình thức thanh toán', 'HTTToan', 'payment_method']) || 'TM/CK').trim();
          const subtotalAmount = parseExcelMoney(pickField(r, ['Tổng tiền chưa thuế', 'Tiền hàng', 'Thành tiền chưa thuế', 'TgTCThue', 'subtotal']));
          const vatAmount = parseExcelMoney(pickField(r, ['Tổng tiền thuế', 'Tiền thuế GTGT', 'Thuế GTGT', 'TgTThue', 'vat']));
          const totalAmount = parseExcelMoney(pickField(r, ['Tổng tiền thanh toán', 'Tổng cộng', 'TgTTTBSo', 'total']));
          const vatRate = pickField(r, ['Thuế suất', 'TSuat', 'vat_rate']);
          if (!invoiceNumber || [subtotalAmount, vatAmount, totalAmount].some(n => n !== undefined && !Number.isSafeInteger(n))) {
            problems.push(`[${sheetName}] Dòng ${sourceRow} - ${!invoiceNumber ? 'Thiếu số hóa đơn.' : 'Kiểm tra lại định dạng số tiền.'}`);
            return;
          }
          const dupKey = `${sellerTaxCode}|${invoiceSeries}|${invoiceNumber}|${invoiceDate}`;
          if (seenSheetKeys.has(dupKey)) return;
          seenSheetKeys.add(dupKey);
          normalized.push({
            sheetName,
            sourceRow,
            buyerTaxCode,
            templateCode,
            invoiceSeries,
            invoiceNumber,
            invoiceDate,
            cqtCode,
            sellerTaxCode,
            sellerName,
            paymentMethod,
            subtotalAmount,
            vatAmount,
            totalAmount,
            vatRate,
          });
        });
      }
      if (!normalized.length) {
        setImportErrors(problems);
        setBusy(false);
        return message.warning('Chưa tìm thấy dòng hợp lệ trên các trang tính. Kiểm tra bảng kê.');
      }
      // Auto-chunk rows into <=1000 per request.
      const chunks: Array<Array<Record<string, any>>> = [];
      for (let i = 0; i < normalized.length; i += 1000) chunks.push(normalized.slice(i, i + 1000));
      await runExcelChunks(chunks, problems, skippedSheets);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không đọc được tệp bảng kê Excel Cổng Cục Thuế.');
      setBusy(false);
    } finally {
      if (excelInputRef.current) excelInputRef.current.value = '';
    }
  };

  const allocations: Array<{ id: string; sourceId: string; amount: number; date: string; reference: string }> = linkTarget?.allocations || [];
  const directLink = !allocations.length && Boolean(linkTarget?.bankTxId || linkTarget?.cashTransactionId);
  const availablePayments = bankOutCandidates.filter(b => b.companyId === linkTarget?.companyId
    && (!b.shopId || !linkTarget?.shopId || b.shopId === linkTarget.shopId)
    && !allocations.some(item => item.sourceId === b.id));
  const chosen = availablePayments.find(b => b.id === selectedBankTxId);
  const maxAllocation = Math.min(chosen?.remainingAmount || 0, linkTarget?.remainingAmount || 0);
  const amountValid = Number.isSafeInteger(Number(allocationAmount)) && Number(allocationAmount) > 0 && Number(allocationAmount) <= maxAllocation;

  const handleSaveBankLink = async () => {
    if (!linkTarget || busy || linkTarget.glEntryKey) return;
    setBusy(true);
    try {
      if (removingLink) {
        await documentLinksApi.unlink({ linkId: removingLink, reason: unlinkReason.trim() });
      } else {
        await inputEInvoicesApi.update(linkTarget.id, {
          bankTxId: directLink ? '' : selectedBankTxId,
          paymentMethod: selectedPaymentMethod,
          ...(chosen ? { allocatedAmount: Number(allocationAmount) } : {}),
        });
      }
      message.success(removingLink || directLink ? 'Đã gỡ liên kết.' : 'Đã cập nhật thanh toán.');
      setLinkTarget(null);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không cập nhật được liên kết thanh toán.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostGl = async () => {
    if (!postTarget || busy) return;
    setBusy(true);
    try {
      await inputEInvoicesApi.postToGl(postTarget.id, {
        expenseAccount: postExpenseAccount,
        payableAccount: postSplitFromPaid ? postExpenseAccount : postPayableAccount,
        mode: postSplitFromPaid ? 'split_from_paid' : 'standard',
      });
      message.success(`Đã hạch toán hóa đơn đầu vào ${postTarget.invoiceNumber} vào Sổ Cái.`);
      setPostTarget(null);
      setPostSplitFromPaid(false);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không hạch toán được hóa đơn đầu vào.');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = (row: any) => {
    Modal.confirm({
      title: `Xóa hóa đơn đầu vào ${row.invoiceNumber}?`,
      content: 'Thao tác này chỉ áp dụng với hóa đơn chưa hạch toán Sổ Cái.',
      okText: 'Xóa',
      cancelText: 'Hủy',
      onOk: async () => {
        try {
          await inputEInvoicesApi.remove(row.id);
          message.success('Đã xóa hóa đơn đầu vào.');
          await load();
        } catch (err: any) {
          message.error(err?.response?.data?.message || 'Không xóa được hóa đơn đầu vào.');
        }
      },
    });
  };

  const exportPurchaseRegisterExcel = () => {
    const dataRows = [
      ['Ký hiệu', 'Số hóa đơn', 'Ngày lập', 'MST người bán', 'Tên người bán', 'Tiền chưa thuế', 'Thuế suất', 'Thuế GTGT', 'Tổng thanh toán', 'Khấu trừ GTGT', 'Thanh toán không tiền mặt', 'Mã CQT', 'Trạng thái'],
      ...rows.map((r) => [
        r.invoiceSeries,
        r.invoiceNumber,
        r.invoiceDate,
        r.sellerTaxCode,
        r.sellerName,
        r.subtotalAmount,
        r.vatGroups?.length > 1
          ? r.vatGroups.map((g: InvoiceTaxGroup) => `${taxGroupLabel(g.vatRate)}: ${g.subtotalAmount} + ${g.vatAmount}`).join(' | ')
          : taxGroupLabel(r.vatRate),
        r.vatAmount,
        r.totalAmount,
        r.deductibleVat ? 'Được khấu trừ' : 'Không khấu trừ',
        r.nonCashRequired ? (r.nonCashCompliant ? 'Đã có chứng từ' : 'Thiếu chứng từ NH') : 'Dưới ngưỡng',
        r.cqtCode,
        r.glEntryKey ? 'Đã hạch toán' : 'Chưa hạch toán',
      ]),
    ];
    downloadFile('bang_ke_hoa_don_dau_vao_gtgt.xlsx', generateValidXlsxBlob(dataRows));
    message.success('Đã xuất Bảng kê hóa đơn đầu vào Excel.');
  };

  const handleUnifiedDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    const list = Array.from(e.dataTransfer?.files || []);
    if (!list.length) return;
    const xmlFiles = list.filter((f) => /\.xml$/i.test(f.name) || /xml/i.test(f.type || ''));
    const excelFiles = list.filter((f) => /\.(xlsx|xls|csv)$/i.test(f.name));
    const docFiles = list.filter((f) => /\.(pdf|png|jpe?g|webp)$/i.test(f.name));
    if (xmlFiles.length > 0) {
      const payload = await Promise.all(xmlFiles.map(async (f) => ({ fileName: f.name, xmlText: await f.text() })));
      await runXmlBatches(payload);
      if (docFiles.length > 0) {
        message.info(`Đã nhập ${xmlFiles.length} XML gốc; phát hiện ${docFiles.length} bản PDF/ảnh đi kèm để đối chiếu.`);
      }
      return;
    }
    if (excelFiles.length > 0) {
      const dt = new DataTransfer();
      dt.items.add(excelFiles[0]);
      await handleExcelUpload(dt.files);
      return;
    }
    if (docFiles.length > 0) {
      setDroppedPdfFile(docFiles[0]);
      setCreateOpen(true);
      return;
    }
    message.warning('Định dạng tệp chưa hỗ trợ. Vui lòng dùng XML, PDF, ảnh hóa đơn hoặc Excel.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div
        onDragOver={(e) => { e.preventDefault(); setDropActive(true); }}
        onDragLeave={() => setDropActive(false)}
        onDrop={(e) => void handleUnifiedDrop(e)}
        style={{
          padding: '14px 16px',
          borderRadius: 8,
          border: `1px dashed ${dropActive ? '#009688' : '#CBD5E1'}`,
          background: dropActive ? '#F0FDFA' : 'var(--bg-surface, #FFFFFF)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          fontSize: 13.5,
          color: 'var(--text-secondary, #475569)',
        }}
      >
        <span>
          <UploadOutlined style={{ color: '#009688', marginRight: 8 }} />
          Kéo thả một chỗ cho XML (tự chia lô), PDF, ảnh hóa đơn hoặc bảng kê Excel nhiều trang tính
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button disabled={busy} onClick={() => xmlInputRef.current?.click()}>Chọn XML</Button>
          <Button disabled={busy} onClick={() => excelInputRef.current?.click()}>Chọn Excel</Button>
          <Button type="primary" style={PRIMARY_BTN} onClick={() => { setDroppedPdfFile(null); setCreateOpen(true); }}>
            Đọc PDF / Nhập tay
          </Button>
        </div>
      </div>
      <input
        ref={xmlInputRef}
        type="file"
        accept=".xml,application/xml,text/xml"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => void handleXmlUpload(e.target.files)}
      />
      <input
        ref={excelInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        style={{ display: 'none' }}
        onChange={(e) => void handleExcelUpload(e.target.files)}
      />

      {importProgress && (
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 6, background: '#EFF6FF', color: '#1D4ED8', fontSize: 13.5 }}>
          <span>{importProgress}</span>
          <Button onClick={() => { abortImportRef.current = true; message.info('Đang dừng các lô chưa gửi; phần đã ghi được giữ nguyên.'); }}>
            Dừng hàng chờ
          </Button>
        </div>
      )}
      {importErrors.length > 0 && (
        <details open>
          <summary style={{ cursor: 'pointer', color: 'var(--text-primary)' }}>Cần kiểm tra {importErrors.length} mục chưa nhập</summary>
          <div style={{ display: 'flex', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
            {failedXmlFiles.length > 0 && (
              <Button disabled={busy} onClick={() => void runXmlBatches(failedXmlFiles)}>
                Thử lại {failedXmlFiles.length} tệp XML lỗi
              </Button>
            )}
            {failedExcelChunks.length > 0 && (
              <Button disabled={busy} onClick={() => void runExcelChunks(failedExcelChunks, [], [])}>
                Thử lại {failedExcelChunks.length} lô bảng kê lỗi
              </Button>
            )}
            <Button onClick={() => exportBatchErrorsXlsx('hien_tai', importErrors)}>
              Tải danh sách lỗi (XLSX)
            </Button>
          </div>
          <ul style={{ margin: '4px 0', paddingLeft: 20, overflowWrap: 'anywhere' }}>
            {importErrors.map((error, index) => <li key={index}>{error}</li>)}
          </ul>
          {conflictDiffs.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
              {conflictDiffs.map((c, idx) => (
                <Button key={`${c.fileName}-${idx}`} onClick={() => setActiveConflict(c)}>
                  So bản gốc ({c.fileName})
                </Button>
              ))}
            </div>
          )}
        </details>
      )}
      {importBatches.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
            Lịch sử nhập gần đây ({importBatches.length} lô) - Bấm để mở lô trước
          </summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
            {importBatches.map((b) => {
              const isOpen = selectedHistoryBatchId === b.id;
              const totalCount = b.totalInputCount ?? (b.createdCount + b.skippedCount + b.errors.length + (b.pendingCount || 0));
              return (
                <div key={b.id} style={{ padding: '8px 12px', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)', background: 'var(--bg-surface, #FFFFFF)', fontSize: 12.5 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span>
                      {b.id} ({b.kind.toUpperCase()}) - {new Date(b.createdAt).toLocaleString('vi-VN')} - Tổng {totalCount}: đã xử lý {b.createdCount}, trùng {b.skippedCount}, cần xem {b.errors.length}, đang chờ {b.pendingCount || 0}
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {b.errors.length > 0 && (
                        <>
                          <Button onClick={() => setSelectedHistoryBatchId(isOpen ? null : b.id)}>
                            {isOpen ? 'Ẩn lỗi' : `Mở lô trước (${b.errors.length} lỗi)`}
                          </Button>
                          <Button onClick={() => exportBatchErrorsXlsx(b.id, b.errors)}>
                            Tải lỗi
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                  {isOpen && b.errors.length > 0 && (
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18, color: '#B91C1C' }}>
                      {b.errors.map((errItem, idx) => <li key={idx}>{errItem}</li>)}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </details>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng hóa đơn đầu vào</div>
          <div style={{ fontSize: 20, marginTop: 4 }}>{summary.totalCount} HĐ - {money(summary.totalAmount)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Thuế GTGT đủ điều kiện khấu trừ</div>
          <div style={{ fontSize: 20, color: '#009688', marginTop: 4 }}>{money(summary.deductibleVatTotal)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>HĐ từ 5 triệu chờ chứng từ NH</div>
          <div style={{ fontSize: 20, color: summary.riskNonCashCount > 0 ? '#DC2626' : '#16A34A', marginTop: 4 }}>{summary.riskNonCashCount} hóa đơn</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14 }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đã hạch toán Sổ Cái</div>
          <div style={{ fontSize: 20, marginTop: 4 }}>{summary.postedCount} / {summary.totalCount}</div>
        </div>
      </div>

      {summary.riskNonCashCount > 0 && (
        <Alert
          type="warning"
          showIcon
          message={`${summary.riskNonCashCount} hóa đơn mua vào từ 5 triệu chưa gắn chuyển khoản ngân hàng`}
        />
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm số HĐ, ký hiệu, MST, tên nhà cung cấp..."
            value={search}
            onChange={(e: any) => setSearch(e.target.value)}
            onPressEnter={() => void load(complianceFilter, search)}
            style={{ width: 290 }}
            allowClear
          />
          <Segmented
            value={complianceFilter}
            onChange={(v: any) => setComplianceFilter(v)}
            options={[
              { value: 'all', label: 'Tất cả' },
              { value: 'risk_non_cash', label: `Cần chứng từ NH (${summary.riskNonCashCount})` },
              { value: 'deductible', label: 'Khấu trừ GTGT' },
              { value: 'unposted', label: 'Chưa hạch toán' },
            ]}
          />
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void load(complianceFilter, search)}>Làm mới</Button>
          <Button icon={<DownloadOutlined />} onClick={exportPurchaseRegisterExcel} disabled={!rows.length}>Xuất bảng kê</Button>
          <Button icon={<FileExcelOutlined />} loading={busy} onClick={() => excelInputRef.current?.click()}>Nhập Excel Cổng Cục Thuế</Button>
          <Button icon={<UploadOutlined />} loading={busy} onClick={() => xmlInputRef.current?.click()}>Nhập XML HĐĐT (NĐ 70/2025)</Button>
          <Button
            type="primary"
            style={PRIMARY_BTN}
            icon={<PlusOutlined />}
            onClick={() => setCreateOpen(true)}
          >
            Nhập tay HĐ đầu vào
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="id"
          loading={loading}
          dataSource={rows}
          pagination={{ pageSize: 10 }}
          locale={{ emptyText: 'Chưa có hóa đơn điện tử đầu vào. Hãy bấm Nhập XML HĐĐT (NĐ 70/2025 / TT 32/2025) hoặc Nhập Excel Cổng Cục Thuế.' }}
          columns={[
            {
              title: 'Hóa đơn',
              key: 'inv',
              width: 175,
              render: (_: unknown, r: any) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span>{r.invoiceSeries ? `${r.invoiceSeries} - ` : ''}{r.invoiceNumber}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{r.invoiceDate}{r.cqtCode ? ` - Có mã CQT` : ''}</span>
                </div>
              ),
            },
            {
              title: 'Nhà cung cấp',
              key: 'seller',
              render: (_: unknown, r: any) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span>{r.sellerName || 'Chưa rõ người bán'}</span>
                  <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>MST: {r.sellerTaxCode || 'Chưa có'}</span>
                </div>
              ),
            },
            {
              title: 'Tiền hàng và Thuế',
              key: 'amt',
              width: 190,
              render: (_: unknown, r: any) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span>Tổng: {money(r.totalAmount)}</span>
                  {r.vatGroups?.length > 1 ? (
                    <details>
                      <summary style={{ cursor: 'pointer' }}>
                        {r.vatGroups.map((g: InvoiceTaxGroup) => taxGroupLabel(g.vatRate)).join(' - ')}
                      </summary>
                      {r.vatGroups.map((g: InvoiceTaxGroup) => (
                        <div key={g.vatRate} style={{ fontSize: 12, marginTop: 4 }}>
                          {taxGroupLabel(g.vatRate)} - {money(g.subtotalAmount)} + {money(g.vatAmount)}
                          {g.discountAmount > 0 && <div>Đã giảm {money(g.discountAmount)}</div>}
                        </div>
                      ))}
                    </details>
                  ) : (
                    <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                      Chưa thuế {money(r.subtotalAmount)} - {taxGroupLabel(r.vatRate)} ({money(r.vatAmount)})
                    </span>
                  )}
                </div>
              ),
            },
            {
              title: 'Khấu trừ GTGT và Sổ Cái',
              key: 'status',
              width: 220,
              render: (_: unknown, r: any) => (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {r.nonCashRequired && !r.nonCashCompliant ? (
                      <Tag color="error">Thiếu CK ngân hàng</Tag>
                    ) : r.deductibleVat ? (
                      <Tag color="success">Đủ ĐK khấu trừ</Tag>
                    ) : (
                      <Tag color="default">Không khấu trừ</Tag>
                    )}
                    {r.glEntryKey ? <Tag color="cyan">Đã hạch toán</Tag> : <Tag color="warning">Chưa hạch toán</Tag>}
                  </div>
                  {r.signatureStatusLabel && (
                    <span style={{ fontSize: 11.5, color: r.signatureVerified ? '#15803D' : '#64748B' }}>
                      {r.signatureStatusLabel}
                    </span>
                  )}
                  {r.complianceNote && <span style={{ fontSize: 11.5, color: '#DC2626' }}>{r.complianceNote}</span>}
                </div>
              ),
            },
            {
              title: 'Thao tác',
              key: 'actions',
              width: 270,
              render: (_: unknown, r: any) => (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <Button
                    icon={<LinkOutlined />}
                    onClick={() => {
                      setSelectedBankTxId('');
                      setAllocationAmount('');
                      setRemovingLink('');
                      setUnlinkReason('');
                      setSelectedPaymentMethod(r.paymentMethod || 'CK');
                      setLinkTarget(r);
                    }}
                  >
                    {r.allocatedAmount ? (r.remainingAmount ? 'Đã gắn một phần' : 'Đã gắn') : 'Gắn NH'}
                  </Button>
                  {!r.glEntryKey && (
                    <Button
                      type="primary"
                      style={PRIMARY_BTN}
                      icon={<CheckCircleOutlined />}
                      onClick={() => {
                        setPostExpenseAccount(r.expenseAccount || '6427');
                        setPostPayableAccount(r.bankTxId ? '1121' : (r.payableAccount || '331'));
                        setPostTarget(r);
                      }}
                    >
                      Hạch toán
                    </Button>
                  )}
                  {!r.glEntryKey && (
                    <Button danger icon={<DeleteOutlined />} onClick={() => handleDelete(r)} />
                  )}
                </div>
              ),
            },
          ]}
        />
      </div>

      <InputEInvoiceCreateModal
        open={createOpen}
        initialFile={droppedPdfFile}
        onCancel={() => { setCreateOpen(false); setDroppedPdfFile(null); }}
        onSaved={() => { setCreateOpen(false); setDroppedPdfFile(null); void load(); }}
      />

      <Modal
        title={activeConflict ? `So bản gốc (INV-02) - ${activeConflict.fileName}` : 'So bản gốc hóa đơn trùng khóa'}
        open={Boolean(activeConflict)}
        onCancel={() => setActiveConflict(null)}
        footer={null}
        width={680}
      >
        {activeConflict?.conflict && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 10 }}>
            <Alert
              type="warning"
              showIcon
              message="Trùng người bán, ký hiệu và số hóa đơn nhưng khác số liệu. Đã dừng tự gộp và giữ nguyên bản đã lưu."
            />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, fontSize: 13.5 }}>
              <div style={{ padding: 12, borderRadius: 6, background: '#F0FDF4' }}>
                <div style={{ fontSize: 12.5, color: '#15803D', marginBottom: 6 }}>Bản đã lưu trên sổ</div>
                <div>Số HĐ: {activeConflict.conflict.existing?.invoiceSeries}-{activeConflict.conflict.existing?.invoiceNumber}</div>
                <div>Ngày lập: {activeConflict.conflict.existing?.invoiceDate}</div>
                <div>Trước thuế: {money(activeConflict.conflict.existing?.subtotalAmount)}</div>
                <div>Thuế GTGT: {money(activeConflict.conflict.existing?.vatAmount)}</div>
                <div>Tổng cộng: {money(activeConflict.conflict.existing?.totalAmount)}</div>
              </div>
              <div style={{ padding: 12, borderRadius: 6, background: '#FEF2F2' }}>
                <div style={{ fontSize: 12.5, color: '#B91C1C', marginBottom: 6 }}>Tệp vừa nhập ({activeConflict.fileName})</div>
                <div>Số HĐ: {activeConflict.conflict.incoming?.invoiceSeries}-{activeConflict.conflict.incoming?.invoiceNumber}</div>
                <div>Ngày lập: {activeConflict.conflict.incoming?.invoiceDate}</div>
                <div>Trước thuế: {money(activeConflict.conflict.incoming?.subtotalAmount)}</div>
                <div>Thuế GTGT: {money(activeConflict.conflict.incoming?.vatAmount)}</div>
                <div>Tổng cộng: {money(activeConflict.conflict.incoming?.totalAmount)}</div>
              </div>
            </div>
            <div style={{ fontSize: 13, color: '#334155' }}>
              Chênh lệch tổng tiền: {money(activeConflict.conflict.diff?.totalDiff)} (Trước thuế: {money(activeConflict.conflict.diff?.subtotalDiff)}, Thuế: {money(activeConflict.conflict.diff?.vatDiff)}).
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="primary" style={PRIMARY_BTN} onClick={() => setActiveConflict(null)}>Đã hiểu, giữ bản gốc</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        title={linkTarget ? `Gắn chứng từ thanh toán cho HĐ ${linkTarget.invoiceNumber}` : 'Gắn chứng từ thanh toán'}
        open={Boolean(linkTarget)}
        onCancel={() => !busy && setLinkTarget(null)}
        footer={null}
        width={620}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
          <div>Đã gắn {money(linkTarget?.allocatedAmount)} - Còn lại {money(linkTarget?.remainingAmount)}</div>
          {allocations.map(item => (
            <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <span style={{ flex: 1, overflowWrap: 'anywhere' }}>{[item.date, item.reference || item.sourceId, money(item.amount)].filter(Boolean).join(' - ')}</span>
              {!linkTarget?.glEntryKey && <Button disabled={busy} onClick={() => { setRemovingLink(item.id); setUnlinkReason(''); }}>Gỡ</Button>}
            </div>
          ))}
          {linkTarget?.glEntryKey ? <div>Đã ghi sổ. Chỉ xem thanh toán.</div> : removingLink ? (
            <Input value={unlinkReason} placeholder="Lý do gỡ, ít nhất 3 ký tự" aria-label="Lý do gỡ"
              onChange={e => setUnlinkReason(e.target.value)} />
          ) : directLink ? (
            <div>Đã gắn toàn bộ hóa đơn với {linkTarget.bankTxId || linkTarget.cashTransactionId}.</div>
          ) : linkTarget?.remainingAmount > 0 && (
            <>
              {!allocations.length && <div>
                <div style={{ marginBottom: 3 }}>Hình thức thanh toán</div>
                <Select value={selectedPaymentMethod} style={{ width: '100%' }}
                  onChange={(val: string) => { setSelectedPaymentMethod(val); setSelectedBankTxId(''); setAllocationAmount(''); }}
                  options={[{ value: 'CK', label: 'Chuyển khoản' }, { value: 'TM/CK', label: 'Tiền mặt hoặc chuyển khoản' }, { value: 'TM', label: 'Tiền mặt' }]} />
              </div>}
              {!/^(tm|tiền mặt)$/i.test(selectedPaymentMethod) && <div>
                <div style={{ marginBottom: 3 }}>Khoản chi</div>
                <Select allowClear showSearch value={selectedBankTxId || undefined} placeholder="Chọn giao dịch trên sao kê"
                  style={{ width: '100%' }}
                  onChange={(val: string) => {
                    setSelectedBankTxId(val || '');
                    const bank = availablePayments.find(b => b.id === val);
                    setAllocationAmount(bank ? String(Math.min(bank.remainingAmount, linkTarget.remainingAmount)) : '');
                  }}
                  options={availablePayments.map(b => ({ value: b.id,
                    label: `${b.date} - Còn ${money(b.remainingAmount)} - ${String(b.content || b.referenceCode || '').slice(0, 65)}`,
                  }))} />
              </div>}
              {chosen && <div>
                <div style={{ marginBottom: 3 }}>Số tiền phân bổ (VND)</div>
                <Input type="number" min={1} max={maxAllocation} step={1} value={allocationAmount}
                  aria-label="Số tiền phân bổ" onChange={e => setAllocationAmount(e.target.value)} />
                <div role="status" style={{ marginTop: 3 }}>
                  {amountValid ? `Sau khi lưu, khoản chi còn ${money(chosen.remainingAmount - Number(allocationAmount))}, hóa đơn còn ${money(linkTarget.remainingAmount - Number(allocationAmount))}.` : `Nhập số nguyên từ 1 đến ${money(maxAllocation)}.`}
                </div>
              </div>}
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={busy} onClick={() => removingLink ? setRemovingLink('') : setLinkTarget(null)}>{removingLink ? 'Quay lại' : 'Đóng'}</Button>
            {!linkTarget?.glEntryKey && (removingLink || directLink || linkTarget?.remainingAmount > 0) && (
              <Button type="primary" style={PRIMARY_BTN} loading={busy}
                disabled={removingLink ? unlinkReason.trim().length < 3 : directLink ? false : chosen ? !amountValid : Boolean(allocations.length || selectedPaymentMethod === linkTarget?.paymentMethod)}
                onClick={() => void handleSaveBankLink()}>
                {removingLink || directLink ? 'Gỡ liên kết' : chosen ? 'Lưu phân bổ' : 'Lưu'}
              </Button>
            )}
          </div>
        </div>
      </Modal>

      <Modal
        title={postTarget ? `Hạch toán Sổ Cái HĐ đầu vào ${postTarget.invoiceNumber}` : 'Hạch toán Sổ Cái'}
        open={Boolean(postTarget)}
        onCancel={() => !busy && setPostTarget(null)}
        footer={null}
        width={540}
      >
        {postTarget && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
              {postSplitFromPaid
                ? (postTarget.deductibleVat && postTarget.vatAmount > 0
                  ? `Tách VAT đầu vào từ chứng từ đã hạch toán chi phí: Nợ 1331 (${money(postTarget.vatAmount)}) / Có ${postExpenseAccount} (${money(postTarget.vatAmount)}).`
                  : 'Hóa đơn không có VAT đầu vào được khấu trừ nên không cần tách bút toán.')
                : (postTarget.deductibleVat && postTarget.vatAmount > 0
                  ? `Hạch toán khấu trừ GTGT: Nợ ${postExpenseAccount} (${money(postTarget.subtotalAmount)}) + Nợ 1331 (${money(postTarget.vatAmount)}) / Có ${postPayableAccount} (${money(postTarget.totalAmount)}).`
                  : `VAT không đủ điều kiện khấu trừ sẽ tính vào chi phí: Nợ ${postExpenseAccount} (${money(postTarget.totalAmount)}) / Có ${postPayableAccount} (${money(postTarget.totalAmount)}).`)}
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={postSplitFromPaid}
                onChange={(e) => setPostSplitFromPaid(e.target.checked)}
              />
              <span>Phiếu chi ngân hàng đã hạch toán toàn bộ tiền vào {postExpenseAccount} (chỉ tách thuế GTGT đầu vào TK 1331)</span>
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: postSplitFromPaid ? '1fr' : '1fr 1fr', gap: 14 }}>
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>{postSplitFromPaid ? 'Tài khoản chi phí đã hạch toán gốc' : 'Tài khoản Nợ (Chi phí / Kho)'}</div>
                <Select
                  value={postExpenseAccount}
                  style={{ width: '100%' }}
                  onChange={(val: string) => setPostExpenseAccount(val)}
                  options={[
                    { value: '6427', label: '6427 - Dịch vụ mua ngoài' },
                    { value: '6428', label: '6428 - Chi phí bằng tiền khác' },
                    { value: '641', label: '641 - Chi phí bán hàng' },
                    { value: '1561', label: '1561 - Hàng hóa' },
                    { value: '153', label: '153 - Công cụ dụng cụ' },
                    { value: '242', label: '242 - Chi phí trả trước' },
                    { value: '211', label: '211 - Tài sản cố định' },
                  ]}
                />
              </div>
              {!postSplitFromPaid && (
              <div>
                <div style={{ fontSize: 13, marginBottom: 4 }}>Tài khoản Có (Thanh toán / Công nợ)</div>
                <Select
                  value={postPayableAccount}
                  style={{ width: '100%' }}
                  onChange={(val: string) => setPostPayableAccount(val)}
                  options={[
                    { value: '331', label: '331 - Phải trả người bán' },
                    { value: '1121', label: '1121 - Tiền gửi ngân hàng' },
                    { value: '1111', label: '1111 - Tiền mặt' },
                  ]}
                />
              </div>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={busy} onClick={() => setPostTarget(null)}>Hủy</Button>
              <Button type="primary" style={PRIMARY_BTN} loading={busy} onClick={() => void handlePostGl()}>Ghi Sổ Cái</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
