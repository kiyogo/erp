import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  FolderOpenOutlined,
  ReloadOutlined,
  RightOutlined,
} from '@ant-design/icons';
import { Button, message } from '../../custom-ui';
import { filesApi, type DesktopContextResponse, type StoredFileNode } from '../../api/endpoints';
import { formatFileSize } from '../../utils/fileStorage';
import Files from '../../pages/Files';
import { OsFileIcon, inferOsFileIconKind } from '../osIcons';
import { DESKTOP_FILES_CHANGED_EVENT } from '../osDesktopFiles';

type ExplorerViewMode = 'this-pc' | 'drive' | 'recent';

export const OsFilesApp: React.FC = () => {
  const location = useLocation();
  const isEmployee = location.pathname.toLowerCase().startsWith('/employee/files');

  const [view, setView] = useState<ExplorerViewMode>('this-pc');
  const [selectedRootFolder, setSelectedRootFolder] = useState<{ id: string; name: string } | null>(null);
  const [rootNodes, setRootNodes] = useState<StoredFileNode[]>([]);
  const [desktopCtx, setDesktopCtx] = useState<DesktopContextResponse | null>(null);
  const [quota, setQuota] = useState<{ quotaGB: number | null; usedBytes: number; limited: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [rootLabel, setRootLabel] = useState('');

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const folderId = params.get('folderId');
    const folderName = params.get('folderName') || 'Thư mục';
    if (folderId) {
      setSelectedRootFolder({ id: folderId, name: folderName });
      setView('drive');
    }
  }, [location.search]);

  const openDriveRoot = () => {
    setSelectedRootFolder(null);
    setView('drive');
  };

  const openDesktopFolder = () => {
    if (!desktopCtx?.desktopFolderId) {
      openDriveRoot();
      return;
    }
    setSelectedRootFolder({ id: desktopCtx.desktopFolderId, name: 'Desktop' });
    setView('drive');
  };

  const openFolderDirectly = (folder: StoredFileNode) => {
    setSelectedRootFolder({ id: folder.id, name: folder.name });
    setView('drive');
  };

  const loadSummary = useCallback(async () => {
    setLoading(true);
    try {
      const [listRes, quotaRes, desktopRes] = await Promise.allSettled([
        filesApi.list(null, false, isEmployee),
        filesApi.getStorageQuota('me'),
        filesApi.getDesktopContext(),
      ]);
      if (listRes.status === 'fulfilled') {
        const list = Array.isArray(listRes.value?.data?.data) ? listRes.value.data.data : [];
        setRootNodes(list);
        setRootLabel(listRes.value?.data?.context?.rootLabel || '');
      }
      if (quotaRes.status === 'fulfilled' && quotaRes.value?.data) {
        setQuota(quotaRes.value.data);
      }
      if (desktopRes.status === 'fulfilled' && desktopRes.value?.data) {
        setDesktopCtx(desktopRes.value.data);
      }
    } catch {
      message.error('Không tải được thông tin ổ lưu trữ.');
    } finally {
      setLoading(false);
    }
  }, [isEmployee]);

  useEffect(() => {
    void loadSummary();
    const onDesktopChanged = () => void loadSummary();
    window.addEventListener(DESKTOP_FILES_CHANGED_EVENT, onDesktopChanged);
    return () => window.removeEventListener(DESKTOP_FILES_CHANGED_EVENT, onDesktopChanged);
  }, [loadSummary]);

  const stats = useMemo(() => {
    const folders = rootNodes.filter((n) => n.type === 'dir');
    const files = rootNodes.filter((n) => n.type === 'file');
    const docsCount = files.filter((f) => /\.(pdf|doc|docx|txt|rtf|md)$/i.test(f.name)).length;
    const sheetsCount = files.filter((f) => /\.(xls|xlsx|csv)$/i.test(f.name)).length;
    const mediaCount = files.filter((f) => /\.(png|jpe?g|gif|webp|svg|mp4|webm|mov)$/i.test(f.name)).length;
    const totalRootBytes = files.reduce((acc, f) => acc + (Number(f.sizeBytes) || 0), 0);
    const recentFiles = [...files]
      .sort((a, b) => String(b.modified || '').localeCompare(String(a.modified || '')))
      .slice(0, 12);

    return {
      folders,
      files,
      docsCount,
      sheetsCount,
      mediaCount,
      totalRootBytes,
      recentFiles,
    };
  }, [rootNodes]);

  const usedBytes = quota?.usedBytes ?? stats.totalRootBytes;
  const quotaBytes = quota?.limited && quota?.quotaGB ? quota.quotaGB * 1024 * 1024 * 1024 : null;
  const usagePercent = quotaBytes ? Math.min(100, Math.round((usedBytes / quotaBytes) * 1000) / 10) : 0;
  const usageBarColor = usagePercent >= 90 ? '#E11D48' : usagePercent >= 75 ? '#D97706' : 'var(--os-accent, #009688)';

  const driveName = isEmployee
    ? rootLabel || 'Kho lưu trữ cá nhân (C:)'
    : 'Ổ lưu trữ KIYOVN (C:)';

  return (
    <div className="kiyovn-thispc-shell">
      {/* Fluent 2 Mica Left Navigation Pane */}
      <aside className="kiyovn-thispc-sidebar">
        <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', padding: '2px 12px 4px 12px' }}>
          Truy cập nhanh
        </div>

        <button
          type="button"
          className={`kiyovn-thispc-nav-item ${view === 'this-pc' ? 'is-active' : ''}`}
          onClick={() => setView('this-pc')}
        >
          <OsFileIcon kind="this-pc" size={18} />
          <span>This PC</span>
        </button>

        {desktopCtx?.desktopFolderId && (
          <button
            type="button"
            className={`kiyovn-thispc-nav-item ${view === 'drive' && selectedRootFolder?.id === desktopCtx.desktopFolderId ? 'is-active' : ''}`}
            onClick={openDesktopFolder}
            title={desktopCtx.desktopPath}
          >
            <OsFileIcon kind="folder-desktop" size={18} />
            <span>Desktop</span>
          </button>
        )}

        <button
          type="button"
          className={`kiyovn-thispc-nav-item ${view === 'recent' ? 'is-active' : ''}`}
          onClick={() => setView('recent')}
        >
          <OsFileIcon kind="quick-access" size={18} />
          <span>Tệp gần đây</span>
        </button>

        <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '8px 10px' }} />

        <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', padding: '0 12px 4px 12px' }}>
          Ổ lưu trữ và Thư mục
        </div>

        <button
          type="button"
          className={`kiyovn-thispc-nav-item ${view === 'drive' && !selectedRootFolder ? 'is-active' : ''}`}
          onClick={openDriveRoot}
        >
          <OsFileIcon kind="drive" size={18} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {driveName}
          </span>
        </button>

        {stats.folders.slice(0, 16).map((folder) => (
          <button
            key={folder.id}
            type="button"
            className={`kiyovn-thispc-nav-item ${view === 'drive' && selectedRootFolder?.id === folder.id ? 'is-active' : ''}`}
            style={{ paddingLeft: 24 }}
            onClick={() => openFolderDirectly(folder)}
            title={folder.name}
          >
            <OsFileIcon kind={folder.isSystem ? 'folder-system' : 'folder'} size={16} />
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12.5 }}>
              {folder.name}
            </span>
          </button>
        ))}
      </aside>

      {/* Main Content Area (clean, zero redundant stacked toolbars) */}
      <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--bg-surface, #FFFFFF)' }}>
        {view === 'drive' ? (
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <Files initialFolder={selectedRootFolder} />
          </div>
        ) : (
          <div style={{ flex: 1, overflowY: 'auto', padding: '22px 26px', display: 'flex', flexDirection: 'column', gap: 22 }}>
            {/* Crisp Explorer Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <OsFileIcon kind={view === 'recent' ? 'quick-access' : 'this-pc'} size={34} />
                <div>
                  <div style={{ fontSize: 20, letterSpacing: '-0.015em', color: 'var(--text-primary, #0F172A)' }}>
                    {view === 'recent' ? 'Tệp gần đây' : 'This PC'}
                  </div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginTop: 1 }}>
                    {view === 'recent'
                      ? 'Các tệp mới cập nhật gần nhất tại thư mục gốc'
                      : 'Trung tâm quản lý ổ lưu trữ, thư mục và tệp tin hệ thống'}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Button icon={<ReloadOutlined />} onClick={() => void loadSummary()} loading={loading}>
                  Làm mới
                </Button>
                <Button
                  type="primary"
                  icon={<FolderOpenOutlined />}
                  onClick={openDriveRoot}
                  style={{ backgroundColor: 'var(--os-accent, #009688)', borderColor: 'var(--os-accent, #009688)', color: '#FFFFFF' }}
                >
                  Mở Ổ lưu trữ
                </Button>
              </div>
            </div>

            {view === 'this-pc' && (
              <>
                {/* Devices & Drives */}
                <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                    Thiết bị và ổ lưu trữ (1)
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(330px, 1fr))', gap: 14 }}>
                    <button
                      type="button"
                      className="kiyovn-thispc-drive-card"
                      onClick={openDriveRoot}
                      onDoubleClick={openDriveRoot}
                    >
                      <OsFileIcon kind="drive" size={48} />
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 7 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                          <span style={{ fontSize: 14.5, color: 'var(--text-primary, #0F172A)' }}>{driveName}</span>
                          <RightOutlined style={{ fontSize: 11, color: 'var(--text-muted, #94A3B8)' }} />
                        </div>
                        <div
                          style={{
                            width: '100%',
                            height: 8,
                            borderRadius: 99,
                            background: 'var(--border-color, #E2E8F0)',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              width: quotaBytes ? `${Math.max(usagePercent, usedBytes > 0 ? 4 : 0)}%` : usedBytes > 0 ? '26%' : '0%',
                              height: '100%',
                              borderRadius: 99,
                              background: usageBarColor,
                              transition: 'width 0.3s ease',
                            }}
                          />
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>
                          {quotaBytes
                            ? `Đã dùng ${formatFileSize(usedBytes)} / ${quota?.quotaGB} GB (${usagePercent}%)`
                            : `Đang lưu ${formatFileSize(usedBytes)} · Không giới hạn dung lượng`}
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
                          {stats.folders.length} thư mục · {stats.files.length} tệp tại thư mục gốc
                        </div>
                      </div>
                    </button>
                  </div>
                </section>

                {/* Libraries & Folders */}
                <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                    Thư mục và Nhóm tệp ({stats.folders.length + 3})
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 10 }}>
                    {desktopCtx?.desktopFolderId && (
                      <button type="button" className="kiyovn-thispc-folder-card" onClick={openDesktopFolder} title={desktopCtx.desktopPath}>
                        <OsFileIcon kind="folder-desktop" size={38} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>Desktop</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {desktopCtx.items.length} mục · {desktopCtx.desktopPath}
                          </div>
                        </div>
                      </button>
                    )}

                    <button type="button" className="kiyovn-thispc-folder-card" onClick={openDriveRoot}>
                      <OsFileIcon kind="folder-docs" size={38} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>Tài liệu văn phòng</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{stats.docsCount} tệp PDF / Word / Văn bản</div>
                      </div>
                    </button>

                    <button type="button" className="kiyovn-thispc-folder-card" onClick={openDriveRoot}>
                      <OsFileIcon kind="folder-sheets" size={38} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>Bảng tính và Báo cáo</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{stats.sheetsCount} tệp Excel / CSV</div>
                      </div>
                    </button>

                    <button type="button" className="kiyovn-thispc-folder-card" onClick={openDriveRoot}>
                      <OsFileIcon kind="folder-media" size={38} />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>Ảnh và Phương tiện</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)' }}>{stats.mediaCount} ảnh / video</div>
                      </div>
                    </button>

                    {stats.folders.map((folder) => (
                      <button
                        key={folder.id}
                        type="button"
                        className="kiyovn-thispc-folder-card"
                        onClick={() => openFolderDirectly(folder)}
                        title={folder.name}
                      >
                        <OsFileIcon kind={folder.isSystem ? 'folder-system' : 'folder'} size={38} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {folder.name}
                          </div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)' }}>
                            {folder.modified || 'Thư mục lưu trữ'}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              </>
            )}

            {/* Recent Files */}
            <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
                Tệp gần đây ({stats.recentFiles.length})
              </div>
              {stats.recentFiles.length === 0 ? (
                <div
                  style={{
                    padding: '28px 16px',
                    borderRadius: 10,
                    border: '1px solid var(--border-color, #E2E8F0)',
                    background: 'var(--bg-subtle, #F8FAFC)',
                    textAlign: 'center',
                    color: 'var(--text-muted, #64748B)',
                    fontSize: 13,
                  }}
                >
                  Chưa có tệp nào tại thư mục gốc. Nhấn Mở Ổ lưu trữ để duyệt thư mục con hoặc tải tệp lên.
                </div>
              ) : (
                <div
                  style={{
                    borderRadius: 10,
                    border: '1px solid var(--border-color, #E2E8F0)',
                    background: 'var(--bg-surface, #FFFFFF)',
                    overflow: 'hidden',
                  }}
                >
                  {stats.recentFiles.map((file, idx) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={openDriveRoot}
                      style={{
                        width: '100%',
                        border: 'none',
                        background: 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '10px 16px',
                        borderBottom: idx === stats.recentFiles.length - 1 ? 'none' : '1px solid var(--border-color, #E2E8F0)',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'var(--bg-subtle, #F8FAFC)';
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                        <OsFileIcon kind={inferOsFileIconKind(file.name, 'file', file.isSystem)} size={24} />
                        <span style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {file.name}
                        </span>
                      </div>
                      <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', flexShrink: 0 }}>
                        {formatFileSize(file.sizeBytes)}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', flexShrink: 0 }}>
                        {file.modified || '-'}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
