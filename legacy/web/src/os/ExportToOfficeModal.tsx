import React, { useCallback, useEffect, useState } from 'react';
import {
  DownloadOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
} from '@ant-design/icons';
import { Button, Input, Modal, message } from '../custom-ui';
import { filesApi, type DesktopContextResponse, type StoredFileNode } from '../api/endpoints';
import {
  registerExportInterceptor,
  saveBlobDirectlyToDevice,
} from '../utils/fileExporter';
import { formatFileSize } from '../utils/fileStorage';
import { ADMIN_OS_APPS, EMPLOYEE_OS_APPS } from './osApps';
import { OsFileIcon, inferOsFileIconKind } from './osIcons';
import { notifyDesktopFilesChanged } from './osDesktopFiles';
import { useOsStore } from './osStore';
import { dispatchOfficeOpenFile, type OfficeOpenFilePayload } from './office/officeFormats';
import { OsOfficeApp } from './office/OsOfficeApp';

interface ExportToOfficeModalProps {
  isEmployeePortal: boolean;
}

interface PendingExportItem {
  filename: string;
  blob: Blob;
}

export const ExportToOfficeModal: React.FC<ExportToOfficeModalProps> = ({ isEmployeePortal }) => {
  const [pending, setPending] = useState<PendingExportItem | null>(null);
  const [fileNameInput, setFileNameInput] = useState('');
  const [desktopCtx, setDesktopCtx] = useState<DesktopContextResponse | null>(null);
  const [trail, setTrail] = useState<Array<{ id: string | null; name: string }>>([]);
  const [folders, setFolders] = useState<StoredFileNode[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);

  // Classic Web inline Office modal fallback (when user is not in Web OS shell mode)
  const [classicOfficePayload, setClassicOfficePayload] = useState<OfficeOpenFilePayload | null>(null);

  const loadFolderChildren = useCallback(async (parentId: string | null) => {
    setLoadingFolders(true);
    try {
      const res = await filesApi.list(parentId, false, isEmployeePortal);
      setFolders((res?.data?.data || []).filter((n) => n.type === 'dir'));
    } catch {
      setFolders([]);
    } finally {
      setLoadingFolders(false);
    }
  }, [isEmployeePortal]);

  const initFolderPicker = useCallback(async () => {
    try {
      const deskRes = await filesApi.getDesktopContext();
      const ctx = deskRes?.data || null;
      setDesktopCtx(ctx);
      if (ctx?.desktopFolderId) {
        setTrail([
          { id: null, name: 'This PC' },
          { id: ctx.desktopFolderId, name: ctx.desktopPath || 'System/Desktop' },
        ]);
        await loadFolderChildren(ctx.desktopFolderId);
        return;
      }
    } catch {
      // Fallback to root folder
    }
    setTrail([{ id: null, name: 'This PC' }]);
    await loadFolderChildren(null);
  }, [loadFolderChildren]);

  // Register global export interceptor across the entire web app
  useEffect(() => {
    registerExportInterceptor(({ filename, blob }) => {
      setPending({ filename, blob });
      setFileNameInput(filename);
      setNewFolderName('');
      void initFolderPicker();
      return true;
    });
    return () => {
      registerExportInterceptor(null);
    };
  }, [initFolderPicker]);

  const handleCreateSubfolder = async () => {
    const clean = newFolderName.trim();
    if (!clean) return;
    const currentParentId = trail[trail.length - 1]?.id || null;
    setCreatingFolder(true);
    try {
      await filesApi.createFolder(clean, currentParentId, 'export');
      setNewFolderName('');
      await loadFolderChildren(currentParentId);
      notifyDesktopFilesChanged();
      message.success(`Đã tạo thư mục "${clean}".`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể tạo thư mục mới.');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleSaveAndOpenInOffice = async () => {
    if (!pending) return;
    const finalName = fileNameInput.trim() || pending.filename;
    const currentCrumb = trail[trail.length - 1];
    const targetParentId = currentCrumb?.id || desktopCtx?.desktopFolderId || null;
    const targetFolderPath = currentCrumb?.name || desktopCtx?.desktopPath || 'System/Desktop';

    setSaving(true);
    try {
      const uploaded = await filesApi.upload(pending.blob, finalName, targetParentId, 'export');
      const savedNode = uploaded?.data?.file;
      notifyDesktopFilesChanged();

      const officePayload: OfficeOpenFilePayload = {
        fileId: savedNode?.id || null,
        fileName: savedNode?.name || finalName,
        folderId: targetParentId,
        folderPath: targetFolderPath,
        blob: pending.blob,
      };

      setPending(null);
      message.success(`Đã lưu "${officePayload.fileName}" vào ${targetFolderPath} và đang mở trong KIYOVN Office.`);

      const storeState = useOsStore.getState();
      if (storeState.preferences.shellMode === 'os') {
        const officeApp = isEmployeePortal
          ? EMPLOYEE_OS_APPS.find((a) => a.id === 'emp-office')
          : ADMIN_OS_APPS.find((a) => a.id === 'office');
        if (officeApp) {
          dispatchOfficeOpenFile(officePayload);
          storeState.openApp(
            officeApp,
            savedNode?.id
              ? `${officeApp.defaultPath}?fileId=${encodeURIComponent(savedNode.id)}&fileName=${encodeURIComponent(officePayload.fileName)}`
              : officeApp.defaultPath,
          );
          return;
        }
      }

      // Classic web fallback: open Office in spacious modal so user still views/edits before downloading
      setClassicOfficePayload(officePayload);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được tệp xuất vào thư mục đã chọn.');
    } finally {
      setSaving(false);
    }
  };

  const handleDirectDeviceDownload = () => {
    if (!pending) return;
    const finalName = fileNameInput.trim() || pending.filename;
    saveBlobDirectlyToDevice(finalName, pending.blob);
    setPending(null);
    message.success(`Đang tải trực tiếp "${finalName}" về máy.`);
  };

  return (
    <>
      <Modal
        open={Boolean(pending)}
        title="Chọn thư mục lưu tệp xuất và mở bằng KIYOVN Office"
        width={660}
        onCancel={() => setPending(null)}
        footer={
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <Button icon={<DownloadOutlined />} onClick={handleDirectDeviceDownload}>
              Tải trực tiếp về máy
            </Button>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button onClick={() => setPending(null)}>Hủy</Button>
              <Button
                type="primary"
                icon={<FolderOpenOutlined />}
                loading={saving}
                onClick={() => void handleSaveAndOpenInOffice()}
              >
                Lưu và Mở bằng Office
              </Button>
            </div>
          </div>
        }
      >
        {pending && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <OsFileIcon kind={inferOsFileIconKind(fileNameInput || pending.filename, 'file')} size={34} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
                  Tệp sẽ được lưu vào thư mục bên dưới, sau đó mở ngay trong KIYOVN Office để xem, chỉnh sửa và tải về máy.
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                  Dung lượng tệp: {formatFileSize(pending.blob.size)}
                </div>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 6 }}>
                Tên tệp xuất
              </div>
              <Input
                value={fileNameInput}
                onChange={(e) => setFileNameInput(e.target.value)}
                placeholder="Nhập tên tệp..."
              />
            </div>

            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', fontSize: 12.5 }}>
                  {trail.map((crumb, idx) => (
                    <React.Fragment key={`${crumb.id || 'root'}-${idx}`}>
                      {idx > 0 && <span style={{ color: 'var(--text-muted, #94A3B8)' }}>/</span>}
                      <button
                        type="button"
                        onClick={() => {
                          const sliced = trail.slice(0, idx + 1);
                          setTrail(sliced);
                          void loadFolderChildren(crumb.id);
                        }}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: idx === trail.length - 1 ? '#009688' : 'var(--text-secondary, #475569)',
                          cursor: 'pointer',
                          padding: '2px 4px',
                          fontSize: 12.5,
                        }}
                      >
                        {crumb.name}
                      </button>
                    </React.Fragment>
                  ))}
                </div>

                {desktopCtx?.desktopFolderId && (
                  <Button
                    onClick={() => {
                      setTrail([
                        { id: null, name: 'This PC' },
                        { id: desktopCtx.desktopFolderId, name: desktopCtx.desktopPath || 'System/Desktop' },
                      ]);
                      void loadFolderChildren(desktopCtx.desktopFolderId);
                    }}
                  >
                    Chọn Desktop
                  </Button>
                )}
              </div>

              <div
                style={{
                  border: '1px solid var(--border-color, #E2E8F0)',
                  borderRadius: 6,
                  maxHeight: 210,
                  overflowY: 'auto',
                  padding: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                {loadingFolders ? (
                  <div style={{ padding: 14, textAlign: 'center', fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                    Đang tải thư mục...
                  </div>
                ) : folders.length === 0 ? (
                  <div style={{ padding: 14, textAlign: 'center', fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                    Không có thư mục con. Tệp sẽ được lưu ngay tại vị trí hiện tại.
                  </div>
                ) : (
                  folders.map((dir) => (
                    <button
                      key={dir.id}
                      type="button"
                      onClick={() => {
                        setTrail((prev) => [...prev, { id: dir.id, name: dir.name }]);
                        void loadFolderChildren(dir.id);
                      }}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: 'none',
                        background: 'transparent',
                        cursor: 'pointer',
                        textAlign: 'left',
                        color: 'var(--text-primary, #0F172A)',
                        fontSize: 13.5,
                      }}
                    >
                      <OsFileIcon kind="folder" size={20} />
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {dir.name}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <Input
                placeholder="Tạo nhanh thư mục con mới..."
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onPressEnter={() => void handleCreateSubfolder()}
              />
              <Button
                icon={<FolderAddOutlined />}
                loading={creatingFolder}
                disabled={!newFolderName.trim()}
                onClick={() => void handleCreateSubfolder()}
              >
                Tạo thư mục
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Classic Web Office Viewer Modal */}
      <Modal
        open={Boolean(classicOfficePayload)}
        title={classicOfficePayload ? `KIYOVN Office - ${classicOfficePayload.fileName}` : 'KIYOVN Office'}
        width={1200}
        onCancel={() => setClassicOfficePayload(null)}
        footer={null}
      >
        {classicOfficePayload && (
          <div style={{ height: '74vh', minHeight: 520, overflow: 'hidden', borderRadius: 6, border: '1px solid var(--border-color, #E2E8F0)' }}>
            <OsOfficeApp initialPayload={classicOfficePayload} />
          </div>
        )}
      </Modal>
    </>
  );
};
