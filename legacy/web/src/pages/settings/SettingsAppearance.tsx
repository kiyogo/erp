import React, { useEffect, useState } from 'react';
import {
  BgColorsOutlined,
  DesktopOutlined,
  GlobalOutlined,
  LayoutOutlined,
  MenuOutlined,
  MoonOutlined,
  SaveOutlined,
  SunOutlined,
  TableOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { Button, Switch, Tag, message } from '../../custom-ui';
import { useLanguage } from '../../context/LanguageContext';
import {
  DEFAULT_APPEARANCE_SETTINGS,
  useAppearanceSettings,
} from '../../hooks/useAppearanceSettings';
import { useOsStore } from '../../os/osStore';
import type { AppearanceSettings } from '../../types/menu';

const PRIMARY_STYLE: React.CSSProperties = {
  backgroundColor: '#009688',
  borderColor: '#009688',
  color: '#FFFFFF',
};

interface SettingRowProps {
  title: string;
  description: string;
  control: React.ReactNode;
  dark: boolean;
  isLast?: boolean;
}

const SettingRow: React.FC<SettingRowProps> = ({ title, description, control, dark, isLast }) => (
  <div
    style={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 16,
      flexWrap: 'wrap',
      padding: '14px 18px',
      borderBottom: isLast ? 'none' : `1px solid ${dark ? '#232B38' : '#F1F5F9'}`,
    }}
  >
    <div style={{ flex: '1 1 320px', minWidth: 0 }}>
      <div style={{ fontSize: 14, color: dark ? '#E6EDF3' : '#0F172A', fontWeight: 400, lineHeight: 1.45 }}>
        {title}
      </div>
      <div style={{ fontSize: 12.5, color: dark ? '#9BA7B4' : '#64748B', fontWeight: 400, marginTop: 2, lineHeight: 1.5 }}>
        {description}
      </div>
    </div>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flexShrink: 0 }}>
      {control}
    </div>
  </div>
);

interface SettingSectionProps {
  title: string;
  description: string;
  dark: boolean;
  children: React.ReactNode;
}

const SettingSection: React.FC<SettingSectionProps> = ({ title, description, dark, children }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
    <div>
      <div style={{ fontSize: 15, color: dark ? '#E6EDF3' : '#0F172A', fontWeight: 400 }}>
        {title}
      </div>
      <div style={{ fontSize: 12.5, color: dark ? '#9BA7B4' : '#64748B', marginTop: 2, fontWeight: 400 }}>
        {description}
      </div>
    </div>
    <div
      style={{
        background: dark ? '#161B22' : '#FFFFFF',
        border: `1px solid ${dark ? '#2B3442' : '#E2E8F0'}`,
        borderRadius: 8,
        overflow: 'hidden',
      }}
    >
      {children}
    </div>
  </div>
);

