import React, { useEffect, useState } from 'react';
import { publicAsset } from '../utils/publicAsset';
import { Typography, Alert, Modal, Button, Input } from '../custom-ui';
import { UserOutlined, LockOutlined, KeyOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { User, useAuth } from '../context/AuthContext';
import { authApi } from '../api/endpoints';
import { loginWithPasskeySession } from '../utils/webauthnClient';
import { PasskeyCancelled, isPasskeySupported } from '../utils/webauthnEncoding';

const { Title, Text } = Typography;
const googleEmailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const Login: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [mfaChallenge, setMfaChallenge] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaUser, setMfaUser] = useState<User | null>(null);
  const navigate = useNavigate();
  const { login, loginWithGoogle, verifyMfaLogin, establishSession } = useAuth();
  const [expectedEmail, setExpectedEmail] = useState('');
  const [googleError, setGoogleError] = useState('');
  const [googleModalOpen, setGoogleModalOpen] = useState(false);
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleButton, setGoogleButton] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!googleModalOpen || !googleClientId || !googleButton || !expectedEmail) return;
    let active = true;
    const renderGoogleButton = async () => {
      if (!(window as any).google?.accounts?.id) {
        await new Promise<void>((resolve, reject) => {
          let script = document.querySelector<HTMLScriptElement>('script[data-google-identity]');
          const created = !script;
          if (!script) {
            script = document.createElement('script');
            script.src = 'https://accounts.google.com/gsi/client';
            script.async = true;
            script.dataset.googleIdentity = 'true';
          }
          const element = script;
          const cleanup = () => {
            clearTimeout(timeout);
            element.removeEventListener('load', loaded);
            element.removeEventListener('error', failed);
          };
          const loaded = () => { cleanup(); resolve(); };
          const failed = () => { cleanup(); element.remove(); reject(new Error('Không tải được dịch vụ đăng nhập Google. Vui lòng kiểm tra kết nối.')); };
          const timeout = setTimeout(failed, 15_000);
          element.addEventListener('load', loaded, { once: true });
          element.addEventListener('error', failed, { once: true });
          if (created) document.head.appendChild(element);
        });
      }
      if (!active) return;
      const google = (window as any).google.accounts.id;
      const nonce = crypto.randomUUID();
      googleButton.replaceChildren();
      google.initialize({
        client_id: googleClientId,
        ux_mode: 'popup',
        auto_select: false,
        button_auto_select: false,
        use_fedcm_for_button: false,
        login_hint: expectedEmail,
        nonce,
        callback: async (response: { credential?: string }) => {
          if (!active || !response.credential) return;
          setLoading(true);
          setError('');
          try {
            const result = await loginWithGoogle({ credential: response.credential, expectedEmail, nonce });
            setGoogleModalOpen(false);
            if (result.mfaRequired) {
              setMfaChallenge(result.challengeToken);
              setMfaUser(result.user);
              setMfaCode('');
            } else {
              navigate(result.user.role.toUpperCase() === 'ADMIN' ? '/admin/dashboard' : '/employee/home');
            }
          } catch (err: any) {
            if (err?.response?.data?.code === 'GOOGLE_EMAIL_MISMATCH') {
              google.disableAutoSelect?.();
              setExpectedEmail('');
              setGoogleError(err.response.data.message);
              return;
            }
            setGoogleModalOpen(false);
            setError(err?.response?.data?.message || err?.message || 'Không thể đăng nhập bằng Google.');
          } finally {
            setLoading(false);
          }
        },
      });
      google.renderButton(googleButton, { theme: 'outline', size: 'large', text: 'signin_with', locale: 'vi', width: 280 });
    };
    void renderGoogleButton().catch(err => {
      if (active) { setGoogleModalOpen(false); setError(err?.message || 'Không tải được đăng nhập Google.'); }
    });
    return () => { active = false; googleButton.replaceChildren(); };
  }, [googleModalOpen, googleClientId, googleButton, loginWithGoogle, navigate, expectedEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      if (mfaChallenge) {
        if (!mfaCode.trim()) throw new Error('Vui lòng nhập mã xác minh.');
        const user = await verifyMfaLogin(mfaChallenge, mfaCode.trim());
        navigate(user.role.toUpperCase() === 'ADMIN' ? '/admin/dashboard' : '/employee/home');
        return;
      }

      const targetEmail = email.trim();
      const targetPassword = password.trim();
      if (!targetEmail || !targetPassword) throw new Error('Vui lòng nhập đầy đủ tài khoản/email và mật khẩu.');
      const result = await login(targetEmail, targetPassword);
      if (result.mfaRequired) {
        setMfaChallenge(result.challengeToken);
        setMfaUser(result.user);
        setMfaCode('');
        return;
      }
      navigate(result.user.role.toUpperCase() === 'ADMIN' ? '/admin/dashboard' : '/employee/home');
    } catch (err: any) {
      const serverMessage = err?.response?.data?.message || err?.message;
      setError(typeof serverMessage === 'string' && serverMessage.trim()
        ? serverMessage
        : 'Không thể đăng nhập. Vui lòng kiểm tra kết nối và thông tin tài khoản.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setLoading(true);
    setError('');
    try {
      const session = await loginWithPasskeySession();
      establishSession(session.token, session.user);
      const role = String((session.user as { role?: string } | null)?.role || '').toUpperCase();
      navigate(role === 'ADMIN' ? '/admin/dashboard' : '/employee/home');
    } catch (err: any) {
      // Hủy hộp thoại của trình duyệt không phải lỗi đăng nhập.
      setError(err instanceof PasskeyCancelled ? '' : (err?.message || 'Không đăng nhập được bằng khóa truy cập.'));
    } finally {
      setLoading(false);
    }
  };

  const cancelMfaChallenge = () => {
    setMfaChallenge('');
    setMfaCode('');
    setMfaUser(null);
    setError('');
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await authApi.getGoogleConfig();
      if (!response.data.configured) throw new Error('Chưa cấu hình đăng nhập Google trên máy chủ. Vui lòng dùng tài khoản và mật khẩu.');
      const address = email.trim().toLowerCase();
      setExpectedEmail(googleEmailPattern.test(address) ? address : '');
      setGoogleError('');
      setGoogleClientId(response.data.clientId);
      setGoogleModalOpen(true);
    } catch (err: any) {
      console.error('Google login error:', err);
      const serverMessage = err?.response?.data?.message || err?.message;
      setError(typeof serverMessage === 'string' && serverMessage.trim()
        ? serverMessage
        : 'Không thể đăng nhập bằng Google. Vui lòng thử lại hoặc liên hệ Quản trị viên.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#F5F5F5',
        fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, sans-serif",
      }}
    >
      <Modal title="Đăng nhập bằng Google" open={googleModalOpen} autoCloseAfterSubmit={false} closable={!loading} keyboard={!loading} onCancel={() => setGoogleModalOpen(false)} footer={null} width={360}>
        {expectedEmail ? (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ overflowWrap: 'anywhere' }}>Đăng nhập với {expectedEmail}</div>
            <div ref={setGoogleButton} style={{ minHeight: 44 }} />
            <Button disabled={loading} onClick={() => setExpectedEmail('')}>Đổi email</Button>
          </div>
        ) : (
          <form style={{ display: 'grid', gap: 14 }} onSubmit={event => {
            event.preventDefault();
            const address = String(new FormData(event.currentTarget).get('googleEmail') || '').trim().toLowerCase();
            if (!googleEmailPattern.test(address)) {
              setGoogleError('Nhập đầy đủ địa chỉ email đăng nhập ERP.');
              return;
            }
            setGoogleError('');
            setExpectedEmail(address);
          }}>
            {googleError && <Alert type="error" message={googleError} />}
            <label style={{ display: 'grid', gap: 3 }}>
              Email đăng nhập ERP
              <Input name="googleEmail" type="email" autoComplete="email" defaultValue={email.includes('@') ? email : ''} required maxLength={254} autoFocus />
            </label>
            <Button type="primary" htmlType="submit">Tiếp tục</Button>
          </form>
        )}
      </Modal>
      <div
        style={{
          width: 360,
          background: 'var(--bg-surface, #FFFFFF)',
          borderRadius: 8,
          padding: '40px 36px',
          border: '1px solid var(--border-color, #E2E8F0)',
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.03)',
        }}
      >
        {/* Logo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 24 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: 7,
              background: '#18181B',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <span style={{ color: '#fff', fontWeight: 400, fontSize: 16 }}>K</span>
          </div>
          <Title level={4} style={{ margin: 0, fontWeight: 400, letterSpacing: '0.02em' }}>
            KIYOVN
          </Title>
        </div>

        <Text style={{ color: 'var(--text-muted, #64748B)', fontSize: 13, display: 'block', marginBottom: 20 }}>
          {mfaChallenge ? `Xác minh đăng nhập${mfaUser?.email ? ` - ${mfaUser.email}` : ''}` : 'Hệ thống Quản lý Doanh nghiệp KIYOVN'}
        </Text>

        {error && (
          <Alert message={error} type="error" showIcon style={{ marginBottom: 16, borderRadius: 5 }} />
        )}

        <form onSubmit={handleSubmit} autoComplete="off">
          {mfaChallenge ? (
            <div style={{ marginBottom: 16 }}>
              <label htmlFor="login-mfa-code" style={{ display: 'block', fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 6 }}>Mã từ ứng dụng xác thực hoặc mã dự phòng</label>
              <input
                id="login-mfa-code"
                type="text"
                inputMode="text"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 16))}
                placeholder="Nhập mã xác minh"
                autoComplete="one-time-code"
                maxLength={16}
                required
                autoFocus
                style={{ width: '100%', height: 40, border: '1px solid #D9D9D9', borderRadius: 6, padding: '0 12px', boxSizing: 'border-box', fontSize: 14 }}
              />
            </div>
          ) : <>
          <div style={{ marginBottom: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                border: '1px solid #D9D9D9',
                borderRadius: 6,
                padding: '6px 12px',
                background: 'var(--bg-surface, #FFFFFF)',
              }}
            >
              <UserOutlined style={{ color: '#9CA3AF', marginRight: 8, fontSize: 14 }} />
              <input
                type="text"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Email hoặc tên đăng nhập"
                autoComplete="username"
                maxLength={254}
                required
                style={{
                  border: 'none',
                  outline: 'none',
                  width: '100%',
                  fontSize: 13.5,
                  color: 'var(--text-primary, #0F172A)',
                }}
              />
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                border: '1px solid #D9D9D9',
                borderRadius: 6,
                padding: '6px 12px',
                background: 'var(--bg-surface, #FFFFFF)',
              }}
            >
              <LockOutlined style={{ color: '#9CA3AF', marginRight: 8, fontSize: 14 }} />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Mật khẩu"
                autoComplete="current-password"
                minLength={6}
                maxLength={256}
                required
                style={{
                  border: 'none',
                  outline: 'none',
                  width: '100%',
                  fontSize: 13.5,
                  color: 'var(--text-primary, #0F172A)',
                }}
              />
            </div>
          </div>
          </>}

          <button
            type="submit"
            disabled={loading}
            style={{
              width: '100%',
              height: 38,
              marginTop: 20,
              borderRadius: 6,
              background: '#009688',
              color: '#FFFFFF',
              border: 'none',
              fontSize: 14,
              fontWeight: 400,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 1px 2px rgba(0, 0, 0, 0.05)',
              transition: 'background 0.15s ease',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = '#00796B')}
            onMouseLeave={(e) => (e.currentTarget.style.background = '#009688')}
          >
            {loading ? 'Đang xác thực...' : mfaChallenge ? 'Xác minh và tiếp tục' : 'Đăng nhập hệ thống'}
          </button>
        </form>

        {mfaChallenge && <button type="button" onClick={cancelMfaChallenge} style={{ width: '100%', marginTop: 10, border: 'none', background: 'transparent', color: 'var(--text-muted, #64748B)', cursor: 'pointer', fontSize: 13 }}>Quay lại đăng nhập</button>}

        {!mfaChallenge && <div style={{ margin: '18px 0 14px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, height: 1, background: '#E5E7EB' }} />
          <span style={{ fontSize: 12, color: '#9CA3AF' }}>Hoặc</span>
          <div style={{ flex: 1, height: 1, background: '#E5E7EB' }} />
        </div>}

        {!mfaChallenge && <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          title="Đăng nhập bằng Google"
          style={{
            width: '100%',
            height: 40,
            borderRadius: 6,
            background: 'var(--bg-surface, #FFFFFF)',
            border: '1px solid #D1D5DB',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.background = '#F9FAFB';
            e.currentTarget.style.borderColor = '#9CA3AF';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.background = '#FFFFFF';
            e.currentTarget.style.borderColor = '#D1D5DB';
          }}
        >
          <img src={publicAsset('/google.png')} alt="Google" style={{ width: 18, height: 18, objectFit: 'contain' }} />
          <span style={{ fontSize: 13.5, fontWeight: 400, color: 'var(--text-secondary, #475569)' }}>
            Đăng nhập bằng Google
          </span>
        </button>}

        {!mfaChallenge && isPasskeySupported() && <button
          type="button"
          onClick={handlePasskeyLogin}
          disabled={loading}
          title="Đăng nhập bằng khóa truy cập"
          style={{
            width: '100%', height: 40, borderRadius: 6, marginTop: 10, background: 'var(--bg-surface, #FFFFFF)', border: '1px solid #D1D5DB', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, boxShadow: '0 1px 2px rgba(0, 0, 0, 0.04)',
          }}
        >
          <KeyOutlined style={{ fontSize: 16, color: 'var(--text-secondary, #475569)' }} />
          <span style={{ fontSize: 13.5, fontWeight: 400, color: 'var(--text-secondary, #475569)' }}>Đăng nhập bằng khóa truy cập</span>
        </button>}

        <Text style={{ display: 'block', textAlign: 'center', marginTop: 20, color: '#9CA3AF', fontSize: 12 }}>
          KIYOVN Enterprise v2.0 - © 2026
        </Text>
      </div>
    </div>
  );
};

export default Login;

