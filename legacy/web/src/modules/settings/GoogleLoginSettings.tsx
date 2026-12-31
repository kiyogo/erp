import { useEffect, useState } from 'react';
import { ApiOutlined, CopyOutlined, KeyOutlined, LinkOutlined, SaveOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Form, Input, Select, Tag, message } from '../../custom-ui';
import { systemApi } from '../../api/endpoints';
import { publicAsset } from '../../utils/publicAsset';

export function GoogleLoginSettings() {
  const [saving, setSaving] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [googleForm] = Form.useForm();
  const [testingGoogle, setTestingGoogle] = useState(false);

  const [googleConfig, setGoogleConfig] = useState({ clientKey: '', redirectUri: window.location.origin, allowedDomain: '', enforceGoogleLogin: 'optional', configured: false });
  useEffect(() => {
    void systemApi.getGoogleConfig().then(response => {
      const next = { ...response.data, redirectUri: response.data.redirectUri || window.location.origin };
      setGoogleConfig(next);
      googleForm.setFieldsValue(next);
      setLoaded(true);
    }).catch(() => message.error('Không thể tải cấu hình Google.'));
  }, [googleForm]);

  // Google OAuth Form Handlers
  const handleSaveGoogle = async (values: any) => {
    setSaving(true);
    try {
      const response = await systemApi.saveGoogleConfig({ clientKey: values.clientKey, redirectUri: values.redirectUri, allowedDomain: values.allowedDomain, enforceGoogleLogin: values.enforceGoogleLogin });
      setGoogleConfig(response.data.config);
      googleForm.setFieldsValue(response.data.config);
      message.success('Đã lưu cấu hình Google trên máy chủ.');
    } catch (error: any) { message.error(error?.response?.data?.message || 'Không thể lưu cấu hình Google.'); }
    finally { setSaving(false); }
  };

  const handleTestGoogleConnection = async () => {
    setTestingGoogle(true);
    try {
      const response = await fetch('https://accounts.google.com/.well-known/openid-configuration', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('Không thể đọc cấu hình Google.');
      const discovery = await response.json();
      if (discovery.issuer !== 'https://accounts.google.com') throw new Error('Cấu hình Google không hợp lệ.');
      message.success('Đã kết nối dịch vụ Google. Cần đăng nhập thực tế để xác minh Client ID.');
    } catch { message.error('Không thể kết nối dịch vụ Google.'); }
    finally { setTestingGoogle(false); }
  };

  const handleCopyRedirectUri = async () => {
    try { await navigator.clipboard.writeText(googleForm.getFieldValue('redirectUri') || googleConfig.redirectUri); message.success('Đã sao chép origin.'); }
    catch { message.error('Không thể sao chép origin.'); }
  };

  return (
    <Card style={{ borderColor: '#D9E4EC', marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontSize: 16, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center' }}>
          <img src={publicAsset('/google.png')} alt="Google" style={{ width: 20, height: 20, marginRight: 8, objectFit: 'contain' }} />
          Đăng nhập Google
        </div>
        <Tag color={googleConfig.configured ? 'success' : 'warning'}>
          {googleConfig.configured ? 'Google Client ID đã cấu hình' : 'Google OAuth chưa cấu hình'}
        </Tag>
      </div>

      <Alert
        type="info"
        showIcon
        message="Thêm địa chỉ bên dưới vào Authorized JavaScript origins. Để trống Authorized redirect URIs. Email Google phải trùng email tài khoản ERP."
        style={{ marginBottom: 18 }}
      />

      <Form form={googleForm} layout="vertical" onFinish={handleSaveGoogle}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0 16px' }}>
          <Form.Item
            name="clientKey"
            label="Client ID"
            rules={[{ required: true, message: 'Vui lòng nhập Client ID!' }]}
          >
            <Input
              prefix={<KeyOutlined style={{ color: '#009688' }} />}
              placeholder="Client ID từ Google Cloud"
            />
          </Form.Item>

          <Form.Item
            name="redirectUri"
            label="Authorized JavaScript origins"
            rules={[{ required: true, message: 'Thiếu địa chỉ web.' }]}
          >
            <Input
              prefix={<LinkOutlined style={{ color: '#009688' }} />}
              readOnly
            />
          </Form.Item>

          <Form.Item
            name="allowedDomain"
            label="Tên miền Google Workspace nội bộ"
          >
            <Input placeholder="Để trống nếu không giới hạn tên miền" />
          </Form.Item>

          <Form.Item
            name="enforceGoogleLogin"
            label="Chế độ xác thực đăng nhập"
            rules={[{ required: true }]}
          >
            <Select
              options={[
                { value: '100', label: 'Bắt buộc đăng nhập bằng Google OAuth' },
                { value: 'optional', label: 'Cho phép đăng nhập linh hoạt' },
              ]}
            />
          </Form.Item>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button icon={<CopyOutlined />} onClick={handleCopyRedirectUri}>
              Sao chép origin
            </Button>
            <Button icon={<ApiOutlined />} loading={testingGoogle} onClick={handleTestGoogleConnection}>
              Kiểm tra kết nối Google OAuth
            </Button>
          </div>
          <Button
            type="primary"
            loading={saving}
            disabled={!loaded}
            htmlType="submit"
            icon={<SaveOutlined />}
            style={{ background: '#009688', borderColor: '#009688' }}
          >
            Lưu cấu hình Google SSO
          </Button>
        </div>
      </Form>
    </Card>
  );
}
