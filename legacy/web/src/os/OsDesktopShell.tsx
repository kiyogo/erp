import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftOutlined,
  BgColorsOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownOutlined,
  DownloadOutlined,
  EditOutlined,
  FileAddOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  HomeOutlined,
  InfoCircleOutlined,
  LayoutOutlined,
  LogoutOutlined,
  MenuOutlined,
  ReloadOutlined,
  RightOutlined,
  ScissorOutlined,
  SettingOutlined,
  SnippetsOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Button, Input, Modal, message } from '../custom-ui';
import {
  PortalContainerContext,
  setActiveOsWindowPortalTarget,
  clearActiveOsWindowPortalTarget,
} from '../custom-ui/portalContext';
import { filesApi, type DesktopContextResponse, type StoredFileNode } from '../api/endpoints';
import { useAuth } from '../context/AuthContext';
import { useAppearanceSettings } from '../hooks/useAppearanceSettings';
import { formatFileSize } from '../utils/fileStorage';
import { OsAppIcon, OsFileIcon, inferOsFileIconKind } from './osIcons';
import { OsSidebarSvgIcon } from './osSidebarIcons';
import {
  findOsAppForPath,
  getAppSidebarMenuItems,
  getAvailableOsApps,
  type OsAppDefinition,
} from './osApps';
import type { MenuItem } from '../types/menu';
import {
  applyOsAccentToDocument,
  resolveOsLayout,
  useOsStore,
  type OsSnapZone,
} from './osStore';
import {
  DESKTOP_FILES_CHANGED_EVENT,
  createStarterOfficeBlob,
  isOfficeEditableFile,
  normalizeNewFileName,
  notifyDesktopFilesChanged,
  type OfficeNewFileKind,
} from './osDesktopFiles';
import { dispatchOfficeOpenFile } from './office/officeFormats';
import { getWallpaperPreset } from './osWallpapers';
import { OsWindow } from './OsWindow';
import { OsStartMenu } from './OsStartMenu';
import { OsTaskbar } from './OsTaskbar';
import { WindowRouterHost } from './WindowRouterHost';

interface OsDesktopShellProps {
  isEmployeePortal: boolean;
  isAdmin: boolean;
  delegatedPermissions?: Record<string, any> | null;
  initialPath: string;
  onOuterNavigate: (path: string) => void;
  onLogout: () => void;
  filesRenderer?: React.ReactNode;
  settingsRenderer?: React.ReactNode;
}

const MOBILE_BREAKPOINT = 992;

type DesktopContextState =
  | { kind: 'desktop'; x: number; y: number }
  | { kind: 'node'; x: number; y: number; node: StoredFileNode }
  | { kind: 'app'; x: number; y: number; app: OsAppDefinition };

type DesktopClipboard = {
  mode: 'copy' | 'cut';
  nodes: StoredFileNode[];
};

type CreateDialogState =
  | { kind: 'folder'; title: string; defaultName: string }
  | { kind: OfficeNewFileKind; title: string; defaultName: string };

function getSnapPreviewBox(snap: OsSnapZone): React.CSSProperties {
  const halfH = 'calc((100vh - 64px) / 2 - 4px)';
  const fullH = 'calc(100vh - 64px)';
  switch (snap) {
    case 'left':
      return { left: 8, top: 8, width: 'calc(50vw - 12px)', height: fullH };
    case 'right':
      return { left: 'calc(50vw + 4px)', top: 8, width: 'calc(50vw - 12px)', height: fullH };
    case 'left-wide':
      return { left: 8, top: 8, width: 'calc(66vw - 12px)', height: fullH };
    case 'right-narrow':
      return { left: 'calc(66vw + 4px)', top: 8, width: 'calc(34vw - 12px)', height: fullH };
    case 'top-left':
      return { left: 8, top: 8, width: 'calc(50vw - 12px)', height: halfH };
    case 'top-right':
      return { left: 'calc(50vw + 4px)', top: 8, width: 'calc(50vw - 12px)', height: halfH };
    case 'bottom-left':
      return { left: 8, top: 'calc((100vh - 64px) / 2 + 12px)', width: 'calc(50vw - 12px)', height: halfH };
    case 'bottom-right':
      return { left: 'calc(50vw + 4px)', top: 'calc((100vh - 64px) / 2 + 12px)', width: 'calc(50vw - 12px)', height: halfH };
    case 'full':
    default:
      return { left: 8, top: 8, width: 'calc(100vw - 16px)', height: fullH };
  }
}

