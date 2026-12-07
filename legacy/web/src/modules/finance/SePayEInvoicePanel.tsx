import React, { useEffect, useMemo, useState } from 'react';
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
  Alert,
  Button,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Tag,
  message,
} from '../../custom-ui';
import { taxHubApi, type TaxHubEInvoice } from '../../api/endpoints';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;

export interface EInvoiceStatusMeta {
  color: string;
  label: string;
  legalNote: string;
}

export const SYNCED_EINVOICE_STATUS_META: Record<string, EInvoiceStatusMeta> = {
  draft: {
    color: 'warning',
    label: 'Nháp đồng bộ API',
    legalNote: 'Chưa phát hành, chưa ký số và chưa có mã CQT',
  },
  voided_draft: {
    color: 'default',
    label: 'Nháp không xuất',
    legalNote: 'Giao dịch không thuộc diện lập hóa đơn bán hàng',
  },
  queued: {
    color: 'processing',
    label: 'Chờ gửi nhà cung cấp',
    legalNote: 'Đang chờ truyền dữ liệu tới nhà cung cấp HĐĐT',
  },
  processing: {
    color: 'processing',
    label: 'Đang chờ CQT cấp mã',
    legalNote: 'Đã gửi nhà cung cấp, chưa nhận mã CQT xác nhận',
  },
  issued: {
    color: 'success',
    label: 'Đã phát hành có mã CQT',
    legalNote: 'Đã phát hành qua nhà cung cấp và có mã CQT',
  },
  adjusted: {
    color: 'warning',
    label: 'Đã điều chỉnh',
    legalNote: 'Đã gửi hóa đơn điều chỉnh qua nhà cung cấp',
  },
  replaced: {
    color: 'warning',
    label: 'Đã thay thế',
    legalNote: 'Đã gửi hóa đơn thay thế qua nhà cung cấp',
  },
  failed: {
    color: 'error',
    label: 'Lỗi phát hành',
    legalNote: 'Gửi nhà cung cấp thất bại, chưa phát hành',
  },
};

export function getSyncedEInvoiceStatusMeta(invoice: Pick<TaxHubEInvoice, 'status' | 'cqtCode'>): EInvoiceStatusMeta {
  if (invoice.status === 'issued') {
    if (invoice.cqtCode) {
      return SYNCED_EINVOICE_STATUS_META.issued;
    }
    return {
      color: 'processing',
      label: 'Đã cấp số, chờ mã CQT',
      legalNote: 'Nhà cung cấp đã cấp số hóa đơn; cần bấm Cập nhật để đối chiếu mã CQT',
    };
  }
  return SYNCED_EINVOICE_STATUS_META[invoice.status] || {
    color: 'default',
    label: invoice.status || 'Chưa xác định',
    legalNote: 'Chưa xác minh trạng thái pháp lý',
  };
}

