import React, { useEffect, useState } from 'react';
import {
  ArrowLeftOutlined,
  ArrowRightOutlined,
  CloseOutlined,
  ExportOutlined,
  GlobalOutlined,
  HomeOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  StarFilled,
  StarOutlined,
} from '@ant-design/icons';
import { Button, Input, message } from '../../custom-ui';
import { OsAppIcon } from '../osIcons';

interface BrowserBookmark {
  id: string;
  title: string;
  url: string;
}

interface BrowserTab {
  id: string;
  title: string;
  url: string;
  history: string[];
  historyIndex: number;
  reloadKey: number;
}

const BOOKMARKS_KEY = 'kiyovn_os_browser_bookmarks_v1';

const DEFAULT_BOOKMARKS: BrowserBookmark[] = [
  { id: 'bm_chat', title: 'KIYO Chat', url: 'https://chat.kiyo.vn' },
  { id: 'bm_wiki', title: 'Wikipedia VN', url: 'https://vi.wikipedia.org' },
  { id: 'bm_bing', title: 'Bing Tìm kiếm', url: 'https://www.bing.com' },
  { id: 'bm_tax', title: 'Thuế điện tử', url: 'https://thuedientu.gdt.gov.vn' },
  { id: 'bm_sepay', title: 'SePay', url: 'https://sepay.vn' },
  { id: 'bm_github', title: 'GitHub', url: 'https://github.com' },
];

let browserTabSeq = 0;
function nextBrowserTabId(): string {
  browserTabSeq += 1;
  return `chrome_tab_${browserTabSeq}`;
}

let bookmarkSeq = 10;
function nextBookmarkId(): string {
  bookmarkSeq += 1;
  return `bm_custom_${bookmarkSeq}`;
}

function normalizeBrowserInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+([/?#].*)?$/.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return `https://www.bing.com/search?q=${encodeURIComponent(trimmed)}`;
}

function titleFromUrl(url: string): string {
  if (!url) return 'Thẻ mới';
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

function readStoredBookmarks(): BrowserBookmark[] {
  if (typeof window === 'undefined') return DEFAULT_BOOKMARKS;
  try {
    const raw = localStorage.getItem(BOOKMARKS_KEY);
    if (!raw) return DEFAULT_BOOKMARKS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // ignore storage read error
  }
  return DEFAULT_BOOKMARKS;
}

export const OsBrowserApp: React.FC = () => {
  const [tabs, setTabs] = useState<BrowserTab[]>(() => [
    {
      id: nextBrowserTabId(),
      title: 'Thẻ mới',
      url: '',
      history: [''],
      historyIndex: 0,
      reloadKey: 0,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [addressText, setAddressText] = useState('');
  const [newTabSearch, setNewTabSearch] = useState('');
  const [bookmarks, setBookmarks] = useState<BrowserBookmark[]>(readStoredBookmarks);

  const activeTab = tabs.find((t) => t.id === activeTabId) || tabs[0];

  useEffect(() => {
    setAddressText(activeTab?.url || '');
  }, [activeTab?.id, activeTab?.url]);

  const saveBookmarks = (next: BrowserBookmark[]) => {
    setBookmarks(next);
    try {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage write error
    }
  };

  const navigateTab = (tabId: string, rawInput: string) => {
    const nextUrl = rawInput ? normalizeBrowserInput(rawInput) : '';
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== tabId) return tab;
        const nextHistory = [...tab.history.slice(0, tab.historyIndex + 1), nextUrl];
        return {
          ...tab,
          url: nextUrl,
          title: titleFromUrl(nextUrl),
          history: nextHistory,
          historyIndex: nextHistory.length - 1,
          reloadKey: tab.reloadKey + 1,
        };
      }),
    );
  };

  const addNewTab = (initialUrl = '') => {
    const norm = initialUrl ? normalizeBrowserInput(initialUrl) : '';
    const created: BrowserTab = {
      id: nextBrowserTabId(),
      title: titleFromUrl(norm),
      url: norm,
      history: [norm],
      historyIndex: 0,
      reloadKey: 0,
    };
    setTabs((prev) => [...prev, created]);
    setActiveTabId(created.id);
  };

  const closeTab = (tabId: string) => {
    if (tabs.length <= 1) {
      navigateTab(tabId, '');
      return;
    }
    const idx = tabs.findIndex((t) => t.id === tabId);
    const remaining = tabs.filter((t) => t.id !== tabId);
    setTabs(remaining);
    if (activeTabId === tabId) {
      const fallback = remaining[Math.max(0, idx - 1)] || remaining[0];
      setActiveTabId(fallback.id);
    }
  };

  const goBack = () => {
    if (!activeTab || activeTab.historyIndex <= 0) return;
    const nextIdx = activeTab.historyIndex - 1;
    const url = activeTab.history[nextIdx];
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, historyIndex: nextIdx, url, title: titleFromUrl(url) }
          : t,
      ),
    );
  };

  const goForward = () => {
    if (!activeTab || activeTab.historyIndex >= activeTab.history.length - 1) return;
    const nextIdx = activeTab.historyIndex + 1;
    const url = activeTab.history[nextIdx];
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id
          ? { ...t, historyIndex: nextIdx, url, title: titleFromUrl(url) }
          : t,
      ),
    );
  };

  const reloadActive = () => {
    if (!activeTab) return;
    setTabs((prev) =>
      prev.map((t) => (t.id === activeTab.id ? { ...t, reloadKey: t.reloadKey + 1 } : t)),
    );
  };

  const isBookmarked = Boolean(activeTab?.url && bookmarks.some((b) => b.url === activeTab.url));

  const toggleBookmark = () => {
    if (!activeTab?.url) return;
    if (isBookmarked) {
      saveBookmarks(bookmarks.filter((b) => b.url !== activeTab.url));
      message.info('Đã bỏ dấu trang.');
    } else {
      saveBookmarks([
        ...bookmarks,
        { id: nextBookmarkId(), title: activeTab.title || activeTab.url, url: activeTab.url },
      ]);
      message.success('Đã thêm vào thanh dấu trang.');
    }
  };

  return (
    <div className="kiyovn-browser-root">
      {/* Chrome-style Top Tab Strip */}
      <div className="kiyovn-browser-tabstrip">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`kiyovn-browser-tab ${tab.id === activeTab.id ? 'is-active' : ''}`}
            onClick={() => setActiveTabId(tab.id)}
          >
            <GlobalOutlined style={{ fontSize: 12, color: tab.id === activeTab.id ? '#009688' : 'var(--text-muted, #64748B)', flexShrink: 0 }} />
            <span className="kiyovn-browser-tab-title" title={tab.url || tab.title}>
              {tab.title}
            </span>
            <button
              type="button"
              className="kiyovn-browser-tab-close"
              title="Đóng thẻ"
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
          className="kiyovn-browser-tab-new"
          title="Mở thẻ mới"
          onClick={() => addNewTab('')}
        >
          <PlusOutlined style={{ fontSize: 12 }} />
        </button>
      </div>

      {/* Chrome Navigation + Omnibox Toolbar */}
      <div className="kiyovn-browser-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <Button
            className="ant-btn-square-icon"
            icon={<ArrowLeftOutlined />}
            title="Quay lại"
            disabled={!activeTab || activeTab.historyIndex <= 0}
            onClick={goBack}
          />
          <Button
            className="ant-btn-square-icon"
            icon={<ArrowRightOutlined />}
            title="Tiến tới"
            disabled={!activeTab || activeTab.historyIndex >= activeTab.history.length - 1}
            onClick={goForward}
          />
          <Button
            className="ant-btn-square-icon"
            icon={<ReloadOutlined />}
            title="Tải lại trang"
            onClick={reloadActive}
          />
          <Button
            className="ant-btn-square-icon"
            icon={<HomeOutlined />}
            title="Trang thẻ mới"
            onClick={() => navigateTab(activeTab.id, '')}
          />
        </div>

        <form
          style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 6 }}
          onSubmit={(e) => {
            e.preventDefault();
            navigateTab(activeTab.id, addressText);
          }}
        >
          <Input
            prefix={<SearchOutlined style={{ color: 'var(--text-muted, #64748B)' }} />}
            placeholder="Nhập địa chỉ web (ví dụ: chat.kiyo.vn) hoặc từ khóa tìm kiếm..."
            value={addressText}
            onChange={(e) => setAddressText(e.target.value)}
            style={{ width: '100%' }}
          />
        </form>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Button
            className="ant-btn-square-icon"
            title={isBookmarked ? 'Bỏ dấu trang' : 'Lưu dấu trang'}
            disabled={!activeTab?.url}
            icon={isBookmarked ? <StarFilled style={{ color: '#F59E0B' }} /> : <StarOutlined />}
            onClick={toggleBookmark}
          />
          {activeTab?.url && (
            <Button
              icon={<ExportOutlined />}
              title="Mở trang này trong tab trình duyệt thật (nếu trang chặn khung nhúng)"
              onClick={() => window.open(activeTab.url, '_blank', 'noopener,noreferrer')}
            >
              Mở ngoài
            </Button>
          )}
        </div>
      </div>

      {/* Bookmarks Bar */}
      <div className="kiyovn-browser-bookmarks">
        {bookmarks.map((bm) => (
          <button
            key={bm.id}
            type="button"
            className="kiyovn-browser-bookmark-pill"
            title={bm.url}
            onClick={() => navigateTab(activeTab.id, bm.url)}
          >
            <GlobalOutlined style={{ fontSize: 11, color: '#009688' }} />
            <span>{bm.title}</span>
          </button>
        ))}
      </div>

      {/* Viewport: Speed Dial New Tab OR Embedded Live Web Page */}
      <div className="kiyovn-browser-viewport">
        {!activeTab?.url ? (
          <div className="kiyovn-browser-newtab">
            <OsAppIcon iconId="browser" size={56} />
            <div style={{ fontSize: 22, color: 'var(--text-primary, #0F172A)', marginTop: 10 }}>
              Trình duyệt Chrome
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted, #64748B)', marginTop: 4 }}>
              Truy cập nhanh trang web, tra cứu tài liệu và làm việc đa cửa sổ ngay trên KIYOVN OS
            </div>

            <form
              style={{ width: '100%', maxWidth: 540, marginTop: 18, display: 'flex', gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (!newTabSearch.trim()) return;
                navigateTab(activeTab.id, newTabSearch);
                setNewTabSearch('');
              }}
            >
              <Input
                prefix={<SearchOutlined style={{ color: 'var(--text-muted, #64748B)' }} />}
                placeholder="Tìm kiếm trên web hoặc nhập URL..."
                value={newTabSearch}
                onChange={(e) => setNewTabSearch(e.target.value)}
                style={{ flex: 1 }}
              />
              <Button type="primary" htmlType="submit">
                Đi tới
              </Button>
            </form>

            <div className="kiyovn-browser-speeddial">
              {bookmarks.map((bm) => (
                <button
                  key={bm.id}
                  type="button"
                  className="kiyovn-browser-dial-card"
                  onClick={() => navigateTab(activeTab.id, bm.url)}
                >
                  <div className="kiyovn-browser-dial-avatar">
                    <GlobalOutlined style={{ fontSize: 18, color: '#009688' }} />
                  </div>
                  <div style={{ fontSize: 13, color: 'var(--text-primary, #0F172A)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                    {bm.title}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted, #64748B)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                    {titleFromUrl(bm.url)}
                  </div>
                </button>
              ))}
            </div>

            <div style={{ fontSize: 12, color: 'var(--text-muted, #64748B)', marginTop: 18, maxWidth: 540, textAlign: 'center', lineHeight: 1.5 }}>
              Lưu ý: Một số website bên ngoài chặn hiển thị trong khung nhúng (X-Frame-Options). Khi gặp trang trống, bấm nút Mở ngoài ở góc phải thanh địa chỉ để mở trực tiếp trên trình duyệt máy tính.
            </div>
          </div>
        ) : (
          <iframe
            key={`${activeTab.id}-${activeTab.reloadKey}`}
            title={activeTab.title}
            src={activeTab.url}
            className="kiyovn-browser-iframe"
            allow="clipboard-read; clipboard-write; fullscreen"
            referrerPolicy="no-referrer-when-downgrade"
          />
        )}
      </div>
    </div>
  );
};
