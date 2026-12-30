import { searchMenu } from '../components/navigation/menuSearch';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppstoreOutlined,
  LayoutOutlined,
  LogoutOutlined,
  RightOutlined,
  SearchOutlined,
  SettingOutlined,
  UserOutlined,
} from '@ant-design/icons';
import { OsAppIcon } from './osIcons';
import { buildOsSearchIndex, type OsAppCategory, type OsAppDefinition } from './osApps';
import { useOsStore } from './osStore';

interface OsStartMenuProps {
  apps: OsAppDefinition[];
  isEmployeePortal: boolean;
  delegatedPermissions?: Record<string, any> | null;
  userName: string;
  userRoleLabel: string;
  onLogout: () => void;
}

const CATEGORY_ORDER: OsAppCategory[] = [
  'Công việc hằng ngày',
  'Tài chính và Kinh doanh',
  'Nhân sự và Vận hành',
  'Hệ thống',
];

const V2_BUSINESS_GROUP_LINKS: Array<{ group: string; subtitle: string; appId: string; path: string }> = [
  { group: 'Hôm nay', subtitle: 'Việc của tôi, duyệt, cảnh báo và Vico', appId: 'dashboard', path: '/admin/dashboard' },
  { group: 'Kinh doanh', subtitle: 'Mua, bán, đối tác, giá bán và sàn', appId: 'finance', path: '/admin/finance/purchasing/orders' },
  { group: 'Tiền và sổ', subtitle: 'Thu chi, ngân hàng, công nợ và Sổ Cái', appId: 'finance', path: '/admin/finance/overview' },
  { group: 'Thuế và hóa đơn', subtitle: 'HĐ đầu vào, đầu ra, kỳ kê khai và HTKK', appId: 'finance', path: '/admin/finance/tax/declaration' },
  { group: 'Kho và tài sản', subtitle: 'Tồn kho, giao nhận, tài sản và khấu hao', appId: 'assets', path: '/admin/assets/overview' },
  { group: 'Nhân sự', subtitle: 'Hồ sơ, chấm công, ca làm và bảng lương', appId: 'hr', path: '/admin/hr/overview' },
  { group: 'Cộng tác', subtitle: 'Chat, tài liệu, tệp, phòng họp và dự án', appId: 'plans', path: '/admin/plans/list' },
  { group: 'Hệ thống', subtitle: 'Tổ chức, phân quyền, chữ ký và sao lưu', appId: 'settings', path: '/admin/settings/appearance' },
];

