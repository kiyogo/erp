import React, { useEffect, useMemo, useState } from 'react';
import {
  CopyOutlined,
  FileTextOutlined,
  QuestionCircleOutlined,
  SaveOutlined,
  SyncOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import {
  Button,
  Form,
  Input,
  Modal,
  Segmented,
  Select,
  Tag,
  message,
} from '../../custom-ui';
import { taxHubApi, type TaxHubBankTx, type TaxHubEvent } from '../../api/endpoints';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const monthStartIso = () => `${todayIso().slice(0, 8)}01`;

const STATUS_TAG: Record<string, { color: string; label: string }> = {
  matched: { color: 'success', label: 'Khớp' },
  unmatched: { color: 'warning', label: 'Chờ khớp' },
  needs_manual_review: { color: 'warning', label: 'Cần rà soát tay' },
  ignored: { color: 'default', label: 'Đã bỏ qua' },
  amount_mismatch: { color: 'error', label: 'Lệch tiền' },
  intermediary_settlement: { color: 'purple', label: 'Rút từ trung gian' },
  expense: { color: 'processing', label: 'Khoản chi' },
};

const copyText = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
    message.success('Đã sao chép.');
  } catch {
    message.error('Không sao chép được.');
  }
};

export const BankGatewayPanel: React.FC<{
  initialSection?: 'sepay' | 'pay2s' | 'intermediary' | 'sync';
  hideSectionTabs?: boolean;
  defaultAccountNumber?: string;
}> = ({ initialSection = 'sepay', hideSectionTabs = false, defaultAccountNumber = '' }) => {
  const [section, setSection] = useState<'sepay' | 'pay2s' | 'intermediary' | 'sync'>(initialSection);
  const [sepayCfg, setSepayCfg] = useState<any>({});
  const [pay2sCfg, setPay2sCfg] = useState<any>({});
  const [bankTxs, setBankTxs] = useState<TaxHubBankTx[]>([]);
  const [receivables, setReceivables] = useState<any[]>([]);
  const [reconcileOverview, setReconcileOverview] = useState<any>(null);
  const [txStatusFilter, setTxStatusFilter] = useState<string>('all');
  const [reviewTx, setReviewTx] = useState<TaxHubBankTx | null>(null);
  const [reviewAction, setReviewAction] = useState<'match' | 'intermediary_settlement' | 'ignore' | 'unmatched'>('match');
  const [reviewEventId, setReviewEventId] = useState<string>('');
  const [reviewNote, setReviewNote] = useState('');
  const [candidateEvents, setCandidateEvents] = useState<TaxHubEvent[]>([]);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [fromDate, setFromDate] = useState(monthStartIso());
  const [toDate, setToDate] = useState(todayIso());
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [guide, setGuide] = useState<'sepay' | 'pay2s' | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvProvider, setCsvProvider] = useState('thesieure');
  const [csvText, setCsvText] = useState('');
  const [csvPreview, setCsvPreview] = useState<any>(null);
  const [feeInvOpen, setFeeInvOpen] = useState(false);

  const [sepayForm] = Form.useForm();
  const [pay2sForm] = Form.useForm();
  const [feeInvForm] = Form.useForm();

  const origin = useMemo(() => (typeof window !== 'undefined' ? window.location.origin : 'https://gp.kiyovn.fun'), []);
  const sepayWebhookUrl = `${origin}/api/v1/integrations/sepay/webhook`;
  const pay2sWebhookUrl = `${origin}/api/v1/integrations/pay2s/webhook`;

  const load = async () => {
    try {
      const [spRes, p2sRes, txRes, recRes, reconRes] = await Promise.all([
        taxHubApi.getSePayConfig(),
        taxHubApi.getPay2SConfig(),
        taxHubApi.listBankTransactions({ limit: 150 }),
        taxHubApi.getIntermediaryReceivables().catch((err: any) => {
          message.error(err?.response?.data?.message || 'Không tải được số liệu công nợ trung gian thu hộ.');
          return { data: { providers: [] } };
        }),
        taxHubApi.getReconciliation().catch(() => ({ data: null })),
      ]);
      const sp = spRes.data.config || {};
      const p2s = p2sRes.data.config || {};
      setSepayCfg(sp);
      setPay2sCfg(p2s);
      setBankTxs(txRes.data.data || []);
      setReceivables(recRes.data.providers || []);
      setReconcileOverview(reconRes.data || null);
      sepayForm.setFieldsValue({
        webhookAuthMode: sp.webhookAuthMode || 'auto',
        bankAccountNumber: sp.bankAccountNumber || '',
        bankAccountId: sp.bankAccountId || '',
        autoPostCashTransactions: sp.autoPostCashTransactions ? 'on' : 'off',
        webhookSecret: '',
        bankApiToken: '',
      });
      pay2sForm.setFieldsValue({
        webhookAuthMode: p2s.webhookAuthMode || 'auto',
        bankAccounts: p2s.bankAccounts || '',
        autoPostCashTransactions: p2s.autoPostCashTransactions ? 'on' : 'off',
        webhookSecret: '',
        secretKey: '',
      });
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình ngân hàng điện tử.');
    }
  };

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (defaultAccountNumber) {
      sepayForm.setFieldsValue({ bankAccountNumber: defaultAccountNumber });
      pay2sForm.setFieldsValue({ bankAccounts: defaultAccountNumber });
    }
  }, [defaultAccountNumber]);

  useEffect(() => {
    void load();
  }, []);

  const saveSePay = async (values: any) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: true,
        webhookAuthMode: values.webhookAuthMode || 'auto',
        bankAccountNumber: values.bankAccountNumber || '',
        bankAccountId: values.bankAccountId || '',
        autoPostCashTransactions: values.autoPostCashTransactions === 'on',
      };
      if (values.webhookSecret) payload.webhookSecret = values.webhookSecret;
      if (values.bankApiToken) payload.bankApiToken = values.bankApiToken;
      const { data } = await taxHubApi.saveSePayConfig(payload);
      setSepayCfg(data.config || {});
      sepayForm.setFieldsValue({ webhookSecret: '', bankApiToken: '' });
      message.success('Đã lưu cấu hình SePay.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được SePay.');
    } finally {
      setSaving(false);
    }
  };

  const savePay2S = async (values: any) => {
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: true,
        webhookAuthMode: values.webhookAuthMode || 'auto',
        bankAccounts: values.bankAccounts || '',
        autoPostCashTransactions: values.autoPostCashTransactions === 'on',
      };
      if (values.webhookSecret) payload.webhookSecret = values.webhookSecret;
      if (values.secretKey) payload.secretKey = values.secretKey;
      const { data } = await taxHubApi.savePay2SConfig(payload);
      setPay2sCfg(data.config || {});
      pay2sForm.setFieldsValue({ webhookSecret: '', secretKey: '' });
      message.success('Đã lưu cấu hình Pay2S.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được Pay2S.');
    } finally {
      setSaving(false);
    }
  };

  const syncProvider = async (provider: 'sepay' | 'pay2s') => {
    setSyncing(true);
    try {
      const { data } = provider === 'sepay'
        ? await taxHubApi.syncSePayBank({ fromDate, toDate })
        : await taxHubApi.syncPay2SBank({ fromDate, toDate });
      message.success(`Nhận ${data.imported} mới, khớp ${data.matched} giao dịch.`);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đồng bộ sao kê thất bại.');
    } finally {
      setSyncing(false);
    }
  };

  const runReconcile = async () => {
    setSyncing(true);
    try {
      const { data } = await taxHubApi.runReconcile();
      const reviewPart = data.manualReviewCount ? `, ${data.manualReviewCount} giao dịch cần rà soát tay` : '';
      message.success(`Đã khớp ${data.matchedCount} giao dịch${reviewPart}.`);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đối soát thất bại.');
    } finally {
      setSyncing(false);
    }
  };

  const openManualReview = async (tx: TaxHubBankTx) => {
    setReviewTx(tx);
    setReviewAction('match');
    setReviewEventId('');
    setReviewNote('');
    setCandidateEvents([]);
    setReviewLoading(true);
    try {
      const { data } = await taxHubApi.listEvents({ reconcileStatus: 'unmatched', limit: 150 });
      const list = Array.isArray(data?.data) ? data.data : [];
      list.sort((a, b) => {
        const aExact = Number(a.grossAmount || 0) === Number(tx.amount || 0) ? 0 : 1;
        const bExact = Number(b.grossAmount || 0) === Number(tx.amount || 0) ? 0 : 1;
        return aExact - bExact;
      });
      setCandidateEvents(list);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được danh sách giao dịch ứng dụng chờ khớp.');
    } finally {
      setReviewLoading(false);
    }
  };

  const submitManualReview = async () => {
    if (!reviewTx || saving) return;
    if (reviewAction === 'match' && !reviewEventId) {
      message.error('Chọn giao dịch ứng dụng để khớp.');
      return;
    }
    setSaving(true);
    try {
      await taxHubApi.matchBankTransaction(reviewTx.id, {
        action: reviewAction,
        eventId: reviewAction === 'match' ? reviewEventId : undefined,
        note: reviewNote.trim() || undefined,
      });
      message.success('Đã cập nhật kết quả đối soát giao dịch ngân hàng.');
      setReviewTx(null);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể cập nhật đối soát thủ công.');
    } finally {
      setSaving(false);
    }
  };

  const reconcileCounters = useMemo(() => {
    const inTxs = bankTxs.filter((tx) => tx.transferType === 'in');
    const localManualReview = inTxs.filter((tx) => tx.reconcileStatus === 'needs_manual_review').length;
    const localMatched = inTxs.filter((tx) => tx.reconcileStatus === 'matched').length;
    const localUnmatched = inTxs.filter((tx) => tx.reconcileStatus === 'unmatched').length;
    const localIntermediary = inTxs.filter((tx) => tx.reconcileStatus === 'intermediary_settlement').length;
    return {
      matched: localMatched,
      unmatched: localUnmatched,
      manualReview: typeof reconcileOverview?.manualReviewCount === 'number'
        ? Math.max(reconcileOverview.manualReviewCount, localManualReview)
        : localManualReview,
      intermediary: localIntermediary,
    };
  }, [bankTxs, reconcileOverview]);

  const visibleBankTxs = useMemo(() => {
    if (txStatusFilter === 'all') return bankTxs;
    return bankTxs.filter((tx) => tx.reconcileStatus === txStatusFilter);
  }, [bankTxs, txStatusFilter]);

  const runCsvImport = async (dryRun: boolean) => {
    if (!csvText.trim()) {
      message.error('Hãy chọn tệp CSV hoặc dán nội dung đối soát.');
      return;
    }
    setSyncing(true);
    try {
      const { data } = await taxHubApi.importIntermediaryCsv({ provider: csvProvider, csvText, dryRun });
      setCsvPreview(data);
      if (!dryRun) {
        message.success(`Đã đối soát ${data.matchedCount} giao dịch và cập nhật ${data.updatedDraftInvoicesCount} hóa đơn nháp.`);
        await load();
      }
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đọc CSV đối soát thất bại.');
    } finally {
      setSyncing(false);
    }
  };

  const handleCsvFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
      setCsvPreview(null);
    };
    reader.readAsText(file, 'utf-8');
  };

  const submitFeeInvoice = async (values: any) => {
    setSaving(true);
    try {
      const { data } = await taxHubApi.recordIntermediaryFeeInvoice({
        provider: values.provider || 'thesieure',
        invoiceCode: values.invoiceCode,
        partnerName: values.partnerName,
        taxCode: values.taxCode,
        amount: Number(values.amount || 0),
        vatRate: Number(values.vatRate ?? 8),
        documentDate: values.documentDate || todayIso(),
        description: values.description || '',
      });
      message.success(`Đã ghi nhận hóa đơn đầu vào ${data.document.code} (${data.linkedEventsCount} giao dịch).`);
      setFeeInvOpen(false);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được hóa đơn phí đầu vào.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {!hideSectionTabs && (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Segmented
          value={section}
          onChange={(v: any) => setSection(v)}
          options={[
            { value: 'sepay', label: 'SePay' },
            { value: 'pay2s', label: 'Pay2S' },
            { value: 'intermediary', label: 'Trung gian' },
            { value: 'sync', label: reconcileCounters.manualReview > 0 ? `Sao kê đồng bộ (${reconcileCounters.manualReview})` : 'Sao kê đồng bộ' },
          ]}
        />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input type="date" value={fromDate} onChange={(e: any) => setFromDate(e.target.value)} style={{ width: 145 }} />
          <Input type="date" value={toDate} onChange={(e: any) => setToDate(e.target.value)} style={{ width: 145 }} />
          <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void runReconcile()}>Đối soát</Button>
          {(section === 'sepay' || section === 'pay2s') && (
            <Button icon={<QuestionCircleOutlined />} onClick={() => setGuide(section)}>Hướng dẫn</Button>
          )}
        </div>
      </div>
      )}

      {section === 'sepay' && (
        <Form form={sepayForm} layout="vertical" onFinish={saveSePay} style={{ maxWidth: 880 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, marginBottom: 12, alignItems: 'end' }}>
            <div>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Webhook URL</div>
              <Input value={sepayWebhookUrl} readOnly />
            </div>
            <Button icon={<CopyOutlined />} onClick={() => void copyText(sepayWebhookUrl)}>Sao chép</Button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <Form.Item name="webhookAuthMode" label="Xác thực Webhook">
              <Select options={[{ value: 'auto', label: 'Tự động' }, { value: 'hmac', label: 'HMAC-SHA256' }, { value: 'apikey', label: 'API Key' }]} />
            </Form.Item>
            <Form.Item name="webhookSecret" label="Khóa Webhook">
              <Input placeholder={sepayCfg.webhookSecretConfigured ? sepayCfg.webhookSecretPreview : 'Nhập khóa mới'} />
            </Form.Item>
            <Form.Item name="bankApiToken" label="API Token">
              <Input placeholder={sepayCfg.bankApiTokenConfigured ? sepayCfg.bankApiTokenPreview : 'Bearer token SePay'} />
            </Form.Item>
            <Form.Item name="bankAccountNumber" label="Số tài khoản">
              <Input placeholder="6666662018" />
            </Form.Item>
            <Form.Item name="autoPostCashTransactions" label="Tự động ghi sang Thu, chi tiền">
              <Select options={[{ value: 'off', label: 'Tắt (chỉ lưu sao kê)' }, { value: 'on', label: 'Bật (tự động lập phiếu Thu/Chi)' }]} />
            </Form.Item>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN} disabled={saving}>Lưu</Button>
            <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void syncProvider('sepay')}>Đồng bộ sao kê</Button>
            <Button disabled={syncing} onClick={async () => {
              setSyncing(true);
              try {
                const { data } = await taxHubApi.postBankTransactionsToCash({ accountNumber: sepayForm.getFieldValue('bankAccountNumber') || undefined, limit: 200 });
                message.success(`Đã ghi ${data.postedCount} phiếu mới sang Sổ Thu, chi tiền (bỏ qua ${data.skippedCount} giao dịch đã ghi).`);
                await load();
              } catch (err: any) {
                message.error(err?.response?.data?.message || 'Ghi sang Thu, chi tiền thất bại.');
              } finally {
                setSyncing(false);
              }
            }}>Ghi sang Thu, chi tiền</Button>
          </div>
        </Form>
      )}

      {section === 'pay2s' && (
        <Form form={pay2sForm} layout="vertical" onFinish={savePay2S} style={{ maxWidth: 880 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, marginBottom: 12, alignItems: 'end' }}>
            <div>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Webhook URL</div>
              <Input value={pay2sWebhookUrl} readOnly />
            </div>
            <Button icon={<CopyOutlined />} onClick={() => void copyText(pay2sWebhookUrl)}>Sao chép</Button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            <Form.Item name="webhookAuthMode" label="Xác thực Webhook">
              <Select options={[{ value: 'auto', label: 'Tự động' }, { value: 'bearer', label: 'Bearer Token' }, { value: 'hmac', label: 'HMAC-SHA256' }]} />
            </Form.Item>
            <Form.Item name="webhookSecret" label="Token hoặc Secret Webhook">
              <Input placeholder={pay2sCfg.webhookSecretConfigured ? pay2sCfg.webhookSecretPreview : 'Token từ Pay2S'} />
            </Form.Item>
            <Form.Item name="secretKey" label="Secret Key API">
              <Input placeholder={pay2sCfg.secretKeyConfigured ? pay2sCfg.secretKeyPreview : 'Secret Key Pay2S'} />
            </Form.Item>
            <Form.Item name="bankAccounts" label="Số tài khoản lọc">
              <Input placeholder="Để trống lấy tất cả" />
            </Form.Item>
            <Form.Item name="autoPostCashTransactions" label="Tự động ghi sang Thu, chi tiền">
              <Select options={[{ value: 'off', label: 'Tắt (chỉ lưu sao kê)' }, { value: 'on', label: 'Bật (tự động lập phiếu Thu/Chi)' }]} />
            </Form.Item>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN} disabled={saving}>Lưu</Button>
            <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void syncProvider('pay2s')}>Đồng bộ sao kê</Button>
            <Button disabled={syncing} onClick={async () => {
              setSyncing(true);
              try {
                const { data } = await taxHubApi.postBankTransactionsToCash({ limit: 200 });
                message.success(`Đã ghi ${data.postedCount} phiếu mới sang Sổ Thu, chi tiền (bỏ qua ${data.skippedCount} giao dịch đã ghi).`);
                await load();
              } catch (err: any) {
                message.error(err?.response?.data?.message || 'Ghi sang Thu, chi tiền thất bại.');
              } finally {
                setSyncing(false);
              }
            }}>Ghi sang Thu, chi tiền</Button>
          </div>
        </Form>
      )}

      {section === 'intermediary' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
            <Button icon={<UploadOutlined />} onClick={() => { setCsvPreview(null); setCsvOpen(true); }}>Nhập CSV đối soát</Button>
            <Button type="primary" icon={<FileTextOutlined />} style={PRIMARY_BTN} onClick={() => {
              const first = receivables[0];
              feeInvForm.resetFields();
              feeInvForm.setFieldsValue({
                provider: first?.provider || 'thesieure',
                partnerName: first?.providerName || 'TheSieuRe',
                amount: first?.missingFeeInvoiceTotal || 0,
                vatRate: 8,
                documentDate: todayIso(),
              });
              setFeeInvOpen(true);
            }}>Ghi hóa đơn phí đầu vào</Button>
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="provider"
              pagination={false}
              dataSource={receivables}
              columns={[
                { title: 'Trung gian', dataIndex: 'providerName', key: 'providerName' },
                { title: 'Số GD', dataIndex: 'eventCount', key: 'eventCount', width: 75 },
                { title: 'Giá trị gốc', dataIndex: 'grossCollected', key: 'grossCollected', width: 125, render: money },
                { title: 'Phí trung gian', dataIndex: 'intermediaryFee', key: 'intermediaryFee', width: 125, render: money },
                { title: 'Phải thu 1388', dataIndex: 'netReceivable', key: 'netReceivable', width: 125, render: money },
                { title: 'Đã về NH', dataIndex: 'settledToBank', key: 'settledToBank', width: 120, render: money },
                { title: 'Còn phải thu', dataIndex: 'remainingReceivable', key: 'remainingReceivable', width: 125, render: money },
                { title: 'Phí thiếu HĐ', dataIndex: 'missingFeeInvoiceTotal', key: 'missingFeeInvoiceTotal', width: 125, render: (v: number) => <Tag color={v > 0 ? 'warning' : 'success'}>{money(v)}</Tag> },
              ]}
            />
          </div>
        </div>
      )}

      {section === 'sync' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <Tag color="success">Khớp: {reconcileCounters.matched}</Tag>
              <Tag color={reconcileCounters.manualReview > 0 ? 'error' : 'default'}>Cần rà soát tay: {reconcileCounters.manualReview}</Tag>
              <Tag color="warning">Chờ khớp: {reconcileCounters.unmatched}</Tag>
              <Tag color="purple">Rút trung gian: {reconcileCounters.intermediary}</Tag>
            </div>
            <Select
              aria-label="Lọc trạng thái đối soát"
              value={txStatusFilter}
              onChange={(value: any) => setTxStatusFilter(String(value || 'all'))}
              style={{ width: 200 }}
              options={[
                { value: 'all', label: 'Mọi trạng thái' },
                { value: 'needs_manual_review', label: 'Cần rà soát tay' },
                { value: 'unmatched', label: 'Chờ khớp' },
                { value: 'matched', label: 'Đã khớp' },
                { value: 'amount_mismatch', label: 'Lệch tiền' },
                { value: 'intermediary_settlement', label: 'Rút từ trung gian' },
                { value: 'ignored', label: 'Đã bỏ qua' },
              ]}
            />
          </div>
          <div className="transparent-table-card">
            <KTable
              rowKey="id"
              pagination={{ pageSize: 12 }}
              dataSource={visibleBankTxs}
              columns={[
                { title: 'Thời gian', dataIndex: 'transactionDate', key: 'transactionDate', width: 155 },
                { title: 'Cổng', dataIndex: 'provider', key: 'provider', width: 85, render: (v: string) => <Tag color={v === 'pay2s' ? 'blue' : 'cyan'}>{v.toUpperCase()}</Tag> },
                { title: 'Loại', dataIndex: 'transferType', key: 'transferType', width: 70, render: (v: string) => <Tag color={v === 'in' ? 'success' : 'default'}>{v === 'in' ? 'Thu' : 'Chi'}</Tag> },
                { title: 'Số tiền', dataIndex: 'amount', key: 'amount', width: 130, render: money },
                { title: 'Mã GD', dataIndex: 'paymentCode', key: 'paymentCode', width: 130 },
                { title: 'Nội dung', dataIndex: 'content', key: 'content' },
                {
                  title: 'Trạng thái',
                  key: 'status',
                  width: 175,
                  render: (_: unknown, r: TaxHubBankTx) => {
                    const tag = STATUS_TAG[r.reconcileStatus] || { color: 'default', label: r.reconcileStatus };
                    return (
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <Tag color={tag.color}>{tag.label}</Tag>
                        {(r.flags || []).includes('FCT_REQUIRED') && <Tag color="error">FCT</Tag>}
                        {(r.flags || []).includes('NON_CASH_PROOF_REQUIRED') && <Tag color="warning">Từ 5tr</Tag>}
                      </div>
                    );
                  },
                },
                {
                  title: 'Thao tác',
                  key: 'actions',
                  width: 110,
                  render: (_: unknown, r: TaxHubBankTx) =>
                    r.transferType === 'in' && ['needs_manual_review', 'unmatched', 'amount_mismatch', 'ignored'].includes(r.reconcileStatus) ? (
                      <Button onClick={() => void openManualReview(r)}>Rà soát</Button>
                    ) : null,
                },
              ]}
            />
          </div>
        </div>
      )}

      <Modal title="Rà soát và đối soát thủ công" open={Boolean(reviewTx)} onCancel={() => !saving && setReviewTx(null)} footer={null} width={580}>
        {reviewTx && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14, fontSize: 13 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, color: '#475569' }}>
              <span>Thời gian: {reviewTx.transactionDate}</span>
              <span>Số tiền: {money(reviewTx.amount)}</span>
              <span>Cổng: {reviewTx.provider.toUpperCase()}</span>
              <span>Mã giao dịch: {reviewTx.paymentCode || 'Không có'}</span>
            </div>
            <div style={{ color: '#0F172A' }}>Nội dung sao kê: {reviewTx.content || 'Không có'}</div>
            <div>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Hành động xử lý</div>
              <Select
                value={reviewAction}
                onChange={(v: any) => setReviewAction(v)}
                options={[
                  { value: 'match', label: 'Khớp với giao dịch ứng dụng' },
                  { value: 'intermediary_settlement', label: 'Đánh dấu rút tiền từ trung gian (TK 1388)' },
                  { value: 'ignore', label: 'Bỏ qua đối soát' },
                  { value: 'unmatched', label: 'Chuyển về chờ khớp' },
                ]}
              />
            </div>
            {reviewAction === 'match' && (
              <div>
                <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Chọn giao dịch ứng dụng cần khớp</div>
                <Select
                  showSearch
                  optionFilterProp="label"
                  value={reviewEventId || undefined}
                  onChange={(v: any) => setReviewEventId(String(v || ''))}
                  placeholder={reviewLoading ? 'Đang tải giao dịch chờ khớp...' : candidateEvents.length ? 'Chọn giao dịch ứng dụng' : 'Không có giao dịch chờ khớp'}
                  options={candidateEvents.map((ev) => ({
                    value: ev.id,
                    label: `${ev.externalId} · ${ev.paymentCode || ev.paymentChannel} · ${money(ev.grossAmount)} · ${String(ev.occurredAt || '').slice(0, 10)}`,
                  }))}
                />
              </div>
            )}
            <div>
              <div style={{ fontSize: 12, color: '#64748B', marginBottom: 4 }}>Ghi chú kiểm toán</div>
              <Input value={reviewNote} onChange={(e: any) => setReviewNote(e.target.value)} placeholder="Lý do xác nhận hoặc bỏ qua" />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={saving} onClick={() => setReviewTx(null)}>Đóng</Button>
              <Button type="primary" style={PRIMARY_BTN} loading={saving} onClick={() => void submitManualReview()}>Xác nhận</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal title={guide === 'sepay' ? 'Kết nối SePay' : 'Kết nối Pay2S'} open={Boolean(guide)} onCancel={() => setGuide(null)} footer={null} width={520}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14, fontSize: 13 }}>
          {guide === 'sepay' ? (
            <>
              <div>1. Vào my.sepay.vn, tạo Webhook nhận Cả tiền vào và tiền ra, dán Webhook URL ở đây.</div>
              <div>2. Chép khóa HMAC-SHA256 hoặc API Key dán vào ô Khóa Webhook rồi bấm Lưu.</div>
              <div>3. Dán API Token để dùng nút Đồng bộ sao kê bù lịch sử khi cần.</div>
            </>
          ) : (
            <>
              <div>1. Vào my.pay2s.vn, tạo Webhook và dán Webhook URL ở đây.</div>
              <div>2. Chép Token Bearer hoặc Signing Secret dán vào ô Token Webhook rồi bấm Lưu.</div>
              <div>3. Dán Secret Key từ mục Tích hợp Pay2S để đồng bộ lịch sử sao kê.</div>
            </>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <Button type="primary" style={PRIMARY_BTN} onClick={() => setGuide(null)}>Đóng</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Nhập CSV đối soát trung gian" open={csvOpen} onCancel={() => setCsvOpen(false)} footer={null} width={640}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Select value={csvProvider} onChange={(v: any) => setCsvProvider(v)} options={[{ value: 'thesieure', label: 'TheSieuRe' }]} />
            <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} style={{ height: 32, lineHeight: '30px', fontSize: 13 }} />
          </div>
          <Input.TextArea rows={5} value={csvText} onChange={(e: any) => { setCsvText(e.target.value); setCsvPreview(null); }} placeholder="Dán nội dung CSV từ cổng trung gian" />
          {csvPreview && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, fontSize: 13 }}>
              <span>Khớp giao dịch: {csvPreview.matchedCount} / {csvPreview.csvPayableRows}</span>
              <span>Hóa đơn nháp cập nhật: {csvPreview.updatedDraftInvoicesCount}</span>
              <span>Giá trị gốc: {money(csvPreview.beforeTotals?.gross || 0)} sang {money(csvPreview.afterTotals?.gross || 0)}</span>
              <span>Phí trung gian: {money(csvPreview.beforeTotals?.fee || 0)} sang {money(csvPreview.afterTotals?.fee || 0)}</span>
              <span>Phải thu 1388: {money(csvPreview.beforeTotals?.net || 0)} sang {money(csvPreview.afterTotals?.net || 0)}</span>
              <span>Thuế GTGT: {money(csvPreview.beforeTotals?.vat || 0)} sang {money(csvPreview.afterTotals?.vat || 0)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCsvOpen(false)}>Đóng</Button>
            <Button disabled={syncing} onClick={() => void runCsvImport(true)}>Xem trước</Button>
            <Button type="primary" style={PRIMARY_BTN} disabled={syncing || !csvPreview} onClick={() => void runCsvImport(false)}>Áp dụng</Button>
          </div>
        </div>
      </Modal>

      <Modal title="Ghi nhận hóa đơn phí trung gian" open={feeInvOpen} onCancel={() => setFeeInvOpen(false)} footer={null} width={520}>
        <Form form={feeInvForm} layout="vertical" style={{ marginTop: 14 }} onFinish={submitFeeInvoice}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="provider" label="Trung gian">
              <Select options={[{ value: 'thesieure', label: 'TheSieuRe' }]} />
            </Form.Item>
            <Form.Item name="invoiceCode" label="Số hóa đơn" rules={[{ required: true }]}><Input placeholder="TSR-0001" /></Form.Item>
            <Form.Item name="partnerName" label="Nhà cung cấp" rules={[{ required: true }]}><Input /></Form.Item>
            <Form.Item name="taxCode" label="Mã số thuế"><Input placeholder="010xxxxxxx" /></Form.Item>
            <Form.Item name="amount" label="Tổng tiền phí" rules={[{ required: true }]}><Input type="number" min={1} /></Form.Item>
            <Form.Item name="vatRate" label="Thuế suất GTGT"><Select options={[{ value: 10, label: '10%' }, { value: 8, label: '8%' }, { value: 0, label: '0%' }]} /></Form.Item>
            <Form.Item name="documentDate" label="Ngày hóa đơn"><Input type="date" /></Form.Item>
            <Form.Item name="description" label="Diễn giải"><Input placeholder="Phí dịch vụ thu hộ" /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setFeeInvOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN} disabled={saving}>Lưu chứng từ</Button>
          </div>
        </Form>
      </Modal>
    </div>
  );
};