export const SePayEInvoiceConfigPanel: React.FC<{ onConfigSaved?: (config: any) => void }> = ({ onConfigSaved }) => {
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
    }).catch((err: any) => {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình SePay eInvoice.');
    });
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
      const nextCfg = data.config || {};
      setCfg(nextCfg);
      onConfigSaved?.(nextCfg);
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

  const isConnected = Boolean(cfg.einvoiceClientSecretConfigured && cfg.einvoiceProviderAccountId);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>Kết nối SePay eInvoice API</span>
          <Tag color={isConnected ? (cfg.einvoiceEnvironment === 'production' ? 'success' : 'warning') : 'default'}>
            {isConnected
              ? (cfg.einvoiceEnvironment === 'production' ? 'Production đã cấu hình' : 'Sandbox thử nghiệm')
              : (cfg.einvoiceClientSecretConfigured ? 'Thiếu mã TK nhà cung cấp' : 'Chưa cấu hình')}
          </Tag>
        </div>
        <Button icon={<QuestionCircleOutlined />} onClick={() => setGuideOpen(true)}>Hướng dẫn</Button>
      </div>
      <Form form={form} layout="vertical" onFinish={handleSave}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <Form.Item name="einvoiceEnvironment" label="Môi trường">
            <Select options={[{ value: 'sandbox', label: 'Sandbox thử nghiệm' }, { value: 'production', label: 'Production chính thức' }]} />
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
          <div>3. Bấm Kiểm tra kết nối để lấy Mã TK nhà cung cấp, sau đó kiểm tra và phát hành tại mục Hóa đơn nháp hoặc Danh sách hóa đơn.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <Button type="primary" style={PRIMARY_BTN} onClick={() => setGuideOpen(false)}>Đóng</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export const SyncedEInvoiceQueue: React.FC<{
  draftsOnly?: boolean;
  showEmpty?: boolean;
  externalRows?: TaxHubEInvoice[];
  onChanged?: () => void;
}> = ({ draftsOnly = false, showEmpty = false, externalRows, onChanged }) => {
  const [rows, setRows] = useState<TaxHubEInvoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'voided_draft' | 'processing' | 'issued' | 'adjusted_replaced' | 'failed'>('all');
  const [reasonModal, setReasonModal] = useState<{ id: string; referenceCode: string; action: 'adjust' | 'replace' } | null>(null);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const { data } = await taxHubApi.listEInvoices({ limit: 200 });
      setRows(Array.isArray(data?.data) ? data.data : []);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (externalRows !== undefined) {
      setRows(externalRows);
      return;
    }
    void load();
  }, [draftsOnly, externalRows]);

  const baseRows = useMemo(() => {
    if (!draftsOnly) return rows;
    return rows.filter((item) => ['draft', 'failed', 'voided_draft'].includes(item.status));
  }, [rows, draftsOnly]);

  const filteredRows = useMemo(() => {
    if (statusFilter === 'all') return baseRows;
    if (statusFilter === 'processing') return baseRows.filter((r) => ['queued', 'processing'].includes(r.status));
    if (statusFilter === 'adjusted_replaced') return baseRows.filter((r) => ['adjusted', 'replaced'].includes(r.status));
    return baseRows.filter((r) => r.status === statusFilter);
  }, [baseRows, statusFilter]);

  const counts = useMemo(() => ({
    draft: baseRows.filter((r) => r.status === 'draft').length,
    voidedDraft: baseRows.filter((r) => r.status === 'voided_draft').length,
    failed: baseRows.filter((r) => r.status === 'failed').length,
    issued: baseRows.filter((r) => r.status === 'issued').length,
  }), [baseRows]);

  if (!baseRows.length && !showEmpty) return null;

  const refreshAll = async () => {
    await load();
    onChanged?.();
  };

  const runAction = async (row: TaxHubEInvoice, action: 'issue' | 'sync') => {
    if (action === 'issue') {
      Modal.confirm({
        title: `Phát hành hóa đơn ${row.referenceCode}`,
        content: `Gửi bản nháp đồng bộ API ${row.referenceCode} (${money(row.totalAmount)}) sang nhà cung cấp hóa đơn điện tử đã xác thực để ký số và cấp mã CQT.`,
        okText: 'Gửi phát hành',
        cancelText: 'Hủy',
        onOk: async () => {
          try {
            await taxHubApi.issueEInvoice(row.id);
            message.success('Đã gửi yêu cầu phát hành tới nhà cung cấp HĐĐT. Bấm Cập nhật CQT để lấy mã xác nhận.');
            await refreshAll();
          } catch (err: any) {
            message.error(err?.response?.data?.message || 'Phát hành HĐĐT thất bại.');
            await refreshAll();
          }
        },
      });
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await taxHubApi.syncEInvoice(row.id);
      const updated = data?.invoice;
      message.success(updated?.cqtCode ? `Đã cập nhật: CQT đã cấp mã ${updated.cqtCode}.` : 'Đã cập nhật trạng thái từ nhà cung cấp.');
      await refreshAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Cập nhật trạng thái HĐĐT thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const submitReason = async () => {
    if (!reasonModal || submitting) return;
    const cleanReason = reason.trim();
    if (!cleanReason) {
      message.error('Hãy nhập lý do điều chỉnh hoặc thay thế hóa đơn.');
      return;
    }
    setSubmitting(true);
    try {
      if (reasonModal.action === 'adjust') await taxHubApi.adjustEInvoice(reasonModal.id, cleanReason);
      else await taxHubApi.replaceEInvoice(reasonModal.id, cleanReason);
      message.success(reasonModal.action === 'replace' ? 'Đã gửi yêu cầu thay thế hóa đơn qua nhà cung cấp.' : 'Đã gửi yêu cầu điều chỉnh hóa đơn qua nhà cung cấp.');
      setReasonModal(null);
      setReason('');
      await refreshAll();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác hóa đơn điện tử thất bại.');
    } finally {
      setSubmitting(false);
    }
  };

  const filterOptions = draftsOnly
    ? [
        { value: 'all', label: `Tất cả (${baseRows.length})` },
        { value: 'draft', label: `Nháp đồng bộ API (${counts.draft})` },
        { value: 'voided_draft', label: `Nháp không xuất (${counts.voidedDraft})` },
        { value: 'failed', label: `Lỗi (${counts.failed})` },
      ]
    : [
        { value: 'all', label: `Tất cả (${baseRows.length})` },
        { value: 'draft', label: `Nháp đồng bộ API (${counts.draft})` },
        { value: 'voided_draft', label: `Nháp không xuất (${counts.voidedDraft})` },
        { value: 'issued', label: `Đã phát hành (${counts.issued})` },
        { value: 'adjusted_replaced', label: 'Điều chỉnh, thay thế' },
        { value: 'failed', label: `Lỗi (${counts.failed})` },
      ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Segmented value={statusFilter} onChange={(v: any) => setStatusFilter(v)} options={filterOptions} />
        <Button icon={<SyncOutlined />} loading={loading} onClick={() => void refreshAll()}>Làm mới</Button>
      </div>
      <div className="transparent-table-card">
        <KTable
          rowKey="id"
          loading={loading}
          pagination={{ pageSize: 10 }}
          dataSource={filteredRows}
          locale={{ emptyText: draftsOnly ? 'Chưa có hóa đơn nháp đồng bộ API.' : 'Chưa có hóa đơn điện tử đồng bộ qua API.' }}
          columns={[
            {
              title: 'Mã tham chiếu',
              dataIndex: 'referenceCode',
              key: 'referenceCode',
              width: 185,
              render: (code: string, r: TaxHubEInvoice) => (
                <div>
                  <div style={{ color: '#0F172A' }}>{code}</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{r.appCode || 'API'} · {r.environment || 'sandbox'}</div>
                </div>
              ),
            },
            {
              title: 'Người mua',
              key: 'buyer',
              render: (_: unknown, r: TaxHubEInvoice) => (
                <div>
                  <div style={{ color: '#0F172A' }}>{r.buyer?.name || 'Khách lẻ'}</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>MST: {r.buyer?.taxCode || 'Không có'}</div>
                </div>
              ),
            },
            { title: 'Tổng tiền', dataIndex: 'totalAmount', key: 'totalAmount', width: 130, render: money },
            {
              title: 'Số HĐ và mã CQT',
              key: 'invoiceNumber',
              width: 175,
              render: (_: unknown, r: TaxHubEInvoice) => (
                <div>
                  <div>{r.invoiceNumber || 'Chưa cấp số'}</div>
                  <div style={{ fontSize: 12, color: r.cqtCode ? '#16A34A' : '#64748B' }}>
                    {r.cqtCode ? `CQT: ${r.cqtCode}` : 'Chưa có mã CQT'}
                  </div>
                </div>
              ),
            },
            {
              title: 'Trạng thái pháp lý',
              dataIndex: 'status',
              key: 'status',
              width: 195,
              render: (_: string, r: TaxHubEInvoice) => {
                const tag = getSyncedEInvoiceStatusMeta(r);
                return (
                  <div>
                    <Tag color={tag.color}>{tag.label}</Tag>
                    {r.status === 'failed' && r.lastError && (
                      <div style={{ fontSize: 11.5, color: '#DC2626', marginTop: 2 }}>{r.lastError}</div>
                    )}
                  </div>
                );
              },
            },
            {
              title: 'Thao tác',
              key: 'act',
              width: 280,
              render: (_: unknown, r: TaxHubEInvoice) => (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                  {['draft', 'failed'].includes(r.status) && (
                    <Button type="primary" style={PRIMARY_BTN} icon={<SendOutlined />} disabled={submitting} onClick={() => void runAction(r, 'issue')}>
                      Phát hành
                    </Button>
                  )}
                  {r.status === 'voided_draft' && (
                    <span style={{ fontSize: 12, color: '#64748B' }}>Không xuất HĐ</span>
                  )}
                  {['queued', 'processing', 'issued'].includes(r.status) && (
                    <Button icon={<SyncOutlined />} disabled={submitting} onClick={() => void runAction(r, 'sync')}>
                      Cập nhật CQT
                    </Button>
                  )}
                  {r.status === 'issued' && (
                    <>
                      <Button disabled={submitting} onClick={() => { setReason(''); setReasonModal({ id: r.id, referenceCode: r.referenceCode, action: 'adjust' }); }}>
                        Điều chỉnh
                      </Button>
                      <Button disabled={submitting} onClick={() => { setReason(''); setReasonModal({ id: r.id, referenceCode: r.referenceCode, action: 'replace' }); }}>
                        Thay thế
                      </Button>
                    </>
                  )}
                  {r.pdfUrl && <Button onClick={() => window.open(r.pdfUrl, '_blank', 'noopener,noreferrer')}>PDF</Button>}
                  {r.xmlUrl && <Button onClick={() => window.open(r.xmlUrl, '_blank', 'noopener,noreferrer')}>XML</Button>}
                </div>
              ),
            },
          ]}
        />
      </div>
      <Modal
        title={reasonModal?.action === 'replace' ? `Thay thế hóa đơn ${reasonModal.referenceCode}` : `Điều chỉnh hóa đơn ${reasonModal?.referenceCode || ''}`}
        open={Boolean(reasonModal)}
        onCancel={() => !submitting && setReasonModal(null)}
        footer={null}
        width={480}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <div style={{ fontSize: 13, color: '#64748B' }}>
            {reasonModal?.action === 'replace'
              ? 'Yêu cầu thay thế sẽ được gửi tới nhà cung cấp hóa đơn điện tử để lập hóa đơn thay thế theo quy định.'
              : 'Yêu cầu điều chỉnh sẽ được gửi tới nhà cung cấp hóa đơn điện tử để lập hóa đơn điều chỉnh theo quy định.'}
          </div>
          <Input
            value={reason}
            onChange={(e: any) => setReason(e.target.value)}
            placeholder={reasonModal?.action === 'replace' ? 'Nhập lý do thay thế hóa đơn' : 'Nhập lý do điều chỉnh hóa đơn'}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button disabled={submitting} onClick={() => setReasonModal(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN} loading={submitting} onClick={() => void submitReason()}>Gửi nhà cung cấp</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export interface InternalDraftLookupItem {
  key: string;
  invoiceNumber: string;
  buyerName: string;
  buyerTaxCode: string;
  finalAmount: number;
  issueDate: string;
  status: string;
  externalStatus?: string;
}

export const SyncedEInvoiceLookup: React.FC<{ internalDrafts?: InternalDraftLookupItem[] }> = ({ internalDrafts = [] }) => {
  const [query, setQuery] = useState('');
  const [syncedResult, setSyncedResult] = useState<TaxHubEInvoice | null>(null);
  const [internalResult, setInternalResult] = useState<InternalDraftLookupItem | null>(null);
  const [loading, setLoading] = useState(false);

  const search = async () => {
    const clean = query.trim();
    if (!clean) return;
    setLoading(true);
    setSyncedResult(null);
    setInternalResult(null);
    try {
      const { data } = await taxHubApi.listEInvoices({ limit: 200 });
      const foundSynced = (data.data || []).find((item) =>
        [item.referenceCode, item.externalId, item.invoiceNumber, item.cqtCode]
          .some((v) => String(v || '').toLowerCase() === clean.toLowerCase())
      ) || null;
      if (foundSynced) {
        setSyncedResult(foundSynced);
        return;
      }
      const foundInternal = internalDrafts.find((item) =>
        [item.invoiceNumber, item.key].some((v) => String(v || '').toLowerCase() === clean.toLowerCase())
      ) || null;
      if (foundInternal) {
        setInternalResult(foundInternal);
        return;
      }
      message.info('Không tìm thấy hóa đơn khớp mã.');
    } catch {
      const foundInternal = internalDrafts.find((item) =>
        [item.invoiceNumber, item.key].some((v) => String(v || '').toLowerCase() === clean.toLowerCase())
      ) || null;
      if (foundInternal) {
        setInternalResult(foundInternal);
      } else {
        message.error('Tra cứu thất bại.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 760 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <Input value={query} onChange={(e: any) => setQuery(e.target.value)} placeholder="Mã giao dịch, mã tham chiếu, số hóa đơn hoặc mã CQT" onPressEnter={() => void search()} />
        <Button type="primary" icon={<SearchOutlined />} style={PRIMARY_BTN} disabled={loading} onClick={() => void search()}>Tra cứu</Button>
      </div>
      {syncedResult && (
        <div style={{ border: '1px solid #E2E8F0', borderRadius: 6, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>Nguồn: Hóa đơn đồng bộ API ({syncedResult.appCode || 'Tax Hub'})</span>
            <Tag color={getSyncedEInvoiceStatusMeta(syncedResult).color}>{getSyncedEInvoiceStatusMeta(syncedResult).label}</Tag>
          </div>
          <div style={{ color: '#64748B', fontSize: 12 }}>{getSyncedEInvoiceStatusMeta(syncedResult).legalNote}</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <span>Mã tham chiếu: {syncedResult.referenceCode}</span>
            <span>Môi trường: {syncedResult.environment || 'sandbox'}</span>
            <span>Người mua: {syncedResult.buyer?.name || 'Khách lẻ'}</span>
            <span>MST người mua: {syncedResult.buyer?.taxCode || 'Không có'}</span>
            <span>Tổng tiền: {money(syncedResult.totalAmount)}</span>
            <span>Ngày lập: {syncedResult.issuedDate || 'Chưa cấp'}</span>
            <span>Số HĐ: {syncedResult.invoiceNumber || 'Chưa cấp'}</span>
            <span>Mã CQT: {syncedResult.cqtCode || 'Chưa cấp'}</span>
          </div>
          {(syncedResult.pdfUrl || syncedResult.xmlUrl) && (
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
              {syncedResult.pdfUrl && <Button onClick={() => window.open(syncedResult.pdfUrl, '_blank', 'noopener,noreferrer')}>Tải PDF</Button>}
              {syncedResult.xmlUrl && <Button onClick={() => window.open(syncedResult.xmlUrl, '_blank', 'noopener,noreferrer')}>Tải XML</Button>}
            </div>
          )}
        </div>
      )}
      {internalResult && (
        <div style={{ border: '1px solid #E2E8F0', borderRadius: 6, padding: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
          <Alert
            type="warning"
            showIcon
            message="Bản ghi Nháp nội bộ chưa có giá trị pháp lý"
            description="Mã này thuộc hồ sơ nháp nội bộ trong ERP; chưa ký số, chưa gửi nhà cung cấp hóa đơn điện tử và chưa được CQT cấp mã."
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <span>Mã bản nháp: {internalResult.invoiceNumber}</span>
            <span>Trạng thái nội bộ: {internalResult.externalStatus === 'CQT đã cấp mã' ? 'CQT đã xác nhận' : 'Nháp nội bộ'}</span>
            <span>Người mua: {internalResult.buyerName}</span>
            <span>MST người mua: {internalResult.buyerTaxCode || 'Chưa khai báo'}</span>
            <span>Tổng tiền tạm tính: {money(internalResult.finalAmount)}</span>
            <span>Ngày lập nháp: {internalResult.issueDate}</span>
          </div>
        </div>
      )}
    </div>
  );
};
