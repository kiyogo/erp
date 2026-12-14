import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  BgColorsOutlined,
  CheckOutlined,
  ControlOutlined,
  DeleteOutlined,
  DesktopOutlined,
  FileSearchOutlined,
  LayoutOutlined,
  LockOutlined,
  MoonOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  SunOutlined,
  UndoOutlined,
  UploadOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { Button, Input, Switch, Tag, message } from '../../custom-ui';
import { useAuth } from '../../context/AuthContext';
import { useAppearanceSettings } from '../../hooks/useAppearanceSettings';
import { AccountSettingsModule } from '../../modules/settings/AccountSettingsModule';
import { SecuritySettingsModule } from '../../modules/settings/SecuritySettingsModule';
import { TwoStepVerificationModule } from '../../modules/settings/TwoStepVerificationModule';
import { LogsSettingsModule } from '../../modules/settings/LogsSettingsModule';
import { SystemSettingsModule } from '../../modules/settings/SystemSettingsModule';
import { SettingsAppearance } from '../../pages/settings/SettingsAppearance';
import {
  OS_ACCENT_PRESETS,
  OS_WALLPAPER_PRESETS,
  getWallpaperPreset,
} from '../osWallpapers';
import {
  useOsStore,
  type OsDesktopIconSize,
  type OsWallpaperFit,
} from '../osStore';
import { OsAppIcon } from '../osIcons';

type SettingsSectionId =
  | 'personalization'
  | 'desktop'
  | 'appearance'
  | 'account'
  | 'security'
  | 'twosv'
  | 'logs'
  | 'system';

