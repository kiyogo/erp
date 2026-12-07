import React, { useEffect, useMemo, useState } from 'react';
import {
  ApiOutlined,
  CheckOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  KeyOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  SaveOutlined,
  SendOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import {
  Button,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Switch,
  Tabs,
  Tag,
  message,
} from '../../custom-ui';
import {
  taxHubApi,
  type TaxHubApp,
  type TaxHubBankTx,
  type TaxHubEInvoice,
  type TaxHubEvent,
  type TaxHubPolicy,
} from '../../api/endpoints';
import { downloadFile } from '../../utils/fileExporter';

const money = (value: number) => `${Math.round(Number(value) || 0).toLocaleString('vi-VN')} ₫`;
const pct = (value: number) => `${Number(((Number(value) || 0) * 100).toFixed(2))}%`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const monthStartIso = () => `${todayIso().slice(0, 8)}01`;

const SCOPE_LABELS: Record<string, string> = {
  'commerce:write': 'Đẩy giao dịch',
  'tax:quote': 'Tính thuế',
  'einvoice:issue': 'Xuất HĐĐT',
  'einvoice:read': 'Đọc HĐĐT',
  'tax:read': 'Đọc báo cáo thuế',
  'bank:read': 'Đọc sao kê',
};

const RECONCILE_TAG: Record<string, { color: string; label: string }> = {
  matched: { color: 'success', label: 'Khớp' },
  unmatched: { color: 'warning', label: 'Chờ khớp' },
  amount_mismatch: { color: 'error', label: 'Lệch tiền' },
  non_bank_channel: { color: 'default', label: 'Kênh ngoài NH' },
  expense: { color: 'processing', label: 'Khoản chi' },
};

const INVOICE_TAG: Record<string, { color: string; label: string }> = {
  draft: { color: 'default', label: 'Nháp' },
  queued: { color: 'processing', label: 'Chờ gửi' },
  processing: { color: 'processing', label: 'Đang cấp mã' },
  issued: { color: 'success', label: 'Đã phát hành' },
  adjusted: { color: 'warning', label: 'Điều chỉnh' },
  replaced: { color: 'warning', label: 'Thay thế' },
  failed: { color: 'error', label: 'Lỗi' },
};

const PRIMARY_BTN_STYLE: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };

const copyText = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
    message.success('Đã sao chép.');
  } catch {
    message.error('Không sao chép được.');
  }
};

