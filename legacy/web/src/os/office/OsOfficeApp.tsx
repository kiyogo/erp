import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  CloseOutlined,
  DownloadOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  HomeOutlined,
  PlusOutlined,
  ReloadOutlined,
  SaveOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { Button, Input, Modal, message } from '../../custom-ui';
import { useAuth } from '../../context/AuthContext';
import { filesApi, type DesktopContextResponse, type StoredFileNode } from '../../api/endpoints';
import { generateValidDocxBlob, saveBlobDirectlyToDevice } from '../../utils/fileExporter';
import { formatFileSize } from '../../utils/fileStorage';
import { OsAppIcon, OsFileIcon, inferOsFileIconKind } from '../osIcons';
import { isOfficeEditableFile, notifyDesktopFilesChanged } from '../osDesktopFiles';
import {
  OFFICE_OPEN_FILE_EVENT,
  consumePendingOfficeFile,
  inferOfficeDocKind,
  nextSlideId,
  parsePptxBlobToSlides,
  serializeSlidesToPptxBlob,
  type OfficeDocKind,
  type OfficeOpenFilePayload,
  type OfficeSlideItem,
} from './officeFormats';
import {
  createGenOfficeHost,
  type GenOfficeAppType,
  type GenOfficeHostController,
} from './genOfficeHost';
import { OfficeSlidesEditor } from './OfficeSlidesEditor';
import { OfficeAiSidePanel } from './OfficeAiSidePanel';

interface OfficeTab {
  id: string;
  fileId: string | null;
  folderId: string | null;
  folderPath: string;
  fileName: string;
  kind: OfficeDocKind;
  genOfficeApp: GenOfficeAppType | null;
  hostReady: boolean;
  dirty: boolean;
  loading: boolean;
  slides: OfficeSlideItem[];
}

interface PendingSaveIntent {
  kind: 'save' | 'save-as' | 'download';
  resolve: (blob: Blob | null) => void;
}

interface GenOfficeClientBridge {
  triggerSave?: (saveAs?: boolean) => void;
  pushTheme?: (theme: 'light' | 'dark') => void;
}

let officeTabSeq = 0;
function nextTabId(): string {
  officeTabSeq += 1;
  return `office_tab_${officeTabSeq}`;
}

function mapDocKindToGenOfficeApp(kind: OfficeDocKind): GenOfficeAppType | null {
  switch (kind) {
    case 'word':
      return 'docs';
    case 'excel':
      return 'sheets';
    case 'pdf':
      return 'pdf';
    case 'markdown':
    case 'text':
      return 'markdown';
    case 'html':
      return 'html';
    case 'whiteboard':
      return 'whiteboard';
    case 'slides':
      return null;
    default:
      return 'markdown';
  }
}

function getCurrentUiTheme(): 'light' | 'dark' {
  if (typeof document !== 'undefined' && document.documentElement.classList.contains('theme-dark')) {
    return 'dark';
  }
  return 'light';
}

interface OsOfficeAppProps {
  initialPayload?: OfficeOpenFilePayload | null;
}

