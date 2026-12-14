import React, { useState } from 'react';
import { ReloadOutlined, SwapOutlined, CloseOutlined } from '@ant-design/icons';
import { Button, message } from '../../custom-ui';
import api, { getAppBasePath, isDemoModeEnabled, purgeStoredSessionCaches, rotateDemoBrowserId } from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';

/**
 * Thanh điều khiển chế độ Demo theo từng trình duyệt (chỉ hiển thị khi VITE_DEMO_MODE=true).
 * Không hiển thị trên môi trường production.
 */
export const DemoSandboxBar: React.FC = () => {
  const { user, establishSession } = useAuth();
  const [busy, setBusy] = useState(false);
  const [minimized, setMinimized] = useState(false);

  if (!isDemoModeEnabled()) return null;

  const isAdmin = String(user?.role || '').toUpperCase() === 'ADMIN';

  const handleResetSandbox = async () => {
    setBusy(true);
    try {
      await api.post('/demo/reset', {});
    } catch {
      // Nếu sandbox cũ đã dọn, xoay mã trình duyệt để khởi tạo bản sao mới sạch.
    }
    try {
      sessionStorage.removeItem('kiyovn_demo_logged_out');
      localStorage.removeItem('minepanel_token');
      localStorage.removeItem('minepanel_user');
    } catch {}
    purgeStoredSessionCaches();
    dataService.clearAllCaches();
    rotateDemoBrowserId();
    message.success('Đã khôi phục dữ liệu công ty demo 23 năm trên trình duyệt này.');
    window.location.href = `${getAppBasePath() || ''}/`;
  };

  const handleSwitchRole = async () => {
    setBusy(true);
    try {
      const targetRole = isAdmin ? 'USER' : 'ADMIN';
      try { sessionStorage.removeItem('kiyovn_demo_logged_out'); } catch {}
      const res = await api.post('/demo/auto-login', { role: targetRole });
      const accessToken = res.data?.token || res.data?.access_token;
      if (accessToken && res.data?.user) {
        purgeStoredSessionCaches();
        dataService.clearAllCaches();
        establishSession(accessToken, res.data.user);
        message.success(targetRole === 'ADMIN' ? 'Đã chuyển sang tài khoản Quản trị Demo.' : 'Đã chuyển sang tài khoản Nhân viên Demo.');
        window.location.href = `${getAppBasePath() || ''}${targetRole === 'ADMIN' ? '/admin/dashboard' : '/employee/dashboard'}`;
      }
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Không thể chuyển vai trò demo.');
    } finally {
      setBusy(false);
    }
  };

  if (minimized) {
    return (
      <div style={{ position: 'fixed', right: 14, bottom: 56, zIndex: 9998 }}>
        <Button
          type="primary"
          style={{ backgroundColor: '#009688', borderColor: '#009688', borderRadius: 6, height: 32 }}
          onClick={() => setMinimized(false)}
        >
          Chế độ Demo 23 năm
        </Button>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        right: 14,
        bottom: 56,
        zIndex: 9998,
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '6px 10px',
        background: 'var(--bg-elevated, #FFFFFF)',
        border: '1px solid var(--border-color, #CBD5E1)',
        borderRadius: 8,
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
        fontSize: 13,
        color: 'var(--text-primary, #0F172A)',
        maxWidth: 'calc(100vw - 28px)',
        flexWrap: 'wrap',
      }}
    >
      <span style={{ color: '#009688' }}>Demo 23 năm (lưu riêng trên trình duyệt này)</span>
      <Button
        icon={<SwapOutlined />}
        loading={busy}
        onClick={() => void handleSwitchRole()}
      >
        {isAdmin ? 'Thử Nhân viên' : 'Về Quản trị'}
      </Button>
      <Button
        icon={<ReloadOutlined />}
        loading={busy}
        onClick={() => void handleResetSandbox()}
      >
        Đặt lại dữ liệu
      </Button>
      <Button
        className="ant-btn-square-icon"
        icon={<CloseOutlined />}
        aria-label="Thu gọn thanh demo"
        title="Thu gọn thanh demo"
        onClick={() => setMinimized(true)}
      />
    </div>
  );
};