export const TaxHubModule: React.FC = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [policySection, setPolicySection] = useState('company');
  const [gatewaySection, setGatewaySection] = useState('sepay');

  const [fromDate, setFromDate] = useState(monthStartIso());
  const [toDate, setToDate] = useState(todayIso());
  const [htkkForm, setHtkkForm] = useState<'01_GTGT' | '05_KK_TNCN' | '01_NTNN' | '01_CNKD_TMDT'>('01_GTGT');

  const [summary, setSummary] = useState<any>(null);
  const [policy, setPolicy] = useState<TaxHubPolicy | null>(null);
  const [versions, setVersions] = useState<Array<{ version: number; updatedAt: string; updatedBy: string; note: string }>>([]);
  const [policyNote, setPolicyNote] = useState('');
  const [apps, setApps] = useState<TaxHubApp[]>([]);
  const [availableScopes, setAvailableScopes] = useState<string[]>([]);
  const [events, setEvents] = useState<TaxHubEvent[]>([]);
  const [bankTxs, setBankTxs] = useState<TaxHubBankTx[]>([]);
  const [einvoices, setEinvoices] = useState<TaxHubEInvoice[]>([]);
  const [sepayCfg, setSepayCfg] = useState<any>({});
  const [pay2sCfg, setPay2sCfg] = useState<any>({});
  const [sepayProviders, setSepayProviders] = useState<any[]>([]);

  const [eventAppFilter, setEventAppFilter] = useState('');
  const [eventChannelFilter, setEventChannelFilter] = useState('');
  const [eventSearch, setEventSearch] = useState('');

  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Modals
  const [guideModal, setGuideModal] = useState<'sepay' | 'pay2s' | 'api' | null>(null);
  const [appModalOpen, setAppModalOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<TaxHubApp | null>(null);
  const [createdSecretModal, setCreatedSecretModal] = useState<{ appCode: string; apiKey: string; webhookSecret: string } | null>(null);
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [quoteResult, setQuoteResult] = useState<any>(null);
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingServiceIdx, setEditingServiceIdx] = useState<number | null>(null);
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannelIdx, setEditingChannelIdx] = useState<number | null>(null);
  const [reducedModalOpen, setReducedModalOpen] = useState(false);
  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [invoiceReasonModal, setInvoiceReasonModal] = useState<{ id: string; action: 'adjust' | 'replace' } | null>(null);
  const [invoiceReason, setInvoiceReason] = useState('');

  const [appForm] = Form.useForm();
  const [quoteForm] = Form.useForm();
  const [sepayForm] = Form.useForm();
  const [pay2sForm] = Form.useForm();
  const [serviceForm] = Form.useForm();
  const [channelForm] = Form.useForm();
  const [reducedForm] = Form.useForm();
  const [vendorForm] = Form.useForm();

  const origin = useMemo(() => (typeof window !== 'undefined' ? window.location.origin : 'https://gp.kiyovn.fun'), []);
  const sepayWebhookUrl = `${origin}/api/v1/integrations/sepay/webhook`;
  const pay2sWebhookUrl = `${origin}/api/v1/integrations/pay2s/webhook`;

  const loadOverview = async (from = fromDate, to = toDate) => {
    try {
      const [sumRes, bankRes] = await Promise.all([
        taxHubApi.getSummary({ from, to }),
        taxHubApi.listBankTransactions({ limit: 100 }),
      ]);
      setSummary(sumRes.data);
      setBankTxs(bankRes.data.data || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được tổng quan thuế.');
    }
  };

  const loadPolicy = async () => {
    try {
      const { data } = await taxHubApi.getPolicy();
      setPolicy(data.policy);
      setVersions(data.versions || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình thuế.');
    }
  };

  const loadGateways = async () => {
    try {
      const [spRes, p2sRes, invRes, bankRes] = await Promise.all([
        taxHubApi.getSePayConfig(),
        taxHubApi.getPay2SConfig(),
        taxHubApi.listEInvoices({ limit: 100 }),
        taxHubApi.listBankTransactions({ limit: 100 }),
      ]);
      setSepayCfg(spRes.data.config || {});
      sepayForm.setFieldsValue({
        enabled: Boolean(spRes.data.config?.enabled),
        bankAccountId: spRes.data.config?.bankAccountId || '',
        bankAccountNumber: spRes.data.config?.bankAccountNumber || '',
        webhookAuthMode: spRes.data.config?.webhookAuthMode || 'auto',
        einvoiceEnabled: Boolean(spRes.data.config?.einvoiceEnabled),
        einvoiceEnvironment: spRes.data.config?.einvoiceEnvironment || 'sandbox',
        einvoiceClientId: spRes.data.config?.einvoiceClientId || '',
        einvoiceProviderAccountId: spRes.data.config?.einvoiceProviderAccountId || '',
        einvoiceTemplateCode: spRes.data.config?.einvoiceTemplateCode || '1',
        einvoiceSeries: spRes.data.config?.einvoiceSeries || 'C26M',
        bankApiToken: '',
        webhookSecret: '',
        einvoiceClientSecret: '',
      });
      setPay2sCfg(p2sRes.data.config || {});
      pay2sForm.setFieldsValue({
        enabled: Boolean(p2sRes.data.config?.enabled),
        bankAccounts: p2sRes.data.config?.bankAccounts || '',
        tokenIsBase64: Boolean(p2sRes.data.config?.tokenIsBase64),
        webhookAuthMode: p2sRes.data.config?.webhookAuthMode || 'auto',
        secretKey: '',
        webhookSecret: '',
      });
      setEinvoices(invRes.data.data || []);
      setBankTxs(bankRes.data.data || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình cổng thanh toán.');
    }
  };

  const loadApps = async () => {
    try {
      const { data } = await taxHubApi.listApps();
      setApps(data.data || []);
      setAvailableScopes(data.availableScopes || Object.keys(SCOPE_LABELS));
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách ứng dụng.');
    }
  };

  const loadEvents = async () => {
    try {
      const { data } = await taxHubApi.listEvents({
        appCode: eventAppFilter || undefined,
        paymentChannel: eventChannelFilter || undefined,
        q: eventSearch || undefined,
        limit: 150,
      });
      setEvents(data.data || []);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được sổ giao dịch.');
    }
  };

  useEffect(() => {
    void loadOverview();
    void loadPolicy();
    void loadApps();
  }, []);

  useEffect(() => {
    if (activeTab === 'gateways') void loadGateways();
    if (activeTab === 'events') void loadEvents();
  }, [activeTab]);

  const handleSavePolicy = async () => {
    if (!policy || saving) return;
    setSaving(true);
    try {
      const { data } = await taxHubApi.savePolicy(policy, policyNote);
      setPolicy(data.policy);
      setPolicyNote('');
      await loadPolicy();
      message.success(`Đã lưu cấu hình v${data.policy.version}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Lưu cấu hình thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPolicy = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { data } = await taxHubApi.resetPolicy();
      setPolicy(data.policy);
      await loadPolicy();
      message.success('Đã khôi phục mặc định 2025-2026.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không khôi phục được.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportXml = async () => {
    try {
      const { data } = await taxHubApi.exportHtkkXml(htkkForm, { from: fromDate, to: toDate });
      downloadFile(`HTKK_${htkkForm}_${fromDate}_${toDate}.xml`, new Blob([data], { type: 'application/xml;charset=utf-8' }));
      message.success(`Đã tải ${htkkForm}.xml.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xuất được XML.');
    }
  };

  const handleReconcile = async () => {
    setSyncing(true);
    try {
      const { data } = await taxHubApi.runReconcile();
      message.success(`Đã khớp ${data.matchedCount} giao dịch.`);
      await loadOverview();
      if (activeTab === 'events') await loadEvents();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đối soát thất bại.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveSePay = async (values: any) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: Boolean(values.enabled),
        bankAccountId: values.bankAccountId || '',
        bankAccountNumber: values.bankAccountNumber || '',
        webhookAuthMode: values.webhookAuthMode || 'auto',
        einvoiceEnabled: Boolean(values.einvoiceEnabled),
        einvoiceEnvironment: values.einvoiceEnvironment || 'sandbox',
        einvoiceClientId: values.einvoiceClientId || '',
        einvoiceProviderAccountId: values.einvoiceProviderAccountId || '',
        einvoiceTemplateCode: values.einvoiceTemplateCode || '1',
        einvoiceSeries: values.einvoiceSeries || 'C26M',
      };
      if (values.bankApiToken) payload.bankApiToken = values.bankApiToken;
      if (values.webhookSecret) payload.webhookSecret = values.webhookSecret;
      if (values.einvoiceClientSecret) payload.einvoiceClientSecret = values.einvoiceClientSecret;
      const { data } = await taxHubApi.saveSePayConfig(payload);
      setSepayCfg(data.config);
      sepayForm.setFieldsValue({ bankApiToken: '', webhookSecret: '', einvoiceClientSecret: '' });
      message.success('Đã lưu cấu hình SePay.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được SePay.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePay2S = async (values: any) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: Boolean(values.enabled),
        bankAccounts: values.bankAccounts || '',
        tokenIsBase64: Boolean(values.tokenIsBase64),
        webhookAuthMode: values.webhookAuthMode || 'auto',
      };
      if (values.secretKey) payload.secretKey = values.secretKey;
      if (values.webhookSecret) payload.webhookSecret = values.webhookSecret;
      const { data } = await taxHubApi.savePay2SConfig(payload);
      setPay2sCfg(data.config);
      pay2sForm.setFieldsValue({ secretKey: '', webhookSecret: '' });
      message.success('Đã lưu cấu hình Pay2S.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được Pay2S.');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncGateway = async (provider: 'sepay' | 'pay2s') => {
    setSyncing(true);
    try {
      const { data } = provider === 'sepay'
        ? await taxHubApi.syncSePayBank({ fromDate, toDate })
        : await taxHubApi.syncPay2SBank({ fromDate, toDate });
      message.success(`Nhận ${data.imported} mới, khớp ${data.matched} giao dịch.`);
      await loadGateways();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đồng bộ sao kê thất bại.');
    } finally {
      setSyncing(false);
    }
  };

  const handleTestSePayEInvoice = async () => {
    setSyncing(true);
    try {
      const { data } = await taxHubApi.testSePayEInvoice();
      setSepayProviders(data.providerAccounts || []);
      message.success(`Kết nối ${data.environment} thành công (${(data.providerAccounts || []).length} nhà cung cấp).`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Kiểm tra HĐĐT thất bại.');
    } finally {
      setSyncing(false);
    }
  };

  const handleSaveApp = async (values: any) => {
    setSaving(true);
    try {
      if (editingApp) {
        await taxHubApi.updateApp(editingApp.id, {
          name: values.name,
          scopes: values.scopes || [],
          webhookUrl: values.webhookUrl || '',
          defaultServiceCode: values.defaultServiceCode || 'HOSTING_SERVER',
          isActive: values.isActive !== false,
        });
        message.success('Đã cập nhật ứng dụng.');
      } else {
        const { data } = await taxHubApi.createApp({
          appCode: values.appCode,
          name: values.name,
          scopes: values.scopes || ['commerce:write', 'tax:quote', 'einvoice:issue', 'einvoice:read'],
          webhookUrl: values.webhookUrl || '',
          defaultServiceCode: values.defaultServiceCode || 'HOSTING_SERVER',
        });
        setCreatedSecretModal({ appCode: data.app.appCode, apiKey: data.apiKey, webhookSecret: data.webhookSecret });
      }
      setAppModalOpen(false);
      await loadApps();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được ứng dụng.');
    } finally {
      setSaving(false);
    }
  };

  const handleRotateAppKey = async (app: TaxHubApp) => {
    try {
      const { data } = await taxHubApi.rotateAppKey(app.id);
      setCreatedSecretModal({ appCode: data.app.appCode, apiKey: data.apiKey, webhookSecret: data.webhookSecret });
      await loadApps();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không cấp lại được khóa.');
    }
  };

  const handleRunQuote = async (values: any) => {
    try {
      const payload: Record<string, unknown> = {
        serviceCode: values.serviceCode,
        grossAmount: Number(values.grossAmount || 0),
        date: values.date || todayIso(),
        paymentChannel: values.paymentChannel || 'sepay',
      };
      if (values.marketplaceEnabled) {
        payload.marketplace = {
          enabled: true,
          grossOrderAmount: Number(values.grossAmount || 0),
          categoryCode: values.marketplaceCategory || 'goods',
          sellerType: values.sellerType || 'individual',
        };
      }
      const { data } = await taxHubApi.quote(payload);
      setQuoteResult(data.quote);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tính được thuế.');
    }
  };

  const handleInvoiceAction = async (id: string, action: 'issue' | 'sync') => {
    try {
      if (action === 'issue') await taxHubApi.issueEInvoice(id);
      else await taxHubApi.syncEInvoice(id);
      message.success(action === 'issue' ? 'Đã gửi phát hành HĐĐT.' : 'Đã cập nhật trạng thái HĐĐT.');
      await loadGateways();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác HĐĐT thất bại.');
    }
  };

  const submitInvoiceReason = async () => {
    if (!invoiceReasonModal) return;
    try {
      if (invoiceReasonModal.action === 'adjust') await taxHubApi.adjustEInvoice(invoiceReasonModal.id, invoiceReason);
      else await taxHubApi.replaceEInvoice(invoiceReasonModal.id, invoiceReason);
      message.success('Đã gửi yêu cầu lên SePay eInvoice.');
      setInvoiceReasonModal(null);
      setInvoiceReason('');
      await loadGateways();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Thao tác thất bại.');
    }
  };

  const serviceOptions = useMemo(
    () => (policy?.serviceCatalog || []).map((s) => ({ value: s.code, label: `${s.code} · ${s.name}` })),
    [policy]
  );
  const channelOptions = useMemo(
    () => (policy?.paymentChannels || []).map((c) => ({ value: c.code, label: c.name })),
    [policy]
  );

  const metricBoxStyle: React.CSSProperties = {
    border: '1px solid #E2E8F0',
    borderRadius: 6,
    padding: '10px 12px',
    background: '#FFFFFF',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  };

  // ==================== TAB 1: OVERVIEW ====================
  const renderOverview = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input type="date" value={fromDate} onChange={(e: any) => setFromDate(e.target.value)} style={{ width: 148 }} />
          <Input type="date" value={toDate} onChange={(e: any) => setToDate(e.target.value)} style={{ width: 148 }} />
          <Button icon={<ReloadOutlined />} onClick={() => void loadOverview(fromDate, toDate)}>Lọc</Button>
          <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void handleReconcile()}>Đối soát</Button>
        </div>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Select
            value={htkkForm}
            style={{ width: 160 }}
            onChange={(val: any) => setHtkkForm(val)}
            options={[
              { value: '01_GTGT', label: '01/GTGT' },
              { value: '01_CNKD_TMDT', label: '01/CNKD-TMĐT' },
              { value: '01_NTNN', label: '01/NTNN' },
              { value: '05_KK_TNCN', label: '05/KK-TNCN' },
            ]}
          />
          <Button type="primary" icon={<DownloadOutlined />} style={PRIMARY_BTN_STYLE} onClick={() => void handleExportXml()}>
            Xuất HTKK
          </Button>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
        <div style={metricBoxStyle}>
          <span style={{ fontSize: 12, color: '#64748B' }}>Doanh thu tính thuế</span>
          <span style={{ fontSize: 18, color: '#0F172A' }}>{money(summary?.totals?.taxableRevenue || 0)}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>{summary?.totals?.eventCount || 0} giao dịch</span>
        </div>
        <div style={metricBoxStyle}>
          <span style={{ fontSize: 12, color: '#64748B' }}>Thuế GTGT đầu ra</span>
          <span style={{ fontSize: 18, color: '#009688' }}>{money(summary?.totals?.outputVat || 0)}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>Phí cổng {money(summary?.totals?.gatewayFees || 0)}</span>
        </div>
        <div style={metricBoxStyle}>
          <span style={{ fontSize: 12, color: '#64748B' }}>Khấu trừ sàn NĐ 117</span>
          <span style={{ fontSize: 18, color: '#0F172A' }}>{money(summary?.totals?.marketplaceTotalWithheld || 0)}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>Thu hộ {money(summary?.totals?.passthroughAmount || 0)}</span>
        </div>
        <div style={metricBoxStyle}>
          <span style={{ fontSize: 12, color: '#64748B' }}>Thu ngân hàng</span>
          <span style={{ fontSize: 18, color: '#0F172A' }}>{money(summary?.totals?.bankInTotal || 0)}</span>
          <span style={{ fontSize: 12, color: summary?.totals?.bankUnmatchedCount ? '#D97706' : '#059669' }}>
            Khớp {summary?.totals?.bankMatchedCount || 0} · Chờ {summary?.totals?.bankUnmatchedCount || 0}
          </span>
        </div>
        <div style={metricBoxStyle}>
          <span style={{ fontSize: 12, color: '#64748B' }}>TNDN dự kiến</span>
          <span style={{ fontSize: 18, color: '#0F172A' }}>{money(summary?.citProjection?.payableCit || 0)}</span>
          <span style={{ fontSize: 12, color: '#64748B' }}>
            {summary?.citProjection?.smeExempt
              ? `Miễn NQ 198 đến ${summary.citProjection.exemptUntilYear}`
              : `Thuế suất ${pct(summary?.citProjection?.baseRate || 0.15)}`}
          </span>
        </div>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="appCode"
          pagination={false}
          dataSource={summary?.byApp || []}
          columns={[
            { title: 'Ứng dụng', dataIndex: 'appCode', key: 'appCode' },
            { title: 'Số GD', dataIndex: 'count', key: 'count', width: 90 },
            { title: 'Tổng thu', dataIndex: 'grossAmount', key: 'grossAmount', render: money },
            { title: 'Doanh thu', dataIndex: 'subtotalAmount', key: 'subtotalAmount', render: money },
            { title: 'GTGT', dataIndex: 'vatAmount', key: 'vatAmount', render: money },
            { title: 'Khấu trừ sàn', dataIndex: 'marketplaceTax', key: 'marketplaceTax', render: money },
          ]}
        />
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="id"
          pagination={{ pageSize: 8 }}
          dataSource={bankTxs}
          columns={[
            { title: 'Ngày', dataIndex: 'transactionDate', key: 'transactionDate', width: 155 },
            { title: 'Cổng', dataIndex: 'provider', key: 'provider', width: 85, render: (v: string) => <Tag color={v === 'pay2s' ? 'blue' : 'cyan'}>{v.toUpperCase()}</Tag> },
            { title: 'Loại', dataIndex: 'transferType', key: 'transferType', width: 70, render: (v: string) => <Tag color={v === 'in' ? 'success' : 'default'}>{v === 'in' ? 'Thu' : 'Chi'}</Tag> },
            { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 130, render: money },
            { title: 'Mã GD', dataIndex: 'paymentCode', key: 'paymentCode', width: 130 },
            { title: 'Nội dung', dataIndex: 'content', key: 'content' },
            {
              title: 'Trạng thái',
              key: 'status',
              width: 150,
              render: (_: unknown, r: TaxHubBankTx) => {
                const tag = RECONCILE_TAG[r.reconcileStatus] || { color: 'default', label: r.reconcileStatus };
                return (
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    <Tag color={tag.color}>{tag.label}</Tag>
                    {(r.flags || []).includes('FCT_REQUIRED') && <Tag color="error">FCT</Tag>}
                    {(r.flags || []).includes('NON_CASH_PROOF_REQUIRED') && <Tag color="warning">Từ 5tr</Tag>}
                  </div>
                );
              },
            },
          ]}
        />
      </div>
    </div>
  );

  // ==================== TAB 2: DYNAMIC POLICY ====================
  const renderPolicy = () => {
    if (!policy) return null;
    const patchPolicy = (updater: (draft: TaxHubPolicy) => TaxHubPolicy) => setPolicy((prev) => (prev ? updater(structuredClone(prev)) : prev));

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Segmented
            value={policySection}
            onChange={(v: any) => setPolicySection(String(v))}
            options={[
              { value: 'company', label: 'Hồ sơ và TNDN' },
              { value: 'vat', label: 'GTGT' },
              { value: 'services', label: 'Dịch vụ' },
              { value: 'marketplace', label: 'Sàn và FCT' },
              { value: 'channels', label: 'TNCN và Kênh' },
            ]}
          />
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <Tag color="cyan">v{policy.version}</Tag>
            {versions.length > 0 && (
              <Select
                placeholder="Khôi phục bản cũ"
                style={{ width: 155 }}
                options={versions.map((v) => ({ value: v.version, label: `v${v.version} · ${String(v.updatedAt || '').slice(0, 10)}` }))}
                onChange={(ver: any) => {
                  if (!ver) return;
                  void taxHubApi.restorePolicyVersion(Number(ver)).then(({ data }) => {
                    setPolicy(data.policy);
                    void loadPolicy();
                    message.success(`Đã khôi phục từ v${ver}.`);
                  });
                }}
              />
            )}
            <Input
              value={policyNote}
              onChange={(e: any) => setPolicyNote(e.target.value)}
              placeholder="Ghi chú thay đổi"
              style={{ width: 170 }}
            />
            <Button onClick={() => void handleResetPolicy()} disabled={saving}>Mặc định</Button>
            <Button type="primary" icon={<SaveOutlined />} style={PRIMARY_BTN_STYLE} disabled={saving} onClick={() => void handleSavePolicy()}>
              Lưu
            </Button>
          </div>
        </div>

        {policySection === 'company' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Tên doanh nghiệp</div>
                <Input value={policy.companyTaxProfile.companyName} onChange={(e: any) => patchPolicy((d) => { d.companyTaxProfile.companyName = e.target.value; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Mã số thuế</div>
                <Input value={policy.companyTaxProfile.taxCode} placeholder="010xxxxxxx" onChange={(e: any) => patchPolicy((d) => { d.companyTaxProfile.taxCode = e.target.value; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Ngày ĐKKD lần đầu</div>
                <Input type="date" value={policy.companyTaxProfile.registrationDate} onChange={(e: any) => patchPolicy((d) => { d.companyTaxProfile.registrationDate = e.target.value; d.cit.smeExemption.firstRegistrationDate = e.target.value; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Kỳ kê khai</div>
                <Select value={policy.companyTaxProfile.filingCycle} options={[{ value: 'quarterly', label: 'Quý' }, { value: 'monthly', label: 'Tháng' }]} onChange={(v: any) => patchPolicy((d) => { d.companyTaxProfile.filingCycle = v; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Chế độ kế toán</div>
                <Select value={policy.companyTaxProfile.accountingRegime} options={[{ value: 'TT99', label: 'Thông tư 99/2025' }, { value: 'TT133', label: 'Thông tư 133/2016' }]} onChange={(v: any) => patchPolicy((d) => { d.companyTaxProfile.accountingRegime = v; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Miễn TNDN DN nhỏ và vừa</div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 32 }}>
                  <Switch checked={policy.cit.smeExemption.enabled} onChange={(v) => patchPolicy((d) => { d.cit.smeExemption.enabled = v; return d; })} />
                  <Input type="number" min={0} max={10} value={policy.cit.smeExemption.exemptYears} style={{ width: 72 }} onChange={(e: any) => patchPolicy((d) => { d.cit.smeExemption.exemptYears = Number(e.target.value) || 0; return d; })} />
                  <span style={{ fontSize: 12, color: '#64748B' }}>năm</span>
                </div>
              </div>
            </div>

            <div className="transparent-table-card">
              <KTable
                rowKey="label"
                pagination={false}
                dataSource={policy.cit.tiers}
                columns={[
                  { title: 'Bậc TNDN', dataIndex: 'label', key: 'label' },
                  {
                    title: 'Doanh thu tối đa (VNĐ)',
                    key: 'maxRevenue',
                    render: (_: unknown, row: any, idx: number) => (
                      <Input
                        type="number"
                        placeholder="Không giới hạn"
                        value={row.maxRevenue ?? ''}
                        onChange={(e: any) => patchPolicy((d) => { d.cit.tiers[idx].maxRevenue = e.target.value === '' ? null : Number(e.target.value); return d; })}
                      />
                    ),
                  },
                  {
                    title: 'Thuế suất (%)',
                    key: 'rate',
                    width: 140,
                    render: (_: unknown, row: any, idx: number) => (
                      <Input
                        type="number"
                        step="0.5"
                        value={Number((row.rate * 100).toFixed(2))}
                        onChange={(e: any) => patchPolicy((d) => { d.cit.tiers[idx].rate = (Number(e.target.value) || 0) / 100; return d; })}
                      />
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}

        {policySection === 'vat' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Giai đoạn giảm thuế GTGT</span>
              <Button icon={<PlusOutlined />} onClick={() => { reducedForm.resetFields(); reducedForm.setFieldsValue({ reducedRate: 8, standardRate: 10 }); setReducedModalOpen(true); }}>Thêm kỳ</Button>
            </div>
            <div className="transparent-table-card">
              <KTable
                rowKey="id"
                pagination={false}
                dataSource={policy.vat.reducedPeriods}
                columns={[
                  { title: 'Từ ngày', dataIndex: 'from', key: 'from', width: 120 },
                  { title: 'Đến ngày', dataIndex: 'to', key: 'to', width: 120 },
                  { title: 'Thuế giảm (%)', dataIndex: 'reducedRate', key: 'reducedRate', width: 120, render: (v: number) => `${v}%` },
                  { title: 'Căn cứ', dataIndex: 'basis', key: 'basis' },
                  {
                    title: '',
                    key: 'del',
                    width: 50,
                    render: (_: unknown, _r: any, idx: number) => (
                      <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => patchPolicy((d) => { d.vat.reducedPeriods.splice(idx, 1); return d; })} />
                    ),
                  },
                ]}
              />
            </div>
            <span>Ngưỡng thanh toán không dùng tiền mặt</span>
            <div className="transparent-table-card">
              <KTable
                rowKey="from"
                pagination={false}
                dataSource={policy.vat.nonCashThresholds}
                columns={[
                  {
                    title: 'Áp dụng từ',
                    key: 'from',
                    width: 160,
                    render: (_: unknown, row: any, idx: number) => (
                      <Input type="date" value={row.from} onChange={(e: any) => patchPolicy((d) => { d.vat.nonCashThresholds[idx].from = e.target.value; return d; })} />
                    ),
                  },
                  {
                    title: 'Ngưỡng (VNĐ)',
                    key: 'amount',
                    width: 180,
                    render: (_: unknown, row: any, idx: number) => (
                      <Input type="number" value={row.amount} onChange={(e: any) => patchPolicy((d) => { d.vat.nonCashThresholds[idx].amount = Number(e.target.value) || 0; return d; })} />
                    ),
                  },
                  { title: 'Căn cứ', dataIndex: 'basis', key: 'basis' },
                ]}
              />
            </div>
          </div>
        )}

        {policySection === 'services' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button icon={<PlusOutlined />} onClick={() => {
                setEditingServiceIdx(null);
                serviceForm.resetFields();
                serviceForm.setFieldsValue({ unit: 'Gói', vatMode: 'reduced_eligible', fixedVatRate: 10, revenueAccount: '5113', deferredAccount: '3387', autoIssueEinvoice: true, isPassthrough: false });
                setServiceModalOpen(true);
              }}>Thêm dịch vụ</Button>
            </div>
            <div className="transparent-table-card">
              <KTable
                rowKey="code"
                pagination={false}
                dataSource={policy.serviceCatalog}
                columns={[
                  { title: 'Mã', dataIndex: 'code', key: 'code', width: 155 },
                  { title: 'Tên dịch vụ', dataIndex: 'name', key: 'name' },
                  {
                    title: 'GTGT',
                    key: 'vat',
                    width: 145,
                    render: (_: unknown, r: any) => r.vatMode === 'reduced_eligible' ? 'Giảm 8% / 10%' : r.fixedVatRate === -2 ? 'Không chịu thuế' : r.fixedVatRate === -1 ? 'Không kê khai' : `${r.fixedVatRate}%`,
                  },
                  { title: 'TK DT', dataIndex: 'revenueAccount', key: 'revenueAccount', width: 85 },
                  { title: 'HĐĐT', key: 'auto', width: 85, render: (_: unknown, r: any) => <Tag color={r.autoIssueEinvoice ? 'success' : 'default'}>{r.autoIssueEinvoice ? 'Tự động' : 'Tắt'}</Tag> },
                  {
                    title: '',
                    key: 'act',
                    width: 84,
                    render: (_: unknown, r: any, idx: number) => (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <Button icon={<EditOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => { setEditingServiceIdx(idx); serviceForm.setFieldsValue(r); setServiceModalOpen(true); }} />
                        <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => patchPolicy((d) => { d.serviceCatalog.splice(idx, 1); return d; })} />
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}

        {policySection === 'marketplace' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Khấu trừ sàn TMĐT NĐ 117</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: '#64748B' }}>Chỉ khấu trừ cá nhân, HKD</span>
                <Switch checked={policy.marketplace.onlyWithholdForIndividualSellers} onChange={(v) => patchPolicy((d) => { d.marketplace.onlyWithholdForIndividualSellers = v; return d; })} />
              </div>
            </div>
            <div className="transparent-table-card">
              <KTable
                rowKey="code"
                pagination={false}
                dataSource={policy.marketplace.categories}
                columns={[
                  { title: 'Mã', dataIndex: 'code', key: 'code', width: 140 },
                  { title: 'Nhóm hàng', dataIndex: 'label', key: 'label' },
                  {
                    title: 'GTGT (%)',
                    key: 'vatRate',
                    width: 120,
                    render: (_: unknown, r: any, idx: number) => (
                      <Input type="number" step="0.1" value={Number((r.vatRate * 100).toFixed(2))} onChange={(e: any) => patchPolicy((d) => { d.marketplace.categories[idx].vatRate = (Number(e.target.value) || 0) / 100; return d; })} />
                    ),
                  },
                  {
                    title: 'TNCN (%)',
                    key: 'pitRate',
                    width: 120,
                    render: (_: unknown, r: any, idx: number) => (
                      <Input type="number" step="0.1" value={Number((r.pitRate * 100).toFixed(2))} onChange={(e: any) => patchPolicy((d) => { d.marketplace.categories[idx].pitRate = (Number(e.target.value) || 0) / 100; return d; })} />
                    ),
                  },
                ]}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Nhà cung cấp nước ngoài</span>
              <Button icon={<PlusOutlined />} onClick={() => { vendorForm.resetFields(); vendorForm.setFieldsValue({ country: 'US', businessType: 'services', selfDeclaresVnVat: false }); setVendorModalOpen(true); }}>Thêm NCC</Button>
            </div>
            <div className="transparent-table-card">
              <KTable
                rowKey="id"
                pagination={false}
                dataSource={policy.fct.foreignVendors}
                columns={[
                  { title: 'Nhà cung cấp', dataIndex: 'name', key: 'name' },
                  { title: 'Quốc gia', dataIndex: 'country', key: 'country', width: 90 },
                  { title: 'Từ khóa sao kê', key: 'kw', render: (_: unknown, r: any) => (r.matchKeywords || []).join(', ') },
                  {
                    title: 'Tự nộp VAT VN',
                    key: 'selfVat',
                    width: 130,
                    render: (_: unknown, r: any, idx: number) => (
                      <Switch checked={Boolean(r.selfDeclaresVnVat)} onChange={(v) => patchPolicy((d) => { d.fct.foreignVendors[idx].selfDeclaresVnVat = v; return d; })} />
                    ),
                  },
                  {
                    title: '',
                    key: 'del',
                    width: 50,
                    render: (_: unknown, _r: any, idx: number) => (
                      <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => patchPolicy((d) => { d.fct.foreignVendors.splice(idx, 1); return d; })} />
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}

        {policySection === 'channels' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Giảm trừ bản thân (VNĐ)</div>
                <Input type="number" value={policy.pit.sets[policy.pit.sets.length - 1]?.personalDeduction || 15500000} onChange={(e: any) => patchPolicy((d) => { d.pit.sets[d.pit.sets.length - 1].personalDeduction = Number(e.target.value) || 0; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Người phụ thuộc (VNĐ)</div>
                <Input type="number" value={policy.pit.sets[policy.pit.sets.length - 1]?.dependentDeduction || 6200000} onChange={(e: any) => patchPolicy((d) => { d.pit.sets[d.pit.sets.length - 1].dependentDeduction = Number(e.target.value) || 0; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Thuế vãng lai (%)</div>
                <Input type="number" value={Number((policy.pit.casualWithholdingRate * 100).toFixed(2))} onChange={(e: any) => patchPolicy((d) => { d.pit.casualWithholdingRate = (Number(e.target.value) || 0) / 100; return d; })} />
              </div>
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Ngưỡng vãng lai (VNĐ)</div>
                <Input type="number" value={policy.pit.casualThreshold} onChange={(e: any) => patchPolicy((d) => { d.pit.casualThreshold = Number(e.target.value) || 0; return d; })} />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>Kênh thanh toán</span>
              <Button icon={<PlusOutlined />} onClick={() => { setEditingChannelIdx(null); channelForm.resetFields(); channelForm.setFieldsValue({ provider: 'other', ledgerAccount: '1121', feePercent: 0, isNonCash: true }); setChannelModalOpen(true); }}>Thêm kênh</Button>
            </div>
            <div className="transparent-table-card">
              <KTable
                rowKey="code"
                pagination={false}
                dataSource={policy.paymentChannels}
                columns={[
                  { title: 'Mã', dataIndex: 'code', key: 'code', width: 120 },
                  { title: 'Tên kênh', dataIndex: 'name', key: 'name' },
                  { title: 'TK', dataIndex: 'ledgerAccount', key: 'ledgerAccount', width: 80 },
                  { title: 'Phí (%)', dataIndex: 'feePercent', key: 'feePercent', width: 85, render: (v: number) => `${v}%` },
                  { title: 'Tiền tố mã', key: 'pre', render: (_: unknown, r: any) => (r.memoPrefixes || []).join(', ') },
                  {
                    title: '',
                    key: 'act',
                    width: 84,
                    render: (_: unknown, r: any, idx: number) => (
                      <div style={{ display: 'flex', gap: 4 }}>
                        <Button icon={<EditOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => { setEditingChannelIdx(idx); channelForm.setFieldsValue({ ...r, memoPrefixesText: (r.memoPrefixes || []).join(', ') }); setChannelModalOpen(true); }} />
                        <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => patchPolicy((d) => { d.paymentChannels.splice(idx, 1); return d; })} />
                      </div>
                    ),
                  },
                ]}
              />
            </div>
          </div>
        )}
      </div>
    );
  };

  // ==================== TAB 3: SEPAY, PAY2S & EINVOICE ====================
  const renderGateways = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <Segmented
          value={gatewaySection}
          onChange={(v: any) => setGatewaySection(String(v))}
          options={[
            { value: 'sepay', label: 'SePay' },
            { value: 'pay2s', label: 'Pay2S' },
            { value: 'einvoices', label: 'Hóa đơn điện tử' },
          ]}
        />
        <div style={{ display: 'flex', gap: 6 }}>
          {gatewaySection === 'sepay' && <Button icon={<QuestionCircleOutlined />} onClick={() => setGuideModal('sepay')}>Hướng dẫn</Button>}
          {gatewaySection === 'pay2s' && <Button icon={<QuestionCircleOutlined />} onClick={() => setGuideModal('pay2s')}>Hướng dẫn</Button>}
        </div>
      </div>

      {gatewaySection === 'sepay' && (
        <Form form={sepayForm} layout="vertical" onFinish={handleSaveSePay}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, marginBottom: 12, alignItems: 'end' }}>
            <div>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Webhook URL SePay</div>
              <Input value={sepayWebhookUrl} readOnly />
            </div>
            <Button icon={<CopyOutlined />} onClick={() => void copyText(sepayWebhookUrl)}>Sao chép</Button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <Form.Item name="webhookAuthMode" label="Xác thực Webhook">
              <Select options={[{ value: 'auto', label: 'Tự động' }, { value: 'hmac', label: 'HMAC-SHA256' }, { value: 'apikey', label: 'API Key' }]} />
            </Form.Item>
            <Form.Item name="webhookSecret" label="Khóa Webhook">
              <Input placeholder={sepayCfg.webhookSecretConfigured ? sepayCfg.webhookSecretPreview : 'Nhập khóa mới'} />
            </Form.Item>
            <Form.Item name="bankApiToken" label="API Token ngân hàng">
              <Input placeholder={sepayCfg.bankApiTokenConfigured ? sepayCfg.bankApiTokenPreview : 'Bearer token SePay'} />
            </Form.Item>
            <Form.Item name="bankAccountNumber" label="Số tài khoản">
              <Input placeholder="Số tài khoản MBBank" />
            </Form.Item>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12, marginTop: 4 }}>
            <Form.Item name="einvoiceEnvironment" label="Môi trường HĐĐT">
              <Select options={[{ value: 'sandbox', label: 'Sandbox' }, { value: 'production', label: 'Production' }]} />
            </Form.Item>
            <Form.Item name="einvoiceClientId" label="Client ID HĐĐT">
              <Input placeholder="SePay eInvoice Client ID" />
            </Form.Item>
            <Form.Item name="einvoiceClientSecret" label="Client Secret HĐĐT">
              <Input placeholder={sepayCfg.einvoiceClientSecretConfigured ? sepayCfg.einvoiceClientSecretPreview : 'Nhập secret'} />
            </Form.Item>
            <Form.Item name="einvoiceProviderAccountId" label="Mã TK nhà cung cấp">
              <Input placeholder={sepayProviders[0]?.id || 'Lấy từ nút Kiểm tra'} />
            </Form.Item>
            <Form.Item name="einvoiceTemplateCode" label="Mẫu số">
              <Input placeholder="1" />
            </Form.Item>
            <Form.Item name="einvoiceSeries" label="Ký hiệu">
              <Input placeholder="C26M" />
            </Form.Item>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN_STYLE} disabled={saving}>Lưu</Button>
            <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void handleSyncGateway('sepay')}>Đồng bộ sao kê</Button>
            <Button icon={<CheckOutlined />} disabled={syncing} onClick={() => void handleTestSePayEInvoice()}>Kiểm tra HĐĐT</Button>
          </div>
        </Form>
      )}

      {gatewaySection === 'pay2s' && (
        <Form form={pay2sForm} layout="vertical" onFinish={handleSavePay2S}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, marginBottom: 12, alignItems: 'end' }}>
            <div>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Webhook URL Pay2S</div>
              <Input value={pay2sWebhookUrl} readOnly />
            </div>
            <Button icon={<CopyOutlined />} onClick={() => void copyText(pay2sWebhookUrl)}>Sao chép</Button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 12 }}>
            <Form.Item name="webhookAuthMode" label="Xác thực Webhook">
              <Select options={[{ value: 'auto', label: 'Tự động' }, { value: 'bearer', label: 'Bearer Token' }, { value: 'hmac', label: 'HMAC-SHA256' }]} />
            </Form.Item>
            <Form.Item name="webhookSecret" label="Token hoặc Secret Webhook">
              <Input placeholder={pay2sCfg.webhookSecretConfigured ? pay2sCfg.webhookSecretPreview : 'Token từ Pay2S'} />
            </Form.Item>
            <Form.Item name="secretKey" label="Secret Key API">
              <Input placeholder={pay2sCfg.secretKeyConfigured ? pay2sCfg.secretKeyPreview : 'Secret Key từ Pay2S'} />
            </Form.Item>
            <Form.Item name="bankAccounts" label="Số tài khoản lọc">
              <Input placeholder="Để trống để lấy tất cả" />
            </Form.Item>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN_STYLE} disabled={saving}>Lưu</Button>
            <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void handleSyncGateway('pay2s')}>Đồng bộ sao kê</Button>
          </div>
        </Form>
      )}

      {gatewaySection === 'einvoices' && (
        <div className="transparent-table-card">
          <KTable
            rowKey="id"
            pagination={{ pageSize: 10 }}
            dataSource={einvoices}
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
                    {['draft', 'failed'].includes(r.status) && <Button icon={<SendOutlined />} onClick={() => void handleInvoiceAction(r.id, 'issue')}>Phát hành</Button>}
                    {['processing', 'issued'].includes(r.status) && <Button icon={<SyncOutlined />} onClick={() => void handleInvoiceAction(r.id, 'sync')}>Cập nhật</Button>}
                    {r.status === 'issued' && <Button onClick={() => { setInvoiceReason(''); setInvoiceReasonModal({ id: r.id, action: 'adjust' }); }}>Điều chỉnh</Button>}
                    {r.pdfUrl && <Button onClick={() => window.open(r.pdfUrl, '_blank')}>PDF</Button>}
                  </div>
                ),
              },
            ]}
          />
        </div>
      )}
    </div>
  );

  // ==================== TAB 4: OPEN API ====================
  const renderOpenApi = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button icon={<ApiOutlined />} onClick={() => { quoteForm.resetFields(); quoteForm.setFieldsValue({ serviceCode: 'WALLET_TOPUP', grossAmount: 108000, date: todayIso(), paymentChannel: 'sepay', marketplaceEnabled: false, marketplaceCategory: 'goods', sellerType: 'individual' }); setQuoteResult(null); setQuoteModalOpen(true); }}>
            Tính thử thuế
          </Button>
          <Button icon={<DownloadOutlined />} onClick={() => window.open(`${origin}/api/v1/tax-hub/openapi.json`, '_blank')}>OpenAPI JSON</Button>
          <Button icon={<QuestionCircleOutlined />} onClick={() => setGuideModal('api')}>Hướng dẫn</Button>
        </div>
        <Button type="primary" icon={<PlusOutlined />} style={PRIMARY_BTN_STYLE} onClick={() => {
          setEditingApp(null);
          appForm.resetFields();
          appForm.setFieldsValue({ scopes: ['commerce:write', 'tax:quote', 'einvoice:issue', 'einvoice:read'], defaultServiceCode: 'HOSTING_SERVER', isActive: true });
          setAppModalOpen(true);
        }}>
          Thêm ứng dụng
        </Button>
      </div>

      <div className="transparent-table-card">
        <KTable
          rowKey="id"
          pagination={false}
          dataSource={apps}
          columns={[
            { title: 'Mã', dataIndex: 'appCode', key: 'appCode', width: 110 },
            { title: 'Tên ứng dụng', dataIndex: 'name', key: 'name' },
            { title: 'Khóa', dataIndex: 'apiKeyPrefix', key: 'apiKeyPrefix', width: 150, render: (v: string) => `${v}...` },
            {
              title: 'Quyền',
              key: 'scopes',
              render: (_: unknown, r: TaxHubApp) => (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {(r.scopes || []).map((s) => <Tag key={s}>{SCOPE_LABELS[s] || s}</Tag>)}
                </div>
              ),
            },
            { title: 'Trạng thái', key: 'active', width: 100, render: (_: unknown, r: TaxHubApp) => <Tag color={r.isActive ? 'success' : 'default'}>{r.isActive ? 'Bật' : 'Tắt'}</Tag> },
            {
              title: 'Thao tác',
              key: 'act',
              width: 190,
              render: (_: unknown, r: TaxHubApp) => (
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button icon={<EditOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => { setEditingApp(r); appForm.setFieldsValue(r); setAppModalOpen(true); }} />
                  <Button icon={<KeyOutlined />} onClick={() => void handleRotateAppKey(r)}>Đổi khóa</Button>
                  <Button icon={<DeleteOutlined />} style={{ width: 32, height: 32, padding: 0 }} onClick={() => void taxHubApi.deleteApp(r.id).then(() => { message.success('Đã xóa.'); void loadApps(); })} />
                </div>
              ),
            },
          ]}
        />
      </div>
    </div>
  );

  // ==================== TAB 5: EVENTS ====================
  const renderEvents = () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <Select
          allowClear
          placeholder="Ứng dụng"
          value={eventAppFilter || undefined}
          style={{ width: 140 }}
          options={apps.map((a) => ({ value: a.appCode, label: a.appCode }))}
          onChange={(v: any) => setEventAppFilter(v || '')}
        />
        <Select
          allowClear
          placeholder="Kênh"
          value={eventChannelFilter || undefined}
          style={{ width: 150 }}
          options={channelOptions}
          onChange={(v: any) => setEventChannelFilter(v || '')}
        />
        <Input value={eventSearch} onChange={(e: any) => setEventSearch(e.target.value)} placeholder="Mã giao dịch" style={{ width: 200 }} />
        <Button icon={<ReloadOutlined />} onClick={() => void loadEvents()}>Lọc</Button>
      </div>
      <div className="transparent-table-card">
        <KTable
          rowKey="id"
          pagination={{ pageSize: 12 }}
          dataSource={events}
          columns={[
            { title: 'Thời gian', dataIndex: 'occurredAt', key: 'occurredAt', width: 155, render: (v: string) => String(v || '').replace('T', ' ').slice(0, 19) },
            { title: 'Ứng dụng', dataIndex: 'appCode', key: 'appCode', width: 95 },
            { title: 'Mã GD', dataIndex: 'externalId', key: 'externalId', width: 145 },
            { title: 'Kênh', dataIndex: 'paymentChannel', key: 'paymentChannel', width: 95 },
            { title: 'Tổng tiền', dataIndex: 'grossAmount', key: 'grossAmount', width: 120, render: money },
            { title: 'GTGT', key: 'vat', width: 125, render: (_: unknown, r: TaxHubEvent) => `${money(r.vatAmount)} (${r.vatRate}%)` },
            { title: 'Thuế sàn', key: 'mp', width: 115, render: (_: unknown, r: TaxHubEvent) => money(r.marketplaceVatWithheld + r.marketplacePitWithheld) },
            {
              title: 'Đối soát',
              dataIndex: 'reconcileStatus',
              key: 'reconcileStatus',
              width: 115,
              render: (s: string) => {
                const tag = RECONCILE_TAG[s] || { color: 'default', label: s };
                return <Tag color={tag.color}>{tag.label}</Tag>;
              },
            },
          ]}
        />
      </div>
    </div>
  );

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 14 }}>
      <Tabs
        activeKey={activeTab}
        onChange={(k: string) => setActiveTab(k)}
        items={[
          { key: 'overview', label: 'Tổng quan', children: renderOverview() },
          { key: 'policy', label: 'Luật thuế', children: renderPolicy() },
          { key: 'gateways', label: 'SePay, Pay2S và HĐĐT', children: renderGateways() },
          { key: 'openapi', label: 'API mở', children: renderOpenApi() },
          { key: 'events', label: 'Giao dịch', children: renderEvents() },
        ]}
      />

      {/* App Connector Modal */}
      <Modal title={editingApp ? 'Sửa ứng dụng' : 'Thêm ứng dụng'} open={appModalOpen} onCancel={() => setAppModalOpen(false)} footer={null} width={560}>
        <Form form={appForm} layout="vertical" onFinish={handleSaveApp} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="appCode" label="Mã ứng dụng" rules={[{ required: true }]}><Input disabled={Boolean(editingApp)} placeholder="kiyomc" /></Form.Item>
            <Form.Item name="name" label="Tên ứng dụng" rules={[{ required: true }]}><Input placeholder="KiyoMC Hosting" /></Form.Item>
          </div>
          <Form.Item name="scopes" label="Quyền truy cập" rules={[{ required: true }]}>
            <Select mode="multiple" options={(availableScopes.length ? availableScopes : Object.keys(SCOPE_LABELS)).map((s) => ({ value: s, label: `${s} · ${SCOPE_LABELS[s] || s}` }))} />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="defaultServiceCode" label="Dịch vụ mặc định"><Select options={serviceOptions} /></Form.Item>
            <Form.Item name="webhookUrl" label="Webhook nhận kết quả HĐĐT"><Input placeholder="https://..." /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setAppModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN_STYLE} disabled={saving}>Lưu</Button>
          </div>
        </Form>
      </Modal>

      {/* One-time API Key Modal */}
      <Modal title="Khóa kết nối" open={Boolean(createdSecretModal)} onCancel={() => setCreatedSecretModal(null)} footer={null} width={560}>
        {createdSecretModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
            <div style={{ fontSize: 13, color: '#64748B' }}>Lưu lại ngay, khóa chỉ hiển thị một lần.</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 6 }}>
              <Input value={createdSecretModal.apiKey} readOnly />
              <Button icon={<CopyOutlined />} onClick={() => void copyText(createdSecretModal.apiKey)}>API Key</Button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 6 }}>
              <Input value={createdSecretModal.webhookSecret} readOnly />
              <Button icon={<CopyOutlined />} onClick={() => void copyText(createdSecretModal.webhookSecret)}>Webhook Secret</Button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="primary" style={PRIMARY_BTN_STYLE} onClick={() => setCreatedSecretModal(null)}>Xong</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Quote Tester Modal */}
      <Modal title="Tính thử thuế" open={quoteModalOpen} onCancel={() => setQuoteModalOpen(false)} footer={null} width={560}>
        <Form form={quoteForm} layout="vertical" onFinish={handleRunQuote} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="serviceCode" label="Dịch vụ" rules={[{ required: true }]}><Select options={serviceOptions} /></Form.Item>
            <Form.Item name="grossAmount" label="Số tiền (VNĐ)" rules={[{ required: true }]}><Input type="number" min={0} /></Form.Item>
            <Form.Item name="paymentChannel" label="Kênh thanh toán"><Select options={channelOptions} /></Form.Item>
            <Form.Item name="date" label="Ngày áp dụng"><Input type="date" /></Form.Item>
          </div>
          {quoteResult && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12, fontSize: 13 }}>
              <span>Doanh thu chưa thuế: {money(quoteResult.subtotal)}</span>
              <span>GTGT ({quoteResult.vatLabel}): {money(quoteResult.vatAmount)}</span>
              <span>Phí cổng: {money(quoteResult.gatewayFee)}</span>
              <span>Thực nhận: {money(quoteResult.netProceeds)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setQuoteModalOpen(false)}>Đóng</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN_STYLE}>Tính</Button>
          </div>
        </Form>
      </Modal>

      {/* Service Modal */}
      <Modal title="Danh mục dịch vụ" open={serviceModalOpen} onCancel={() => setServiceModalOpen(false)} footer={null} width={560}>
        <Form
          form={serviceForm}
          layout="vertical"
          style={{ marginTop: 14 }}
          onFinish={(values: any) => {
            setPolicy((prev) => {
              if (!prev) return prev;
              const next = structuredClone(prev);
              const item = {
                code: String(values.code || '').trim().toUpperCase(),
                name: String(values.name || '').trim(),
                unit: String(values.unit || 'Gói').trim(),
                vatMode: values.vatMode || 'reduced_eligible',
                fixedVatRate: Number(values.fixedVatRate ?? 10),
                revenueAccount: String(values.revenueAccount || '5113').trim(),
                deferredAccount: String(values.deferredAccount || '3387').trim(),
                autoIssueEinvoice: values.autoIssueEinvoice !== false,
                marketplaceCategory: values.marketplaceCategory || null,
                isPassthrough: Boolean(values.isPassthrough),
                active: true,
              };
              if (editingServiceIdx !== null) next.serviceCatalog[editingServiceIdx] = item;
              else next.serviceCatalog.push(item);
              return next;
            });
            setServiceModalOpen(false);
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="code" label="Mã dịch vụ" rules={[{ required: true }]}><Input placeholder="HOSTING_SERVER" /></Form.Item>
            <Form.Item name="name" label="Tên dịch vụ" rules={[{ required: true }]}><Input placeholder="Dịch vụ máy chủ" /></Form.Item>
            <Form.Item name="vatMode" label="Chế độ GTGT">
              <Select options={[{ value: 'reduced_eligible', label: 'Theo kỳ giảm 8% / 10%' }, { value: 'fixed', label: 'Cố định' }]} />
            </Form.Item>
            <Form.Item name="fixedVatRate" label="Mức thuế suất">
              <Select options={[{ value: 10, label: '10%' }, { value: 8, label: '8%' }, { value: 5, label: '5%' }, { value: 0, label: '0%' }, { value: -2, label: 'Không chịu thuế' }, { value: -1, label: 'Không kê khai' }]} />
            </Form.Item>
            <Form.Item name="revenueAccount" label="TK doanh thu"><Input placeholder="5113" /></Form.Item>
            <Form.Item name="unit" label="Đơn vị tính"><Input placeholder="Gói" /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setServiceModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN_STYLE}>Xác nhận</Button>
          </div>
        </Form>
      </Modal>

      {/* Channel Modal */}
      <Modal title="Kênh thanh toán" open={channelModalOpen} onCancel={() => setChannelModalOpen(false)} footer={null} width={520}>
        <Form
          form={channelForm}
          layout="vertical"
          style={{ marginTop: 14 }}
          onFinish={(values: any) => {
            setPolicy((prev) => {
              if (!prev) return prev;
              const next = structuredClone(prev);
              const item = {
                code: String(values.code || '').trim().toLowerCase(),
                name: String(values.name || '').trim(),
                provider: values.provider || 'other',
                ledgerAccount: String(values.ledgerAccount || '1121').trim(),
                feePercent: Number(values.feePercent || 0),
                memoPrefixes: String(values.memoPrefixesText || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
                isNonCash: values.isNonCash !== false,
                active: true,
              };
              if (editingChannelIdx !== null) next.paymentChannels[editingChannelIdx] = item;
              else next.paymentChannels.push(item);
              return next;
            });
            setChannelModalOpen(false);
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="code" label="Mã kênh" rules={[{ required: true }]}><Input placeholder="pay2s" /></Form.Item>
            <Form.Item name="name" label="Tên kênh" rules={[{ required: true }]}><Input placeholder="Pay2S Ngân hàng" /></Form.Item>
            <Form.Item name="ledgerAccount" label="Tài khoản KT"><Input placeholder="1121" /></Form.Item>
            <Form.Item name="feePercent" label="Phí cổng (%)"><Input type="number" step="0.1" /></Form.Item>
          </div>
          <Form.Item name="memoPrefixesText" label="Tiền tố mã giao dịch"><Input placeholder="KMCNAP, KMCSRV, KSHOP" /></Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setChannelModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN_STYLE}>Xác nhận</Button>
          </div>
        </Form>
      </Modal>

      {/* Reduced VAT Period Modal */}
      <Modal title="Thêm giai đoạn giảm GTGT" open={reducedModalOpen} onCancel={() => setReducedModalOpen(false)} footer={null} width={480}>
        <Form
          form={reducedForm}
          layout="vertical"
          style={{ marginTop: 14 }}
          onFinish={(values: any) => {
            setPolicy((prev) => {
              if (!prev) return prev;
              const next = structuredClone(prev);
              next.vat.reducedPeriods.unshift({
                id: `period-${Date.now()}`,
                from: values.from,
                to: values.to,
                reducedRate: Number(values.reducedRate || 8),
                standardRate: Number(values.standardRate || 10),
                basis: values.basis || '',
              });
              return next;
            });
            setReducedModalOpen(false);
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="from" label="Từ ngày" rules={[{ required: true }]}><Input type="date" /></Form.Item>
            <Form.Item name="to" label="Đến ngày" rules={[{ required: true }]}><Input type="date" /></Form.Item>
            <Form.Item name="reducedRate" label="Thuế giảm (%)"><Input type="number" /></Form.Item>
            <Form.Item name="basis" label="Căn cứ"><Input placeholder="Nghị quyết, Nghị định" /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setReducedModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN_STYLE}>Thêm</Button>
          </div>
        </Form>
      </Modal>

      {/* Foreign Vendor Modal */}
      <Modal title="Thêm nhà cung cấp nước ngoài" open={vendorModalOpen} onCancel={() => setVendorModalOpen(false)} footer={null} width={480}>
        <Form
          form={vendorForm}
          layout="vertical"
          style={{ marginTop: 14 }}
          onFinish={(values: any) => {
            setPolicy((prev) => {
              if (!prev) return prev;
              const next = structuredClone(prev);
              next.fct.foreignVendors.push({
                id: `vendor-${Date.now()}`,
                name: values.name,
                country: values.country || 'US',
                matchKeywords: String(values.keywords || '').split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
                businessType: 'services',
                selfDeclaresVnVat: false,
                defaultFilingMode: 'monthly',
              });
              return next;
            });
            setVendorModalOpen(false);
          }}
        >
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 12 }}>
            <Form.Item name="name" label="Tên nhà cung cấp" rules={[{ required: true }]}><Input placeholder="Cloudflare" /></Form.Item>
            <Form.Item name="country" label="Quốc gia"><Input placeholder="US" /></Form.Item>
          </div>
          <Form.Item name="keywords" label="Từ khóa trên sao kê" rules={[{ required: true }]}><Input placeholder="CLOUDFLARE, CF" /></Form.Item>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setVendorModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN_STYLE}>Thêm</Button>
          </div>
        </Form>
      </Modal>

      {/* Adjust / Replace Invoice Modal */}
      <Modal title={invoiceReasonModal?.action === 'replace' ? 'Thay thế HĐĐT' : 'Điều chỉnh HĐĐT'} open={Boolean(invoiceReasonModal)} onCancel={() => setInvoiceReasonModal(null)} footer={null} width={440}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <Input value={invoiceReason} onChange={(e: any) => setInvoiceReason(e.target.value)} placeholder="Lý do điều chỉnh" />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setInvoiceReasonModal(null)}>Hủy</Button>
            <Button type="primary" style={PRIMARY_BTN_STYLE} onClick={() => void submitInvoiceReason()}>Gửi</Button>
          </div>
        </div>
      </Modal>

      {/* Short Guides Only For Complex Setups */}
      <Modal
        title={guideModal === 'sepay' ? 'Kết nối SePay' : guideModal === 'pay2s' ? 'Kết nối Pay2S' : 'Kết nối API mở'}
        open={Boolean(guideModal)}
        onCancel={() => setGuideModal(null)}
        footer={null}
        width={560}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14, fontSize: 13 }}>
          {guideModal === 'sepay' && (
            <>
              <div>1. Vào my.sepay.vn, tạo Webhook nhận Cả tiền vào và tiền ra, dán URL Webhook ở màn hình này.</div>
              <div>2. Chọn xác thực HMAC-SHA256 hoặc API Key, chép khóa bí mật dán vào ô Khóa Webhook rồi bấm Lưu.</div>
              <div>3. Để xuất hóa đơn điện tử thật, bật SePay eInvoice, dán Client ID, Client Secret rồi bấm Kiểm tra HĐĐT.</div>
            </>
          )}
          {guideModal === 'pay2s' && (
            <>
              <div>1. Vào my.pay2s.vn, tạo Webhook và dán URL Webhook ở màn hình này.</div>
              <div>2. Chép Token Webhook (Bearer) hoặc Signing Secret (HMAC-SHA256) dán vào ô Token Webhook rồi bấm Lưu.</div>
              <div>3. Để đồng bộ sao kê thủ công, dán Secret Key từ mục Tích hợp Pay2S vào ô Secret Key API.</div>
            </>
          )}
          {guideModal === 'api' && (
            <>
              <div>1. Tạo ứng dụng mới để nhận API Key (kyk_live_...) và gán quyền cần dùng.</div>
              <div>2. Gọi API kèm header Authorization: Bearer kyk_live_... và X-Kiyo-App-Id: ma_ung_dung.</div>
              <div>3. Đẩy giao dịch qua POST /api/v1/tax-hub/events (kèm Idempotency-Key), đọc thuế qua GET /api/v1/tax-hub/reports/summary.</div>
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <Button type="primary" style={PRIMARY_BTN_STYLE} onClick={() => setGuideModal(null)}>Đóng</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
