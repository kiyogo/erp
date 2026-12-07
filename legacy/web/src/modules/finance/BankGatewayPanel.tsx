import React, { useEffect, useMemo, useState } from 'react';
import {
  CopyOutlined,
  QuestionCircleOutlined,
  SaveOutlined,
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
  Tag,
  message,
} from '../../custom-ui';
import { taxHubApi, type TaxHubBankTx } from '../../api/endpoints';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };
const money = (v: number) => `${Math.round(Number(v) || 0).toLocaleString('vi-VN')} ₫`;
const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
const monthStartIso = () => `${todayIso().slice(0, 8)}01`;

const STATUS_TAG: Record<string, { color: string; label: string }> = {
  matched: { color: 'success', label: 'Khớp' },
  unmatched: { color: 'warning', label: 'Chờ khớp' },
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

export const BankGatewayPanel: React.FC = () => {
  const [section, setSection] = useState<'sepay' | 'pay2s' | 'sync'>('sepay');
  const [sepayCfg, setSepayCfg] = useState<any>({});
  const [pay2sCfg, setPay2sCfg] = useState<any>({});
  const [bankTxs, setBankTxs] = useState<TaxHubBankTx[]>([]);
  const [fromDate, setFromDate] = useState(monthStartIso());
  const [toDate, setToDate] = useState(todayIso());
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [guide, setGuide] = useState<'sepay' | 'pay2s' | null>(null);

  const [sepayForm] = Form.useForm();
  const [pay2sForm] = Form.useForm();

  const origin = useMemo(() => (typeof window !== 'undefined' ? window.location.origin : 'https://gp.kiyovn.fun'), []);
  const sepayWebhookUrl = `${origin}/api/v1/integrations/sepay/webhook`;
  const pay2sWebhookUrl = `${origin}/api/v1/integrations/pay2s/webhook`;

  const load = async () => {
    try {
      const [spRes, p2sRes, txRes] = await Promise.all([
        taxHubApi.getSePayConfig(),
        taxHubApi.getPay2SConfig(),
        taxHubApi.listBankTransactions({ limit: 150 }),
      ]);
      const sp = spRes.data.config || {};
      const p2s = p2sRes.data.config || {};
      setSepayCfg(sp);
      setPay2sCfg(p2s);
      setBankTxs(txRes.data.data || []);
      sepayForm.setFieldsValue({
        webhookAuthMode: sp.webhookAuthMode || 'auto',
        bankAccountNumber: sp.bankAccountNumber || '',
        bankAccountId: sp.bankAccountId || '',
        webhookSecret: '',
        bankApiToken: '',
      });
      pay2sForm.setFieldsValue({
        webhookAuthMode: p2s.webhookAuthMode || 'auto',
        bankAccounts: p2s.bankAccounts || '',
        webhookSecret: '',
        secretKey: '',
      });
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tải được cấu hình ngân hàng điện tử.');
    }
  };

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
      message.success(`Đã khớp ${data.matchedCount} giao dịch.`);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Đối soát thất bại.');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Segmented
          value={section}
          onChange={(v: any) => setSection(v)}
          options={[
            { value: 'sepay', label: 'SePay' },
            { value: 'pay2s', label: 'Pay2S' },
            { value: 'sync', label: 'Giao dịch đồng bộ' },
          ]}
        />
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
          <Input type="date" value={fromDate} onChange={(e: any) => setFromDate(e.target.value)} style={{ width: 145 }} />
          <Input type="date" value={toDate} onChange={(e: any) => setToDate(e.target.value)} style={{ width: 145 }} />
          <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void runReconcile()}>Đối soát</Button>
          {section !== 'sync' && (
            <Button icon={<QuestionCircleOutlined />} onClick={() => setGuide(section)}>Hướng dẫn</Button>
          )}
        </div>
      </div>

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
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN} disabled={saving}>Lưu</Button>
            <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void syncProvider('sepay')}>Đồng bộ sao kê</Button>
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
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="primary" htmlType="submit" icon={<SaveOutlined />} style={PRIMARY_BTN} disabled={saving}>Lưu</Button>
            <Button icon={<SyncOutlined />} disabled={syncing} onClick={() => void syncProvider('pay2s')}>Đồng bộ sao kê</Button>
          </div>
        </Form>
      )}

      {section === 'sync' && (
        <div className="transparent-table-card">
          <KTable
            rowKey="id"
            pagination={{ pageSize: 12 }}
            dataSource={bankTxs}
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
                width: 155,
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
            ]}
          />
        </div>
      )}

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
    </div>
  );
};