export const SettingsAppearance: React.FC = () => {
  const { settings, saveSettings } = useAppearanceSettings();
  const { setLanguage: setApplicationLanguage } = useLanguage();
  const osPrefs = useOsStore((s) => s.preferences);
  const updateOsPreferences = useOsStore((s) => s.updatePreferences);
  const [draft, setDraft] = useState<AppearanceSettings>(settings);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const applySetting = (partial: Partial<AppearanceSettings>) => {
    const next: AppearanceSettings = { ...draft, ...partial };
    setDraft(next);
    saveSettings(next);
    if (partial.language) {
      setApplicationLanguage(partial.language);
    }
  };

  const handleSave = () => {
    saveSettings(draft);
    setApplicationLanguage(draft.language);
    message.success('Đã lưu cấu hình giao diện.');
  };

  const handleResetToDefaults = () => {
    setDraft(DEFAULT_APPEARANCE_SETTINGS);
    saveSettings(DEFAULT_APPEARANCE_SETTINGS);
    setApplicationLanguage(DEFAULT_APPEARANCE_SETTINGS.language);
    message.success('Đã khôi phục cấu hình giao diện mặc định.');
  };

  const [systemPrefersDark, setSystemPrefersDark] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isDark = settings.theme === 'dark' || (settings.theme === 'system' && systemPrefersDark);

  return (
    <div
      className="kiyovn-settings-appearance-page"
      style={{
        padding: '16px 20px',
        width: '100%',
        boxSizing: 'border-box',
        display: 'flex',
        flexDirection: 'column',
        gap: 18,
      }}
    >
      {/* Header matching current ERP admin pages */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: 400 }}>
            Cài đặt giao diện
          </h2>
          <div style={{ fontSize: 13, color: isDark ? '#94A3B8' : '#64748B', marginTop: 2, fontWeight: 400 }}>
            Tùy chỉnh hành vi hộp thoại, hiển thị và thanh điều hướng đồng bộ trên toàn bộ hệ thống
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Tag color={draft.dialogAutoCloseMode === 'on' ? 'success' : 'processing'}>
            {draft.dialogAutoCloseMode === 'on' ? 'Hộp thoại tự đóng sau khi ghi' : 'Hộp thoại giữ mở sau khi ghi'}
          </Tag>
          <Button icon={<UndoOutlined />} onClick={handleResetToDefaults}>
            Khôi phục mặc định
          </Button>
          <Button type="primary" icon={<SaveOutlined />} onClick={handleSave} style={PRIMARY_STYLE}>
            Lưu cấu hình
          </Button>
        </div>
      </div>

      {/* Section 0: Chế độ Web OS / Web cổ điển */}
      <SettingSection
        title="Chế độ Web OS và Màn hình làm việc"
        description="Chuyển đổi tức thì giữa giao diện Web OS đa cửa sổ kiểu Windows và giao diện Web cột trái truyền thống."
        dark={isDark}
      >
        <SettingRow
          title="Chế độ giao diện tổng thể"
          description={
            osPrefs.shellMode === 'os'
              ? 'Đang bật Web OS: màn hình Desktop với biểu tượng SVG màu, thanh Taskbar, Start Menu và mở nhiều cửa sổ ứng dụng song song.'
              : 'Đang dùng Web cổ điển: thanh điều hướng cột trái truyền thống. Bạn có thể quay lại Web OS bất kỳ lúc nào.'
          }
          dark={isDark}
          isLast
          control={
            <>
              <Button
                type={osPrefs.shellMode === 'os' ? 'primary' : 'default'}
                style={osPrefs.shellMode === 'os' ? PRIMARY_STYLE : undefined}
                icon={<DesktopOutlined />}
                onClick={() => {
                  updateOsPreferences({ shellMode: 'os' });
                  message.success('Đã chuyển sang chế độ Web OS (Desktop).');
                }}
              >
                Web OS (Desktop)
              </Button>
              <Button
                type={osPrefs.shellMode === 'classic' ? 'primary' : 'default'}
                style={osPrefs.shellMode === 'classic' ? PRIMARY_STYLE : undefined}
                icon={<LayoutOutlined />}
                onClick={() => {
                  updateOsPreferences({ shellMode: 'classic' });
                  message.success('Đã chuyển sang chế độ Web cổ điển (cột trái).');
                }}
              >
                Web cổ điển (Cột trái)
              </Button>
            </>
          }
        />
      </SettingSection>

      {/* Section 1: Hộp thoại và Biểu mẫu */}
      <SettingSection
        title="Hộp thoại và Biểu mẫu"
        description="Áp dụng đồng nhất cho toàn bộ hộp thoại thêm mới, chỉnh sửa, ghi sổ và đồng bộ dữ liệu trên toàn hệ thống."
        dark={isDark}
      >
        <SettingRow
          title="Tự động đóng hộp thoại sau khi ghi hoặc lưu"
          description={
            draft.dialogAutoCloseMode === 'on'
              ? 'Đang bật: khi bấm Ghi, Lưu, Tạo mới hoặc Xác nhận thành công, hộp thoại tự động đóng ngay lập tức.'
              : 'Đang tắt: sau khi bấm Ghi hoặc Lưu thành công, hộp thoại vẫn giữ mở để tiếp tục thao tác; bấm Đóng, Hủy hoặc nút X để đóng.'
          }
          dark={isDark}
          control={
            <>
              <Button
                type={draft.dialogAutoCloseMode === 'on' ? 'primary' : 'default'}
                style={draft.dialogAutoCloseMode === 'on' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ dialogAutoCloseMode: 'on' })}
              >
                Tự động đóng
              </Button>
              <Button
                type={draft.dialogAutoCloseMode === 'off' ? 'primary' : 'default'}
                style={draft.dialogAutoCloseMode === 'off' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ dialogAutoCloseMode: 'off' })}
              >
                Giữ hộp thoại mở
              </Button>
            </>
          }
        />
        <SettingRow
          title="Kiểu hiển thị biểu mẫu"
          description="Chọn kiểu mở khung nhập liệu khi thao tác thêm mới và chỉnh sửa bản ghi."
          dark={isDark}
          isLast
          control={
            <>
              <Button
                icon={<DesktopOutlined />}
                type={draft.formDisplayMode === 'popup-form' ? 'primary' : 'default'}
                style={draft.formDisplayMode === 'popup-form' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ formDisplayMode: 'popup-form' })}
              >
                Popup Form
              </Button>
              <Button
                icon={<LayoutOutlined />}
                type={draft.formDisplayMode === 'crud-modal' ? 'primary' : 'default'}
                style={draft.formDisplayMode === 'crud-modal' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ formDisplayMode: 'crud-modal' })}
              >
                CRUD Modal
              </Button>
            </>
          }
        />
      </SettingSection>

      {/* Section 2: Hiển thị và Ngôn ngữ */}
      <SettingSection
        title="Hiển thị và Ngôn ngữ"
        description="Thiết lập màu nền tổng thể và ngôn ngữ giao diện áp dụng tức thì."
        dark={isDark}
      >
        <SettingRow
          title="Chủ đề hiển thị"
          description="Chọn giao diện Sáng, Tối hoặc tự động đồng bộ theo thiết lập hệ điều hành."
          dark={isDark}
          control={
            <>
              <Button
                icon={<SunOutlined />}
                type={draft.theme === 'light' ? 'primary' : 'default'}
                style={draft.theme === 'light' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ theme: 'light' })}
              >
                Sáng
              </Button>
              <Button
                icon={<MoonOutlined />}
                type={draft.theme === 'dark' ? 'primary' : 'default'}
                style={draft.theme === 'dark' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ theme: 'dark' })}
              >
                Tối
              </Button>
              <Button
                icon={<BgColorsOutlined />}
                type={draft.theme === 'system' ? 'primary' : 'default'}
                style={draft.theme === 'system' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ theme: 'system' })}
              >
                Theo hệ thống
              </Button>
            </>
          }
        />
        <SettingRow
          title="Ngôn ngữ hiển thị"
          description="Áp dụng chuyển đổi ngôn ngữ cho thanh điều hướng và các chức năng hệ thống."
          dark={isDark}
          isLast
          control={
            <>
              <Button
                icon={<GlobalOutlined />}
                type={draft.language === 'vi' ? 'primary' : 'default'}
                style={draft.language === 'vi' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ language: 'vi' })}
              >
                Tiếng Việt
              </Button>
              <Button
                icon={<GlobalOutlined />}
                type={draft.language === 'en' ? 'primary' : 'default'}
                style={draft.language === 'en' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ language: 'en' })}
              >
                English
              </Button>
            </>
          }
        />
      </SettingSection>

      {/* Section 3: Thanh điều hướng và Không gian làm việc */}
      <SettingSection
        title="Thanh điều hướng và Không gian làm việc"
        description="Cấu hình kiểu menu thanh bên, thao tác mở danh mục và thanh tab làm việc."
        dark={isDark}
      >
        <SettingRow
          title="Kiểu menu thanh bên"
          description="Chuyển đổi giữa menu thả nổi gọn gàng và menu mở rộng trực tiếp theo nhóm."
          dark={isDark}
          control={
            <>
              <Button
                icon={<MenuOutlined />}
                type={draft.sidebarMenuMode === 'flyout' ? 'primary' : 'default'}
                style={draft.sidebarMenuMode === 'flyout' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ sidebarMenuMode: 'flyout' })}
              >
                Menu thả nổi
              </Button>
              <Button
                icon={<MenuOutlined />}
                type={draft.sidebarMenuMode === 'accordion' ? 'primary' : 'default'}
                style={draft.sidebarMenuMode === 'accordion' ? PRIMARY_STYLE : undefined}
                onClick={() => applySetting({ sidebarMenuMode: 'accordion' })}
              >
                Menu mở rộng
              </Button>
            </>
          }
        />
        <SettingRow
          title="Mở menu khi di chuột"
          description="Tự động mở danh mục con khi di chuột qua thanh bên ở chế độ Menu thả nổi."
          dark={isDark}
          control={
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={draft.hoverMode === 'on'}
                onChange={(checked) => applySetting({ hoverMode: checked ? 'on' : 'off' })}
              />
              <span style={{ fontSize: 13, color: isDark ? '#CBD5E1' : '#475569', minWidth: 32 }}>
                {draft.hoverMode === 'on' ? 'Bật' : 'Tắt'}
              </span>
            </div>
          }
        />
        <SettingRow
          title="Mở rộng theo nhóm đang xem"
          description="Chỉ mở nhóm chức năng chứa trang hiện tại trên thanh điều hướng."
          dark={isDark}
          control={
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Switch
                checked={draft.inlineAccordionMode === 'current-group'}
                onChange={(checked) => applySetting({ inlineAccordionMode: checked ? 'current-group' : 'off' })}
              />
              <span style={{ fontSize: 13, color: isDark ? '#CBD5E1' : '#475569', minWidth: 32 }}>
                {draft.inlineAccordionMode === 'current-group' ? 'Bật' : 'Tắt'}
              </span>
            </div>
          }
        />
        <SettingRow
          title="Thanh tab không gian làm việc"
          description="Hiển thị hoặc ẩn hàng tab chuyển trang nhanh ở phía trên vùng nội dung."
          dark={isDark}
          isLast
          control={
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <TableOutlined style={{ color: 'var(--text-muted, #64748B)', fontSize: 14 }} />
              <Switch
                checked={draft.workspaceTabMode === 'on'}
                onChange={(checked) => applySetting({ workspaceTabMode: checked ? 'on' : 'off' })}
              />
              <span style={{ fontSize: 13, color: isDark ? '#CBD5E1' : '#475569', minWidth: 32 }}>
                {draft.workspaceTabMode === 'on' ? 'Bật' : 'Tắt'}
              </span>
            </div>
          }
        />
      </SettingSection>
    </div>
  );
};

export default SettingsAppearance;
