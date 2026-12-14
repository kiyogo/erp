import React, { useContext } from 'react';

export const PortalContainerContext = React.createContext<HTMLElement | null>(null);

let activeOsWindowPortalTarget: HTMLElement | null = null;

export function setActiveOsWindowPortalTarget(el: HTMLElement | null): void {
  activeOsWindowPortalTarget = el;
}

export function clearActiveOsWindowPortalTarget(el: HTMLElement | null): void {
  if (activeOsWindowPortalTarget === el) {
    activeOsWindowPortalTarget = null;
  }
}

export function getActiveOsWindowPortalTarget(): HTMLElement | null {
  if (activeOsWindowPortalTarget && activeOsWindowPortalTarget.isConnected) {
    return activeOsWindowPortalTarget;
  }
  return null;
}

export function usePortalContainer(): HTMLElement | null {
  const ctx = useContext(PortalContainerContext);
  if (ctx && ctx.isConnected) return ctx;
  return null;
}

export interface ScopedPopupCoords {
  position: 'fixed' | 'absolute';
  top?: number | string;
  left?: number | string;
  right?: number | string;
}

function toNumberCoord(v?: number | string): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const parsed = Number.parseFloat(v);
    if (Number.isFinite(parsed) && /^[\d.\-+]+(?:px)?$/i.test(v.trim())) return parsed;
  }
  return undefined;
}

/**
 * Converts viewport-fixed coordinates (top/left/right) into coordinates relative to
 * an OS App Window's portal container, clamping inside the window bounds so menus,
 * selects, datepickers, tooltips and popconfirms always stay inside the app window.
 */
export function toScopedPortalPosition(
  portalContainer: HTMLElement | null,
  coords: { top?: number | string; left?: number | string; right?: number | string },
  estWidth = 0,
  estHeight = 0,
): ScopedPopupCoords {
  if (!portalContainer) {
    return {
      position: 'fixed',
      top: coords.top,
      left: coords.left,
      right: coords.right,
    };
  }

  const rect = portalContainer.getBoundingClientRect();
  const pad = 6;
  const numTop = toNumberCoord(coords.top);
  const numLeft = toNumberCoord(coords.left);
  const numRight = toNumberCoord(coords.right);

  let top: number | string | undefined = numTop !== undefined ? numTop - rect.top : coords.top;
  let left: number | string | undefined = numLeft !== undefined ? numLeft - rect.left : coords.left;
  let right: number | string | undefined = numRight !== undefined ? numRight - (window.innerWidth - rect.right) : coords.right;

  if (typeof top === 'number') {
    const maxTop = Math.max(pad, rect.height - (estHeight > 0 ? Math.min(estHeight, rect.height - pad * 2) : 44) - pad);
    top = Math.max(pad, Math.min(top, maxTop));
  }

  if (typeof left === 'number') {
    const maxLeft = Math.max(pad, rect.width - (estWidth > 0 ? Math.min(estWidth, rect.width - pad * 2) : 120) - pad);
    left = Math.max(pad, Math.min(left, maxLeft));
  }

  if (typeof right === 'number') {
    right = Math.max(pad, Math.min(right, Math.max(pad, rect.width - 120)));
  }

  return {
    position: 'absolute',
    top,
    left,
    right,
  };
}
