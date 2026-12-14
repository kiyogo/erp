import React, { useState, useEffect } from 'react';
import {
  SafetyCertificateOutlined,
  KeyOutlined,
  MobileOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  LockOutlined,
  PlusOutlined,
  SafetyOutlined,
  ThunderboltOutlined,
  QuestionCircleOutlined,
  RightOutlined,
  BulbOutlined,
} from '@ant-design/icons';
import { Button, Input, Modal, message } from '../../custom-ui';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { authApi } from '../../api/endpoints';
import { useNavigate, useLocation } from 'react-router-dom';

export const SecuritySettingsModule: React.FC = () => {
  const { user: authUser } = useAuth();
  const empCodeKey = dataService.getEmployeeProfile()?.code || authUser?.employeeCode || '';
  const navigate = useNavigate();
  const location = useLocation();
  const sessionUser = (() => {
    try {
      const u = localStorage.getItem('minepanel_user');
      return u ? JSON.parse(u) : null;
    } catch {
      return null;
    }
  })();
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(false);
  const [pinStatus, setPinStatus] = useState({ configured: false, updatedAt: '', loading: true, error: false });

  useEffect(() => {
    let active = true;
    authApi.getTwoFactor().then(({ data }) => {
      if (active) setTwoFactorEnabled(data.enabled);
    }).catch(() => {
      if (active) setTwoFactorEnabled(false);
    });
    authApi.getSecurityPin().then(({ data }) => {
      if (active) setPinStatus({ ...data, loading: false, error: false });
    }).catch(() => {
      if (active) setPinStatus({ configured: false, updatedAt: '', loading: false, error: true });
    });
    return () => { active = false; };
  }, [location.pathname]);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false);

  // Security PIN State
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [currentSecurityPin, setCurrentSecurityPin] = useState('');
  const [currentPasswordForPin, setCurrentPasswordForPin] = useState('');
  const [securityPin, setSecurityPin] = useState('');
  const [confirmSecurityPin, setConfirmSecurityPin] = useState('');
  const [isSavingSecurityPin, setIsSavingSecurityPin] = useState(false);

  // Guide Dialog State
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);

  const handlePasswordChange = async () => {
    if (!oldPassword) {
      message.error('Vui lòng nhập mật khẩu hiện tại!');
      return;
    }
    if (!newPassword) {
      message.error('Vui lòng nhập mật khẩu mới!');
      return;
    }
    if (newPassword.length < 6) {
      message.error('Mật khẩu mới phải có tối thiểu 6 ký tự!');
      return;
    }
    if (newPassword !== confirmPassword) {
      message.error('Xác nhận mật khẩu mới không trùng khớp!');
      return;
    }

    setIsSubmittingPassword(true);
    try {
      const res = await authApi.changePassword({
        oldPassword,
        newPassword,
        confirmPassword,
      });
      message.success(res.data?.message || 'Đã thay đổi mật khẩu tài khoản thành công!');
      dataService.logAction('Đổi mật khẩu', 'Bảo mật', 'Đổi mật khẩu tài khoản thành công');
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      const errMsg = err?.response?.data?.message || 'Mật khẩu hiện tại không chính xác hoặc không thể cập nhật.';
      message.error(errMsg);
    } finally {
      setIsSubmittingPassword(false);
    }
  };

  const handleSavePin = async () => {
    if (!/^\d{6}$/.test(securityPin)) {
      message.error('Mã PIN bảo mật phải gồm đúng 6 chữ số!');
      return;
    }
    if (securityPin !== confirmSecurityPin) {
      message.error('Mã xác nhận PIN không trùng khớp!');
      return;
    }
    if (pinStatus.configured && !/^\d{6}$/.test(currentSecurityPin)) {
      message.error('Vui lòng nhập mã PIN hiện tại gồm 6 chữ số.');
      return;
    }
    setIsSavingSecurityPin(true);
    try {
      const { data } = await authApi.saveSecurityPin({
        pin: securityPin,
        confirmPin: confirmSecurityPin,
        currentPin: pinStatus.configured ? currentSecurityPin : undefined,
        currentPassword: pinStatus.configured ? undefined : currentPasswordForPin,
      });
      setPinStatus({ ...data, loading: false, error: false });
      setIsPinModalOpen(false);
      setCurrentSecurityPin('');
      setCurrentPasswordForPin('');
      setSecurityPin('');
      setConfirmSecurityPin('');
      message.success('Đã lưu mã PIN bảo mật trên máy chủ.');
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu mã PIN bảo mật.');
    } finally {
      setIsSavingSecurityPin(false);
    }
  };

  return (
    <div style={{ padding: '16px 10px', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16, maxWidth: 980 }}>
        {/* Change Password Card */}
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 14 }}>
            <KeyOutlined style={{ color: '#009688' }} />
            Đổi mật khẩu đăng nhập
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 400, color: 'var(--text-primary, #0F172A)', display: 'block', marginBottom: 4 }}>Mật khẩu hiện tại</label>
              <Input.Password value={oldPassword} onChange={(e) => setOldPassword(e.target.value)} placeholder="Nhập mật khẩu cũ..." />
            </div>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 400, color: 'var(--text-primary, #0F172A)', display: 'block', marginBottom: 4 }}>Mật khẩu mới</label>
              <Input.Password value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="Tối thiểu 8 ký tự..." />
            </div>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 400, color: 'var(--text-primary, #0F172A)', display: 'block', marginBottom: 4 }}>Xác nhận mật khẩu mới</label>
              <Input.Password value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} placeholder="Nhập lại mật khẩu mới..." />
            </div>
            <Button
              type="primary"
              loading={isSubmittingPassword}
              onClick={handlePasswordChange}
              style={{ marginTop: 6, backgroundColor: '#009688', borderColor: '#009688' }}
            >
              Cập nhật mật khẩu
            </Button>
          </div>
        </div>

        {/* THẺ 1: MÃ PIN BẢO MẬT CÁ NHÂN */}
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <LockOutlined style={{ color: '#009688', fontSize: 18 }} />
              Mã PIN bảo mật cá nhân
            </div>
            <span style={{ background: pinStatus.configured ? '#DCFCE7' : '#F1F5F9', color: pinStatus.configured ? '#16A34A' : '#64748B', padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 400, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {pinStatus.loading ? 'Đang tải...' : pinStatus.error ? 'Không tải được trạng thái' : pinStatus.configured ? <><CheckCircleOutlined /> Đã thiết lập</> : <><CloseCircleOutlined /> Chưa thiết lập</>}
            </span>
          </div>

          <div style={{ background: 'var(--bg-subtle, #F8FAFC)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 6, padding: 12, marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Trạng thái bảo vệ</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: pinStatus.configured ? '#009688' : '#64748B' }}>{pinStatus.loading ? 'Đang tải trạng thái' : pinStatus.error ? 'Không tải được trạng thái' : pinStatus.configured ? 'Đã thiết lập PIN 6 số' : 'Chưa thiết lập PIN'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Ngày cập nhật</span>
              <span style={{ fontSize: 12, color: 'var(--text-secondary, #475569)' }}>{pinStatus.loading ? 'Đang tải...' : pinStatus.error ? 'Không tải được trạng thái' : pinStatus.updatedAt ? new Date(pinStatus.updatedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa thiết lập'}</span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <Button
              type="primary"
              icon={<KeyOutlined />}
              disabled={pinStatus.loading || pinStatus.error}
              onClick={() => {
                setCurrentSecurityPin('');
                setCurrentPasswordForPin('');
                setSecurityPin('');
                setConfirmSecurityPin('');
                setIsPinModalOpen(true);
              }}
              style={{ backgroundColor: '#009688', borderColor: '#009688', flex: 1 }}
            >
              {pinStatus.loading ? 'Đang tải...' : pinStatus.configured ? 'Đổi mã PIN bảo mật' : 'Thiết lập mã PIN'}
            </Button>
            <Button
              icon={<QuestionCircleOutlined />}
              onClick={() => setIsGuideModalOpen(true)}
            >
              Hướng dẫn
            </Button>
          </div>
        </div>

        {/* THẺ 2: XÁC MINH 2 BƯỚC */}
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6 }}>
              <SafetyCertificateOutlined style={{ color: '#009688', fontSize: 18 }} />
              Xác minh 2 bước
            </div>
            {twoFactorEnabled ? (
              <span style={{ background: '#DCFCE7', color: '#16A34A', padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 400, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <CheckCircleOutlined /> Đang bật
              </span>
            ) : (
              <span style={{ background: 'var(--bg-subtle, #F8FAFC)', color: 'var(--text-muted, #64748B)', padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 400, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <CloseCircleOutlined /> Đã tắt
              </span>
            )}
          </div>
          <div>
            <Button
              type="primary"
              icon={<SafetyCertificateOutlined />}
              onClick={() => {
                if (location.pathname.startsWith('/employee')) {
                  navigate('/employee/settings/security/twosv');
                } else if (location.pathname.startsWith('/admin')) {
                  navigate('/admin/settings/security/twosv');
                } else {
                  navigate('/settings/security/twosv');
                }
              }}
              style={{ backgroundColor: '#009688', borderColor: '#009688', borderRadius: 6, fontWeight: 400 }}
            >
              Xác minh 2 bước
            </Button>
          </div>
        </div>

        {/* THẺ 3: THIẾT BỊ ĐĂNG NHẬP */}
        <div style={{ background: 'var(--bg-surface, #FFFFFF)', border: '1px solid var(--border-color, #E2E8F0)', borderRadius: 8, padding: 20 }}>
          <div style={{ fontSize: 15, fontWeight: 400, color: 'var(--text-primary, #0F172A)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
            <MobileOutlined style={{ color: '#009688' }} />
            Thiết bị đăng nhập hiện tại
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--text-primary, #0F172A)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ color: 'var(--text-primary, #0F172A)' }}>
                {typeof navigator !== 'undefined'
                  ? (/Windows/i.test(navigator.userAgent) ? 'Windows' : /Mac OS X/i.test(navigator.userAgent) ? 'macOS' : /Linux/i.test(navigator.userAgent) ? 'Linux' : /Android/i.test(navigator.userAgent) ? 'Android' : /iPhone|iPad/i.test(navigator.userAgent) ? 'iOS' : 'Trình duyệt hiện tại')
                    + ' · ' + (/Edg\//i.test(navigator.userAgent) ? 'Microsoft Edge' : /Chrome\//i.test(navigator.userAgent) ? 'Chrome' : /Firefox\//i.test(navigator.userAgent) ? 'Firefox' : /Safari\//i.test(navigator.userAgent) ? 'Safari' : 'Web')
                  : 'Trình duyệt hiện tại'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>Phiên đăng nhập hiện tại · Đang hoạt động</div>
            </div>
            <span style={{ color: '#2E7D32', fontSize: 12 }}>Thiết bị này</span>
          </div>
        </div>
      </div>

      {/* MODAL 1: ĐỔI MÃ PIN BẢO MẬT */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <LockOutlined style={{ color: '#009688' }} />
            <span>Đổi Mã PIN bảo mật cá nhân</span>
          </div>
        }
        open={isPinModalOpen}
        onCancel={() => setIsPinModalOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setIsPinModalOpen(false)}>Hủy</Button>
            <Button type="primary" loading={isSavingSecurityPin} onClick={handleSavePin} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Lưu mã PIN
            </Button>
          </div>
        }
        width={450}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 10 }}>
          <div style={{ background: '#F0FDFA', border: '1px solid #CCFBF1', padding: 12, borderRadius: 6, fontSize: 12.5, color: '#0F766E' }}>
            <LockOutlined style={{ color: '#009688', marginRight: 6 }} /><span>Mã PIN bảo mật 6 số</span> được lưu dạng băm trên máy chủ. Khi đổi mã, bạn cần xác nhận mã hiện tại.
          </div>

          {pinStatus.configured && <div>
            <label style={{ display: 'block', fontSize: 12.5, color: 'var(--text-secondary, #475569)', marginBottom: 4, fontWeight: 400 }}>
              Mã PIN hiện tại <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <Input.Password
              placeholder="Nhập mã PIN hiện tại"
              maxLength={6}
              value={currentSecurityPin}
              onChange={e => setCurrentSecurityPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>}

          {!pinStatus.configured && <div>
            <label style={{ display: 'block', fontSize: 12.5, color: 'var(--text-secondary, #475569)', marginBottom: 4, fontWeight: 400 }}>
              Mật khẩu hiện tại khi đăng nhập bằng mật khẩu
            </label>
            <Input.Password
              placeholder="Bỏ trống nếu vừa đăng nhập bằng Google"
              value={currentPasswordForPin}
              onChange={e => setCurrentPasswordForPin(e.target.value)}
            />
          </div>}

          <div>
            <label style={{ display: 'block', fontSize: 12.5, color: 'var(--text-secondary, #475569)', marginBottom: 4, fontWeight: 400 }}>
              Mã PIN mới <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <Input.Password
              placeholder="VD: 123456"
              maxLength={6}
              value={securityPin}
              onChange={e => setSecurityPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, color: 'var(--text-secondary, #475569)', marginBottom: 4, fontWeight: 400 }}>
              Xác nhận mã PIN mới <span style={{ color: '#EF4444' }}>*</span>
            </label>
            <Input.Password
              placeholder="Nhập lại mã PIN mới..."
              maxLength={6}
              value={confirmSecurityPin}
              onChange={e => setConfirmSecurityPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
          </div>
        </div>
      </Modal>

      {/* MODAL 3: DIALOG HƯỚNG DẪN BẢO MẬT (PASSKEY & MÃ PIN) */}
      <Modal
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <QuestionCircleOutlined style={{ color: '#009688', fontSize: 18 }} />
            <span>Hướng dẫn Bảo mật: Passkey &amp; Mã PIN</span>
          </div>
        }
        open={isGuideModalOpen}
        onCancel={() => setIsGuideModalOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="primary" onClick={() => setIsGuideModalOpen(false)} style={{ backgroundColor: '#009688', borderColor: '#009688' }}>
              Đã hiểu
            </Button>
          </div>
        }
        width={540}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, paddingTop: 6 }}>
          <div style={{ background: '#F0FDFA', border: '1px solid #CCFBF1', padding: 14, borderRadius: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 400, color: '#0F766E', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <SafetyCertificateOutlined /> Passkey là gì?
            </div>
            <div style={{ fontSize: 12.5, color: '#134E4A', lineHeight: 1.6 }}>
              Passkey là công nghệ xác thực sinh trắc học chuẩn mã hóa FIDO2 / WebAuthn. Cho phép bạn đăng nhập nhanh và xác thực an toàn bằng vân tay, khuôn mặt trên thiết bị của mình mà không cần nhớ mật khẩu.
            </div>
          </div>

          <div style={{ background: 'var(--bg-subtle, #F8FAFC)', border: '1px solid var(--border-color, #E2E8F0)', padding: 14, borderRadius: 8 }}>
            <div style={{ fontSize: 13.5, fontWeight: 400, color: 'var(--text-primary, #0F172A)', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <LockOutlined style={{ color: '#009688' }} /> Mã PIN bảo mật cá nhân là gì?
            </div>
            <div style={{ fontSize: 12.5, color: 'var(--text-secondary, #475569)', lineHeight: 1.6 }}>
              Mã PIN gồm 6 chữ số và được lưu dưới dạng băm trên máy chủ. Khi đổi mã, bạn cần nhập mã PIN hiện tại.
            </div>
          </div>

          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', lineHeight: 1.5, background: '#FFFBEB', border: '1px solid #FEF3C7', padding: '10px 12px', borderRadius: 6 }}>
            <BulbOutlined style={{ color: '#F59E0B', marginRight: 6 }} /><span>Lưu ý:</span> Vui lòng không chia sẻ mã PIN cho người khác. Nếu quên mã PIN hoặc muốn đặt lại, bạn có thể bấm "Đổi mã PIN bảo mật" hoặc liên hệ Quản trị viên hệ thống.
          </div>
        </div>
      </Modal>
    </div>
  );
};
