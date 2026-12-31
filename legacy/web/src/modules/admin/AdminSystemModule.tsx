import React, { useEffect, useState } from 'react';
import { GoogleLoginSettings } from '../settings/GoogleLoginSettings';
import {
  CheckCircleOutlined,
  MailOutlined,
  SaveOutlined,
  SendOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { Alert, Button, Card, Form, Input, Select, Tag, message } from '../../custom-ui';
import { EmailGatewayConfig, systemApi } from '../../api/endpoints';
import { OpenApiConnectorsPanel } from './OpenApiConnectorsPanel';

const emptyConfig: EmailGatewayConfig = {
  host: '',
  port: 587,
  username: '',
  senderEmail: '',
  senderName: 'KIYOVN Enterprise',
  security: 'STARTTLS',
  portalUrl: window.location.origin,
  enabled: true,
  password: '',
  passwordConfigured: false,
  configured: false,
};

export const AdminSystemModule: React.FC = () => {
  const [form] = Form.useForm();
  const [config, setConfig] = useState<EmailGatewayConfig>(emptyConfig);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const load = async () => {
    setLoading(true);
    try {
      const response = await systemApi.getEmailConfig();
      const next = response.data.config;
      setConfig(next);
      form.setFieldsValue(next);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể tải cấu hình email.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (values: any) => {
    setSaving(true);
    try {
      const response = await systemApi.saveEmailConfig({ ...values, port: Number(values.port), enabled: true });
      setConfig(response.data.config);
      form.setFieldsValue(response.data.config);
      message.success('Đã lưu cấu hình cổng gửi email doanh nghiệp.');
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể lưu cấu hình email.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    const recipient = form.getFieldValue('senderEmail') || config.senderEmail;
    if (!config.configured) {
      message.warning('Hãy lưu cấu hình SMTP hoàn chỉnh trước khi gửi thử.');
      return;
    }
    setTesting(true);
    try {
      await systemApi.testEmailConfig(recipient);
      message.success(`Đã gửi email kiểm tra đến ${recipient}.`);
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Gửi email kiểm tra thất bại.');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box', maxWidth: 980 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>
            <SettingOutlined style={{ color: '#009688', marginRight: 8 }} />
            Cấu hình hệ thống
          </h1>
          <div style={{ marginTop: 4, color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
            Quản lý cổng phát hành email thông báo và cổng đăng nhập tập trung Google Identity OAuth 2.0.
          </div>
        </div>
        <Tag color={config.configured ? 'success' : 'warning'}>
          {config.configured ? '● SMTP đang sẵn sàng' : '○ SMTP chưa hoàn tất'}
        </Tag>
      </div>

      {/* SMTP Email Gateway Section */}
      <Card style={{ borderColor: '#D9E4EC' }} loading={loading}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
          <div style={{ fontSize: 16, fontWeight: 750, color: 'var(--text-primary, #0F172A)' }}>
            <MailOutlined style={{ color: '#009688', marginRight: 8 }} />
            Cấu Hình Cổng Gửi Email Doanh Nghiệp
          </div>
          <Button icon={<SendOutlined />} loading={testing} onClick={() => void handleTest()} disabled={!config.configured}>
            Gửi thử email
          </Button>
        </div>

        <Alert
          type={config.configured ? 'success' : 'info'}
          showIcon
          message={
            config.configured
              ? 'Cổng email đã sẵn sàng phát hành email kích hoạt.'
              : 'Hoàn tất SMTP để kênh Email xuất hiện khi phát thông báo “Kích hoạt tài khoản”.'
          }
          style={{ marginBottom: 18 }}
        />

        <Form form={form} layout="vertical" onFinish={handleSave}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0 16px' }}>
            <Form.Item name="host" label="Máy chủ SMTP" rules={[{ required: true }]}>
              <Input placeholder="smtp.office365.com" />
            </Form.Item>
            <Form.Item name="port" label="Cổng SMTP" rules={[{ required: true }]}>
              <Input type="number" min={1} max={65535} />
            </Form.Item>
            <Form.Item name="senderEmail" label="Email người gửi" rules={[{ required: true, type: 'email' }]}>
              <Input placeholder="no-reply@company.vn" />
            </Form.Item>
            <Form.Item name="senderName" label="Tên hiển thị người gửi" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="username" label="Tài khoản SMTP" rules={[{ required: true }]}>
              <Input placeholder="Thường là email người gửi" />
            </Form.Item>
            <Form.Item name="password" label="App Password SMTP" rules={[{ required: !config.passwordConfigured, message: 'Vui lòng nhập App Password SMTP' }]}>
              <Input.Password autoComplete="new-password" placeholder={config.passwordConfigured ? 'Để trống để giữ mật khẩu đã lưu' : 'Nhập App Password SMTP'} />
            </Form.Item>
            <Form.Item name="security" label="Bảo mật kết nối" rules={[{ required: true }]}>
              <Select
                options={[
                  { value: 'STARTTLS', label: 'STARTTLS' },
                  { value: 'SSL', label: 'SSL/TLS' },
                ]}
              />
            </Form.Item>
            <Form.Item name="portalUrl" label="Địa chỉ cổng nhân viên" rules={[{ required: true, type: 'url' }]}>
              <Input placeholder="https://portal.company.vn" />
            </Form.Item>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
            <Button
              type="primary"
              htmlType="submit"
              icon={<SaveOutlined />}
              loading={saving}
              style={{ background: '#009688', borderColor: '#009688' }}
            >
              Lưu cấu hình email
            </Button>
          </div>
        </Form>
      </Card>

      <GoogleLoginSettings />
      <OpenApiConnectorsPanel />

      <div style={{ marginTop: 14, fontSize: 12.5, color: 'var(--text-muted, #64748B)', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <CheckCircleOutlined style={{ color: '#009688', marginTop: 2 }} />
        Mật khẩu SMTP và thông tin Google OAuth được mã hóa và lưu trữ trên máy chủ hệ thống.
      </div>
    </div>
  );
};
