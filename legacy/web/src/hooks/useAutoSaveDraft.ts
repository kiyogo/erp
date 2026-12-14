import { useCallback, useEffect, useState } from 'react';

export interface SavedDraftEnvelope<T> {
  savedAt: string;
  data: T;
}

/**
 * Automatically persists unsaved voucher/form drafts to browser localStorage
 * so accountants never lose data on accidental close or network interruption.
 */
export function useAutoSaveDraft<T>(storageKey: string, enabled: boolean, value: T, intervalMs = 8000) {
  const fullKey = `kiyovn_autosave_draft:${storageKey}`;
  const [savedDraft, setSavedDraft] = useState<SavedDraftEnvelope<T> | null>(() => {
    try {
      const raw = window.localStorage.getItem(fullKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.data ? parsed : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (!enabled) return;
    const timer = window.setInterval(() => {
      try {
        const envelope: SavedDraftEnvelope<T> = {
          savedAt: new Date().toISOString(),
          data: value,
        };
        window.localStorage.setItem(fullKey, JSON.stringify(envelope));
        setSavedDraft(envelope);
      } catch {
        // Ignore storage quota errors cleanly
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [enabled, fullKey, intervalMs, value]);

  const clearDraft = useCallback(() => {
    try {
      window.localStorage.removeItem(fullKey);
    } catch {
      // Ignore storage errors
    }
    setSavedDraft(null);
  }, [fullKey]);

  const saveNow = useCallback(
    (snapshot: T) => {
      try {
        const envelope: SavedDraftEnvelope<T> = {
          savedAt: new Date().toISOString(),
          data: snapshot,
        };
        window.localStorage.setItem(fullKey, JSON.stringify(envelope));
        setSavedDraft(envelope);
      } catch {
        // Ignore storage errors
      }
    },
    [fullKey],
  );

  return {
    savedDraft,
    clearDraft,
    saveNow,
  };
}
