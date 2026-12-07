import React, { useEffect, useState } from 'react';
import {
  CheckOutlined,
  QuestionCircleOutlined,
  SaveOutlined,
  SearchOutlined,
  SendOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import {
  Button,
  Form,
  Input,
  Modal,
  Select,
  Tag,
  message,
} from '../../custom-ui';
import { taxHubApi, type TaxHubEInvoice } from '../../api/endpoints';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;

const INVOICE_TAG: Record<string, { color: string; label: string }> = {
  draft: { color: 'default', label: 'Nháp' },
  voided_draft: { color: 'default', label: 'Nháp không xuất' },
  queued: { color: 'processing', label: 'Chờ gửi' },
  processing: { color: 'processing', label: 'Đang cấp mã' },
  issued: { color: 'success', label: 'Đã phát hành' },
  adjusted: { color: 'warning', label: 'Điều chỉnh' },
  replaced: { color: 'warning', label: 'Thay thế' },
  failed: { color: 'error', label: 'Lỗi' },
};

export const SePayEInvoiceConfigPanel: React.FC = () => {
  const [cfg, setCfg] = useState<any>({});
  const [providers, setProviders] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    void taxHubApi.getSePayConfig().then(({ data }) => {
      const c = data.config || {};
      setCfg(c);
      form.setFieldsValue({
        einvoiceEnvironment: c.einvoiceEnvironment || 'sandbox',
        einvoiceClientId: c.einvoiceClientId || '',
        einvoiceClientSecret: '',
        einvoiceProviderAccountId: c.einvoiceProviderAccountId || '',
        einvoiceTemplateCode: c.einvoiceTemplateCode || '1',
        einvoiceSeries: c.einvoiceSeries || 'C26M',
      });
    }).catch(() => {});
  }, []);

  const handleSave = async (values: any) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        einvoiceEnabled: true,
        einvoiceEnvironment: values.einvoiceEnvironment || 'sandbox',
        einvoiceClientId: values.einvoiceClientId || '',
        einvoiceProviderAccountId: values.einvoiceProviderAccountId || '',
        einvoiceTemplateCode: values.einvoiceTemplateCode || '1',
        einvoiceSeries: values.einvoiceSeries || 'C26M',
      };
      if (values.einvoiceClientSecret) payload.einvoiceClientSecret = values.einvoiceClientSecret;
      const { data } = await taxHubApi.saveSePayConfig(payload);
      setCfg(data.config || {});
      form.setFieldsValue({ einvoiceClientSecret: '' });
      message.success('Đã lưu cấu hình SePay eInvoice.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được cấu hình HĐĐT.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const { data } = await taxHubApi.testSePayEInvoice();
      setProviders(data.providerAccounts || []);
      message.success(`Kết nối ${data.environment} thành công (${(data.providerAccounts || []).length} nhà cung cấp).`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Kiểm tra SePay eInvoice thất bại.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>Kết nối SePay eInvoice API</span>
          <Tag color={cfg.einvoiceClientSecretConfigured ? 'success' : 'default'}>
            {cfg.einvoiceClientSecretConfigured ? cfg.einvoiceEnvironment : 'Chưa cấu hình'}
          </Tag>
        </div>
        <Button icon={<QuestionCircleOutlined />} onClick={() => setGuideOpen(true)}>Hướng dẫn</Button>
      </div>
      <Form form={form} layout="vertical" onFinish={handleSave}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Form.Item name="einvoiceEnvironment" label="Môi trường">
            <Select options={[{ value: 'sandbox', label: 'Sandbox' }, { value: 'production', label: 'Production' }]} />
          </Form.Item>
          <Form.Item name="einvoiceClientId" label="Client ID">
            <Input placeholder="SePay eInvoice Client ID" />
          </Form.Item>
          <Form.Item name="einvoiceClientSecret" label="Client Secret">
            <Input placeholder={cfg.einvoiceClientSecretConfigured ? cfg.einvoiceClientSecretPreview : 'Nhập secret'} />
          </Form.Item>
          <Form.Item name="einvoiceProviderAccountId" label="Mã TK nhà cung cấp">
            <Input placeholder={providers[0]?.id || 'Bấm Kiểm tra để lấy mã'} />
          </Form.Item>
          <Form.Item name="einvoiceTemplateCode" label="Mẫu số">
            <Input placeholder="1" />
          </Form.Item>
          <Form.Item name="einvoiceSeries" label="Ký hiệu">
            <Input placeholder="C26M" />
          </Form.Item>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN} disabled={saving}>Lưu</Button>
          <Button icon={<CheckOutlined />} disabled={testing} onClick={() => void handleTest()}>Kiểm tra kết nối</Button>
        </div>
      </Form>
      <Modal title="Kết nối SePay eInvoice" open={guideOpen} onCancel={() => setGuideOpen(false)} footer={null} width={520}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14, fontSize: 13 }}>
          <div>1. Liên kết tài khoản hóa đơn điện tử (MISA, Viettel, VNPT, EasyInvoice...) trên my.sepay.vn.</div>
          <div>2. Tạo Client ID và Client Secret cho môi trường Sandbox hoặc Production, dán vào đây rồi bấm Lưu.</div>
          <div>3. Bấm Kiểm tra kết nối để lấy Mã TK nhà cung cấp, sau đó phát hành trực tiếp tại mục Hóa đơn nháp.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <Button type="primary" style={PRIMARY_BTN} onClick={() => setGuideOpen(false)}>Đóng</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export const SyncedEInvoiceQueue: React.FC<{ draftsOnly?: boolean }> = ({ draftsOnly = false }) => {
  const [rows, setRows] = useState<TaxHubEInvoice[]>([]);
  const [reasonModal, setReasonModal] = useState<{ id: string; action: 'adjust' | 'replace' } | null>(null);
  const [reason, setReason] = useState('');

  const load = async () => {
    try {
      const { data } = await taxHubApi.listEInvoices({ status: draftsOnly ? 'draft' : undefined, limit: 150 });
      setRows(data.data || []);
    } catch {
      setRows([]);
    }
  };

  useEffect(() => {
    void load();
  }, [draftsOnly]);

  if (!rows.length) return null;

  const runAction = async (id: string, action: 'issue' | 'sync') => {
    try {
      if (action === 'issue') await taxHubApi.issueEInvoice(id);
      else await taxHubApi.syncEInvoice(id);
      message.success(action === 'issue' ? 'Đã gửi phát hành.' : 'Đã cập nhật trạng thái.');
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác HĐĐT thất bại.');
    }
  };

  const submitReason = async () => {
    if (!reasonModal) return;
    try {
      if (reasonModal.action === 'adjust') await taxHubApi.adjustEInvoice(reasonModal.id, reason);
      else await taxHubApi.replaceEInvoice(reasonModal.id, reason);
      message.success('Đã gửi yêu cầu.');
      setReasonModal(null);
      setReason('');
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác thất bại.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span>{draftsOnly ? 'Hóa đơn chờ phát hành từ ứng dụng' : 'Hóa đơn đồng bộ qua API'} ({rows.length})</span>
        <Button icon={<SyncOutlined />} onClick={() => void load()}>Làm mới</Button>
      </div>
      <div className="transparent-table-card">
        <KTable
          rowKey="id"
          pagination={{ pageSize: 10 }}
          dataSource={rows}
          columns={[
            { title: 'Mã tham chiếu', dataIndex: 'referenceCode', key: 'referenceCode', width: 175 },
            { title: 'Ứng dụng', dataIndex: 'appCode', key: 'appCode', width: 95 },
            { title: 'Người mua', key: 'buyer', render: (_: unknown, r: TaxHubEInvoice) => r.buyer?.taxCode ? `${r.buyer.name} · ${r.buyer.taxCode}` : (r.buyer?.name || 'Khách lẻ') },
            { title: 'Tổng tiền', dataIndex: 'totalAmount', key: 'totalAmount', width: 125, render: money },
            { title: 'Số HĐ', dataIndex: 'invoiceNumber', key: 'invoiceNumber', width: 100 },
            {
              title: 'Trạng thái',
              dataIndex: 'status',
              key: 'status',
              width: 115,
              render: (s: string) => {
                const tag = INVOICE_TAG[s] || { color: 'default', label: s };
                return <Tag color={tag.color}>{tag.label}</Tag>;
              },
            },
            {
              title: 'Thao tác',
              key: 'act',
              width: 240,
              render: (_: unknown, r: TaxHubEInvoice) => (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {['draft', 'failed'].includes(r.status) && <Button icon={<SendOutlined />} onClick={() => void runAction(r.id, 'issue')}>Phát hành</Button>}
                  {['processing', 'issued'].includes(r.status) && <Button icon={<SyncOutlined />} onClick={() => void runAction(r.id, 'sync')}>Cập nhật</Button>}
                  {r.status === 'issued' && <Button onClick={() => { setReason(''); setReasonModal({ id: r.id, action: 'adjust' }); }}>Điều chỉnh</Button>}
                  {r.pdfUrl && <Button onClick={() => window.open(r.pdfUrl, '_blank')}>PDF</Button>}
                  {r.xmlUrl && <Button onClick={() => window.open(r.xmlUrl, '_blank')}>XML</Button>}
                </div>
              ),
            },
          ]}
        />
      </div>
      <Modal title={reasonModal?.action === 'replace' ? 'Thay thế hóa đơn' : 'Điều chỉnh hóa đơn'} open={Boolean(reasonModal)} onCancel={() => setReasonModal(null)} footer={null} width={440}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <Input value={reason} onChange={(e: any) => setReason(e.target.value)} placeholder="Lý do điều chỉnh" />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setReasonModal(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} onClick={() => void submitReason()}>Gửi</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export const SyncedEInvoiceLookup: React.FC = () => {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<TaxHubEInvoice | null>(null);
  const [loading, setLoading] = useState(false);

  const search = async () => {
    const clean = query.trim();
    if (!clean) return;
    setLoading(true);
    try {
      const { data } = await taxHubApi.listEInvoices({ limit: 200 });
      const found = (data.data || []).find((item) =>
        [item.referenceCode, item.externalId, item.invoiceNumber, item.cqtCode]
          .some((v) => String(v || '').toLowerCase() === clean.toLowerCase())
      ) || null;
      setResult(found);
      if (!found) message.info('Không tìm thấy hóa đơn khớp mã.');
    } catch {
      message.error('Tra cứu thất bại.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <Input value={query} onChange={(e: any) => setQuery(e.target.value)} placeholder="Mã giao dịch, mã tham chiếu hoặc số hóa đơn" onPressEnter={() => void search()} />
        <Button type="primary" icon={<SearchOutlined />} style={PRIMARY_BTN} disabled={loading} onClick={() => void search()}>Tra cứu</Button>
      </div>
      {result && (
        <div style={{ border: '1px solid #E2E8F0', borderRadius: 6, padding: 14, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
          <span>Mã tham chiếu: {result.referenceCode}</span>
          <span>Trạng thái: {(INVOICE_TAG[result.status] || { label: result.status }).label}</span>
          <span>Người mua: {result.buyer?.name || 'Khách lẻ'}</span>
          <span>Tổng tiền: {money(result.totalAmount)}</span>
          <span>Số HĐ: {result.invoiceNumber || 'Chưa cấp'}</span>
          <span>Mã CQT: {result.cqtCode || 'Chưa cấp'}</span>
          {(result.pdfUrl || result.xmlUrl) && (
            <div style={{ gridColumn: 'span 2', display: 'flex', gap: 8, marginTop: 4 }}>
              {result.pdfUrl && <Button onClick={() => window.open(result.pdfUrl, '_blank')}>Tải PDF</Button>}
              {result.xmlUrl && <Button onClick={() => window.open(result.xmlUrl, '_blank')}>Tải XML</Button>}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