export const OsDesktopShell: React.FC<OsDesktopShellProps> = ({
  isEmployeePortal,
  isAdmin,
  delegatedPermissions,
  initialPath,
  onOuterNavigate,
  onLogout,
  filesRenderer,
  settingsRenderer,
}) => {
  const { user } = useAuth();
  const { settings } = useAppearanceSettings();
  const windows = useOsStore((s) => s.windows);
  const activeWindowId = useOsStore((s) => s.activeWindowId);
  const selectedDesktopIconId = useOsStore((s) => s.selectedDesktopIconId);
  const snapPreview = useOsStore((s) => s.snapPreview);
  const taskViewOpen = useOsStore((s) => s.taskViewOpen);
  const preferences = useOsStore((s) => s.preferences);

  const openApp = useOsStore((s) => s.openApp);
  const focusWindow = useOsStore((s) => s.focusWindow);
  const requestCloseWindow = useOsStore((s) => s.requestCloseWindow);
  const closeAllFlyouts = useOsStore((s) => s.closeAllFlyouts);
  const toggleTaskView = useOsStore((s) => s.toggleTaskView);
  const setTaskViewOpen = useOsStore((s) => s.setTaskViewOpen);
  const setSelectedDesktopIconId = useOsStore((s) => s.setSelectedDesktopIconId);
  const updatePreferences = useOsStore((s) => s.updatePreferences);
  const syncPreferencesFromStorage = useOsStore((s) => s.syncPreferencesFromStorage);

  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.innerWidth <= MOBILE_BREAKPOINT,
  );
  const [mobileOpenApp, setMobileOpenApp] = useState<{ app: OsAppDefinition; path: string; history: string[] } | null>(null);
  const [mobilePortalEl, setMobilePortalEl] = useState<HTMLDivElement | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useEffect(() => {
    if (mobileOpenApp && mobilePortalEl) {
      setActiveOsWindowPortalTarget(mobilePortalEl);
    }
    return () => {
      if (mobilePortalEl) clearActiveOsWindowPortalTarget(mobilePortalEl);
    };
  }, [mobileOpenApp, mobilePortalEl]);
  const [mobileExpandedGroups, setMobileExpandedGroups] = useState<Record<string, boolean>>({});
  const [contextMenu, setContextMenu] = useState<DesktopContextState | null>(null);
  const [newSubmenuOpen, setNewSubmenuOpen] = useState(false);
  const [sortMode, setSortMode] = useState<'default' | 'name' | 'type'>('default');
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Real persistent System/Desktop storage state
  const [desktopCtx, setDesktopCtx] = useState<DesktopContextResponse | null>(null);
  const [clipboard, setClipboard] = useState<DesktopClipboard | null>(null);
  const [draggingExternalFiles, setDraggingExternalFiles] = useState(false);
  const [dragHoverFolderId, setDragHoverFolderId] = useState<string | null>(null);

  // Dialogs: Create, Rename, Properties, Delete Confirm
  const [createDialog, setCreateDialog] = useState<CreateDialogState | null>(null);
  const [createInputValue, setCreateInputValue] = useState('');
  const [createBusy, setCreateBusy] = useState(false);

  const [renameNode, setRenameNode] = useState<StoredFileNode | null>(null);
  const [renameInputValue, setRenameInputValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);

  const [propertiesNode, setPropertiesNode] = useState<StoredFileNode | null>(null);
  const [deleteNodes, setDeleteNodes] = useState<StoredFileNode[] | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const layout = resolveOsLayout(
    narrow,
    Boolean(mobileOpenApp),
    Boolean(windows.length || createDialog || renameNode || propertiesNode || deleteNodes),
  );

  const uploadInputRef = useRef<HTMLInputElement>(null);
  const iconButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dragDepthRef = useRef(0);
  const initializedRef = useRef(false);

  const availableApps = useMemo(
    () => getAvailableOsApps(isEmployeePortal, delegatedPermissions),
    [isEmployeePortal, delegatedPermissions],
  );

  const filesApp = useMemo(() => availableApps.find((a) => a.customChrome === 'files'), [availableApps]);
  const officeApp = useMemo(() => availableApps.find((a) => a.id === 'office' || a.id === 'emp-office'), [availableApps]);
  const settingsApp = useMemo(() => availableApps.find((a) => a.customChrome === 'settings'), [availableApps]);

  const loadDesktopFiles = useCallback(async () => {
    try {
      const res = await filesApi.getDesktopContext();
      if (res?.data) {
        setDesktopCtx(res.data);
      }
    } catch {
      // Desktop files remain empty if API is temporarily unavailable
    }
  }, []);

  useEffect(() => {
    void loadDesktopFiles();
    const onRefresh = () => void loadDesktopFiles();
    window.addEventListener(DESKTOP_FILES_CHANGED_EVENT, onRefresh);
    return () => window.removeEventListener(DESKTOP_FILES_CHANGED_EVENT, onRefresh);
  }, [loadDesktopFiles]);

  const desktopApps = useMemo(() => {
    const visible = availableApps.filter((a) => a.showOnDesktop);
    if (sortMode === 'name') {
      return [...visible].sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    }
    return visible;
  }, [availableApps, sortMode]);

  const desktopNodes = useMemo(() => {
    const items = desktopCtx?.items ? [...desktopCtx.items] : [];
    if (sortMode === 'name') {
      return items.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    if (sortMode === 'type') {
      return items.sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        const extA = a.name.split('.').pop()?.toLowerCase() || '';
        const extB = b.name.split('.').pop()?.toLowerCase() || '';
        return extA.localeCompare(extB) || a.name.localeCompare(b.name, 'vi');
      });
    }
    return items.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name, 'vi');
    });
  }, [desktopCtx, sortMode]);

  useEffect(() => {
    applyOsAccentToDocument(preferences.accentColor);
  }, [preferences.accentColor]);

  useEffect(() => {
    const onPrefsSync = () => syncPreferencesFromStorage();
    window.addEventListener('storage', onPrefsSync);
    window.addEventListener('kiyovn-os-prefs-updated', onPrefsSync);
    return () => {
      window.removeEventListener('storage', onPrefsSync);
      window.removeEventListener('kiyovn-os-prefs-updated', onPrefsSync);
    };
  }, [syncPreferencesFromStorage]);

  useEffect(() => {
    const handleResize = () => setNarrow(window.innerWidth <= MOBILE_BREAKPOINT);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const openDesktopNode = useCallback(
    async (node: StoredFileNode) => {
      if (node.type === 'dir') {
        if (filesApp) {
          openApp(
            filesApp,
            `${filesApp.defaultPath}?folderId=${encodeURIComponent(node.id)}&folderName=${encodeURIComponent(node.name)}`,
          );
        }
        return;
      }

      if (isOfficeEditableFile(node.name) && officeApp) {
        dispatchOfficeOpenFile({
          fileId: node.id,
          fileName: node.name,
          folderId: desktopCtx?.desktopFolderId || null,
          folderPath: desktopCtx?.desktopPath || 'System/Desktop',
        });
        openApp(
          officeApp,
          `${officeApp.defaultPath}?fileId=${encodeURIComponent(node.id)}&fileName=${encodeURIComponent(node.name)}`,
        );
        return;
      }

      if (filesApp && desktopCtx?.desktopFolderId) {
        openApp(
          filesApp,
          `${filesApp.defaultPath}?folderId=${encodeURIComponent(desktopCtx.desktopFolderId)}&folderName=${encodeURIComponent('Desktop')}`,
        );
      }
    },
    [desktopCtx, filesApp, officeApp, openApp],
  );

  const handleDownloadNode = useCallback(async (node: StoredFileNode) => {
    if (node.type === 'dir') {
      message.info('Vui lòng mở thư mục để tải từng tệp bên trong.');
      return;
    }
    try {
      const res = await filesApi.download(node.id);
      const blob = res.data instanceof Blob ? res.data : new Blob([res.data as any]);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = node.name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      message.error(`Không tải xuống được tệp ${node.name}.`);
    }
  }, []);

  const handlePasteClipboard = useCallback(async () => {
    if (!clipboard || !clipboard.nodes.length || !desktopCtx?.desktopFolderId) return;
    try {
      for (const node of clipboard.nodes) {
        if (clipboard.mode === 'cut') {
          await filesApi.move(node.id, desktopCtx.desktopFolderId);
        } else {
          await filesApi.copy(node.id, desktopCtx.desktopFolderId);
        }
      }
      if (clipboard.mode === 'cut') setClipboard(null);
      message.success(
        clipboard.mode === 'cut'
          ? `Đã di chuyển ${clipboard.nodes.length} mục lên Desktop.`
          : `Đã sao chép ${clipboard.nodes.length} mục lên Desktop.`,
      );
      notifyDesktopFilesChanged();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể dán mục đã chọn.');
    }
  }, [clipboard, desktopCtx]);

  const handleUploadFilesToDesktop = useCallback(
    async (fileList: FileList | File[]) => {
      if (!desktopCtx?.desktopFolderId) {
        message.error('Chưa khởi tạo thư mục Desktop.');
        return;
      }
      const files = Array.from(fileList);
      if (!files.length) return;
      let okCount = 0;
      for (const file of files) {
        try {
          await filesApi.upload(file, file.name, desktopCtx.desktopFolderId, 'desktop');
          okCount += 1;
        } catch (err: any) {
          message.error(`Lỗi tải tệp ${file.name}: ${err?.response?.data?.message || 'Thất bại'}`);
        }
      }
      if (okCount > 0) {
        message.success(`Đã lưu ${okCount} tệp vào ${desktopCtx.desktopPath}.`);
        notifyDesktopFilesChanged();
      }
    },
    [desktopCtx],
  );

  // Full Windows 11 Desktop & Shell Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable ||
          Boolean(target.closest('.kiyovn-os-window')) ||
          Boolean(target.closest('.ant-modal')));

      if (e.key === 'Escape') {
        closeAllFlyouts();
        setContextMenu(null);
        setNewSubmenuOpen(false);
        return;
      }
      if (e.altKey && (e.key === 'w' || e.key === 'W')) {
        e.preventDefault();
        toggleTaskView();
        return;
      }
      if (inEditable) return;

      const selectedFileNodes = desktopNodes.filter((n) => selectedIds.includes(`node:${n.id}`));

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds([
          ...desktopApps.map((a) => `app:${a.id}`),
          ...desktopNodes.map((n) => `node:${n.id}`),
        ]);
        return;
      }

      if (e.key === 'F2' && selectedFileNodes.length === 1) {
        e.preventDefault();
        setRenameNode(selectedFileNodes[0]);
        setRenameInputValue(selectedFileNodes[0].name);
        return;
      }

      if (e.key === 'Delete' && selectedFileNodes.length > 0) {
        e.preventDefault();
        setDeleteNodes(selectedFileNodes);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && selectedFileNodes.length > 0) {
        e.preventDefault();
        setClipboard({ mode: 'copy', nodes: selectedFileNodes });
        message.success(`Đã sao chép ${selectedFileNodes.length} mục.`);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x' && selectedFileNodes.length > 0) {
        e.preventDefault();
        setClipboard({ mode: 'cut', nodes: selectedFileNodes });
        message.success(`Đã cắt ${selectedFileNodes.length} mục.`);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v' && clipboard) {
        e.preventDefault();
        void handlePasteClipboard();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    clipboard,
    closeAllFlyouts,
    desktopApps,
    desktopNodes,
    handlePasteClipboard,
    selectedIds,
    toggleTaskView,
  ]);

  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    const clean = initialPath.replace(/\/+$/, '') || '/';
    const isLandingDesktop =
      clean === '/' ||
      clean === '/admin' ||
      clean === '/admin/dashboard' ||
      clean === '/employee' ||
      clean === '/employee/home';
    if (!isLandingDesktop) {
      const target = findOsAppForPath(clean, availableApps);
      if (target) {
        if (layout === 'mobile') {
          setMobileOpenApp({ app: target, path: initialPath, history: [initialPath] });
        } else {
          openApp(target, initialPath);
        }
      }
    }
  }, [availableApps, initialPath, layout, openApp]);

  const activePreset = useMemo(() => getWallpaperPreset(preferences.wallpaperId), [preferences.wallpaperId]);
  const isSystemDark =
    settings.theme === 'dark' ||
    (settings.theme === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  const effectivePreset =
    isSystemDark && preferences.wallpaperId === 'kiyovn-bloom-light'
      ? getWallpaperPreset('kiyovn-bloom-dark')
      : activePreset;

  const wallpaperStyle = useMemo((): React.CSSProperties => {
    const blurFilter = preferences.wallpaperBlur > 0 ? `blur(${preferences.wallpaperBlur}px)` : undefined;
    if (preferences.customWallpaperUrl) {
      return {
        backgroundImage: `url("${preferences.customWallpaperUrl.replace(/"/g, '\\"')}")`,
        backgroundSize: preferences.wallpaperFit === 'center' ? 'auto' : preferences.wallpaperFit,
        backgroundPosition: 'center',
        backgroundColor: isSystemDark ? '#0D1117' : '#DCE8F5',
        filter: blurFilter,
        transform: preferences.wallpaperBlur > 0 ? 'scale(1.04)' : undefined,
      };
    }
    return {
      backgroundColor: effectivePreset.background,
      backgroundImage: effectivePreset.backgroundImage,
      backgroundSize: 'cover',
      backgroundPosition: 'center',
      filter: blurFilter,
      transform: preferences.wallpaperBlur > 0 ? 'scale(1.04)' : undefined,
    };
  }, [preferences.customWallpaperUrl, preferences.wallpaperFit, preferences.wallpaperBlur, effectivePreset, isSystemDark]);

  const iconGlyphSize =
    preferences.desktopIconSize === 'small' ? 32 : preferences.desktopIconSize === 'large' ? 48 : 40;

  const userName = user?.name || user?.email || (isAdmin ? 'Quản trị viên' : 'Nhân viên');
  const userRoleLabel = isAdmin ? 'Quản trị hệ thống' : 'Cổng nhân viên';

  const openCreateDialog = (kind: 'folder' | OfficeNewFileKind) => {
    setContextMenu(null);
    setNewSubmenuOpen(false);
    if (kind === 'folder') {
      setCreateDialog({ kind: 'folder', title: 'Tạo thư mục mới trên Desktop', defaultName: 'Thư mục mới' });
      setCreateInputValue('Thư mục mới');
      return;
    }
    const labels: Record<OfficeNewFileKind, { title: string; defaultName: string }> = {
      docx: { title: 'Tạo tài liệu Word mới (.docx)', defaultName: 'Tai_lieu_moi.docx' },
      xlsx: { title: 'Tạo bảng tính Excel mới (.xlsx)', defaultName: 'Bang_tinh_moi.xlsx' },
      pptx: { title: 'Tạo bản trình chiếu mới (.pptx)', defaultName: 'Trinh_chieu_moi.pptx' },
      md: { title: 'Tạo tài liệu Markdown mới (.md)', defaultName: 'Ghi_chu.md' },
      txt: { title: 'Tạo tệp văn bản mới (.txt)', defaultName: 'Van_ban_moi.txt' },
    };
    setCreateDialog({ kind, ...labels[kind] });
    setCreateInputValue(labels[kind].defaultName);
  };

  const handleConfirmCreate = async () => {
    if (!createDialog || !desktopCtx?.desktopFolderId) return;
    const rawName = createInputValue.trim();
    if (!rawName) {
      message.warning('Vui lòng nhập tên hợp lệ.');
      return;
    }
    setCreateBusy(true);
    try {
      if (createDialog.kind === 'folder') {
        await filesApi.createFolder(rawName, desktopCtx.desktopFolderId, 'desktop');
        message.success(`Đã tạo thư mục "${rawName}" tại ${desktopCtx.desktopPath}.`);
      } else {
        const { blob, extension } = createStarterOfficeBlob(createDialog.kind, rawName.replace(/\.[^.]+$/, ''));
        const finalName = normalizeNewFileName(rawName, extension);
        const uploaded = await filesApi.upload(blob, finalName, desktopCtx.desktopFolderId, 'desktop');
        message.success(`Đã tạo tệp "${finalName}" tại ${desktopCtx.desktopPath}.`);
        if (uploaded?.data?.file && officeApp && isOfficeEditableFile(finalName)) {
          dispatchOfficeOpenFile({
            fileId: uploaded.data.file.id,
            fileName: finalName,
            folderId: desktopCtx.desktopFolderId,
            folderPath: desktopCtx.desktopPath,
            blob,
          });
          openApp(
            officeApp,
            `${officeApp.defaultPath}?fileId=${encodeURIComponent(uploaded.data.file.id)}&fileName=${encodeURIComponent(finalName)}`,
          );
        }
      }
      setCreateDialog(null);
      notifyDesktopFilesChanged();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể tạo mục mới trên Desktop.');
    } finally {
      setCreateBusy(false);
    }
  };

  const handleConfirmRename = async () => {
    if (!renameNode) return;
    const nextName = renameInputValue.trim();
    if (!nextName || nextName === renameNode.name) {
      setRenameNode(null);
      return;
    }
    setRenameBusy(true);
    try {
      await filesApi.update(renameNode.id, nextName);
      message.success(`Đã đổi tên thành "${nextName}".`);
      setRenameNode(null);
      notifyDesktopFilesChanged();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không đổi được tên.');
    } finally {
      setRenameBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteNodes || !deleteNodes.length) return;
    setDeleteBusy(true);
    try {
      for (const n of deleteNodes) {
        await filesApi.remove(n.id);
      }
      message.success(`Đã xóa ${deleteNodes.length} mục khỏi Desktop.`);
      setDeleteNodes(null);
      setSelectedIds([]);
      notifyDesktopFilesChanged();
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không xóa được mục đã chọn.');
    } finally {
      setDeleteBusy(false);
    }
  };

  // Windows 11 Desktop Rubber-Band Selection across ALL apps + real Desktop files/folders
  const handleDesktopPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('.kiyovn-os-desktop-icon') || target.closest('.kiyovn-os-window')) return;

    setSelectedDesktopIconId(null);
    setSelectedIds([]);
    const startX = e.clientX;
    const startY = e.clientY;
    let active = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!active && Math.hypot(dx, dy) < 6) return;
      active = true;

      const left = Math.min(startX, ev.clientX);
      const top = Math.min(startY, ev.clientY);
      const width = Math.abs(dx);
      const height = Math.abs(dy);
      setMarquee({ left, top, width, height });

      const hitIds: string[] = [];
      for (const [key, el] of Object.entries(iconButtonRefs.current)) {
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.right >= left && r.left <= left + width && r.bottom >= top && r.top <= top + height) {
          hitIds.push(key);
        }
      }
      setSelectedIds(hitIds);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setMarquee(null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (layout === 'mobile') {
    const mobileSidebarItems = mobileOpenApp
      ? getAppSidebarMenuItems(mobileOpenApp.app, isEmployeePortal, delegatedPermissions)
      : [];
    const hasMobileLeftMenu = Boolean(
      mobileOpenApp && (mobileSidebarItems.length > 0 || mobileOpenApp.app.id === 'ai'),
    );

    const openMobileApp = (app: OsAppDefinition, path?: string) => {
      const targetPath = path || app.defaultPath;
      setMobileSidebarOpen(false);
      setMobileOpenApp({ app, path: targetPath, history: [targetPath] });
    };

    const navigateMobileApp = (nextPath: string) => {
      setMobileSidebarOpen(false);
      setMobileOpenApp((prev) => {
        if (!prev) return null;
        if (prev.path === nextPath) return prev;
        return { ...prev, path: nextPath, history: [...prev.history, nextPath] };
      });
    };

    const handleMobileBack = () => {
      if (mobileSidebarOpen) {
        setMobileSidebarOpen(false);
        return;
      }
      if (!mobileOpenApp) return;
      if (mobileOpenApp.history.length > 1) {
        const nextHistory = mobileOpenApp.history.slice(0, -1);
        setMobileOpenApp({
          ...mobileOpenApp,
          path: nextHistory[nextHistory.length - 1],
          history: nextHistory,
        });
      } else {
        setMobileOpenApp(null);
      }
    };

    const handleMobileHome = () => {
      setMobileSidebarOpen(false);
      setMobileOpenApp(null);
    };

    const handleMobileLeftMenu = () => {
      if (!mobileOpenApp) return;
      if (mobileOpenApp.app.id === 'ai') {
        window.dispatchEvent(new CustomEvent('kiyovn:vico-toggle-sidebar'));
        return;
      }
      if (mobileSidebarItems.length > 0) {
        setMobileSidebarOpen((v) => !v);
      }
    };

    const renderMobileMenuTree = (items: MenuItem[], depth = 0): React.ReactNode => (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {items.map((item) => {
          const hasChildren = Boolean(item.children && item.children.length > 0);
          const cleanPath = (mobileOpenApp?.path || '').split('?')[0];
          const isActive = Boolean(item.path && cleanPath === item.path);
          const isOpen = mobileExpandedGroups[item.id] ?? true;
          return (
            <div key={item.id}>
              <button
                type="button"
                className={`kiyovn-os-app-sidebar-item ${isActive ? 'is-active' : ''}`}
                style={{ paddingLeft: 12 + depth * 14, width: '100%' }}
                onClick={() => {
                  if (hasChildren && !item.path) {
                    setMobileExpandedGroups((prev) => ({ ...prev, [item.id]: !isOpen }));
                  } else if (item.path) {
                    navigateMobileApp(item.path);
                  }
                }}
              >
                <OsSidebarSvgIcon id={item.id} path={item.path} title={item.title} size={depth === 0 ? 16 : 15} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, textAlign: 'left' }}>
                  {item.title}
                </span>
                {hasChildren && (
                  <span style={{ fontSize: 10, opacity: 0.65 }}>
                    {isOpen ? <DownOutlined /> : <RightOutlined />}
                  </span>
                )}
              </button>
              {hasChildren && isOpen && renderMobileMenuTree(item.children!, depth + 1)}
            </div>
          );
        })}
      </div>
    );

    return (
      <div className={`kiyovn-os-root ${effectivePreset.tone === 'dark' || isSystemDark ? 'is-dark-wallpaper' : ''}`}>
        <div className="kiyovn-os-wallpaper" style={wallpaperStyle} />
        <div className="kiyovn-os-wallpaper-scrim" />
        <div className="kiyovn-os-mobile-shell">
          <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {mobileOpenApp ? (
              <div style={{ display: 'flex', flexDirection: 'column', height: '100%', background: 'var(--bg-page, #F8FAFC)', position: 'relative' }}>
                <div
                  style={{
                    height: 44,
                    padding: '0 12px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    background: 'var(--bg-surface, #FFFFFF)',
                    borderBottom: '1px solid var(--border-color, #E2E8F0)',
                    flexShrink: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                    <OsAppIcon iconId={mobileOpenApp.app.iconId} size={22} />
                    <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {mobileOpenApp.app.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Đóng ứng dụng"
                    onClick={handleMobileHome}
                    style={{
                      height: 32,
                      width: 32,
                      borderRadius: 6,
                      border: 'none',
                      background: 'transparent',
                      color: 'var(--text-muted, #64748B)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <CloseOutlined />
                  </button>
                </div>

                <div
                  className={mobileOpenApp.app.customChrome ? '' : 'kiyovn-main-content'}
                  style={{ flex: 1, minHeight: 0, overflow: mobileOpenApp.app.customChrome ? 'hidden' : 'auto', position: 'relative' }}
                >
                  <PortalContainerContext.Provider value={mobilePortalEl}>
                    <WindowRouterHost
                      windowId={`mobile_${mobileOpenApp.app.id}`}
                      app={mobileOpenApp.app}
                      currentPath={mobileOpenApp.path}
                      availableApps={availableApps}
                      onOuterNavigate={onOuterNavigate}
                      filesRenderer={filesRenderer}
                      settingsRenderer={settingsRenderer}
                    />
                  </PortalContainerContext.Provider>
                </div>
                <div ref={setMobilePortalEl} className="kiyovn-os-window-portal-layer" />

                {/* Slide-over Left Sidebar Drawer for Mobile App */}
                {mobileSidebarOpen && mobileSidebarItems.length > 0 && (
                  <div
                    className="kiyovn-os-mobile-drawer-backdrop"
                    onClick={() => setMobileSidebarOpen(false)}
                  >
                    <aside
                      className="kiyovn-os-mobile-drawer"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div
                        style={{
                          height: 44,
                          padding: '0 12px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          borderBottom: '1px solid var(--border-color, #E2E8F0)',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <OsAppIcon iconId={mobileOpenApp.app.iconId} size={20} />
                          <span style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>{mobileOpenApp.app.title}</span>
                        </div>
                        <button
                          type="button"
                          aria-label="Đóng menu"
                          onClick={() => setMobileSidebarOpen(false)}
                          style={{
                            width: 32,
                            height: 32,
                            border: 'none',
                            borderRadius: 6,
                            background: 'transparent',
                            color: 'var(--text-muted, #64748B)',
                            cursor: 'pointer',
                          }}
                        >
                          <CloseOutlined />
                        </button>
                      </div>
                      <div style={{ flex: 1, overflowY: 'auto', padding: '10px 8px' }}>
                        {renderMobileMenuTree(mobileSidebarItems)}
                      </div>
                    </aside>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div
                  style={{
                    padding: '12px 14px 6px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexShrink: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <OsAppIcon iconId="kiyovn" size={24} />
                    <span
                      style={{
                        fontSize: 15,
                        color: '#FFFFFF',
                        textShadow: '0 1px 3px rgba(0, 0, 0, 0.85), 0 0 2px rgba(0, 0, 0, 0.7)',
                      }}
                    >
                      KIYOVN
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => updatePreferences({ shellMode: 'classic' })}
                      style={{
                        height: 32,
                        padding: '0 10px',
                        borderRadius: 6,
                        border: '1px solid var(--os-glass-border)',
                        background: 'var(--os-acrylic-bg)',
                        backdropFilter: 'blur(16px)',
                        color: 'var(--text-primary, #111827)',
                        fontSize: 12,
                        cursor: 'pointer',
                      }}
                    >
                      Web cổ điển
                    </button>
                    <button
                      type="button"
                      onClick={onLogout}
                      aria-label="Đăng xuất"
                      style={{
                        height: 32,
                        width: 32,
                        borderRadius: 6,
                        border: '1px solid var(--os-glass-border)',
                        background: 'var(--os-acrylic-bg)',
                        backdropFilter: 'blur(16px)',
                        color: '#C42B1C',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        cursor: 'pointer',
                      }}
                    >
                      <LogoutOutlined />
                    </button>
                  </div>
                </div>

                <div className="kiyovn-os-mobile-grid">
                  {availableApps.map((app) => (
                    <button
                      key={app.id}
                      type="button"
                      className="kiyovn-os-desktop-icon"
                      onClick={() => openMobileApp(app)}
                    >
                      <OsAppIcon iconId={app.iconId} size={44} />
                      <span className="kiyovn-os-desktop-label">{app.title}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Mobile 3-Button Bottom Navigation Bar: Left = App Menu, Center = Home, Right = Back */}
          <nav className="kiyovn-os-mobile-nav-bar" aria-label="Điều hướng điện thoại">
            <button
              type="button"
              className={`kiyovn-os-mobile-nav-btn ${mobileSidebarOpen ? 'is-active' : ''}`}
              aria-label="Mở menu ứng dụng"
              title="Mở menu cột bên trái"
              disabled={!hasMobileLeftMenu}
              onClick={handleMobileLeftMenu}
            >
              <MenuOutlined />
            </button>
            <button
              type="button"
              className="kiyovn-os-mobile-nav-btn is-home"
              aria-label="Về màn hình chính"
              title="Về màn hình chính"
              onClick={handleMobileHome}
            >
              <HomeOutlined />
            </button>
            <button
              type="button"
              className="kiyovn-os-mobile-nav-btn"
              aria-label="Quay lại"
              title="Quay lại"
              disabled={!mobileOpenApp}
              onClick={handleMobileBack}
            >
              <ArrowLeftOutlined />
            </button>
          </nav>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`kiyovn-os-root ${effectivePreset.tone === 'dark' || isSystemDark ? 'is-dark-wallpaper' : ''}`}
      onPointerDown={() => {
        closeAllFlyouts();
        setContextMenu(null);
        setNewSubmenuOpen(false);
      }}
    >
      {/* Hidden upload input for Desktop file upload */}
      <input
        ref={uploadInputRef}
        type="file"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files?.length) {
            void handleUploadFilesToDesktop(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* Authentic Windows 11 Full-Bleed Wallpaper */}
      <div className="kiyovn-os-wallpaper" style={wallpaperStyle} />
      <div className="kiyovn-os-wallpaper-scrim" />

      {/* Full Windows 11 Desktop (Apps + Real Persistent System/Desktop Folders & Files + Drag-Drop) */}
      <main
        className="kiyovn-os-desktop"
        onPointerDown={handleDesktopPointerDown}
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            dragDepthRef.current += 1;
            setDraggingExternalFiles(true);
          }
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
          }
        }}
        onDragLeave={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
            if (dragDepthRef.current === 0) setDraggingExternalFiles(false);
          }
        }}
        onDrop={(e) => {
          if (e.dataTransfer.files?.length) {
            e.preventDefault();
            dragDepthRef.current = 0;
            setDraggingExternalFiles(false);
            void handleUploadFilesToDesktop(e.dataTransfer.files);
          }
        }}
        onContextMenu={(e) => {
          if ((e.target as HTMLElement).closest('.kiyovn-os-window')) return;
          if ((e.target as HTMLElement).closest('.kiyovn-os-desktop-icon')) return;
          e.preventDefault();
          closeAllFlyouts();
          setNewSubmenuOpen(false);
          const clampedX = Math.min(e.clientX, window.innerWidth - 260);
          const clampedY = Math.min(e.clientY, window.innerHeight - 380);
          setContextMenu({ kind: 'desktop', x: Math.max(8, clampedX), y: Math.max(8, clampedY) });
        }}
      >
        {draggingExternalFiles && (
          <div
            style={{
              position: 'absolute',
              inset: 16,
              zIndex: 80,
              borderRadius: 12,
              border: '2px dashed rgba(255, 255, 255, 0.85)',
              background: 'rgba(0, 150, 136, 0.28)',
              backdropFilter: 'blur(12px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              pointerEvents: 'none',
              color: '#FFFFFF',
            }}
          >
            <UploadOutlined style={{ fontSize: 38 }} />
            <div style={{ fontSize: 16 }}>Thả tệp vào đây để lưu lên Desktop</div>
            <div style={{ fontSize: 12.5, opacity: 0.9 }}>
              {desktopCtx?.desktopPath || '/System/Desktop'}
            </div>
          </div>
        )}

        {preferences.showDesktopIcons && (
          <div className={`kiyovn-os-icon-grid is-${preferences.desktopIconSize}`}>
            {/* Built-in OS Apps */}
            {desktopApps.map((app) => {
              const key = `app:${app.id}`;
              const isSelected = selectedDesktopIconId === app.id || selectedIds.includes(key);
              return (
                <button
                  key={key}
                  ref={(el) => {
                    iconButtonRefs.current[key] = el;
                  }}
                  type="button"
                  className={`kiyovn-os-desktop-icon ${isSelected ? 'is-selected' : ''}`}
                  title={`${app.title} - Nhấp đúp để mở`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setContextMenu(null);
                    if (e.ctrlKey || e.metaKey) {
                      setSelectedIds((prev) =>
                        prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key],
                      );
                    } else {
                      setSelectedDesktopIconId(app.id);
                      setSelectedIds([key]);
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    openApp(app);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    closeAllFlyouts();
                    setSelectedDesktopIconId(app.id);
                    setSelectedIds([key]);
                    setContextMenu({
                      kind: 'app',
                      app,
                      x: Math.min(e.clientX, window.innerWidth - 240),
                      y: Math.min(e.clientY, window.innerHeight - 160),
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      openApp(app);
                    }
                  }}
                >
                  <OsAppIcon iconId={app.iconId} size={iconGlyphSize} />
                  <span className="kiyovn-os-desktop-label">{app.title}</span>
                </button>
              );
            })}

            {/* Real Persistent System/Desktop Folders & Files */}
            {desktopNodes.map((node) => {
              const key = `node:${node.id}`;
              const isSelected = selectedIds.includes(key);
              const isCut = clipboard?.mode === 'cut' && clipboard.nodes.some((n) => n.id === node.id);
              const isDropTarget = dragHoverFolderId === node.id;

              return (
                <button
                  key={key}
                  ref={(el) => {
                    iconButtonRefs.current[key] = el;
                  }}
                  type="button"
                  draggable
                  className={`kiyovn-os-desktop-icon ${isSelected ? 'is-selected' : ''}`}
                  style={{
                    opacity: isCut ? 0.52 : 1,
                    outline: isDropTarget ? '1px dashed rgba(255,255,255,0.9)' : undefined,
                    background: isDropTarget ? 'rgba(0, 150, 136, 0.35)' : undefined,
                  }}
                  title={`${node.name} - ${desktopCtx?.desktopPath || '/System/Desktop'}`}
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/x-kiyovn-desktop-node', node.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (node.type === 'dir' && e.dataTransfer.types.includes('application/x-kiyovn-desktop-node')) {
                      e.preventDefault();
                      setDragHoverFolderId(node.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragHoverFolderId === node.id) setDragHoverFolderId(null);
                  }}
                  onDrop={(e) => {
                    const sourceId = e.dataTransfer.getData('application/x-kiyovn-desktop-node');
                    setDragHoverFolderId(null);
                    if (node.type === 'dir' && sourceId && sourceId !== node.id) {
                      e.preventDefault();
                      e.stopPropagation();
                      void filesApi
                        .move(sourceId, node.id)
                        .then(() => {
                          message.success(`Đã di chuyển vào thư mục "${node.name}".`);
                          notifyDesktopFilesChanged();
                        })
                        .catch((err: any) => {
                          message.error(err?.response?.data?.message || 'Không di chuyển được tệp.');
                        });
                    }
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setContextMenu(null);
                    setSelectedDesktopIconId(null);
                    if (e.ctrlKey || e.metaKey) {
                      setSelectedIds((prev) =>
                        prev.includes(key) ? prev.filter((id) => id !== key) : [...prev, key],
                      );
                    } else {
                      setSelectedIds([key]);
                    }
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    void openDesktopNode(node);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    closeAllFlyouts();
                    if (!selectedIds.includes(key)) {
                      setSelectedIds([key]);
                    }
                    setContextMenu({
                      kind: 'node',
                      node,
                      x: Math.min(e.clientX, window.innerWidth - 245),
                      y: Math.min(e.clientY, window.innerHeight - 310),
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void openDesktopNode(node);
                    }
                  }}
                >
                  <OsFileIcon kind={inferOsFileIconKind(node.name, node.type, node.isSystem)} size={iconGlyphSize} />
                  <span className="kiyovn-os-desktop-label">{node.name}</span>
                </button>
              );
            })}
          </div>
        )}

        {marquee && (
          <div
            className="kiyovn-os-marquee"
            style={{
              left: marquee.left,
              top: marquee.top,
              width: marquee.width,
              height: marquee.height,
            }}
          />
        )}
      </main>

      {/* Snap Preview Overlay (All 9 Windows 11 Zones) */}
      {snapPreview && (
        <div
          className="kiyovn-os-snap-preview"
          style={getSnapPreviewBox(snapPreview)}
        />
      )}

      {/* Open Windows 11 Application Windows */}
      {windows.map((win) => {
        const app = availableApps.find((a) => a.id === win.appId);
        if (!app) return null;
        return (
          <OsWindow
            key={win.id}
            win={win}
            compact={layout === 'compact'}
            app={app}
            isFocused={win.id === activeWindowId}
            isEmployeePortal={isEmployeePortal}
            delegatedPermissions={delegatedPermissions}
            availableApps={availableApps}
            onOuterNavigate={onOuterNavigate}
            filesRenderer={filesRenderer}
            settingsRenderer={settingsRenderer}
          />
        );
      })}

      {/* Windows 11 Task View Overview Overlay */}
      {taskViewOpen && (
        <div
          className="kiyovn-os-taskview-backdrop"
          onPointerDown={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) setTaskViewOpen(false);
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', maxWidth: 1200, width: '100%', margin: '0 auto' }}>
            <div>
              <div style={{ fontSize: 18, color: '#FFFFFF' }}>
                Cửa sổ đang mở
              </div>
              <div style={{ fontSize: 12.5, color: 'rgba(255, 255, 255, 0.78)', marginTop: 2 }}>
                Chọn cửa sổ để chuyển nhanh hoặc nhấn Esc để quay lại màn hình chính
              </div>
            </div>
            <button
              type="button"
              onClick={() => setTaskViewOpen(false)}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 6,
                border: '1px solid rgba(255, 255, 255, 0.25)',
                background: 'rgba(255, 255, 255, 0.14)',
                color: '#FFFFFF',
                cursor: 'pointer',
                fontSize: 13,
              }}
            >
              Đóng
            </button>
          </div>

          {windows.filter((w) => w.animPhase !== 'closing').length === 0 ? (
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'rgba(255, 255, 255, 0.85)', fontSize: 14 }}>
              Chưa có cửa sổ ứng dụng nào đang mở. Nhấp đúp biểu tượng trên màn hình để bắt đầu.
            </div>
          ) : (
            <div
              style={{
                maxWidth: 1200,
                width: '100%',
                margin: '0 auto',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                gap: 18,
              }}
            >
              {windows
                .filter((w) => w.animPhase !== 'closing')
                .map((win) => (
                  <div
                    key={win.id}
                    className="kiyovn-os-taskview-card"
                    onClick={() => focusWindow(win.id)}
                  >
                    <div
                      style={{
                        height: 36,
                        padding: '0 10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        borderBottom: '1px solid var(--os-glass-border)',
                        background: 'var(--os-mica-sidebar)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                        <OsAppIcon iconId={win.iconId} size={18} />
                        <span style={{ fontSize: 12.5, color: 'var(--text-primary, #111827)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {win.title}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Đóng ${win.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          requestCloseWindow(win.id);
                        }}
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 4,
                          border: 'none',
                          background: 'transparent',
                          color: 'var(--text-secondary, #475569)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <CloseOutlined style={{ fontSize: 11 }} />
                      </button>
                    </div>
                    <div
                      style={{
                        height: 142,
                        padding: 16,
                        background: 'var(--bg-surface, #FFFFFF)',
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 10,
                        textAlign: 'center',
                      }}
                    >
                      <OsAppIcon iconId={win.iconId} size={46} />
                      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {win.state === 'minimized' ? 'Đang thu nhỏ dưới thanh tác vụ' : win.currentPath}
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* Windows 11 Context Menu: Empty Desktop */}
      {contextMenu?.kind === 'desktop' && (
        <div
          className="kiyovn-os-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              const order = ['small', 'medium', 'large'] as const;
              const nextIdx = (order.indexOf(preferences.desktopIconSize) + 1) % order.length;
              updatePreferences({ desktopIconSize: order[nextIdx] });
              setContextMenu(null);
            }}
          >
            <span>Chế độ xem ({preferences.desktopIconSize === 'small' ? 'Nhỏ' : preferences.desktopIconSize === 'large' ? 'Lớn' : 'Vừa'})</span>
          </button>

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              const modes: Array<'default' | 'name' | 'type'> = ['default', 'name', 'type'];
              setSortMode(modes[(modes.indexOf(sortMode) + 1) % modes.length]);
              setContextMenu(null);
            }}
          >
            <span>Sắp xếp ({sortMode === 'name' ? 'Theo tên' : sortMode === 'type' ? 'Theo loại' : 'Mặc định'})</span>
          </button>

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setContextMenu(null);
              void loadDesktopFiles();
              message.success('Đã làm mới màn hình Desktop.');
            }}
          >
            <span>Làm mới</span>
            <ReloadOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>

          <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '3px 6px' }} />

          {/* Windows 11 "New" Submenu */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => setNewSubmenuOpen((v) => !v)}
              onMouseEnter={() => setNewSubmenuOpen(true)}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <FileAddOutlined style={{ fontSize: 13 }} />
                <span>Mới (Tạo thư mục và tệp)</span>
              </span>
              <RightOutlined style={{ fontSize: 10, opacity: 0.65 }} />
            </button>

            {newSubmenuOpen && (
              <div
                className="kiyovn-os-context-menu"
                style={{
                  position: 'absolute',
                  top: -4,
                  left: contextMenu.x + 480 > window.innerWidth ? -236 : 'calc(100% + 4px)',
                  minWidth: 230,
                }}
              >
                <button type="button" className="kiyovn-os-context-item" onClick={() => openCreateDialog('folder')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <OsFileIcon kind="folder" size={16} />
                    <span>Thư mục mới</span>
                  </span>
                  <FolderAddOutlined style={{ fontSize: 12, opacity: 0.6 }} />
                </button>
                <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '3px 6px' }} />
                <button type="button" className="kiyovn-os-context-item" onClick={() => openCreateDialog('docx')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <OsAppIcon iconId="word" size={16} />
                    <span>Tài liệu Word (.docx)</span>
                  </span>
                </button>
                <button type="button" className="kiyovn-os-context-item" onClick={() => openCreateDialog('xlsx')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <OsAppIcon iconId="excel" size={16} />
                    <span>Bảng tính Excel (.xlsx)</span>
                  </span>
                </button>
                <button type="button" className="kiyovn-os-context-item" onClick={() => openCreateDialog('pptx')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <OsAppIcon iconId="slides" size={16} />
                    <span>Bản trình chiếu (.pptx)</span>
                  </span>
                </button>
                <button type="button" className="kiyovn-os-context-item" onClick={() => openCreateDialog('txt')}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                    <OsFileIcon kind="file" size={16} />
                    <span>Tệp văn bản (.txt)</span>
                  </span>
                </button>
              </div>
            )}
          </div>

          {clipboard && (
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => {
                setContextMenu(null);
                void handlePasteClipboard();
              }}
            >
              <span>Dán ({clipboard.nodes.length} mục)</span>
              <SnippetsOutlined style={{ fontSize: 12, opacity: 0.7 }} />
            </button>
          )}

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setContextMenu(null);
              uploadInputRef.current?.click();
            }}
          >
            <span>Tải tệp từ máy lên Desktop</span>
            <UploadOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>

          {filesApp && desktopCtx?.desktopFolderId && (
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => {
                setContextMenu(null);
                openApp(
                  filesApp,
                  `${filesApp.defaultPath}?folderId=${encodeURIComponent(desktopCtx.desktopFolderId)}&folderName=${encodeURIComponent('Desktop')}`,
                );
              }}
            >
              <span>Mở thư mục Desktop trong This PC</span>
              <FolderOpenOutlined style={{ fontSize: 12, opacity: 0.7 }} />
            </button>
          )}

          <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '3px 6px' }} />

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              updatePreferences({ showDesktopIcons: !preferences.showDesktopIcons });
              setContextMenu(null);
            }}
          >
            <span>{preferences.showDesktopIcons ? 'Ẩn biểu tượng màn hình' : 'Hiện biểu tượng màn hình'}</span>
          </button>

          {settingsApp && (
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => {
                setContextMenu(null);
                openApp(settingsApp, `${settingsApp.defaultPath}?section=personalization`);
              }}
            >
              <span>Cá nhân hóa (Đổi hình nền)</span>
              <BgColorsOutlined style={{ fontSize: 12, opacity: 0.7 }} />
            </button>
          )}
          {settingsApp && (
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => {
                setContextMenu(null);
                openApp(settingsApp);
              }}
            >
              <span>Cài đặt hiển thị</span>
              <SettingOutlined style={{ fontSize: 12, opacity: 0.7 }} />
            </button>
          )}
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setContextMenu(null);
              updatePreferences({ shellMode: 'classic' });
            }}
          >
            <span>Chuyển sang giao diện Web cổ điển</span>
            <LayoutOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>
        </div>
      )}

      {/* Windows 11 Context Menu: Desktop App Icon */}
      {contextMenu?.kind === 'app' && (
        <div
          className="kiyovn-os-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              openApp(contextMenu.app);
              setContextMenu(null);
            }}
          >
            <span>Mở {contextMenu.app.title}</span>
            <FolderOpenOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              openApp(contextMenu.app, undefined, { maximize: true });
              setContextMenu(null);
            }}
          >
            <span>Mở toàn màn hình</span>
          </button>
        </div>
      )}

      {/* Windows 11 Context Menu: Real Desktop File / Folder */}
      {contextMenu?.kind === 'node' && (
        <div
          className="kiyovn-os-context-menu"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              const target = contextMenu.node;
              setContextMenu(null);
              void openDesktopNode(target);
            }}
          >
            <span>{contextMenu.node.type === 'dir' ? 'Mở thư mục' : isOfficeEditableFile(contextMenu.node.name) ? 'Mở bằng KIYOVN Office' : 'Mở tệp'}</span>
            <FolderOpenOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setRenameNode(contextMenu.node);
              setRenameInputValue(contextMenu.node.name);
              setContextMenu(null);
            }}
          >
            <span>Đổi tên (F2)</span>
            <EditOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>

          <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '3px 6px' }} />

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setClipboard({ mode: 'cut', nodes: [contextMenu.node] });
              setContextMenu(null);
              message.success(`Đã cắt "${contextMenu.node.name}".`);
            }}
          >
            <span>Cắt (Ctrl+X)</span>
            <ScissorOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setClipboard({ mode: 'copy', nodes: [contextMenu.node] });
              setContextMenu(null);
              message.success(`Đã sao chép "${contextMenu.node.name}".`);
            }}
          >
            <span>Sao chép (Ctrl+C)</span>
            <CopyOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>

          {contextMenu.node.type === 'file' && (
            <button
              type="button"
              className="kiyovn-os-context-item"
              onClick={() => {
                const target = contextMenu.node;
                setContextMenu(null);
                void handleDownloadNode(target);
              }}
            >
              <span>Tải xuống máy</span>
              <DownloadOutlined style={{ fontSize: 12, opacity: 0.7 }} />
            </button>
          )}

          <div style={{ height: 1, background: 'var(--os-glass-border)', margin: '3px 6px' }} />

          <button
            type="button"
            className="kiyovn-os-context-item"
            style={{ color: '#DC2626' }}
            onClick={() => {
              setDeleteNodes([contextMenu.node]);
              setContextMenu(null);
            }}
          >
            <span>Xóa (Delete)</span>
            <DeleteOutlined style={{ fontSize: 12 }} />
          </button>

          <button
            type="button"
            className="kiyovn-os-context-item"
            onClick={() => {
              setPropertiesNode(contextMenu.node);
              setContextMenu(null);
            }}
          >
            <span>Thuộc tính</span>
            <InfoCircleOutlined style={{ fontSize: 12, opacity: 0.7 }} />
          </button>
        </div>
      )}

      {/* Modal: Create New Desktop Folder / Office File */}
      <Modal
        open={Boolean(createDialog)}
        title={createDialog?.title || 'Tạo mới'}
        onCancel={() => setCreateDialog(null)}
        footer={null}
        width={460}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
            Vị trí lưu: {desktopCtx?.desktopPath || '/System/Desktop'}
          </div>
          <Input
            autoFocus
            value={createInputValue}
            onChange={(e) => setCreateInputValue(e.target.value)}
            placeholder="Nhập tên thư mục hoặc tên tệp..."
            onPressEnter={() => void handleConfirmCreate()}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setCreateDialog(null)}>Hủy</Button>
            <Button
              type="primary"
              loading={createBusy}
              style={{ backgroundColor: 'var(--os-accent, #009688)', borderColor: 'var(--os-accent, #009688)', color: '#FFFFFF' }}
              onClick={() => void handleConfirmCreate()}
            >
              Tạo mới
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Rename Desktop Item */}
      <Modal
        open={Boolean(renameNode)}
        title="Đổi tên mục trên Desktop"
        onCancel={() => setRenameNode(null)}
        footer={null}
        width={440}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Input
            autoFocus
            value={renameInputValue}
            onChange={(e) => setRenameInputValue(e.target.value)}
            placeholder="Nhập tên mới..."
            onPressEnter={() => void handleConfirmRename()}
          />
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setRenameNode(null)}>Hủy</Button>
            <Button
              type="primary"
              loading={renameBusy}
              style={{ backgroundColor: 'var(--os-accent, #009688)', borderColor: 'var(--os-accent, #009688)', color: '#FFFFFF' }}
              onClick={() => void handleConfirmRename()}
            >
              Lưu tên mới
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Confirm Delete Desktop Items */}
      <Modal
        open={Boolean(deleteNodes && deleteNodes.length > 0)}
        title="Xác nhận xóa mục trên Desktop"
        onCancel={() => setDeleteNodes(null)}
        footer={null}
        width={440}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)' }}>
            Bạn có chắc chắn muốn xóa{' '}
            {deleteNodes?.length === 1 ? `"${deleteNodes[0].name}"` : `${deleteNodes?.length || 0} mục đã chọn`}{' '}
            khỏi {desktopCtx?.desktopPath || '/System/Desktop'}?
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setDeleteNodes(null)}>Hủy</Button>
            <Button danger type="primary" loading={deleteBusy} onClick={() => void handleConfirmDelete()}>
              Xóa
            </Button>
          </div>
        </div>
      </Modal>

      {/* Modal: Windows 11 Item Properties */}
      <Modal
        open={Boolean(propertiesNode)}
        title={`Thuộc tính: ${propertiesNode?.name || ''}`}
        onCancel={() => setPropertiesNode(null)}
        footer={null}
        width={480}
      >
        {propertiesNode && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <OsFileIcon kind={inferOsFileIconKind(propertiesNode.name, propertiesNode.type, propertiesNode.isSystem)} size={42} />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 15, color: 'var(--text-primary, #0F172A)', wordBreak: 'break-word' }}>
                  {propertiesNode.name}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)' }}>
                  {propertiesNode.type === 'dir' ? 'Thư mục tệp' : propertiesNode.mime || 'Tệp tin hệ thống'}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '120px 1fr', gap: '8px 12px', fontSize: 13 }}>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Đường dẫn</span>
              <span style={{ color: 'var(--text-primary, #0F172A)', wordBreak: 'break-all' }}>
                {desktopCtx?.desktopPath || '/System/Desktop'}/{propertiesNode.name}
              </span>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Kích thước</span>
              <span style={{ color: 'var(--text-primary, #0F172A)' }}>
                {propertiesNode.type === 'dir' ? 'Thư mục' : formatFileSize(propertiesNode.sizeBytes)}
              </span>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Cập nhật</span>
              <span style={{ color: 'var(--text-primary, #0F172A)' }}>{propertiesNode.modified || '-'}</span>
              <span style={{ color: 'var(--text-muted, #64748B)' }}>Người sở hữu</span>
              <span style={{ color: 'var(--text-primary, #0F172A)' }}>{propertiesNode.owner || userName}</span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button onClick={() => setPropertiesNode(null)}>Đóng</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Windows 11 Start Menu */}
      <OsStartMenu
        apps={availableApps}
        isEmployeePortal={isEmployeePortal}
        delegatedPermissions={delegatedPermissions}
        userName={userName}
        userRoleLabel={userRoleLabel}
        onLogout={onLogout}
      />

      {/* Exact Windows 11 48px Taskbar */}
      <OsTaskbar apps={availableApps} isEmployeePortal={isEmployeePortal} />
    </div>
  );
};