const PRIMARY_BTN: React.CSSProperties = {
  backgroundColor: 'var(--os-accent, #009688)',
  borderColor: 'var(--os-accent, #009688)',
  color: '#FFFFFF',
};

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Tệp không phải hình ảnh hợp lệ.'));
      img.onload = () => {
        const maxW = 1920;
        const maxH = 1080;
        let w = img.width;
        let h = img.height;
        const ratio = Math.min(1, maxW / Math.max(1, w), maxH / Math.max(1, h));
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        if (dataUrl.length > 2_800_000) {
          resolve(canvas.toDataURL('image/jpeg', 0.65));
        } else {
          resolve(dataUrl);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const OsSettingsApp: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();
  const isAdmin = String(user?.role || '').trim().toUpperCase() === 'ADMIN';
  const { settings, setTheme } = useAppearanceSettings();
  const preferences = useOsStore((s) => s.preferences);
  const updatePreferences = useOsStore((s) => s.updatePreferences);
  const resetPreferences = useOsStore((s) => s.resetPreferences);

  const inferInitialSection = (): SettingsSectionId => {
    const params = new URLSearchParams(location.search);
    const sec = params.get('section');
    if (
      sec &&
      ['personalization', 'desktop', 'appearance', 'account', 'security', 'twosv', 'logs', 'system'].includes(sec)
    ) {
      return sec as SettingsSectionId;
    }
    const p = location.pathname.toLowerCase();
    if (p.includes('/account')) return 'account';
    if (p.includes('/security/twosv')) return 'twosv';
    if (p.includes('/security')) return 'security';
    if (p.includes('/logs')) return 'logs';
    if (p.includes('/system') && isAdmin) return 'system';
    return 'personalization';
  };

  const [section, setSection] = useState<SettingsSectionId>(inferInitialSection);
  const [urlInput, setUrlInput] = useState(() =>
    preferences.customWallpaperUrl && !preferences.customWallpaperUrl.startsWith('data:')
      ? preferences.customWallpaperUrl
      : '',
  );
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSection(inferInitialSection());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search]);

  const navItems = useMemo(() => {
    const base: Array<{ id: SettingsSectionId; label: string; desc: string; icon: React.ReactNode }> = [
      { id: 'personalization', label: 'Cá nhân hóa và Hình nền', desc: 'Ảnh nền, chủ đề, màu nhấn', icon: <BgColorsOutlined /> },
      { id: 'desktop', label: 'Màn hình và Thanh tác vụ', desc: 'Chế độ OS, Taskbar, biểu tượng', icon: <DesktopOutlined /> },
      { id: 'appearance', label: 'Hộp thoại và Ngôn ngữ', desc: 'Đóng hộp thoại, biểu mẫu, ngôn ngữ', icon: <ControlOutlined /> },
      { id: 'account', label: 'Tài khoản', desc: 'Thông tin hồ sơ cá nhân', icon: <UserOutlined /> },
      { id: 'security', label: 'Bảo mật', desc: 'Mật khẩu, phiên đăng nhập, PIN', icon: <LockOutlined /> },
      { id: 'twosv', label: 'Xác minh 2 bước', desc: 'Google Authenticator, Passkey', icon: <SafetyCertificateOutlined /> },
      { id: 'logs', label: 'Nhật ký hoạt động', desc: 'Lịch sử thao tác tài khoản', icon: <FileSearchOutlined /> },
    ];
    if (isAdmin) {
      base.push({ id: 'system', label: 'Hệ thống doanh nghiệp', desc: 'Thông tin công ty, SMTP, API', icon: <SettingOutlined /> });
    }
    return base;
  }, [isAdmin]);

  const activePreset = getWallpaperPreset(preferences.wallpaperId);

  const previewBackdropStyle = useMemo((): React.CSSProperties => {
    const blur = preferences.wallpaperBlur > 0 ? `blur(${Math.round(preferences.wallpaperBlur / 2)}px)` : undefined;
    if (preferences.customWallpaperUrl) {
      return {
        backgroundImage: `url("${preferences.customWallpaperUrl.replace(/"/g, '\\"')}")`,
        backgroundSize: preferences.wallpaperFit === 'center' ? 'auto' : preferences.wallpaperFit,
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
        filter: blur,
      };
    }
    return {
      backgroundColor: activePreset.background,
      backgroundImage: activePreset.backgroundImage,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      filter: blur,
    };
  }, [preferences.customWallpaperUrl, preferences.wallpaperFit, preferences.wallpaperBlur, activePreset]);

  const handleUploadWallpaper = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      message.error('Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP).');
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      updatePreferences({ customWallpaperUrl: dataUrl });
      setUrlInput('');
      message.success('Đã cập nhật hình nền từ ảnh tải lên.');
    } catch (err: any) {
      message.error(err?.message || 'Không tải được ảnh nền.');
    } finally {
      setUploading(false);
    }
  };

  const handleApplyUrlWallpaper = () => {
    const trimmed = urlInput.trim();
    if (!trimmed) {
      updatePreferences({ customWallpaperUrl: '' });
      message.success('Đã quay về hình nền mẫu.');
      return;
    }
    if (!/^https?:\/\//i.test(trimmed)) {
      message.error('Liên kết ảnh nền phải bắt đầu bằng http:// hoặc https://');
      return;
    }
    updatePreferences({ customWallpaperUrl: trimmed });
    message.success('Đã áp dụng hình nền từ liên kết.');
  };

  return (
    <div style={{ display: 'flex', height: '100%', minHeight: 0, background: 'var(--bg-page, #F8FAFC)' }}>
      {/* Windows 11 Mica Left Settings Navigation */}
      <aside
        style={{
          width: 256,
          flexShrink: 0,
          borderRight: '1px solid var(--border-color, #E2E8F0)',
          background: 'var(--os-mica-sidebar)',
          padding: '16px 10px',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 3,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 10px 14px 10px' }}>
          <OsAppIcon iconId="settings" size={32} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>Cài đặt KIYOVN OS</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {user?.name || user?.email || 'Tài khoản'}
            </div>
          </div>
        </div>

        {navItems.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`kiyovn-os-app-sidebar-item ${active ? 'is-active' : ''}`}
              style={{
                padding: '9px 12px',
                justifyContent: 'flex-start',
                gap: 11,
              }}
            >
              <span style={{ fontSize: 15, flexShrink: 0 }}>{item.icon}</span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.label}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {item.desc}
                </div>
              </div>
            </button>
          );
        })}
      </aside>

      {/* Main Content Area */}
      <div className="kiyovn-main-content" style={{ flex: 1, minWidth: 0, overflowY: 'auto' }}>
        {section === 'personalization' && (
          <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>
                  Cá nhân hóa và Hình nền
                </h2>
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                  Thay đổi hình nền màn hình chính, chủ đề Sáng/Tối và màu nhấn đồng bộ toàn hệ thống
                </div>
              </div>
              <Button
                icon={<UndoOutlined />}
                onClick={() => {
                  resetPreferences();
                  setUrlInput('');
                  message.success('Đã khôi phục cấu hình hình nền mặc định.');
                }}
              >
                Khôi phục mặc định
              </Button>
            </div>

            {/* Live Desktop Preview Monitor */}
            <div
              style={{
                borderRadius: 10,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                padding: 16,
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: 18,
                alignItems: 'center',
              }}
            >
              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  aspectRatio: '16 / 9',
                  borderRadius: 10,
                  overflow: 'hidden',
                  border: '2px solid var(--border-color, #CBD5E1)',
                  boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
                }}
              >
                <div style={{ position: 'absolute', inset: 0, ...previewBackdropStyle }} />
                {/* Mini desktop icons */}
                <div style={{ position: 'absolute', top: 10, left: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <OsAppIcon iconId="files" size={20} />
                  <OsAppIcon iconId="finance" size={20} />
                  <OsAppIcon iconId="ai" size={20} />
                </div>
                {/* Mini floating window preview */}
                <div
                  style={{
                    position: 'absolute',
                    right: 16,
                    top: 16,
                    width: '54%',
                    height: '58%',
                    borderRadius: 6,
                    background: 'var(--bg-surface, #FFFFFF)',
                    border: '1px solid var(--border-color, #E2E8F0)',
                    boxShadow: '0 6px 16px rgba(0, 0, 0, 0.18)',
                    overflow: 'hidden',
                  }}
                >
                  <div style={{ height: 14, background: 'var(--bg-subtle, #F8FAFC)', borderBottom: '1px solid var(--border-color, #E2E8F0)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4, padding: '0 6px' }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#CBD5E1' }} />
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#CBD5E1' }} />
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#DC2626' }} />
                  </div>
                  <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div style={{ width: '65%', height: 6, borderRadius: 3, background: preferences.accentColor }} />
                    <div style={{ width: '90%', height: 4, borderRadius: 2, background: 'var(--border-color, #E2E8F0)' }} />
                    <div style={{ width: '75%', height: 4, borderRadius: 2, background: 'var(--border-color, #E2E8F0)' }} />
                  </div>
                </div>
                {/* Mini taskbar */}
                <div
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: 18,
                    background: 'var(--os-acrylic-bg)',
                    backdropFilter: 'blur(10px)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: preferences.taskbarAlign === 'left' ? 'flex-start' : 'center',
                    padding: '0 8px',
                    gap: 5,
                  }}
                >
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: preferences.accentColor }} />
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: '#F59E0B' }} />
                  <span style={{ width: 9, height: 9, borderRadius: 2, background: '#10B981' }} />
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)' }}>
                  {preferences.customWallpaperUrl ? 'Hình nền tùy chỉnh' : activePreset.name}
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                  {preferences.customWallpaperUrl
                    ? 'Đang sử dụng hình nền riêng của bạn trên màn hình Desktop.'
                    : activePreset.description}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleUploadWallpaper}
                  />
                  <Button
                    type="primary"
                    icon={<UploadOutlined />}
                    loading={uploading}
                    style={PRIMARY_BTN}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Tải ảnh nền từ máy
                  </Button>
                  {preferences.customWallpaperUrl && (
                    <Button
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => {
                        updatePreferences({ customWallpaperUrl: '' });
                        setUrlInput('');
                        message.success('Đã xóa ảnh nền tùy chỉnh.');
                      }}
                    >
                      Xóa ảnh riêng
                    </Button>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                  <Input
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="Hoặc dán URL hình nền (https://...)"
                    onPressEnter={handleApplyUrlWallpaper}
                  />
                  <Button onClick={handleApplyUrlWallpaper}>Áp dụng URL</Button>
                </div>
              </div>
            </div>

            {/* Built-in Wallpaper Gallery */}
            <div
              style={{
                borderRadius: 10,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 12,
              }}
            >
              <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                Kho hình nền KIYOVN OS ({OS_WALLPAPER_PRESETS.length} mẫu)
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 10 }}>
                {OS_WALLPAPER_PRESETS.map((preset) => {
                  const selected = !preferences.customWallpaperUrl && preferences.wallpaperId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        updatePreferences({ wallpaperId: preset.id, customWallpaperUrl: '' });
                        message.success(`Đã đổi hình nền sang ${preset.name}.`);
                      }}
                      style={{
                        border: selected ? `2px solid ${preferences.accentColor}` : '1px solid var(--border-color, #E2E8F0)',
                        borderRadius: 8,
                        padding: 0,
                        overflow: 'hidden',
                        background: 'var(--bg-surface, #FFFFFF)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <div
                        style={{
                          height: 94,
                          width: '100%',
                          backgroundColor: preset.background,
                          backgroundImage: preset.backgroundImage,
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                          position: 'relative',
                        }}
                      >
                        {selected && (
                          <span
                            style={{
                              position: 'absolute',
                              top: 6,
                              right: 6,
                              width: 22,
                              height: 22,
                              borderRadius: '50%',
                              background: preferences.accentColor,
                              color: '#FFFFFF',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 12,
                            }}
                          >
                            <CheckOutlined />
                          </span>
                        )}
                      </div>
                      <div style={{ padding: '8px 10px' }}>
                        <div style={{ fontSize: 12.5, color: 'var(--text-primary, #0F172A)' }}>{preset.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                          {preset.tone === 'dark' ? 'Tông tối' : 'Tông sáng'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Wallpaper Fit, Blur, Theme & Accent */}
            <div
              style={{
                borderRadius: 10,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                padding: 16,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Chế độ màu Sáng và Tối</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Đồng bộ toàn bộ cửa sổ, bảng dữ liệu và thanh tác vụ</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    type={settings.theme === 'light' ? 'primary' : 'default'}
                    style={settings.theme === 'light' ? PRIMARY_BTN : undefined}
                    icon={<SunOutlined />}
                    onClick={() => setTheme('light')}
                  >
                    Sáng
                  </Button>
                  <Button
                    type={settings.theme === 'dark' ? 'primary' : 'default'}
                    style={settings.theme === 'dark' ? PRIMARY_BTN : undefined}
                    icon={<MoonOutlined />}
                    onClick={() => setTheme('dark')}
                  >
                    Tối
                  </Button>
                  <Button
                    type={settings.theme === 'system' ? 'primary' : 'default'}
                    style={settings.theme === 'system' ? PRIMARY_BTN : undefined}
                    icon={<DesktopOutlined />}
                    onClick={() => setTheme('system')}
                  >
                    Theo hệ thống
                  </Button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Màu nhấn hệ thống</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Áp dụng cho nút chính, mục đang chọn và thanh chỉ báo Taskbar</div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {OS_ACCENT_PRESETS.map((ac) => {
                    const active = preferences.accentColor.toLowerCase() === ac.color.toLowerCase();
                    return (
                      <button
                        key={ac.id}
                        type="button"
                        title={ac.name}
                        onClick={() => updatePreferences({ accentColor: ac.color })}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: '50%',
                          border: active ? '2px solid var(--text-primary, #0F172A)' : '2px solid transparent',
                          background: ac.color,
                          color: '#FFFFFF',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        {active && <CheckOutlined style={{ fontSize: 12 }} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Cách hiển thị ảnh nền tùy chỉnh</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Áp dụng khi dùng ảnh tải lên hoặc URL ảnh</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {([
                    ['cover', 'Phủ kín'],
                    ['contain', 'Vừa khung'],
                    ['center', 'Căn giữa'],
                  ] as Array<[OsWallpaperFit, string]>).map(([val, label]) => (
                    <Button
                      key={val}
                      type={preferences.wallpaperFit === val ? 'primary' : 'default'}
                      style={preferences.wallpaperFit === val ? PRIMARY_BTN : undefined}
                      onClick={() => updatePreferences({ wallpaperFit: val })}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Làm mờ hình nền</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Giúp chữ dưới biểu tượng ứng dụng rõ nét hơn</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {[0, 4, 8, 12].map((blurPx) => (
                    <Button
                      key={blurPx}
                      type={preferences.wallpaperBlur === blurPx ? 'primary' : 'default'}
                      style={preferences.wallpaperBlur === blurPx ? PRIMARY_BTN : undefined}
                      onClick={() => updatePreferences({ wallpaperBlur: blurPx })}
                    >
                      {blurPx === 0 ? 'Sắc nét' : `Mờ ${blurPx}px`}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {section === 'desktop' && (
          <div style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div>
              <h2 style={{ margin: 0, fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>
                Màn hình Desktop và Thanh tác vụ
              </h2>
              <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                Chuyển đổi qua lại giữa chế độ Web OS kiểu Windows và giao diện Web cột trái truyền thống
              </div>
            </div>

            <div
              style={{
                borderRadius: 10,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                padding: 18,
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>
                    Chế độ giao diện làm việc
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
                    Chọn Web OS (Desktop đa cửa sổ) hoặc giao diện Web cổ điển (menu cột trái)
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Tag color={preferences.shellMode === 'os' ? 'success' : 'default'}>
                    {preferences.shellMode === 'os' ? 'Đang dùng Web OS' : 'Đang dùng Web cổ điển'}
                  </Tag>
                  <Button
                    type={preferences.shellMode === 'os' ? 'primary' : 'default'}
                    style={preferences.shellMode === 'os' ? PRIMARY_BTN : undefined}
                    icon={<DesktopOutlined />}
                    onClick={() => updatePreferences({ shellMode: 'os' })}
                  >
                    Web OS (Desktop)
                  </Button>
                  <Button
                    type={preferences.shellMode === 'classic' ? 'primary' : 'default'}
                    style={preferences.shellMode === 'classic' ? PRIMARY_BTN : undefined}
                    icon={<LayoutOutlined />}
                    onClick={() => updatePreferences({ shellMode: 'classic' })}
                  >
                    Web cổ điển (Cột trái)
                  </Button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Vị trí thanh tác vụ (Taskbar)</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Căn giữa kiểu Windows 11 hoặc căn trái quen thuộc</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <Button
                    type={preferences.taskbarAlign === 'center' ? 'primary' : 'default'}
                    style={preferences.taskbarAlign === 'center' ? PRIMARY_BTN : undefined}
                    onClick={() => updatePreferences({ taskbarAlign: 'center' })}
                  >
                    Căn giữa
                  </Button>
                  <Button
                    type={preferences.taskbarAlign === 'left' ? 'primary' : 'default'}
                    style={preferences.taskbarAlign === 'left' ? PRIMARY_BTN : undefined}
                    onClick={() => updatePreferences({ taskbarAlign: 'left' })}
                  >
                    Căn trái
                  </Button>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Kích thước biểu tượng trên màn hình chính</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Điều chỉnh độ lớn icon SVG trên Desktop</div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  {([
                    ['small', 'Nhỏ'],
                    ['medium', 'Vừa'],
                    ['large', 'Lớn'],
                  ] as Array<[OsDesktopIconSize, string]>).map(([val, label]) => (
                    <Button
                      key={val}
                      type={preferences.desktopIconSize === val ? 'primary' : 'default'}
                      style={preferences.desktopIconSize === val ? PRIMARY_BTN : undefined}
                      onClick={() => updatePreferences({ desktopIconSize: val })}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Hiển thị biểu tượng trên Desktop</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Tắt nếu bạn muốn ngắm trọn vẹn hình nền và mở app từ Start Menu</div>
                </div>
                <Switch
                  checked={preferences.showDesktopIcons}
                  onChange={(checked) => updatePreferences({ showDesktopIcons: checked })}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                <div>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Hiệu ứng chuyển động cửa sổ</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>Bật hiệu ứng mở cửa sổ mượt nhẹ</div>
                </div>
                <Switch
                  checked={preferences.windowAnimation}
                  onChange={(checked) => updatePreferences({ windowAnimation: checked })}
                />
              </div>
            </div>
          </div>
        )}

        {section === 'appearance' && <SettingsAppearance />}
        {section === 'account' && <AccountSettingsModule />}
        {section === 'security' && <SecuritySettingsModule />}
        {section === 'twosv' && <TwoStepVerificationModule />}
        {section === 'logs' && <LogsSettingsModule />}
        {section === 'system' && isAdmin && <SystemSettingsModule />}
      </div>
    </div>
  );
};
