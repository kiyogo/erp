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
  const [viewAll, setViewAll] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (startMenuOpen) {
      setQuery('');
      setViewAll(false);
      window.setTimeout(() => searchRef.current?.focus(), 40);
    }
  }, [startMenuOpen]);

  const searchIndex = useMemo(
    () => buildOsSearchIndex(apps, isEmployeePortal, delegatedPermissions),
    [apps, isEmployeePortal, delegatedPermissions],
  );

  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return searchIndex
      .filter((entry) => entry.title.toLowerCase().includes(q) || entry.breadcrumb.toLowerCase().includes(q))
      .slice(0, 18);
  }, [query, searchIndex]);

  const groupedApps = useMemo(() => {
    return CATEGORY_ORDER.map((cat) => ({
      category: cat,
      items: apps.filter((a) => a.category === cat),
    })).filter((g) => g.items.length > 0);
  }, [apps]);

  if (!startMenuOpen) return null;

  const filesApp = apps.find((a) => a.customChrome === 'files');
  const settingsApp = apps.find((a) => a.customChrome === 'settings');

  return (
    <div
      className={`kiyovn-os-start-menu ${taskbarAlign === 'left' ? 'is-left' : ''}`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Search Bar */}
      <div style={{ padding: '16px 18px 12px 18px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            height: 36,
            padding: '0 12px',
            borderRadius: 8,
            border: '1px solid var(--border-color, #CBD5E1)',
            background: 'var(--bg-surface, #FFFFFF)',
          }}
        >
          <SearchOutlined style={{ color: 'var(--text-muted, #64748B)', fontSize: 14 }} />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm ứng dụng, chứng từ, báo cáo hoặc cài đặt..."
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
              onClick={() => setQuery('')}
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

      {/* Main Content */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '0 18px 14px 18px' }}>
        {query.trim() ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginBottom: 4 }}>
              Kết quả tìm kiếm ({searchResults.length})
            </div>
            {searchResults.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: 'var(--text-muted, #64748B)', fontSize: 13 }}>
                Không tìm thấy chức năng phù hợp với từ khóa này.
              </div>
            ) : (
              searchResults.map((hit) => (
                <button
                  key={hit.key}
                  type="button"
                  onClick={() => {
                    const targetApp = apps.find((a) => a.id === hit.appId);
                    if (targetApp) {
                      openApp(targetApp, hit.path);
                      setStartMenuOpen(false);
                    }
                  }}
                  style={{
                    width: '100%',
                    border: 'none',
                    borderRadius: 7,
                    padding: '8px 10px',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    cursor: 'pointer',
                    textAlign: 'left',
                    color: 'var(--text-primary, #0F172A)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--os-glass-hover)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <OsAppIcon iconId={hit.iconId} size={26} />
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
                  padding: '4px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #E2E8F0)',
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
                gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))',
                gap: 6,
              }}
            >
              {apps.map((app) => (
                <button
                  key={app.id}
                  type="button"
                  onClick={() => {
                    openApp(app);
                    setStartMenuOpen(false);
                  }}
                  style={{
                    border: 'none',
                    borderRadius: 8,
                    padding: '10px 6px',
                    background: 'transparent',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                    color: 'var(--text-primary, #0F172A)',
                    transition: 'background-color 0.12s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--os-glass-hover)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <OsAppIcon iconId={app.iconId} size={36} />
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
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                Tất cả ứng dụng theo phân nhóm
              </span>
              <button
                type="button"
                onClick={() => setViewAll(false)}
                style={{
                  height: 32,
                  padding: '4px 10px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color, #E2E8F0)',
                  background: 'var(--bg-surface, #FFFFFF)',
                  color: 'var(--text-primary, #0F172A)',
                  fontSize: 12.5,
                  cursor: 'pointer',
                }}
              >
                Quay lại
              </button>
            </div>

            {groupedApps.map((group) => (
              <div key={group.category} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', paddingLeft: 4 }}>
                  {group.category}
                </div>
                {group.items.map((app) => (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => {
                      openApp(app);
                      setStartMenuOpen(false);
                    }}
                    style={{
                      width: '100%',
                      border: 'none',
                      borderRadius: 7,
                      padding: '8px 10px',
                      background: 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--os-glass-hover)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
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

      {/* Footer Bar */}
      <div
        style={{
          padding: '10px 18px',
          borderTop: '1px solid var(--os-glass-border)',
          background: 'var(--bg-subtle, rgba(248, 250, 252, 0.7))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              background: 'var(--os-accent, #009688)',
              color: '#FFFFFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 13,
              flexShrink: 0,
            }}
          >
            <UserOutlined />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {userName}
            </div>
            <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)' }}>{userRoleLabel}</div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {filesApp && (
            <button
              type="button"
              title="Mở Tệp tin (This PC)"
              onClick={() => {
                openApp(filesApp);
                setStartMenuOpen(false);
              }}
              style={{
                height: 32,
                padding: '0 8px',
                borderRadius: 6,
                border: '1px solid var(--border-color, #E2E8F0)',
                background: 'var(--bg-surface, #FFFFFF)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                color: 'var(--text-primary, #0F172A)',
                fontSize: 12.5,
              }}
            >
              <OsAppIcon iconId="files" size={16} />
              <span>Tệp tin</span>
            </button>
          )}
          {settingsApp && (
            <button
              type="button"
              title="Mở Cài đặt hệ thống"
              onClick={() => {
                openApp(settingsApp);
                setStartMenuOpen(false);
              }}
              style={{
                height: 32,
                padding: '0 8px',
                borderRadius: 6,
                border: '1px solid var(--border-color, #E2E8F0)',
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
              padding: '0 8px',
              borderRadius: 6,
              border: '1px solid var(--border-color, #E2E8F0)',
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
            onClick={() => {
              setStartMenuOpen(false);
              onLogout();
            }}
            style={{
              height: 32,
              width: 32,
              borderRadius: 6,
              border: '1px solid var(--border-color, #E2E8F0)',
              background: 'var(--bg-surface, #FFFFFF)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#DC2626',
            }}
          >
            <LogoutOutlined />
          </button>
        </div>
      </div>
    </div>
  );
};