export const OsStartMenu: React.FC<OsStartMenuProps> = ({
  apps,
  isEmployeePortal,
  delegatedPermissions,
  userName,
  userRoleLabel,
  onLogout,
}) => {
  const startMenuOpen = useOsStore((s) => s.startMenuOpen);
  const setStartMenuOpen = useOsStore((s) => s.setStartMenuOpen);
  const openApp = useOsStore((s) => s.openApp);
  const taskbarAlign = useOsStore((s) => s.preferences.taskbarAlign);
  const updatePreferences = useOsStore((s) => s.updatePreferences);

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = React.useId();
  const [viewAll, setViewAll] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (startMenuOpen) {
      setQuery('');
      setViewAll(false);
      setActiveIndex(0);
      const timer = window.setTimeout(() => searchRef.current?.focus(), 40);
      return () => window.clearTimeout(timer);
    }
  }, [startMenuOpen]);

  const searchIndex = useMemo(
    () => buildOsSearchIndex(apps, isEmployeePortal, delegatedPermissions),
    [apps, isEmployeePortal, delegatedPermissions],
  );

  const searchResults = useMemo(() => query.trim() ? searchMenu(searchIndex, query) : [], [query, searchIndex]);
  const selected = Math.min(activeIndex, Math.max(0, searchResults.length - 1));
  useEffect(() => {
    if (startMenuOpen && query.trim()) {
      document.getElementById(`${listId}-${selected}`)?.scrollIntoView({ block: 'nearest' });
    }
  }, [startMenuOpen, query, selected, listId]);

  const openResult = (index: number) => {
    const hit = searchResults[index];
    const targetApp = apps.find(app => app.id === hit?.appId);
    if (targetApp) {
      openApp(targetApp, hit.path);
      setStartMenuOpen(false);
    }
  };

  const groupedApps = useMemo(() => {
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      items: apps.filter((a) => a.category === cat),
    })).filter((g) => g.items.length > 0);
  }, [apps]);

  const quickShortcuts = useMemo(() => {
    if (isEmployeePortal) {
      return [
        { label: 'KIYOVN Office', sub: 'Word, Excel, PowerPoint, PDF', appId: 'emp-office', path: '/employee/office' },
        { label: 'Trình duyệt Chrome', sub: 'Duyệt web đa thẻ', appId: 'emp-browser', path: '/employee/browser' },
        { label: 'This PC - Tệp tin', sub: 'Desktop và tài liệu cá nhân', appId: 'emp-files', path: '/employee/files' },
        { label: 'Đổi hình nền OS', sub: 'Cá nhân hóa', appId: 'emp-settings', path: '/employee/settings/appearance?section=personalization' },
      ];
    }
    return [
      { label: 'Hôm nay', sub: 'Việc cần xử lý và nhập hóa đơn nhanh', appId: 'dashboard', path: '/admin/dashboard' },
      { label: 'Thêm phiếu mua', sub: 'Đọc XML/PDF hoặc chọn hồ sơ không hóa đơn', appId: 'dashboard', path: '/admin/dashboard?guidedPurchase=1' },
      { label: 'KIYOVN Office', sub: 'Word, Excel, PowerPoint, AI', appId: 'office', path: '/admin/office' },
      { label: 'Vico', sub: 'Hỏi đáp và thao tác ERP', appId: 'ai', path: '/admin/ai' },
    ];
  }, [isEmployeePortal]);

  const settingsApp = apps.find((a) => a.customChrome === 'settings');

  return (
    <div
      aria-hidden={!startMenuOpen}
      className={`kiyovn-os-start-menu ${taskbarAlign === 'left' ? 'is-left' : ''} ${startMenuOpen ? '' : 'is-hidden'}`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Fluent Search Pill */}
      <div style={{ padding: '18px 22px 14px 22px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            height: 38,
            padding: '0 14px',
            borderRadius: 99,
            border: '1px solid var(--os-glass-border)',
            background: 'var(--bg-surface, #FFFFFF)',
            boxShadow: 'inset 0 -1px 0 var(--os-accent, #009688)',
          }}
        >
          <SearchOutlined style={{ color: 'var(--os-accent, #009688)', fontSize: 14 }} />
          <input
            ref={searchRef}
            type="text"
            value={query}
            role="combobox"
            aria-label="Tìm chức năng"
            aria-expanded={Boolean(query.trim())}
            aria-controls={query.trim() ? listId : undefined}
            aria-activedescendant={searchResults.length ? `${listId}-${selected}` : undefined}
            onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === 'Escape') {
                e.stopPropagation();
                if (query) setQuery('');
                else setStartMenuOpen(false);
              } else if (searchResults.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault();
                const step = e.key === 'ArrowDown' ? 1 : -1;
                setActiveIndex((selected + step + searchResults.length) % searchResults.length);
              } else if (e.key === 'Enter' && searchResults.length) {
                e.preventDefault();
                openResult(selected);
              }
            }}
            placeholder="Tìm việc cần làm"
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              color: 'var(--text-primary, #0F172A)',
              fontSize: 13.5,
            }}
          />
          {query && (
            <button
              type="button"
              onClick={() => { setQuery(''); searchRef.current?.focus(); }}
              style={{
                border: 'none',
                background: 'transparent',
                color: 'var(--text-muted, #64748B)',
                cursor: 'pointer',
                fontSize: 12,
              }}
            >
              Xóa
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="kiyovn-os-start-results" style={{ flex: 1, overflowY: 'auto', padding: '0 22px 16px 22px' }}>
        {query.trim() ? (
          <div id={listId} role="listbox" aria-label="Chức năng" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 6 }}>
              Kết quả tìm kiếm
            </div>
            {searchResults.length === 0 ? (
              <div style={{ padding: '28px 0', textAlign: 'center', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                Không tìm thấy. Thử từ ngắn hơn.
              </div>
            ) : (
              searchResults.map((hit, index) => (
                <button
                  key={hit.key}
                  type="button"
                  id={`${listId}-${index}`}
                  role="option"
                  aria-selected={selected === index}
                  onClick={() => openResult(index)}
                  onMouseMove={() => setActiveIndex(index)}
                  style={{
                    width: '100%',
                    border: 'none',
                    borderRadius: 9,
                    padding: '8px 10px',
                    background: selected === index ? 'var(--os-glass-active)' : 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 11,
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'var(--text-primary, #0F172A)',
                  }}
                >
                  <OsAppIcon iconId={hit.iconId} size={28} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {hit.title}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {hit.breadcrumb}
                    </div>
                  </div>
                  <RightOutlined style={{ fontSize: 11, color: 'var(--text-muted, #94A3B8)' }} />
                </button>
              ))
            )}
          </div>
        ) : !viewAll ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            {/* Pinned Apps Grid */}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                  Ứng dụng đã ghim
                </span>
                <button
                  type="button"
                  onClick={() => setViewAll(true)}
                  style={{
                    height: 32,
                    padding: '0 12px',
                    borderRadius: 7,
                    border: '1px solid var(--os-glass-border)',
                    background: 'var(--bg-surface, #FFFFFF)',
                    color: 'var(--text-primary, #0F172A)',
                    fontSize: 12.5,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <AppstoreOutlined />
                  <span>Tất cả ứng dụng</span>
                </button>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(98px, 1fr))',
                  gap: 6,
                }}
              >
                {apps.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    className="kiyovn-os-start-tile"
                    onClick={() => {
                      openApp(app);
                      setStartMenuOpen(false);
                    }}
                  >
                    <OsAppIcon iconId={app.iconId} size={38} />
                    <span
                      style={{
                        fontSize: 12,
                        textAlign: 'center',
                        lineHeight: 1.3,
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {app.title}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Recommended Quick Shortcuts */}
            <div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 8 }}>
                Lối tắt nhanh
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
                {quickShortcuts.map((sc) => {
                  const target = apps.find((a) => a.id === sc.appId);
                  if (!target) return null;
                  return (
                    <button
                      key={sc.label}
                      type="button"
                      className="kiyovn-os-start-rec-btn"
                      onClick={() => {
                        openApp(target, sc.path);
                        setStartMenuOpen(false);
                      }}
                    >
                      <OsAppIcon iconId={target.iconId} size={28} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {sc.label}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {sc.sub}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                Tất cả ứng dụng theo nhóm
              </span>
              <button
                type="button"
                onClick={() => setViewAll(false)}
                style={{
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 7,
                  border: '1px solid var(--os-glass-border)',
                  background: 'var(--bg-surface, #FFFFFF)',
                  color: 'var(--text-primary, #0F172A)',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                Quay lại
              </button>
            </div>

            {!isEmployeePortal && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', paddingLeft: 6 }}>
                  8 khu nghiệp vụ V2
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6 }}>
                  {V2_BUSINESS_GROUP_LINKS.map((item) => {
                    const target = apps.find((a) => a.id === item.appId);
                    if (!target) return null;
                    return (
                      <button
                        key={item.group}
                        type="button"
                        className="kiyovn-os-start-rec-btn"
                        onClick={() => {
                          openApp(target, item.path);
                          setStartMenuOpen(false);
                        }}
                      >
                        <OsAppIcon iconId={target.iconId} size={24} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)' }}>{item.group}</div>
                          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.subtitle}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {groupedApps.map((group) => (
              <div key={group.category} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', paddingLeft: 6 }}>
                  {group.category}
                </div>
                {group.items.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    className="kiyovn-os-start-rec-btn"
                    onClick={() => {
                      openApp(app);
                      setStartMenuOpen(false);
                    }}
                  >
                    <OsAppIcon iconId={app.iconId} size={28} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>{app.title}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {app.subtitle}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Clean Minimal Acrylic Footer */}
      <div
        style={{
          padding: '12px 22px',
          borderTop: '1px solid var(--os-glass-border)',
          background: 'var(--os-mica-sidebar)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <div
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              background: 'var(--os-accent, #009688)',
              color: '#FFFFFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 14,
              flexShrink: 0,
            }}
          >
            <UserOutlined />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {userName}
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>{userRoleLabel}</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {settingsApp && (
            <button
              type="button"
              title="Cài đặt hệ thống"
              onClick={() => {
                openApp(settingsApp);
                setStartMenuOpen(false);
              }}
              style={{
                height: 32,
                padding: '0 10px',
                borderRadius: 8,
                border: '1px solid var(--os-glass-border)',
                background: 'var(--bg-surface, #FFFFFF)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                color: 'var(--text-primary, #0F172A)',
                fontSize: 12.5,
              }}
            >
              <SettingOutlined />
              <span>Cài đặt</span>
            </button>
          )}
          <button
            type="button"
            title="Chuyển sang giao diện Web cổ điển (cột trái)"
            onClick={() => {
              setStartMenuOpen(false);
              updatePreferences({ shellMode: 'classic' });
            }}
            style={{
              height: 32,
              padding: '0 10px',
              borderRadius: 8,
              border: '1px solid var(--os-glass-border)',
              background: 'var(--bg-surface, #FFFFFF)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              color: 'var(--text-primary, #0F172A)',
              fontSize: 12.5,
            }}
          >
            <LayoutOutlined />
            <span>Web cổ điển</span>
          </button>
          <button
            type="button"
            title="Đăng xuất"
            aria-label="Đăng xuất"
            onClick={() => {
              setStartMenuOpen(false);
              onLogout();
            }}
            style={{
              height: 32,
              width: 32,
              borderRadius: 8,
              border: '1px solid var(--os-glass-border)',
              background: 'var(--bg-surface, #FFFFFF)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#E11D48',
            }}
          >
            <LogoutOutlined />
          </button>
        </div>
      </div>
    </div>
  );
};
