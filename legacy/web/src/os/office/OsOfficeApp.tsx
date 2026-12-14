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
import { filesApi, type DesktopContextResponse, type StoredFileNode } from '../../api/endpoints';
import { saveBlobDirectlyToDevice } from '../../utils/fileExporter';
import { formatFileSize } from '../../utils/fileStorage';
import { OsAppIcon, OsFileIcon, inferOsFileIconKind } from '../osIcons';
import { isOfficeEditableFile, notifyDesktopFilesChanged } from '../osDesktopFiles';
import {
  OFFICE_OPEN_FILE_EVENT,
  consumePendingOfficeFile,
  inferOfficeDocKind,
  nextSlideId,
  padSheetGrid,
  parsePptxBlobToSlides,
  parseSpreadsheetBlob,
  parseWordBlobToHtml,
  readBlobAsUtf8,
  serializeSheetToCsvBlob,
  serializeSheetsToXlsxBlob,
  serializeSlidesToPptxBlob,
  serializeTextBlob,
  serializeWordHtmlToDocxBlob,
  type OfficeDocKind,
  type OfficeOpenFilePayload,
  type OfficeSheetData,
  type OfficeSlideItem,
} from './officeFormats';
import { OfficeWordEditor } from './OfficeWordEditor';
import { OfficeSheetEditor } from './OfficeSheetEditor';
import { OfficeSlidesEditor } from './OfficeSlidesEditor';
import { OfficePdfViewer, OfficeTextEditor } from './OfficePdfAndTextEditor';
import { OfficeAiSidePanel } from './OfficeAiSidePanel';

interface OfficeTab {
  id: string;
  fileId: string | null;
  folderId: string | null;
  folderPath: string;
  fileName: string;
  kind: OfficeDocKind;
  dirty: boolean;
  loading: boolean;
  wordHtml: string;
  sheets: OfficeSheetData[];
  slides: OfficeSlideItem[];
  pdfBlob: Blob | null;
  textContent: string;
  insertSignal: { seq: number; text: string } | null;
}

let officeTabSeq = 0;
function nextTabId(): string {
  officeTabSeq += 1;
  return `office_tab_${officeTabSeq}`;
}

let insertSignalSeq = 0;

interface OsOfficeAppProps {
  initialPayload?: OfficeOpenFilePayload | null;
}

