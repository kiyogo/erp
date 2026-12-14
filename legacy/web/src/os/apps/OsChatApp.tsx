import React, { useEffect, useState } from 'react';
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
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    purgeLegacyChatClientStorage();
  }, []);

  return (
    <div
      className="kiyovn-chat-webview-shell"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: 0,
        background: 'var(--bg-surface, #FFFFFF)',
        overflow: 'hidden',
      }}
    >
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
  );
};