export const OsOfficeApp: React.FC<OsOfficeAppProps> = ({ initialPayload }) => {
  const location = useLocation();
  const { user } = useAuth();
  const [tabs, setTabs] = useState<OfficeTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('hub');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // ERP Storage context for Hub recent files and Save-As picker
  const [desktopCtx, setDesktopCtx] = useState<DesktopContextResponse | null>(null);
  const [recentFiles, setRecentFiles] = useState<StoredFileNode[]>([]);
  const [hubLoading, setHubLoading] = useState(false);

  // Save-As Folder Picker modal state
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsTargetTabId, setSaveAsTargetTabId] = useState<string | null>(null);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveAsTrail, setSaveAsTrail] = useState<Array<{ id: string | null; name: string }>>([]);
  const [saveAsFolders, setSaveAsFolders] = useState<StoredFileNode[]>([]);
  const [saveAsLoadingFolders, setSaveAsLoadingFolders] = useState(false);
  const [newSubfolderName, setNewSubfolderName] = useState('');
  const [creatingSubfolder, setCreatingSubfolder] = useState(false);

  const localUploadRef = useRef<HTMLInputElement>(null);
  const handledUrlSearchRef = useRef<string>('');
  const tabsRef = useRef<OfficeTab[]>([]);
  tabsRef.current = tabs;

  const hostsRef = useRef<Map<string, GenOfficeHostController>>(new Map());
  const iframeRefs = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const latestBlobsRef = useRef<Map<string, Blob>>(new Map());
  const pendingIntentRef = useRef<Map<string, PendingSaveIntent>>(new Map());
  const authorNameRef = useRef<string>('KIYOVN');
  authorNameRef.current = user?.name || user?.email || 'KIYOVN';

  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) || null, [tabs, activeTabId]);

  const updateTab = useCallback((tabId: string, updater: (t: OfficeTab) => OfficeTab) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
  }, []);

  const loadHubFiles = useCallback(async () => {
    setHubLoading(true);
    try {
      const [deskRes, rootRes] = await Promise.all([
        filesApi.getDesktopContext().catch(() => null),
        filesApi.list(null, false, false).catch(() => null),
      ]);
      const ctx = deskRes?.data || null;
      if (ctx) setDesktopCtx(ctx);

      const combined: StoredFileNode[] = [];
      const seen = new Set<string>();
      for (const node of [...(ctx?.items || []), ...(rootRes?.data?.data || [])]) {
        if (node.type === 'file' && isOfficeEditableFile(node.name) && !seen.has(node.id)) {
          seen.add(node.id);
          combined.push(node);
        }
      }
      setRecentFiles(combined.slice(0, 24));
    } finally {
      setHubLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHubFiles();
  }, [loadHubFiles]);

  // Sync KIYOVN Light/Dark theme changes into all open GenOffice iframes
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const observer = new MutationObserver(() => {
      const theme = getCurrentUiTheme();
      iframeRefs.current.forEach((frame) => {
        const client = (frame.contentWindow as { __KIYOVN_GENOFFICE_CLIENT__?: GenOfficeClientBridge } | null)
          ?.__KIYOVN_GENOFFICE_CLIENT__;
        client?.pushTheme?.(theme);
      });
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  // Cleanup all GenOffice hosts on unmount
  useEffect(() => {
    return () => {
      hostsRef.current.forEach((host, id) => {
        host.dispose();
        if (window.__KIYOVN_GENOFFICE_HOSTS__) {
          delete window.__KIYOVN_GENOFFICE_HOSTS__[id];
        }
      });
      hostsRef.current.clear();
      latestBlobsRef.current.clear();
      pendingIntentRef.current.clear();
    };
  }, []);

  const loadSaveAsFolders = useCallback(async (parentId: string | null) => {
    setSaveAsLoadingFolders(true);
    try {
      const res = await filesApi.list(parentId, false, false);
      const dirs = (res?.data?.data || []).filter((n) => n.type === 'dir');
      setSaveAsFolders(dirs);
    } catch {
      setSaveAsFolders([]);
    } finally {
      setSaveAsLoadingFolders(false);
    }
  }, []);

  const openSaveAsModal = useCallback(
    (tab: OfficeTab, suggestedName?: string) => {
      setSaveAsTargetTabId(tab.id);
      setSaveAsName((suggestedName || tab.fileName || '').trim() || tab.fileName);
      if (desktopCtx?.desktopFolderId) {
        setSaveAsTrail([
          { id: null, name: 'This PC' },
          { id: desktopCtx.desktopFolderId, name: desktopCtx.desktopPath || 'System/Desktop' },
        ]);
        void loadSaveAsFolders(desktopCtx.desktopFolderId);
      } else {
        setSaveAsTrail([{ id: null, name: 'This PC' }]);
        void loadSaveAsFolders(null);
      }
      setSaveAsOpen(true);
    },
    [desktopCtx, loadSaveAsFolders],
  );

  const registerGenOfficeHostForTab = useCallback(
    async (tabId: string, appType: GenOfficeAppType, initialBlob: Blob | null, hasFileId: boolean) => {
      if (initialBlob) {
        latestBlobsRef.current.set(tabId, initialBlob);
      }
      const host = await createGenOfficeHost(tabId, appType, initialBlob, hasFileId, {
        getFileName: () => tabsRef.current.find((t) => t.id === tabId)?.fileName || 'Tai_lieu',
        getAuthorName: () => authorNameRef.current,
        getTheme: getCurrentUiTheme,
        onDirtyChange: (dirty) => {
          updateTab(tabId, (t) => (t.dirty === dirty ? t : { ...t, dirty }));
        },
        onBlobUpdated: (blob) => {
          latestBlobsRef.current.set(tabId, blob);
        },
        onBlobSaved: async (blob, ctx) => {
          latestBlobsRef.current.set(tabId, blob);
          const tab = tabsRef.current.find((t) => t.id === tabId);
          if (!tab) return { ok: false, error: 'Tab đã đóng.' };

          // Check if triggered programmatically by KIYOVN top bar (Download / Save As / Save)
          const pending = pendingIntentRef.current.get(tabId);
          if (pending) {
            pendingIntentRef.current.delete(tabId);
            pending.resolve(blob);
            if (pending.kind === 'download' || pending.kind === 'save-as') {
              return { ok: true, path: tab.fileName };
            }
          }

          if (ctx.isSaveAs || !tab.fileId) {
            if (!ctx.isAuto) {
              openSaveAsModal(tab, ctx.suggestedName);
            }
            return { ok: true, path: ctx.suggestedName || tab.fileName };
          }

          try {
            await filesApi.updateContent(tab.fileId, blob);
            updateTab(tabId, (t) => ({ ...t, dirty: false }));
            notifyDesktopFilesChanged();
            if (!ctx.isAuto) {
              message.success(`Đã lưu "${tab.fileName}" vào kho lưu trữ ERP.`);
            }
            return { ok: true, path: tab.fileName };
          } catch (err: any) {
            const errMsg = err?.response?.data?.message || 'Không lưu được tệp lên ERP.';
            if (!ctx.isAuto) message.error(errMsg);
            return { ok: false, error: errMsg };
          }
        },
      });

      if (!window.__KIYOVN_GENOFFICE_HOSTS__) {
        window.__KIYOVN_GENOFFICE_HOSTS__ = {};
      }
      window.__KIYOVN_GENOFFICE_HOSTS__[tabId] = host;
      hostsRef.current.set(tabId, host);

      if (appType === 'sheets' && host.sheets) {
        latestBlobsRef.current.set(tabId, host.sheets.getCurrentBlob());
      }

      updateTab(tabId, (t) => ({ ...t, hostReady: true, loading: false }));
    },
    [openSaveAsModal, updateTab],
  );

  const createBlankTab = useCallback(
    async (kind: OfficeDocKind) => {
      const id = nextTabId();
      const folderId = desktopCtx?.desktopFolderId || null;
      const folderPath = desktopCtx?.desktopPath || 'System/Desktop';

      if (kind === 'slides') {
        const tab: OfficeTab = {
          id,
          fileId: null,
          folderId,
          folderPath,
          fileName: 'Trinh_chieu_moi.pptx',
          kind: 'slides',
          genOfficeApp: null,
          hostReady: true,
          dirty: true,
          loading: false,
          slides: [
            {
              id: nextSlideId(),
              title: 'Bản trình chiếu doanh nghiệp',
              subtitle: 'Tạo bằng KIYOVN Office',
              body: '',
              accent: '#009688',
              layout: 'cover',
            },
            {
              id: nextSlideId(),
              title: 'Nội dung chính',
              subtitle: '',
              body: '- Mục tiêu triển khai\n- Kết quả đạt được\n- Kế hoạch tiếp theo',
              accent: '#009688',
              layout: 'content',
            },
          ],
        };
        setTabs((prev) => [...prev, tab]);
        setActiveTabId(id);
        return;
      }

      const defaultNameMap: Record<Exclude<OfficeDocKind, 'slides'>, string> = {
        word: 'Tai_lieu_moi.docx',
        excel: 'Bang_tinh_moi.xlsx',
        pdf: 'Tai_lieu.pdf',
        markdown: 'Ghi_chu.md',
        html: 'Trang_web.html',
        whiteboard: 'Bang_trang.gwb',
        text: 'Van_ban_moi.txt',
      };

      const genOfficeApp = mapDocKindToGenOfficeApp(kind);
      const tab: OfficeTab = {
        id,
        fileId: null,
        folderId,
        folderPath,
        fileName: defaultNameMap[kind] || 'Tai_lieu_moi.docx',
        kind,
        genOfficeApp,
        hostReady: false,
        dirty: false,
        loading: true,
        slides: [],
      };
      setTabs((prev) => [...prev, tab]);
      setActiveTabId(id);

      if (genOfficeApp) {
        await registerGenOfficeHostForTab(id, genOfficeApp, null, false);
      }
    },
    [desktopCtx, registerGenOfficeHostForTab],
  );

  const openPayloadInTab = useCallback(
    async (payload: OfficeOpenFilePayload) => {
      if (payload.mode && !payload.fileId && !payload.blob) {
        if (payload.mode === 'hub') {
          setActiveTabId('hub');
        } else {
          await createBlankTab(payload.mode);
        }
        return;
      }

      const fileName = payload.fileName || 'Tai_lieu.docx';
      const kind = inferOfficeDocKind(fileName);

      // Focus existing tab if same ERP fileId is already open
      if (payload.fileId) {
        const existing = tabsRef.current.find((t) => t.fileId && t.fileId === payload.fileId);
        if (existing) {
          setActiveTabId(existing.id);
          return;
        }
      }

      const tabId = nextTabId();
      const genOfficeApp = mapDocKindToGenOfficeApp(kind);
      const skeleton: OfficeTab = {
        id: tabId,
        fileId: payload.fileId || null,
        folderId: payload.folderId || desktopCtx?.desktopFolderId || null,
        folderPath: payload.folderPath || desktopCtx?.desktopPath || 'Kho lưu trữ ERP',
        fileName,
        kind,
        genOfficeApp,
        hostReady: false,
        dirty: false,
        loading: true,
        slides: [],
      };

      setTabs((prev) => [...prev, skeleton]);
      setActiveTabId(tabId);

      try {
        let blob: Blob | undefined = payload.blob;
        if (!blob && payload.fileId) {
          const res = await filesApi.download(payload.fileId);
          blob = res.data instanceof Blob ? res.data : new Blob([res.data as any]);
        }

        if (kind === 'slides') {
          const slides = blob ? await parsePptxBlobToSlides(blob, fileName) : [];
          updateTab(tabId, (t) => ({ ...t, slides, hostReady: true, loading: false }));
          return;
        }

        if (genOfficeApp) {
          await registerGenOfficeHostForTab(tabId, genOfficeApp, blob || null, Boolean(payload.fileId));
        } else {
          updateTab(tabId, (t) => ({ ...t, hostReady: true, loading: false }));
        }
      } catch (err: any) {
        message.error(err?.response?.data?.message || `Không mở được tệp "${fileName}".`);
        updateTab(tabId, (t) => ({ ...t, loading: false }));
      }
    },
    [createBlankTab, desktopCtx, registerGenOfficeHostForTab, updateTab],
  );

  // Consume initial payload or buffered event payload on mount
  useEffect(() => {
    if (initialPayload) {
      void openPayloadInTab(initialPayload);
      return;
    }
    const pending = consumePendingOfficeFile();
    if (pending) {
      void openPayloadInTab(pending);
    }
  }, [initialPayload, openPayloadInTab]);

  // Listen to live OFFICE_OPEN_FILE_EVENT dispatches (from Desktop, Files, Export pipeline)
  useEffect(() => {
    const handler = (ev: Event) => {
      const detail = (ev as CustomEvent<OfficeOpenFilePayload>).detail;
      if (detail) {
        consumePendingOfficeFile();
        void openPayloadInTab(detail);
      }
    };
    window.addEventListener(OFFICE_OPEN_FILE_EVENT, handler);
    return () => window.removeEventListener(OFFICE_OPEN_FILE_EVENT, handler);
  }, [openPayloadInTab]);

  // Read URL query params (?fileId=...&fileName=... or ?mode=word|excel|slides|markdown|html|whiteboard)
  useEffect(() => {
    const search = location.search || '';
    if (!search || search === handledUrlSearchRef.current) return;
    handledUrlSearchRef.current = search;
    const params = new URLSearchParams(search);
    const fileId = params.get('fileId');
    const fileName = params.get('fileName');
    const mode = params.get('mode') as OfficeOpenFilePayload['mode'];

    if (fileId) {
      void openPayloadInTab({ fileId, fileName: fileName || 'Tai_lieu.docx' });
    } else if (mode && ['word', 'excel', 'slides', 'markdown', 'html', 'whiteboard', 'text'].includes(mode)) {
      void createBlankTab(mode as OfficeDocKind);
    }
  }, [location.search, openPayloadInTab, createBlankTab]);

  const closeTab = useCallback((tabId: string) => {
    const host = hostsRef.current.get(tabId);
    if (host) {
      host.dispose();
      hostsRef.current.delete(tabId);
    }
    if (window.__KIYOVN_GENOFFICE_HOSTS__) {
      delete window.__KIYOVN_GENOFFICE_HOSTS__[tabId];
    }
    iframeRefs.current.delete(tabId);
    latestBlobsRef.current.delete(tabId);
    pendingIntentRef.current.delete(tabId);

    setTabs((prev) => {
      const remaining = prev.filter((t) => t.id !== tabId);
      setActiveTabId((curr) => (curr === tabId ? remaining[remaining.length - 1]?.id || 'hub' : curr));
      return remaining;
    });
  }, []);

  const getFallbackBlobForTab = useCallback((tab: OfficeTab): Blob => {
    const cached = latestBlobsRef.current.get(tab.id);
    if (cached && cached.size > 0) return cached;
    const host = hostsRef.current.get(tab.id);
    if (tab.genOfficeApp === 'sheets' && host?.sheets) {
      return host.sheets.getCurrentBlob();
    }
    if (tab.kind === 'slides') {
      return serializeSlidesToPptxBlob(tab.slides);
    }
    if (tab.kind === 'word') {
      return generateValidDocxBlob('<p></p>', tab.fileName);
    }
    if (tab.kind === 'html') {
      return new Blob(['<!doctype html><html><body></body></html>'], { type: 'text/html;charset=utf-8' });
    }
    if (tab.kind === 'whiteboard') {
      return new Blob(
        [JSON.stringify({ format: 'genoffice-whiteboard', version: 1, title: tab.fileName, shapes: [] })],
        { type: 'application/json;charset=utf-8' },
      );
    }
    return new Blob([''], { type: 'text/plain;charset=utf-8' });
  }, []);

  /** Ask the active GenOffice iframe to serialize its live document bytes via bridge */
  const captureLiveBlob = useCallback(
    async (tab: OfficeTab, intent: 'save' | 'save-as' | 'download'): Promise<Blob> => {
      if (!tab.genOfficeApp || tab.genOfficeApp === 'pdf') {
        return getFallbackBlobForTab(tab);
      }
      const frame = iframeRefs.current.get(tab.id);
      const client = (frame?.contentWindow as { __KIYOVN_GENOFFICE_CLIENT__?: GenOfficeClientBridge } | null)
        ?.__KIYOVN_GENOFFICE_CLIENT__;

      if (!client?.triggerSave) {
        return getFallbackBlobForTab(tab);
      }

      return new Promise<Blob>((resolve) => {
        const timer = window.setTimeout(() => {
          if (pendingIntentRef.current.has(tab.id)) {
            pendingIntentRef.current.delete(tab.id);
            resolve(getFallbackBlobForTab(tab));
          }
        }, 1200);

        pendingIntentRef.current.set(tab.id, {
          kind: intent,
          resolve: (freshBlob) => {
            window.clearTimeout(timer);
            resolve(freshBlob || getFallbackBlobForTab(tab));
          },
        });

        try {
          client.triggerSave?.(false);
        } catch (_err) {
          window.clearTimeout(timer);
          pendingIntentRef.current.delete(tab.id);
          resolve(getFallbackBlobForTab(tab));
        }
      });
    },
    [getFallbackBlobForTab],
  );

  const handleSaveActiveTab = useCallback(async () => {
    if (!activeTab) return;
    if (!activeTab.fileId) {
      setSaving(true);
      try {
        const blob = await captureLiveBlob(activeTab, 'save-as');
        latestBlobsRef.current.set(activeTab.id, blob);
        openSaveAsModal(activeTab);
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      if (activeTab.genOfficeApp && activeTab.genOfficeApp !== 'pdf') {
        const blob = await captureLiveBlob(activeTab, 'save');
        await filesApi.updateContent(activeTab.fileId, blob);
      } else {
        const blob = getFallbackBlobForTab(activeTab);
        await filesApi.updateContent(activeTab.fileId, blob);
      }
      updateTab(activeTab.id, (t) => ({ ...t, dirty: false }));
      notifyDesktopFilesChanged();
      message.success(`Đã lưu "${activeTab.fileName}" vào kho lưu trữ ERP.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được tệp.');
    } finally {
      setSaving(false);
    }
  }, [activeTab, captureLiveBlob, getFallbackBlobForTab, openSaveAsModal, updateTab]);

  const handleOpenSaveAsClick = useCallback(async () => {
    if (!activeTab) return;
    setSaving(true);
    try {
      const blob = await captureLiveBlob(activeTab, 'save-as');
      latestBlobsRef.current.set(activeTab.id, blob);
      openSaveAsModal(activeTab);
    } finally {
      setSaving(false);
    }
  }, [activeTab, captureLiveBlob, openSaveAsModal]);

  const handleConfirmSaveAs = async () => {
    const targetTab = tabsRef.current.find((t) => t.id === (saveAsTargetTabId || activeTab?.id));
    if (!targetTab) return;
    const targetName = saveAsName.trim();
    if (!targetName) {
      message.warning('Vui lòng nhập tên tệp.');
      return;
    }
    const targetFolder = saveAsTrail[saveAsTrail.length - 1];
    const targetParentId = targetFolder?.id || desktopCtx?.desktopFolderId || null;
    setSaving(true);
    try {
      const blob = getFallbackBlobForTab(targetTab);
      const uploaded = await filesApi.upload(blob, targetName, targetParentId, 'office');
      const savedNode = uploaded?.data?.file;
      updateTab(targetTab.id, (t) => ({
        ...t,
        fileId: savedNode?.id || t.fileId,
        fileName: savedNode?.name || targetName,
        folderId: targetParentId,
        folderPath: targetFolder?.name || t.folderPath,
        dirty: false,
      }));
      setSaveAsOpen(false);
      notifyDesktopFilesChanged();
      void loadHubFiles();
      message.success(`Đã lưu "${targetName}" vào ${targetFolder?.name || 'Desktop'}.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không thể lưu tệp vào thư mục đã chọn.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateSubfolderInSaveAs = async () => {
    const clean = newSubfolderName.trim();
    if (!clean) return;
    const currentParent = saveAsTrail[saveAsTrail.length - 1]?.id || null;
    setCreatingSubfolder(true);
    try {
      await filesApi.createFolder(clean, currentParent, 'office');
      setNewSubfolderName('');
      await loadSaveAsFolders(currentParent);
      notifyDesktopFilesChanged();
      message.success(`Đã tạo thư mục "${clean}".`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không tạo được thư mục.');
    } finally {
      setCreatingSubfolder(false);
    }
  };

  const handleDownloadActiveToDevice = async () => {
    if (!activeTab) return;
    setSaving(true);
    try {
      const blob = await captureLiveBlob(activeTab, 'download');
      saveBlobDirectlyToDevice(activeTab.fileName, blob);
      message.success(`Đang tải tệp "${activeTab.fileName}" về máy tính.`);
    } finally {
      setSaving(false);
    }
  };

  // Global Ctrl+S when focus is on outer shell
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && activeTab) {
        e.preventDefault();
        void handleSaveActiveTab();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab, handleSaveActiveTab]);

  const getActiveDocumentExcerpt = useCallback((): string => {
    if (!activeTab) return '';
    if (activeTab.kind === 'slides') {
      return activeTab.slides
        .map((s, idx) => `Slide ${idx + 1}: ${s.title}\n${s.subtitle}\n${s.body}`)
        .join('\n\n');
    }
    return `Tệp đang mở trong GenOffice: ${activeTab.fileName} (${activeTab.folderPath})`;
  }, [activeTab]);

  const handleLocalFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await openPayloadInTab({
      fileId: null,
      fileName: file.name,
      folderPath: 'Tệp mở từ máy tính',
      blob: file,
    });
  };

  return (
    <div className="kiyovn-office-root">
      <input
        ref={localUploadRef}
        type="file"
        accept=".docx,.doc,.xlsx,.xls,.csv,.pptx,.ppt,.pdf,.md,.markdown,.txt,.json,.xml,.html,.htm,.gwb,.whiteboard"
        style={{ display: 'none' }}
        onChange={(e) => void handleLocalFilePick(e)}
      />

      {/* Unified Multi-Tab Strip */}
      <div className="kiyovn-office-tabbar">
        <button
          type="button"
          className={`kiyovn-office-tab ${activeTabId === 'hub' ? 'is-active' : ''}`}
          onClick={() => setActiveTabId('hub')}
        >
          <HomeOutlined style={{ fontSize: 13 }} />
          <span>Trang chủ Office</span>
        </button>

        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`kiyovn-office-tab ${activeTabId === tab.id ? 'is-active' : ''}`}
            onClick={() => setActiveTabId(tab.id)}
          >
            <OsFileIcon kind={inferOsFileIconKind(tab.fileName, 'file')} size={15} />
            <span className="kiyovn-office-tab-name" title={tab.fileName}>
              {tab.fileName}
              {tab.dirty ? ' *' : ''}
            </span>
            <button
              type="button"
              className="kiyovn-office-tab-close"
              title="Đóng tab"
              onClick={(e) => {
                e.stopPropagation();
                closeTab(tab.id);
              }}
            >
              <CloseOutlined style={{ fontSize: 10 }} />
            </button>
          </div>
        ))}

        <button
          type="button"
          className="kiyovn-office-tab-new"
          title="Tạo tài liệu mới"
          onClick={() => setActiveTabId('hub')}
        >
          <PlusOutlined style={{ fontSize: 12 }} />
        </button>
      </div>

      {/* Document Top ERP Bar (always stays inside window bounds) */}
      {activeTab && (
        <div className="kiyovn-office-docbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: '1 1 240px' }}>
            <OsFileIcon kind={inferOsFileIconKind(activeTab.fileName, 'file')} size={20} />
            <Input
              value={activeTab.fileName}
              onChange={(e) =>
                updateTab(activeTab.id, (t) => ({ ...t, fileName: e.target.value, dirty: true }))
              }
              style={{ width: 220, maxWidth: '100%' }}
            />
            <span className="kiyovn-office-path-pill" title={activeTab.folderPath}>
              {activeTab.folderPath}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', flexShrink: 0 }}>
            {activeTab.kind !== 'pdf' && (
              <Button
                icon={<SaveOutlined />}
                loading={saving}
                onClick={() => void handleSaveActiveTab()}
              >
                Lưu
              </Button>
            )}
            <Button icon={<FolderOpenOutlined />} onClick={() => void handleOpenSaveAsClick()}>
              Lưu vào thư mục
            </Button>
            {activeTab.kind === 'slides' && (
              <Button
                type={aiPanelOpen ? 'primary' : 'default'}
                onClick={() => setAiPanelOpen((v) => !v)}
              >
                Trợ lý AI
              </Button>
            )}
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              loading={saving}
              onClick={() => void handleDownloadActiveToDevice()}
            >
              Tải về máy
            </Button>
          </div>
        </div>
      )}

      {/* Main Workspace Area: Home Hub + Persistently Mounted GenOffice Tabs */}
      <div className="kiyovn-office-body">
        {/* Home Hub */}
        <div
          className="kiyovn-office-hub"
          style={{ display: activeTabId === 'hub' ? 'block' : 'none' }}
        >
          <div className="kiyovn-office-hub-hero">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <OsAppIcon iconId="office" size={38} />
              <div>
                <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>
                  GenOffice (KIYOVN Office)
                </div>
                <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                  Bộ ứng dụng văn phòng GenOffice đầy đủ: Word, Excel (Univer Sheets), PDF, Markdown, HTML, Bảng trắng và Trình chiếu
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button icon={<UploadOutlined />} onClick={() => localUploadRef.current?.click()}>
                Mở tệp từ máy tính
              </Button>
              <Button icon={<ReloadOutlined />} loading={hubLoading} onClick={() => void loadHubFiles()}>
                Làm mới
              </Button>
            </div>
          </div>

          <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', marginTop: 18, marginBottom: 10 }}>
            Tạo tài liệu mới bằng GenOffice
          </div>
          <div className="kiyovn-office-hub-cards">
            <button type="button" className="kiyovn-office-hub-card" onClick={() => void createBlankTab('word')}>
              <OsAppIcon iconId="word" size={38} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>GenOffice Word</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Soạn thảo văn bản chuẩn DOCX (.docx)</div>
              </div>
            </button>

            <button type="button" className="kiyovn-office-hub-card" onClick={() => void createBlankTab('excel')}>
              <OsAppIcon iconId="excel" size={38} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>GenOffice Sheets</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Bảng tính Excel đầy đủ công thức (.xlsx)</div>
              </div>
            </button>

            <button type="button" className="kiyovn-office-hub-card" onClick={() => void createBlankTab('slides')}>
              <OsAppIcon iconId="slides" size={38} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Trình chiếu PowerPoint</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Thiết kế và trình chiếu 16:9 (.pptx)</div>
              </div>
            </button>

            <button type="button" className="kiyovn-office-hub-card" onClick={() => void createBlankTab('markdown')}>
              <OsFileIcon kind="code" size={38} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>GenOffice Markdown</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Soạn tài liệu kỹ thuật, KaTeX, Mermaid (.md)</div>
              </div>
            </button>

            <button type="button" className="kiyovn-office-hub-card" onClick={() => void createBlankTab('html')}>
              <OsAppIcon iconId="browser" size={38} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>GenOffice HTML</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Soạn thảo mã HTML xem trước trực tiếp (.html)</div>
              </div>
            </button>

            <button type="button" className="kiyovn-office-hub-card" onClick={() => void createBlankTab('whiteboard')}>
              <OsAppIcon iconId="workflows" size={38} />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>GenOffice Bảng trắng</div>
                <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Vẽ sơ đồ quy trình, ghi chú không giới hạn (.gwb)</div>
              </div>
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 10 }}>
            <span style={{ fontSize: 13, color: 'var(--text-secondary, #475569)' }}>
              Tệp trên Desktop và Kho lưu trữ ERP ({desktopCtx?.desktopPath || 'System/Desktop'})
            </span>
          </div>

          {recentFiles.length === 0 ? (
            <div className="kiyovn-office-hub-empty">
              <div style={{ fontSize: 14, color: 'var(--text-secondary, #475569)' }}>
                Chưa có tệp văn phòng nào trên Desktop hoặc thư mục gốc.
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
                Tạo tài liệu mới ở trên, mở tệp từ máy tính, hoặc bấm nút Xuất tại bất kỳ danh sách nào trong ERP.
              </div>
            </div>
          ) : (
            <div className="kiyovn-office-recent-grid">
              {recentFiles.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  className="kiyovn-office-recent-item"
                  onClick={() =>
                    void openPayloadInTab({
                      fileId: file.id,
                      fileName: file.name,
                      folderId: file.parentId || null,
                      folderPath:
                        file.parentId === desktopCtx?.desktopFolderId
                          ? desktopCtx.desktopPath
                          : 'Kho lưu trữ ERP',
                    })
                  }
                >
                  <OsFileIcon kind={inferOsFileIconKind(file.name, 'file')} size={28} />
                  <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                    <div
                      style={{
                        fontSize: 13.5,
                        color: 'var(--text-primary, #0F172A)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {file.name}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                      {formatFileSize(file.sizeBytes || 0)} · {file.modified || ''}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Open Document Tabs (kept mounted for instant tab switching without losing state) */}
        {tabs.map((tab) => {
          const isVisible = activeTabId === tab.id;
          return (
            <div
              key={tab.id}
              style={{
                display: isVisible ? 'flex' : 'none',
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                overflow: 'hidden',
              }}
            >
              <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                {tab.loading || !tab.hostReady ? (
                  <div
                    style={{
                      flex: 1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: 'var(--text-muted, #64748B)',
                      fontSize: 14,
                    }}
                  >
                    Đang khởi động GenOffice cho "{tab.fileName}"...
                  </div>
                ) : tab.genOfficeApp ? (
                  <iframe
                    ref={(el) => {
                      if (el) iframeRefs.current.set(tab.id, el);
                      else iframeRefs.current.delete(tab.id);
                    }}
                    className="kiyovn-genoffice-frame"
                    title={`GenOffice ${tab.fileName}`}
                    src={`/genoffice/${tab.genOfficeApp}/index.html?tabId=${encodeURIComponent(tab.id)}`}
                    allow="clipboard-read; clipboard-write"
                  />
                ) : (
                  <OfficeSlidesEditor
                    slides={tab.slides}
                    onChangeSlides={(nextSlides) =>
                      updateTab(tab.id, (t) => ({ ...t, slides: nextSlides, dirty: true }))
                    }
                  />
                )}
              </div>

              {isVisible && tab.kind === 'slides' && aiPanelOpen && (
                <OfficeAiSidePanel
                  fileName={tab.fileName}
                  getDocumentExcerpt={getActiveDocumentExcerpt}
                  canInsertText={false}
                  onClose={() => setAiPanelOpen(false)}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Save-As ERP Folder Picker Modal */}
      <Modal
        open={saveAsOpen}
        title="Chọn thư mục lưu tệp"
        width={620}
        onCancel={() => setSaveAsOpen(false)}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button onClick={() => setSaveAsOpen(false)}>Hủy</Button>
            <Button type="primary" loading={saving} onClick={() => void handleConfirmSaveAs()}>
              Lưu vào thư mục này
            </Button>
          </div>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', marginBottom: 6 }}>
              Tên tệp
            </div>
            <Input value={saveAsName} onChange={(e) => setSaveAsName(e.target.value)} />
          </div>

          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6, gap: 8, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', fontSize: 12.5 }}>
                {saveAsTrail.map((crumb, idx) => (
                  <React.Fragment key={`${crumb.id || 'root'}-${idx}`}>
                    {idx > 0 && <span style={{ color: 'var(--text-muted, #94A3B8)' }}>/</span>}
                    <button
                      type="button"
                      onClick={() => {
                        const sliced = saveAsTrail.slice(0, idx + 1);
                        setSaveAsTrail(sliced);
                        void loadSaveAsFolders(crumb.id);
                      }}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: idx === saveAsTrail.length - 1 ? '#009688' : 'var(--text-secondary, #475569)',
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
                    setSaveAsTrail([
                      { id: null, name: 'This PC' },
                      { id: desktopCtx.desktopFolderId, name: desktopCtx.desktopPath || 'System/Desktop' },
                    ]);
                    void loadSaveAsFolders(desktopCtx.desktopFolderId);
                  }}
                >
                  Về Desktop
                </Button>
              )}
            </div>

            <div
              style={{
                border: '1px solid var(--border-color, #E2E8F0)',
                borderRadius: 6,
                maxHeight: 220,
                overflowY: 'auto',
                padding: 6,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {saveAsLoadingFolders ? (
                <div style={{ padding: 14, textAlign: 'center', fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                  Đang tải danh sách thư mục...
                </div>
              ) : saveAsFolders.length === 0 ? (
                <div style={{ padding: 14, textAlign: 'center', fontSize: 13, color: 'var(--text-muted, #64748B)' }}>
                  Thư mục này chưa có thư mục con. Bạn có thể lưu trực tiếp tại đây hoặc tạo thư mục mới bên dưới.
                </div>
              ) : (
                saveAsFolders.map((dir) => (
                  <button
                    key={dir.id}
                    type="button"
                    onClick={() => {
                      setSaveAsTrail((prev) => [...prev, { id: dir.id, name: dir.name }]);
                      void loadSaveAsFolders(dir.id);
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
              value={newSubfolderName}
              onChange={(e) => setNewSubfolderName(e.target.value)}
              onPressEnter={() => void handleCreateSubfolderInSaveAs()}
            />
            <Button
              icon={<FolderAddOutlined />}
              loading={creatingSubfolder}
              disabled={!newSubfolderName.trim()}
              onClick={() => void handleCreateSubfolderInSaveAs()}
            >
              Tạo thư mục
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