export const OsOfficeApp: React.FC<OsOfficeAppProps> = ({ initialPayload }) => {
  const location = useLocation();
  const [tabs, setTabs] = useState<OfficeTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('hub');
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // ERP Storage context for Hub recent files & Save-As picker
  const [desktopCtx, setDesktopCtx] = useState<DesktopContextResponse | null>(null);
  const [recentFiles, setRecentFiles] = useState<StoredFileNode[]>([]);
  const [hubLoading, setHubLoading] = useState(false);

  // Save-As Folder Picker modal state
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsName, setSaveAsName] = useState('');
  const [saveAsTrail, setSaveAsTrail] = useState<Array<{ id: string | null; name: string }>>([]);
  const [saveAsFolders, setSaveAsFolders] = useState<StoredFileNode[]>([]);
  const [saveAsLoadingFolders, setSaveAsLoadingFolders] = useState(false);
  const [newSubfolderName, setNewSubfolderName] = useState('');
  const [creatingSubfolder, setCreatingSubfolder] = useState(false);

  const localUploadRef = useRef<HTMLInputElement>(null);
  const handledUrlSearchRef = useRef<string>('');
  const activeTab = useMemo(() => tabs.find((t) => t.id === activeTabId) || null, [tabs, activeTabId]);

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

  const createBlankTab = useCallback(
    (kind: OfficeDocKind) => {
      const id = nextTabId();
      const folderId = desktopCtx?.desktopFolderId || null;
      const folderPath = desktopCtx?.desktopPath || 'System/Desktop';

      if (kind === 'word') {
        const tab: OfficeTab = {
          id,
          fileId: null,
          folderId,
          folderPath,
          fileName: 'Tai_lieu_moi.docx',
          kind: 'word',
          dirty: true,
          loading: false,
          wordHtml: '<h1>Tài liệu mới</h1><p>Bắt đầu soạn thảo nội dung văn bản tại đây...</p>',
          sheets: [],
          slides: [],
          pdfBlob: null,
          textContent: '',
          insertSignal: null,
        };
        setTabs((prev) => [...prev, tab]);
        setActiveTabId(id);
        return;
      }

      if (kind === 'excel') {
        const tab: OfficeTab = {
          id,
          fileId: null,
          folderId,
          folderPath,
          fileName: 'Bang_tinh_moi.xlsx',
          kind: 'excel',
          dirty: true,
          loading: false,
          wordHtml: '',
          sheets: [
            {
              name: 'Sheet1',
              rows: padSheetGrid([
                ['STT', 'Hạng mục', 'Số lượng', 'Đơn giá', 'Thành tiền'],
                ['1', 'Hạng mục 1', '1', '100000', '=C2*D2'],
                ['2', 'Hạng mục 2', '2', '250000', '=C3*D3'],
                ['', 'Tổng cộng', '', '', '=SUM(E2:E3)'],
              ]),
            },
          ],
          slides: [],
          pdfBlob: null,
          textContent: '',
          insertSignal: null,
        };
        setTabs((prev) => [...prev, tab]);
        setActiveTabId(id);
        return;
      }

      if (kind === 'slides') {
        const tab: OfficeTab = {
          id,
          fileId: null,
          folderId,
          folderPath,
          fileName: 'Trinh_chieu_moi.pptx',
          kind: 'slides',
          dirty: true,
          loading: false,
          wordHtml: '',
          sheets: [],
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
          pdfBlob: null,
          textContent: '',
          insertSignal: null,
        };
        setTabs((prev) => [...prev, tab]);
        setActiveTabId(id);
        return;
      }

      const isMd = kind === 'markdown';
      const tab: OfficeTab = {
        id,
        fileId: null,
        folderId,
        folderPath,
        fileName: isMd ? 'Ghi_chu.md' : 'Van_ban_moi.txt',
        kind: isMd ? 'markdown' : 'text',
        dirty: true,
        loading: false,
        wordHtml: '',
        sheets: [],
        slides: [],
        pdfBlob: null,
        textContent: isMd ? '# Ghi chú mới\n\n- Mục 1\n- Mục 2\n' : '',
        insertSignal: null,
      };
      setTabs((prev) => [...prev, tab]);
      setActiveTabId(id);
    },
    [desktopCtx],
  );

  const openPayloadInTab = useCallback(
    async (payload: OfficeOpenFilePayload) => {
      if (payload.mode && !payload.fileId && !payload.blob) {
        if (payload.mode === 'hub') {
          setActiveTabId('hub');
        } else {
          createBlankTab(payload.mode);
        }
        return;
      }

      const fileName = payload.fileName || 'Tai_lieu.docx';
      const kind = inferOfficeDocKind(fileName);

      // Focus existing tab if same fileId is already open
      if (payload.fileId) {
        let matchedId: string | null = null;
        setTabs((prev) => {
          const found = prev.find((t) => t.fileId && t.fileId === payload.fileId);
          if (found) matchedId = found.id;
          return prev;
        });
        if (matchedId) {
          setActiveTabId(matchedId);
          return;
        }
      }

      const tabId = nextTabId();
      const skeleton: OfficeTab = {
        id: tabId,
        fileId: payload.fileId || null,
        folderId: payload.folderId || desktopCtx?.desktopFolderId || null,
        folderPath: payload.folderPath || desktopCtx?.desktopPath || 'Kho lưu trữ ERP',
        fileName,
        kind,
        dirty: false,
        loading: true,
        wordHtml: '',
        sheets: [],
        slides: [],
        pdfBlob: null,
        textContent: '',
        insertSignal: null,
      };

      setTabs((prev) => [...prev, skeleton]);
      setActiveTabId(tabId);

      try {
        let blob: Blob | undefined = payload.blob;
        if (!blob && payload.fileId) {
          const res = await filesApi.download(payload.fileId);
          blob = res.data instanceof Blob ? res.data : new Blob([res.data as any]);
        }
        if (!blob) {
          setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, loading: false } : t)));
          return;
        }

        if (kind === 'word') {
          const html = await parseWordBlobToHtml(blob, fileName);
          setTabs((prev) =>
            prev.map((t) => (t.id === tabId ? { ...t, wordHtml: html, loading: false } : t)),
          );
        } else if (kind === 'excel') {
          const sheets = await parseSpreadsheetBlob(blob, fileName);
          setTabs((prev) =>
            prev.map((t) => (t.id === tabId ? { ...t, sheets, loading: false } : t)),
          );
        } else if (kind === 'slides') {
          const slides = await parsePptxBlobToSlides(blob, fileName);
          setTabs((prev) =>
            prev.map((t) => (t.id === tabId ? { ...t, slides, loading: false } : t)),
          );
        } else if (kind === 'pdf') {
          setTabs((prev) =>
            prev.map((t) => (t.id === tabId ? { ...t, pdfBlob: blob || null, loading: false } : t)),
          );
        } else {
          const text = await readBlobAsUtf8(blob);
          setTabs((prev) =>
            prev.map((t) => (t.id === tabId ? { ...t, textContent: text, loading: false } : t)),
          );
        }
      } catch (err: any) {
        message.error(err?.response?.data?.message || `Không mở được tệp "${fileName}".`);
        setTabs((prev) => prev.map((t) => (t.id === tabId ? { ...t, loading: false } : t)));
      }
    },
    [createBlankTab, desktopCtx],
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

  // Listen to live OFFICE_OPEN_FILE_EVENT dispatches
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

  // Read URL query params (?fileId=...&fileName=... or ?mode=word|excel|slides)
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
    } else if (mode && ['word', 'excel', 'slides', 'markdown', 'text'].includes(mode)) {
      createBlankTab(mode as OfficeDocKind);
    }
  }, [location.search, openPayloadInTab, createBlankTab]);

  const buildBlobFromTab = useCallback((tab: OfficeTab): Blob => {
    if (tab.kind === 'word') {
      return serializeWordHtmlToDocxBlob(tab.wordHtml, tab.fileName);
    }
    if (tab.kind === 'excel') {
      if (tab.fileName.toLowerCase().endsWith('.csv')) {
        return serializeSheetToCsvBlob(tab.sheets[0] || { name: 'Sheet1', rows: [] });
      }
      return serializeSheetsToXlsxBlob(tab.sheets);
    }
    if (tab.kind === 'slides') {
      return serializeSlidesToPptxBlob(tab.slides);
    }
    if (tab.kind === 'pdf' && tab.pdfBlob) {
      return tab.pdfBlob;
    }
    return serializeTextBlob(tab.textContent, tab.fileName);
  }, []);

  const updateTab = useCallback((tabId: string, updater: (t: OfficeTab) => OfficeTab) => {
    setTabs((prev) => prev.map((t) => (t.id === tabId ? updater(t) : t)));
  }, []);

  const closeTab = useCallback((tabId: string) => {
    setTabs((prev) => {
      const remaining = prev.filter((t) => t.id !== tabId);
      setActiveTabId((curr) => (curr === tabId ? (remaining[remaining.length - 1]?.id || 'hub') : curr));
      return remaining;
    });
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
    (tab: OfficeTab) => {
      setSaveAsName(tab.fileName);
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

  const handleSaveActiveTab = useCallback(async () => {
    if (!activeTab) return;
    if (!activeTab.fileId) {
      openSaveAsModal(activeTab);
      return;
    }
    setSaving(true);
    try {
      const blob = buildBlobFromTab(activeTab);
      await filesApi.updateContent(activeTab.fileId, blob);
      updateTab(activeTab.id, (t) => ({ ...t, dirty: false }));
      notifyDesktopFilesChanged();
      message.success(`Đã lưu "${activeTab.fileName}" vào kho lưu trữ ERP.`);
    } catch (err: any) {
      message.error(err?.response?.data?.message || 'Không lưu được tệp.');
    } finally {
      setSaving(false);
    }
  }, [activeTab, buildBlobFromTab, openSaveAsModal, updateTab]);

  const handleConfirmSaveAs = async () => {
    if (!activeTab) return;
    const targetName = saveAsName.trim();
    if (!targetName) {
      message.warning('Vui lòng nhập tên tệp.');
      return;
    }
    const targetFolder = saveAsTrail[saveAsTrail.length - 1];
    const targetParentId = targetFolder?.id || desktopCtx?.desktopFolderId || null;
    setSaving(true);
    try {
      const blob = buildBlobFromTab({ ...activeTab, fileName: targetName });
      const uploaded = await filesApi.upload(blob, targetName, targetParentId, 'office');
      const savedNode = uploaded?.data?.file;
      updateTab(activeTab.id, (t) => ({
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

  const handleDownloadActiveToDevice = () => {
    if (!activeTab) return;
    const blob = buildBlobFromTab(activeTab);
    saveBlobDirectlyToDevice(activeTab.fileName, blob);
    message.success(`Đang tải tệp "${activeTab.fileName}" về máy tính.`);
  };

  // Ctrl+S shortcut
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
    if (activeTab.kind === 'word') {
      return activeTab.wordHtml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    }
    if (activeTab.kind === 'excel') {
      return activeTab.sheets
        .map(
          (s) =>
            `[Sheet: ${s.name}]\n` +
            s.rows
              .slice(0, 60)
              .filter((r) => r.some((c) => c.trim()))
              .map((r) => r.join(' | '))
              .join('\n'),
        )
        .join('\n\n');
    }
    if (activeTab.kind === 'slides') {
      return activeTab.slides
        .map((s, idx) => `Slide ${idx + 1}: ${s.title}\n${s.subtitle}\n${s.body}`)
        .join('\n\n');
    }
    return activeTab.textContent;
  }, [activeTab]);

  const handleInsertAiText = (text: string) => {
    if (!activeTab) return;
    if (activeTab.kind === 'word') {
      insertSignalSeq += 1;
      updateTab(activeTab.id, (t) => ({
        ...t,
        dirty: true,
        insertSignal: { seq: insertSignalSeq, text },
      }));
    } else if (activeTab.kind === 'markdown' || activeTab.kind === 'text') {
      updateTab(activeTab.id, (t) => ({
        ...t,
        dirty: true,
        textContent: `${t.textContent}\n\n${text}`.trim(),
      }));
    }
  };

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
        accept=".docx,.doc,.xlsx,.xls,.csv,.pptx,.ppt,.pdf,.md,.txt,.json,.xml,.html"
        style={{ display: 'none' }}
        onChange={(e) => void handleLocalFilePick(e)}
      />

      {/* GenOffice Unified Multi-Tab Strip */}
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

      {/* Document Top Action Bar (only when editing/viewing a file tab) */}
      {activeTab && (
        <div className="kiyovn-office-docbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
            <OsFileIcon kind={inferOsFileIconKind(activeTab.fileName, 'file')} size={20} />
            <Input
              value={activeTab.fileName}
              onChange={(e) =>
                updateTab(activeTab.id, (t) => ({ ...t, fileName: e.target.value, dirty: true }))
              }
              style={{ width: 240 }}
            />
            <span className="kiyovn-office-path-pill" title={activeTab.folderPath}>
              {activeTab.folderPath}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
            {activeTab.kind !== 'pdf' && (
              <Button
                icon={<SaveOutlined />}
                loading={saving}
                onClick={() => void handleSaveActiveTab()}
              >
                Lưu
              </Button>
            )}
            <Button icon={<FolderOpenOutlined />} onClick={() => openSaveAsModal(activeTab)}>
              Lưu vào thư mục
            </Button>
            <Button
              type={aiPanelOpen ? 'primary' : 'default'}
              onClick={() => setAiPanelOpen((v) => !v)}
            >
              Trợ lý AI
            </Button>
            <Button
              type="primary"
              icon={<DownloadOutlined />}
              onClick={handleDownloadActiveToDevice}
            >
              Tải về máy
            </Button>
          </div>
        </div>
      )}

      {/* Main Body Area: Hub OR Active Editor + Optional AI Side Panel */}
      <div className="kiyovn-office-body">
        {!activeTab ? (
          <div className="kiyovn-office-hub">
            <div className="kiyovn-office-hub-hero">
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <OsAppIcon iconId="office" size={38} />
                <div>
                  <div style={{ fontSize: 20, color: 'var(--text-primary, #0F172A)' }}>
                    KIYOVN Office
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>
                    Soạn thảo Word, Bảng tính Excel, Trình chiếu PowerPoint, xem PDF và trợ lý AI tài liệu trực tiếp trên ERP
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

            {/* Create New App Cards */}
            <div style={{ fontSize: 13, color: 'var(--text-secondary, #475569)', marginTop: 18, marginBottom: 10 }}>
              Tạo tài liệu mới
            </div>
            <div className="kiyovn-office-hub-cards">
              <button type="button" className="kiyovn-office-hub-card" onClick={() => createBlankTab('word')}>
                <OsAppIcon iconId="word" size={38} />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tài liệu Word</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Soạn công văn, hợp đồng (.docx)</div>
                </div>
              </button>

              <button type="button" className="kiyovn-office-hub-card" onClick={() => createBlankTab('excel')}>
                <OsAppIcon iconId="excel" size={38} />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Bảng tính Excel</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Tính toán công thức, nhiều trang (.xlsx)</div>
                </div>
              </button>

              <button type="button" className="kiyovn-office-hub-card" onClick={() => createBlankTab('slides')}>
                <OsAppIcon iconId="slides" size={38} />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Trình chiếu PowerPoint</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Thiết kế và trình chiếu 16:9 (.pptx)</div>
                </div>
              </button>

              <button type="button" className="kiyovn-office-hub-card" onClick={() => createBlankTab('markdown')}>
                <OsFileIcon kind="code" size={38} />
                <div style={{ textAlign: 'left' }}>
                  <div style={{ fontSize: 14, color: 'var(--text-primary, #0F172A)' }}>Tài liệu Markdown</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 2 }}>Ghi chú kỹ thuật xem trước song song (.md)</div>
                </div>
              </button>
            </div>

            {/* Recent Real Files from Desktop & ERP Storage */}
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
                      <div style={{ fontSize: 13.5, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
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
        ) : (
          <div style={{ display: 'flex', flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
            <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
              {activeTab.loading ? (
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted, #64748B)', fontSize: 14 }}>
                  Đang mở tệp {activeTab.fileName}...
                </div>
              ) : activeTab.kind === 'word' ? (
                <OfficeWordEditor
                  html={activeTab.wordHtml}
                  insertSignal={activeTab.insertSignal}
                  onChangeHtml={(nextHtml) =>
                    updateTab(activeTab.id, (t) => ({ ...t, wordHtml: nextHtml, dirty: true }))
                  }
                />
              ) : activeTab.kind === 'excel' ? (
                <OfficeSheetEditor
                  sheets={activeTab.sheets}
                  onChangeSheets={(nextSheets) =>
                    updateTab(activeTab.id, (t) => ({ ...t, sheets: nextSheets, dirty: true }))
                  }
                />
              ) : activeTab.kind === 'slides' ? (
                <OfficeSlidesEditor
                  slides={activeTab.slides}
                  onChangeSlides={(nextSlides) =>
                    updateTab(activeTab.id, (t) => ({ ...t, slides: nextSlides, dirty: true }))
                  }
                />
              ) : activeTab.kind === 'pdf' ? (
                <OfficePdfViewer blob={activeTab.pdfBlob} fileName={activeTab.fileName} />
              ) : (
                <OfficeTextEditor
                  text={activeTab.textContent}
                  isMarkdown={activeTab.kind === 'markdown'}
                  fileName={activeTab.fileName}
                  onChangeText={(nextText) =>
                    updateTab(activeTab.id, (t) => ({ ...t, textContent: nextText, dirty: true }))
                  }
                />
              )}
            </div>

            {aiPanelOpen && (
              <OfficeAiSidePanel
                fileName={activeTab.fileName}
                getDocumentExcerpt={getActiveDocumentExcerpt}
                canInsertText={activeTab.kind === 'word' || activeTab.kind === 'markdown' || activeTab.kind === 'text'}
                onInsertText={handleInsertAiText}
                onClose={() => setAiPanelOpen(false)}
              />
            )}
          </div>
        )}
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
