import { useEffect, useRef } from 'react';
import { getAppBasePath, getOrCreateDemoBrowserId, isDemoModeEnabled } from '../api/axios';
import { domainEventsApi } from '../api/endpoints';

export interface DomainEventPayload {
  id: string;
  cursorSeq: number;
  eventType: string;
  entityType: string;
  entityId: string;
  companyId: string;
  shopId: string;
  affectedModules: string[];
  payload: Record<string, any>;
  createdAt: string;
}

type Subscriber = {
  modules: Set<string>;
  handler: (evt: DomainEventPayload) => void;
};

const subscribers = new Set<Subscriber>();
let latestCursor = 0;
let connectionTimer: ReturnType<typeof setTimeout> | null = null;
let abortController: AbortController | null = null;
let reconnectAttempt = 0;
let isConnected = false;

function getStreamUrl(sinceCursor: number): string {
  const apiUrl = String((import.meta as any).env?.VITE_API_URL || '').trim();
  const base = apiUrl ? apiUrl.replace(/\/+$/, '') : `${getAppBasePath()}/api/v1`;
  return `${base}/events/stream?sinceCursor=${encodeURIComponent(String(sinceCursor))}`;
}

function notifySubscribers(evt: DomainEventPayload) {
  if (Number(evt.cursorSeq || 0) > latestCursor) {
    latestCursor = Number(evt.cursorSeq);
  }
  for (const sub of Array.from(subscribers)) {
    try {
      const mods = Array.isArray(evt.affectedModules) ? evt.affectedModules : [];
      if (sub.modules.has('*') || mods.length === 0 || mods.some((m) => sub.modules.has(m))) {
        sub.handler(evt);
      }
    } catch {
      // avoid throwing into shared SSE dispatch loop
    }
  }
}

async function catchupSinceCursor() {
  const token = typeof window !== 'undefined' ? localStorage.getItem('minepanel_token') : '';
  if (!token) return;
  try {
    const { data } = await domainEventsApi.since({ sinceCursor: latestCursor, limit: 100 });
    const list = Array.isArray(data?.events) ? data.events : [];
    for (const evt of list) {
      notifySubscribers(evt);
    }
    if (Number(data?.latestCursor || 0) > latestCursor) {
      latestCursor = Number(data.latestCursor);
    }
  } catch {
    // quiet retry on reconnect
  }
}

async function startSseLoop() {
  if (typeof window === 'undefined' || subscribers.size === 0) return;
  const token = localStorage.getItem('minepanel_token');
  if (!token) {
    scheduleReconnect();
    return;
  }

  abortController?.abort();
  const ctrl = new AbortController();
  abortController = ctrl;

  try {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      Accept: 'text/event-stream',
    };
    if (isDemoModeEnabled()) {
      const demoSid = getOrCreateDemoBrowserId();
      if (demoSid) headers['X-Demo-Browser-Id'] = demoSid;
    }
    if (latestCursor > 0) {
      headers['Last-Event-ID'] = String(latestCursor);
    }

    const res = await fetch(getStreamUrl(latestCursor), {
      method: 'GET',
      headers,
      signal: ctrl.signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`SSE HTTP ${res.status}`);
    }

    isConnected = true;
    reconnectAttempt = 0;
    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (!ctrl.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';
      for (const frame of frames) {
        const lines = frame.split('\n');
        let eventName = 'message';
        const dataLines: string[] = [];
        for (const line of lines) {
          if (!line || line.startsWith(':')) continue;
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (dataLines.length === 0) continue;
        try {
          const parsed = JSON.parse(dataLines.join('\n'));
          if (eventName === 'connected') {
            const srvCursor = Number(parsed?.latestCursor || 0);
            if (latestCursor === 0 && srvCursor > 0) latestCursor = srvCursor;
          } else if (eventName === 'domain_event') {
            notifySubscribers(parsed as DomainEventPayload);
          }
        } catch {
          // ignore malformed SSE JSON frame
        }
      }
    }
  } catch {
    isConnected = false;
  } finally {
    isConnected = false;
    if (!ctrl.signal.aborted && subscribers.size > 0) {
      scheduleReconnect();
    }
  }
}

function scheduleReconnect() {
  if (connectionTimer) clearTimeout(connectionTimer);
  if (subscribers.size === 0) return;
  const delayMs = Math.min(30000, 1000 * Math.pow(2, Math.min(reconnectAttempt, 4)));
  reconnectAttempt += 1;
  connectionTimer = setTimeout(() => {
    void catchupSinceCursor().finally(() => {
      if (!isConnected && subscribers.size > 0) void startSseLoop();
    });
  }, delayMs);
}

let localInvalidationSeq = 0;

export function emitLocalDomainInvalidation(affectedModules: string[]) {
  localInvalidationSeq += 1;
  notifySubscribers({
    id: `local-${localInvalidationSeq}`,
    cursorSeq: latestCursor,
    eventType: 'local.invalidation',
    entityType: 'local',
    entityId: '',
    companyId: '',
    shopId: '',
    affectedModules,
    payload: {},
    createdAt: new Date().toISOString(),
  });
}

export function subscribeDomainEvents(modules: string[], handler: (evt: DomainEventPayload) => void): () => void {
  const sub: Subscriber = {
    modules: new Set(modules.length > 0 ? modules : ['*']),
    handler,
  };
  const wasEmpty = subscribers.size === 0;
  subscribers.add(sub);
  if (wasEmpty && typeof window !== 'undefined') {
    void startSseLoop();
  }
  return () => {
    subscribers.delete(sub);
    if (subscribers.size === 0) {
      if (connectionTimer) clearTimeout(connectionTimer);
      connectionTimer = null;
      abortController?.abort();
      abortController = null;
      isConnected = false;
    }
  };
}

/**
 * Hook for modules/views: reloads safely on relevant domain_events without resetting active modals or unsaved inputs.
 */
export function useDomainEventInvalidation(
  modules: string[],
  onInvalidate: (evt: DomainEventPayload) => void,
  { debounceMs = 250 }: { debounceMs?: number } = {},
) {
  const callbackRef = useRef(onInvalidate);
  callbackRef.current = onInvalidate;
  const modulesKey = modules.join('|');

  useEffect(() => {
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const unsub = subscribeDomainEvents(modulesKey ? modulesKey.split('|') : ['*'], (evt) => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        callbackRef.current(evt);
      }, debounceMs);
    });
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsub();
    };
  }, [modulesKey, debounceMs]);
}
