import React, { useEffect, useRef, useState } from 'react';
import { ExportOutlined, ReloadOutlined } from '@ant-design/icons';
import { Button } from '../../custom-ui';
import { OsAppIcon } from '../osIcons';

export const EXTERNAL_CHAT_URL = 'https://chat.kiyo.vn';

const LEGACY_CHAT_STORAGE_PREFIXES = [
  'kiyovn.chat.',
  'enterprise-tax.discord-chat.',
];

function purgeLegacyChatClientStorage(): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    const keysToDelete: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && LEGACY_CHAT_STORAGE_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage restriction errors in embedded/private contexts
  }
}

export const OsChatApp: React.FC = () => {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const pendingExternalAuthRef = useRef(false);

  useEffect(() => {
    purgeLegacyChatClientStorage();
  }, []);

  useEffect(() => {
    const onReturnFocus = () => {
      if (!pendingExternalAuthRef.current) return;
      pendingExternalAuthRef.current = false;
      setLoaded(false);
      setReloadNonce((n) => n + 1);
    };
    window.addEventListener('focus', onReturnFocus);
    return () => window.removeEventListener('focus', onReturnFocus);
  }, []);

  const handleReload = () => {
    setLoaded(false);
    setReloadNonce((n) => n + 1);
  };

  const handleOpenExternalTab = () => {
    pendingExternalAuthRef.current = true;
    window.open(EXTERNAL_CHAT_URL, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      className="kiyovn-chat-webview-shell"
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: 0,
        background: 'var(--bg-surface, #FFFFFF)',
        overflow: 'hidden',
      }}
    >
      {/* Slim Windows 11 WebView Header Strip */}
      <div
        style={{
          height: 44,
          flexShrink: 0,
          padding: '0 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          background: 'var(--os-mica-sidebar, var(--bg-subtle, #F3F3F3))',
          borderBottom: '1px solid var(--border-color, #E2E8F0)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <OsAppIcon iconId="chat" size={20} />
          <span
            style={{
              fontSize: 13,
              color: 'var(--text-primary, #111827)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {EXTERNAL_CHAT_URL}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <Button icon={<ReloadOutlined />} onClick={handleReload}>
            Tải lại
          </Button>
          <Button
            type="primary"
            icon={<ExportOutlined />}
            style={{
              backgroundColor: 'var(--os-accent, #009688)',
              borderColor: 'var(--os-accent, #009688)',
              color: '#FFFFFF',
            }}
            onClick={handleOpenExternalTab}
          >
            Mở tab mới
          </Button>
        </div>
      </div>

      {/* Full-Bleed Embedded chat.kiyo.vn Frame */}
      <div style={{ position: 'relative', flex: 1, minHeight: 0, width: '100%' }}>
        {!loaded && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 2,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              background: 'var(--bg-surface, #FFFFFF)',
              color: 'var(--text-secondary, #475569)',
              fontSize: 13.5,
            }}
          >
            <OsAppIcon iconId="chat" size={44} />
            <div>Đang kết nối tới chat.kiyo.vn...</div>
          </div>
        )}

        <iframe
          key={reloadNonce}
          title="Chat KIYO (chat.kiyo.vn)"
          src={EXTERNAL_CHAT_URL}
          onLoad={() => setLoaded(true)}
          allow="clipboard-read; clipboard-write; microphone; camera; fullscreen; autoplay; display-capture"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          style={{
            width: '100%',
            height: '100%',
            border: 'none',
            display: 'block',
            background: 'var(--bg-surface, #FFFFFF)',
          }}
        />
      </div>
    </div>
  );
};
