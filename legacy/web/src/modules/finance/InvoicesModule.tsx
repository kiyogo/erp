import { EInvoiceModule } from './EInvoiceModule';
import React, { useEffect, useMemo, useState } from 'react';
import {
  PlusOutlined,
  SearchOutlined,
  ReloadOutlined,
  FileTextOutlined,
  EyeOutlined,
  DownloadOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { Modal, Form, Input, Select, Button, message, Tag, Drawer } from '../../custom-ui';
import { financeDocumentsApi, FinanceDocument } from '../../api/endpoints';
import { ContactSelect } from '../crm/ContactSelect';
import { vatRateOptions, vatRateForDate } from './vatRateRules';
import { PaymentMethodField } from './TradeTermsFields';
import { termsFromValues } from './tradeTerms';
import { DocumentLinesEditor, DocumentLinesLink, DocumentLinesModal } from './DocumentLinesEditor';
import { linesDraftProblem, subtotalAfterEdit, linesPayload, type DocumentLineDraft } from './documentLines';
import { LedgerPostingModal, ledgerPostingColumn, useLedgerPostings } from './LedgerPostingModal';
import { DocumentPaymentModal, documentPaymentColumn } from './DocumentPaymentModal';
import type { FinanceDocument as PayableDocument } from '../../api/endpoints';
import type { LedgerSourceKind } from '../../api/endpoints';
import { useDomainEventInvalidation } from '../../services/domainEvents';

const formatMoney = (value: number) => `${(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const currentBusinessDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const outputSubtype = 'Đầu ra';
const inputSubtype = 'Đầu vào';

type InvoiceTypeFilter = 'all' | typeof outputSubtype | typeof inputSubtype;

export const InvoicesModule: React.FC<{ typeFilterDefault?: InvoiceTypeFilter }> = ({ typeFilterDefault = 'all' }) => {
  const [electronic, setElectronic] = useState(typeFilterDefault === outputSubtype);
  return <>
    <div role="group" aria-label="Nguồn hóa đơn" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '8px 10px' }}>
      <Button type={electronic ? 'primary' : 'default'} onClick={() => setElectronic(true)}>Hóa đơn điện tử đầu ra</Button>
      <Button type={!electronic ? 'primary' : 'default'} onClick={() => setElectronic(false)}>Chứng từ tài chính nhập riêng</Button>
    </div>
    {electronic ? <EInvoiceModule /> : <FinanceInvoiceRegister typeFilterDefault={typeFilterDefault} />}
  </>;
};

const FinanceInvoiceRegister: React.FC<{ typeFilterDefault: InvoiceTypeFilter }> = ({ typeFilterDefault }) => {
  const [data, setData] = useState<FinanceDocument[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [typeFilter, setTypeFilter] = useState<InvoiceTypeFilter>(typeFilterDefault);
  const [modalOpen, setModalOpen] = useState(false);
  const [invoiceSubtype, setInvoiceSubtype] = useState<string>(outputSubtype);
  const [invoiceDate, setInvoiceDate] = useState(() => currentBusinessDate());
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedInvoice, setSelectedInvoice] = useState<FinanceDocument | null>(null);
  const [lines, setLines] = useState<DocumentLineDraft[]>([]);
  const [linesTarget, setLinesTarget] = useState<FinanceDocument | null>(null);
  const [form] = Form.useForm();
  const { posted: ledgerPosted, reload: reloadLedgerPostings } = useLedgerPostings();
  const [ledgerTarget, setLedgerTarget] = useState<{ kind: LedgerSourceKind; key: string; title: string } | null>(null);
  const [payTarget, setPayTarget] = useState<PayableDocument | null>(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const response = await financeDocumentsApi.getAll({ documentType: 'invoice' });
      if (!Array.isArray(response.data?.data)) throw new Error('Dữ liệu hóa đơn không hợp lệ.');
      setData(response.data.data);
    } catch (error: any) {
      setData([]);
      message.error(error?.response?.data?.message || 'Không tải được hóa đơn.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useDomainEventInvalidation(['link.confirmed', 'link.unlinked', 'cash.updated', 'einvoice.updated', 'alert.updated'], () => {
    void loadData();
  });

  const validData = data.filter((item) => !['Đã hủy', 'Hóa đơn nháp'].includes(item.status));
  const totalIn = validData.filter((item) => item.subtype === inputSubtype).reduce((sum, item) => sum + item.amount, 0);
  const totalOut = validData.filter((item) => item.subtype === outputSubtype).reduce((sum, item) => sum + item.amount, 0);
  const vatOut = validData.filter((item) => item.subtype === outputSubtype).reduce((sum, item) => sum + item.vatAmount, 0);
  const vatIn = validData.filter((item) => item.subtype === inputSubtype).reduce((sum, item) => sum + item.vatAmount, 0);
  const vatDifference = vatOut - vatIn;

  const filteredData = useMemo(() => {
    const keyword = searchText.trim().toLowerCase();
    return data.filter((item) => {
      const matchSearch =
        !keyword ||
        (item.code || '').toLowerCase().includes(keyword) ||
        (item.partnerName || '').toLowerCase().includes(keyword) ||
        (item.taxCode || '').toLowerCase().includes(keyword);
      const matchType = typeFilter === 'all' || item.subtype === typeFilter;
      return matchSearch && matchType;
    });
  }, [data, searchText, typeFilter]);

  const handleCreate = async (values: any) => {
    if (saving) return;
    const subTotal = Number(values.subTotal) || 0;
    const vatRate = Number(values.vatRate) || 0;
    const vatAmount = Math.round((subTotal * vatRate) / 100);
    const amount = subTotal + vatAmount;
    const linesProblem = linesDraftProblem(lines);
    if (linesProblem) {
      message.error(linesProblem);
      return;
    }
    setSaving(true);
    try {
      await financeDocumentsApi.create({
        documentType: 'invoice',
        subtype: values.subtype,
        contactId: values.contactId || undefined,
        partnerName: values.partnerName,
        description: values.description || '',
        amount,
        paidAmount: 0,
        documentDate: values.documentDate || currentBusinessDate(),
        dueDate: values.dueDate || '',
        status: values.status || 'Hóa đơn nháp',
        taxCode: values.taxCode || '',
        vatRate,
        vatAmount,
        terms: termsFromValues(values),
        ...(lines.length ? { lines: linesPayload(lines) } : {}),
      } as any);
      message.success('Đã lưu hóa đơn. Lập phiếu thu hoặc chi bằng nút Thu tiền, Chi tiền ở cột Thanh toán.');
      setModalOpen(false);
      setLines([]);
      form.resetFields();
      await loadData();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu hóa đơn.');
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    {
      title: 'Số hóa đơn',
      dataIndex: 'code',
      key: 'code',
      render: (code: string, record: FinanceDocument) => (
        <div>
          <div style={{ color: '#009688', display: 'flex', alignItems: 'center', gap: 6 }}>
            <FileTextOutlined /> {code}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{record.documentDate}</div>
          {record.terms?.invoiceNo && <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>Số hóa đơn {record.terms.invoiceNo}{record.terms.invoiceSymbol ? `, ký hiệu ${record.terms.invoiceSymbol}` : ''}</div>}
          {(record.termWarnings || []).map((warning) => <div key={warning} style={{ fontSize: 11.5, color: '#D97706' }}>{warning}</div>)}
        </div>
      ),
    },
    { title: 'Loại', dataIndex: 'subtype', key: 'subtype', width: 135, render: (value: string) => <Tag color={value === outputSubtype || value.includes('Bán') ? 'blue' : 'purple'}>{value}</Tag> },
    {
      title: 'Đối tác và MST',
      key: 'partnerName',
      render: (_: any, record: FinanceDocument) => (
        <div>
          <div style={{ color: 'var(--text-primary, #0F172A)' }}>{record.partnerName}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>MST: {record.taxCode || 'Chưa nhập'}</div>
          <DocumentLinesLink document={record} onOpen={setLinesTarget} />
        </div>
      ),
    },
    { title: 'Tổng trước thuế', key: 'subTotal', width: 150, render: (_: any, record: FinanceDocument) => formatMoney(Math.max(0, record.amount - record.vatAmount)) },
    { title: 'VAT', dataIndex: 'vatAmount', key: 'vatAmount', width: 130, render: (value: number, record: FinanceDocument) => <span style={{ color: '#D97706' }}>{formatMoney(value)} ({record.vatRate}%)</span> },
    { title: 'Tổng thanh toán', dataIndex: 'amount', key: 'amount', width: 160, render: (value: number) => <span>{formatMoney(value)}</span> },
    { title: 'Còn công nợ', dataIndex: 'remainingAmount', key: 'remainingAmount', width: 140, render: (value: number) => <span style={{ color: value > 0 ? '#DC2626' : '#16A34A' }}>{formatMoney(value)}</span> },
    { title: 'Trạng thái', dataIndex: 'status', key: 'status', width: 140, render: (value: string) => <Tag color={value === 'Đã thanh toán' ? 'success' : value === 'Đã hủy' ? 'error' : 'processing'}>{value}</Tag> },
    {
      title: 'Thao tác',
      key: 'actions',
      width: 105,
      render: (_: any, record: FinanceDocument) => (
        <Button icon={<EyeOutlined />} onClick={() => { setSelectedInvoice(record); setDrawerOpen(true); }}>
          Xem
        </Button>
      ),
    },
    documentPaymentColumn((record) => setPayTarget(record)),
    ledgerPostingColumn('documents', ledgerPosted, (key, title) => setLedgerTarget({ kind: 'documents', key, title }), (record) => record.code),
  ];

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng hóa đơn đầu ra</div>
          <div style={{ fontSize: 24, color: '#009688', marginTop: 4 }}>{formatMoney(totalOut)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tổng hóa đơn đầu vào</div>
          <div style={{ fontSize: 24, color: '#7C3AED', marginTop: 4 }}>{formatMoney(totalIn)}</div>
        </div>
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: '14px 18px' }}>
          <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Chênh lệch GTGT ghi nhận</div>
          <div style={{ fontSize: 24, color: vatDifference > 0 ? '#DC2626' : '#16A34A', marginTop: 4 }}>{formatMoney(vatDifference)}</div>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { key: 'all', label: 'Tất cả hóa đơn' },
            { key: outputSubtype, label: 'Đầu ra', icon: <UploadOutlined style={{ color: '#3B82F6' }} /> },
            { key: inputSubtype, label: 'Đầu vào', icon: <DownloadOutlined style={{ color: '#10B981' }} /> },
          ].map((tab) => (
            <Button
              key={tab.key}
              icon={tab.icon}
              aria-pressed={typeFilter === tab.key}
              onClick={() => setTypeFilter(tab.key as InvoiceTypeFilter)}
              style={{
                backgroundColor: typeFilter === tab.key ? '#E0F2F1' : '#FFFFFF',
                borderColor: typeFilter === tab.key ? '#009688' : '#CBD5E1',
                color: typeFilter === tab.key ? '#00796B' : '#475569',
              }}
            >
              {tab.label}
            </Button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <Input
            prefix={<SearchOutlined style={{ color: '#94A3B8' }} />}
            placeholder="Tìm số HĐ, đối tác, MST..."
            value={searchText}
            onChange={(event) => setSearchText(event.target.value)}
            style={{ width: 280 }}
            allowClear
          />
          <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadData()}>Làm mới</Button>
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => {
              const today = currentBusinessDate();
              form.resetFields();
              setLines([]);
              const subtype = typeFilter === 'all' ? outputSubtype : typeFilter;
              setInvoiceSubtype(subtype);
              setInvoiceDate(today);
              form.setFieldsValue({ subtype, documentDate: today, vatRate: undefined, status: 'Hóa đơn nháp' });
              setModalOpen(true);
            }}
            style={{ backgroundColor: '#009688', borderColor: '#009688' }}
          >
            Thêm hóa đơn
          </Button>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable dataSource={filteredData} columns={columns} loading={loading} pagination={{ pageSize: 8 }} locale={{ emptyText: 'Chưa có hóa đơn tài chính.' }} />
      </div>

      <DocumentLinesModal document={linesTarget} onClose={() => setLinesTarget(null)} />
      <DocumentPaymentModal target={payTarget} onClose={() => setPayTarget(null)} onPaid={() => void loadData()} />
      <LedgerPostingModal target={ledgerTarget} onClose={() => setLedgerTarget(null)} onPosted={() => void reloadLedgerPostings()} />
      <Modal title="Thêm hóa đơn tài chính" open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={960}>
        <Form form={form} layout="vertical" onFinish={handleCreate} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="terms_invoiceNo" label="Số hóa đơn" rules={[{ required: true, whitespace: true }]}>
              <Input placeholder="Nhập số hóa đơn thật" />
            </Form.Item>
            <Form.Item name="subtype" label="Loại hóa đơn" rules={[{ required: true }]}>
              <Select
                onChange={(val: string) => setInvoiceSubtype(val || outputSubtype)}
                options={[{ label: 'Hóa đơn đầu ra', value: outputSubtype }, { label: 'Hóa đơn đầu vào', value: inputSubtype }]}
              />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="terms_invoiceSymbol" label="Ký hiệu hóa đơn">
              <Input />
            </Form.Item>
            <PaymentMethodField />
          </div>
          <Form.Item name="contactId" label={invoiceSubtype === inputSubtype ? 'Chọn nhà cung cấp trong danh bạ' : 'Chọn khách hàng trong danh bạ'}>
            <ContactSelect
              type={invoiceSubtype === inputSubtype ? 'supplier' : 'customer'}
              allowClear
              onSelectContact={(selected) => {
                if (selected) {
                  form.setFieldsValue({
                    contactId: selected.id || selected.key,
                    partnerName: selected.name,
                    taxCode: selected.taxCode || '',
                  });
                }
              }}
            />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="partnerName" label="Đối tác" rules={[{ required: true, whitespace: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="taxCode" label="Mã số thuế">
              <Input />
            </Form.Item>
          </div>
          <Form.Item name="description" label="Nội dung hóa đơn">
            <Input.TextArea rows={2} />
          </Form.Item>
          <DocumentLinesEditor value={lines} onChange={(next) => {
            setLines(next);
            form.setFieldValue('subTotal', subtotalAfterEdit(next));
          }} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="subTotal" label={lines.length ? 'Tiền trước thuế theo các dòng hàng' : 'Tiền trước thuế'} rules={[{ required: true }]}>
              <Input type="number" min={1} disabled={lines.length > 0} />
            </Form.Item>
            <Form.Item name="vatRate" label="Thuế suất GTGT" rules={[{ required: true, message: 'Chọn thuế suất.' }, { enum: vatRateOptions(invoiceDate).map(o => o.value), message: 'Chọn lại thuế suất theo ngày hóa đơn.' }]}>
              <Select placeholder="Chọn theo hóa đơn" options={vatRateOptions(invoiceDate)} />
            </Form.Item>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="documentDate" label="Ngày hóa đơn" rules={[{ required: true }]}>
              <Input type="date" onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                const date = event.target.value;
                setInvoiceDate(date);
                if (vatRateForDate(form.getFieldValue('vatRate'), date) === undefined) form.setFieldValue('vatRate', undefined);
              }} />
            </Form.Item>
            <Form.Item name="dueDate" label="Hạn thanh toán">
              <Input type="date" />
            </Form.Item>
          </div>
          <Form.Item name="status" label="Trạng thái" initialValue="Hóa đơn nháp">
            <Select options={[{ label: 'Hóa đơn nháp', value: 'Hóa đơn nháp' }, { label: 'Đã phát hành', value: 'Đã phát hành' }, { label: 'Đã thanh toán', value: 'Đã thanh toán' }, { label: 'Đã hủy', value: 'Đã hủy' }]} />
          </Form.Item>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 10 }}>
            Lưu chứng từ kế toán hóa đơn đầu ra hoặc đầu vào; thao tác này không tự ký số hoặc phát hành hóa đơn điện tử lên cơ quan thuế.
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
            <Button disabled={saving} onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" loading={saving} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu hóa đơn
            </Button>
          </div>
        </Form>
      </Modal>

      <Drawer title="Chi tiết hóa đơn" open={drawerOpen} onClose={() => setDrawerOpen(false)} width={560}>
        {selectedInvoice && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: 'var(--bg-subtle, #F8FAFC)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 16 }}>
              <div style={{ fontSize: 13, color: '#009688' }}>{selectedInvoice.code}</div>
              <div style={{ fontSize: 17, color: 'var(--text-primary, #0F172A)', marginTop: 4 }}>{selectedInvoice.partnerName}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>Ngày: {selectedInvoice.documentDate} - MST: {selectedInvoice.taxCode || 'Chưa nhập'}</div>
              <DocumentLinesLink document={selectedInvoice} onOpen={setLinesTarget} />
            </div>
            <div style={{ border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 14, fontSize: 13, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Tiền trước thuế</span><span>{formatMoney(selectedInvoice.amount - selectedInvoice.vatAmount)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>VAT ({selectedInvoice.vatRate}%)</span><span style={{ color: '#D97706' }}>{formatMoney(selectedInvoice.vatAmount)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 4 }}><span>Tổng thanh toán</span><span style={{ color: '#009688' }}>{formatMoney(selectedInvoice.amount)}</span></div>
            </div>
            <div style={{ color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
              Không hiển thị mã cơ quan thuế hoặc chữ ký số giả. Khi có tích hợp thật, trạng thái phát hành/ký số cần lấy từ dịch vụ hóa đơn điện tử được cấp quyền.
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};
