import React, { useEffect, useMemo, useState } from 'react';
import {
  ApiOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  KeyOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
} from '@ant-design/icons';
import { KTable } from '../../components/KTable';
import { HelpGuideButton } from '../../components/common/HelpGuideButton';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Modal,
  Select,
  Tag,
  message,
} from '../../custom-ui';
import { taxHubApi, type TaxHubApp } from '../../api/endpoints';

const PRIMARY_BTN: React.CSSProperties = { backgroundColor: '#009688', borderColor: '#009688' };

const SCOPE_LABELS: Record<string, string> = {
  'commerce:write': 'Đẩy giao dịch',
  'tax:quote': 'Tính thuế',
  'einvoice:issue': 'Xuất HĐĐT',
  'einvoice:read': 'Đọc HĐĐT',
  'tax:read': 'Đọc báo cáo thuế',
  'bank:read': 'Đọc sao kê',
};

const copyText = async (value: string) => {
  try {
    await navigator.clipboard.writeText(value);
    message.success('Đã sao chép.');
  } catch {
    message.error('Không sao chép được.');
  }
};

// Dung trong Quan tri he thong -> Cau hinh he thong (/admin/system)
export const OpenApiConnectorsPanel: React.FC = () => {
  const [apps, setApps] = useState<TaxHubApp[]>([]);
  const [scopes, setScopes] = useState<string[]>(Object.keys(SCOPE_LABELS));
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TaxHubApp | null>(null);
  const [secretModal, setSecretModal] = useState<{ appCode: string; apiKey: string; webhookSecret: string } | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [deletingApp, setDeletingApp] = useState<TaxHubApp | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [form] = Form.useForm();

  const origin = useMemo(() => (typeof window !== 'undefined' ? window.location.origin : 'https://gp.kiyovn.fun'), []);

  const load = async () => {
    setLoadError('');
    try {
      const { data } = await taxHubApi.listApps();
      setApps(data.data || []);
      if (data.availableScopes?.length) setScopes(data.availableScopes);
    } catch (err: any) {
      setLoadError(err?.response?.data?.message || 'Không tải được danh sách ứng dụng kết nối.');
    }
  };

  const confirmDeleteApp = async () => {
    if (!deletingApp || deleting) return;
    const expectedName = String(deletingApp.name || '').trim();
    const expectedCode = String(deletingApp.appCode || '').trim();
    const typed = deleteConfirmText.trim();
    if (!typed || (typed !== expectedName && typed !== expectedCode)) {
      message.warning(`Nhập đúng tên "${expectedName}" hoặc mã "${expectedCode}" để xác nhận xóa.`);
      return;
    }
    setDeleting(true);
    try {
      await taxHubApi.deleteApp(deletingApp.id);
      message.success(`Đã xóa ứng dụng kết nối ${deletingApp.name}.`);
      setDeletingApp(null);
      setDeleteConfirmText('');
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xóa được ứng dụng kết nối.');
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (values: any) => {
    setSaving(true);
    try {
      if (editing) {
        await taxHubApi.updateApp(editing.id, {
          name: values.name,
          scopes: values.scopes || [],
          webhookUrl: values.webhookUrl || '',
          defaultServiceCode: values.defaultServiceCode || 'HOSTING_SERVER',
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
        setSecretModal({ appCode: data.app.appCode, apiKey: data.apiKey, webhookSecret: data.webhookSecret });
      }
      setModalOpen(false);
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được ứng dụng.');
    } finally {
      setSaving(false);
    }
  };

  const rotateKey = async (app: TaxHubApp) => {
    try {
      const { data } = await taxHubApi.rotateAppKey(app.id);
      setSecretModal({ appCode: data.app.appCode, apiKey: data.apiKey, webhookSecret: data.webhookSecret });
      await load();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không đổi được khóa.');
    }
  };

  return (
    <Card style={{ borderColor: '#D9E4EC', marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <ApiOutlined style={{ color: '#009688' }} />
          <span>API mở kết nối thuế và ứng dụng</span>
          <HelpGuideButton guideKey="openapi_connectors" />
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button icon={<DownloadOutlined />} onClick={() => window.open(`${origin}/api/v1/tax-hub/openapi.json`, '_blank')}>OpenAPI JSON</Button>
          <Button icon={<QuestionCircleOutlined />} onClick={() => setGuideOpen(true)}>Hướng dẫn</Button>
          <Button type="primary" icon={<PlusOutlined />} style={PRIMARY_BTN} onClick={() => {
            setEditing(null);
            form.resetFields();
            form.setFieldsValue({ scopes: ['commerce:write', 'tax:quote', 'einvoice:issue', 'einvoice:read'], defaultServiceCode: 'HOSTING_SERVER' });
            setModalOpen(true);
          }}>Thêm ứng dụng</Button>
        </div>
      </div>

      {loadError && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={loadError}
          action={<Button onClick={() => void load()}>Thử lại</Button>}
        />
      )}

      <KTable
        rowKey="id"
        pagination={false}
        dataSource={apps}
        columns={[
          { title: 'Mã', dataIndex: 'appCode', key: 'appCode', width: 105 },
          { title: 'Ứng dụng', dataIndex: 'name', key: 'name' },
          { title: 'Khóa', dataIndex: 'apiKeyPrefix', key: 'apiKeyPrefix', width: 145, render: (v: string) => `${v}...` },
          {
            title: 'Quyền',
            key: 'scopes',
            render: (_: unknown, r: TaxHubApp) => (
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {(r.scopes || []).map((s) => <Tag key={s}>{SCOPE_LABELS[s] || s}</Tag>)}
              </div>
            ),
          },
          { title: 'Trạng thái', key: 'active', width: 85, render: (_: unknown, r: TaxHubApp) => <Tag color={r.isActive ? 'success' : 'default'}>{r.isActive ? 'Bật' : 'Tắt'}</Tag> },
          {
            title: 'Thao tác',
            key: 'act',
            width: 185,
            render: (_: unknown, r: TaxHubApp) => (
              <div style={{ display: 'flex', gap: 4 }}>
                <Button
                  icon={<EditOutlined />}
                  className="ant-btn-square-icon"
                  aria-label={`Sửa ứng dụng ${r.name}`}
                  title={`Sửa ứng dụng ${r.name}`}
                  onClick={() => { setEditing(r); form.setFieldsValue(r); setModalOpen(true); }}
                />
                <Button
                  icon={<KeyOutlined />}
                  aria-label={`Đổi khóa ứng dụng ${r.name}`}
                  title={`Đổi khóa ứng dụng ${r.name}`}
                  onClick={() => void rotateKey(r)}
                >
                  Đổi khóa
                </Button>
                <Button
                  icon={<DeleteOutlined />}
                  className="ant-btn-square-icon"
                  aria-label={`Xóa ứng dụng ${r.name}`}
                  title={`Xóa ứng dụng ${r.name}`}
                  disabled={deleting}
                  onClick={() => { setDeletingApp(r); setDeleteConfirmText(''); }}
                />
              </div>
            ),
          },
        ]}
      />

      <Modal title={editing ? 'Sửa ứng dụng' : 'Thêm ứng dụng'} open={modalOpen} onCancel={() => setModalOpen(false)} footer={null} width={540}>
        <Form form={form} layout="vertical" onFinish={handleSave} style={{ marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="appCode" label="Mã ứng dụng" rules={[{ required: true }]}><Input disabled={Boolean(editing)} placeholder="web-shop" /></Form.Item>
            <Form.Item name="name" label="Tên ứng dụng" rules={[{ required: true }]}><Input placeholder="Website bán hàng" /></Form.Item>
          </div>
          <Form.Item name="scopes" label="Quyền truy cập" rules={[{ required: true }]}>
            <Select mode="multiple" options={scopes.map((s) => ({ value: s, label: `${s} - ${SCOPE_LABELS[s] || s}` }))} />
          </Form.Item>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Form.Item name="defaultServiceCode" label="Mã dịch vụ mặc định"><Input placeholder="HOSTING_SERVER" /></Form.Item>
            <Form.Item name="webhookUrl" label="Webhook nhận HĐĐT"><Input placeholder="https://..." /></Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setModalOpen(false)}>Hủy</Button>
            <Button type="primary" htmlType="submit" style={PRIMARY_BTN} disabled={saving}>Lưu</Button>
          </div>
        </Form>
      </Modal>

      <Modal
        title="Xác nhận xóa ứng dụng kết nối"
        open={Boolean(deletingApp)}
        onCancel={() => { if (!deleting) { setDeletingApp(null); setDeleteConfirmText(''); } }}
        footer={null}
        width={520}
      >
        {deletingApp && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
            <Alert
              type="warning"
              showIcon
              style={{ marginBottom: 0 }}
              message="Các hệ thống ngoài đang dùng API Key của ứng dụng này sẽ ngừng kết nối ngay lập tức và không thể đẩy giao dịch hay xuất hóa đơn."
            />
            <div style={{ fontSize: 13.5, color: 'var(--text-secondary, #334155)' }}>
              Nhập tên ứng dụng ({deletingApp.name}) hoặc mã ({deletingApp.appCode}) để xác nhận xóa:
            </div>
            <Input
              value={deleteConfirmText}
              onChange={(e: any) => setDeleteConfirmText(e.target.value)}
              placeholder={deletingApp.name}
              disabled={deleting}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <Button disabled={deleting} onClick={() => { setDeletingApp(null); setDeleteConfirmText(''); }}>
                Hủy
              </Button>
              <Button
                danger
                type="primary"
                loading={deleting}
                disabled={deleting || (deleteConfirmText.trim() !== String(deletingApp.name || '').trim() && deleteConfirmText.trim() !== String(deletingApp.appCode || '').trim())}
                onClick={() => void confirmDeleteApp()}
              >
                Xóa kết nối
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal title="Khóa kết nối" open={Boolean(secretModal)} onCancel={() => setSecretModal(null)} footer={null} width={540}>
        {secretModal && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
            <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>Lưu lại ngay, khóa chỉ hiển thị một lần.</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 6 }}>
              <Input value={secretModal.apiKey} readOnly />
              <Button icon={<CopyOutlined />} onClick={() => void copyText(secretModal.apiKey)}>API Key</Button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 6 }}>
              <Input value={secretModal.webhookSecret} readOnly />
              <Button icon={<CopyOutlined />} onClick={() => void copyText(secretModal.webhookSecret)}>Webhook Secret</Button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button type="primary" style={PRIMARY_BTN} onClick={() => setSecretModal(null)}>Xong</Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal title="Kết nối API mở" open={guideOpen} onCancel={() => setGuideOpen(false)} footer={null} width={520}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14, fontSize: 13 }}>
          <div>1. Tạo ứng dụng mới để nhận khóa API (kyk_live_...) theo đúng quyền cần dùng.</div>
          <div>2. Gửi header Authorization: Bearer kyk_live_... và X-Kiyo-App-Id khi gọi API.</div>
          <div>3. Đẩy giao dịch qua POST /api/v1/tax-hub/events, tính thuế qua POST /api/v1/tax-hub/quote, đọc thuế qua GET /api/v1/tax-hub/reports/summary.</div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 4 }}>
            <Button type="primary" style={PRIMARY_BTN} onClick={() => setGuideOpen(false)}>Đóng</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
};
