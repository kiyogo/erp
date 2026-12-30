// The browser owns scrolling. Only the two active handles are drawn outside the layout.
const hosts = [
  '.kiyovn-main-content', '.kiyovn-os-app-sidebar', '.kiyovn-thispc-sidebar',
  '.ant-modal-body', '.ant-drawer-body', '.ant-table-content', '.ant-table-body',
  '.kiyovn-data-table-shell', '.kiyovn-office-hub', '.kiyovn-office-sheet-scroll',
  '.kiyovn-office-word-canvas', '.kiyovn-office-slides-strip', '.kiyovn-office-tabbar',
  '.kiyovn-os-start-results', '.kiyovn-alert-center-scroll',
].join(',');

export function scrollHandle(view: number, total: number, offset: number) {
  const range = total - view;
  const track = view - 8;
  if (range <= 0 || track <= 24) return null;
  const length = Math.max(24, track * view / total);
  const scale = (track - length) / range;
  return { start: 4 + Math.min(range, Math.max(0, offset)) * scale, length, scale };
}

export function isThumbFullyVisible(
  host: Pick<HTMLElement, 'contains'>,
  x: number,
  y: number,
  w: number,
  h: number,
  pointLookup: (px: number, py: number) => Element | null = (px, py) => document.elementFromPoint(px, py),
) {
  const samplePoints = [
    [x + w / 2, y + h / 2],
    [x + Math.min(w / 2, 2), y + Math.min(h / 2, 2)],
    [x + w - Math.min(w / 2, 2), y + Math.min(h / 2, 2)],
    [x + Math.min(w / 2, 2), y + h - Math.min(h / 2, 2)],
    [x + w - Math.min(w / 2, 2), y + h - Math.min(h / 2, 2)],
  ];
  return samplePoints.every(([px, py]) => {
    const hit = pointLookup(px, py);
    return Boolean(hit && host.contains(hit));
  });
}

export function computeDynamicDragOffset(
  originOffset: number,
  pointerDelta: number,
  view: number,
  total: number,
  fallbackScale: number,
) {
  const live = scrollHandle(view, total, originOffset);
  const scale = live?.scale || fallbackScale || 1;
  return originOffset + pointerDelta / scale;
}

export function installCanvasScrollbars() {
  const media = matchMedia('(any-pointer: fine) and (forced-colors: none)');
  const style = document.createElement('style');
  style.textContent = `
    html:root:root :is(${hosts}) { scrollbar-width: none !important; }
    html:root:root :is(${hosts})::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }
    @media print { .kiyovn-scroll-handle { display: none } }
  `;
  const bars = [true, false].map(vertical => {
    const el = document.createElement('canvas');
    el.className = 'kiyovn-scroll-handle';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;pointer-events:none;z-index:2147483646;display:none;touch-action:none';
    return { el, ctx: el.getContext('2d'), vertical, host: null as HTMLElement | null, scale: 1 };
  });
  if (!bars.every(bar => bar.ctx) || !window.ResizeObserver) return;
  let drag: { bar: typeof bars[number]; pointer: number; origin: number; offset: number } | undefined;
  let frame = 0;
  let timer = 0;
  const observer = new ResizeObserver(schedule);
  function hide() {
    if (drag) return;
    nearest = null;
    observer.disconnect();
    for (const bar of bars) {
      bar.el.style.display = 'none';
      bar.host = null;
    }
  }
  function draw() {
    frame = 0;
    for (const { el, ctx, host, vertical } of bars) {
      el.style.display = 'none';
      if (!host?.isConnected) continue;
      const handle = vertical
        ? scrollHandle(host.clientHeight, host.scrollHeight, host.scrollTop)
        : scrollHandle(host.clientWidth, host.scrollWidth, host.scrollLeft);
      if (!handle) continue;
      const rect = host.getBoundingClientRect();
      const x = rect.left + host.clientLeft + (vertical ? host.clientWidth - 11 : handle.start);
      const y = rect.top + host.clientTop + (vertical ? handle.start : host.clientHeight - 11);
      const w = vertical ? 11 : handle.length;
      const h = vertical ? handle.length : 11;
      // Check all 4 corners + midpoint so a floating dialog covering either end blocks dragging through it.
      if (!isThumbFullyVisible(host, x, y, w, h)) continue;
      Object.assign(el.style, { display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      const ratio = window.devicePixelRatio || 1;
      el.width = Math.ceil(w * ratio);
      el.height = Math.ceil(h * ratio);
      ctx.scale(ratio, ratio);
      ctx.fillStyle = drag?.bar.el === el ? '#009688' : 'rgba(100,116,139,.73)';
      ctx.beginPath();
      if (vertical) ctx.roundRect(3, 0, 5, h, 3);
      else ctx.roundRect(0, 3, w, 5, 3);
      ctx.fill();
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  let nearest: HTMLElement | null;
  function show(target: EventTarget | null, moving = false) {
    if (!drag) {
      if (!(target instanceof Element)) return;
      let host = target.closest<HTMLElement>(hosts);
      if (moving && host === nearest) {
        if (host) {
          window.clearTimeout(timer);
          timer = window.setTimeout(hide, 1350);
        }
        return;
      }
      nearest = host;
      observer.disconnect();
      const pending = new Set(bars);
      while (host && pending.size) {
        const css = getComputedStyle(host);
        for (const bar of pending) {
          const { vertical } = bar;
          if (!['auto', 'scroll'].includes(vertical ? css.overflowY : css.overflowX)) continue;
          const handle = vertical ? scrollHandle(host.clientHeight, host.scrollHeight, host.scrollTop)
            : scrollHandle(host.clientWidth, host.scrollWidth, host.scrollLeft);
          if (!handle) continue;
          observer.observe(host);
          bar.host = host;
          bar.scale = handle.scale;
          pending.delete(bar);
        }
        host = host.parentElement?.closest<HTMLElement>(hosts);
      }
      for (const bar of pending) bar.host = null;
    }
    window.clearTimeout(timer);
    timer = window.setTimeout(hide, 1350);
    schedule();
  }
  function move(e: PointerEvent) {
    if (!drag) return show(e.target, true);
    if (e.pointerId !== drag.pointer) return;
    const { bar, origin, offset } = drag;
    const host = bar.host;
    if (!host?.isConnected) return;
    const next = bar.vertical
      ? computeDynamicDragOffset(offset, e.clientY - origin, host.clientHeight, host.scrollHeight, bar.scale)
      : computeDynamicDragOffset(offset, e.clientX - origin, host.clientWidth, host.scrollWidth, bar.scale);
    if (bar.vertical) host.scrollTop = next;
    else host.scrollLeft = next;
    schedule();
  }
  function start(e: PointerEvent) {
    if (drag || e.button !== 0 || e.pointerType === 'touch') return;
    for (const bar of bars) {
      if (!bar.host || !bar.host.contains(e.target as Node)) continue;
      const r = bar.el.getBoundingClientRect();
      if (!r.width || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
      e.preventDefault();
      e.stopPropagation();
      drag = { bar, pointer: e.pointerId, origin: bar.vertical ? e.clientY : e.clientX,
        offset: bar.vertical ? bar.host.scrollTop : bar.host.scrollLeft };
      bar.el.setPointerCapture(e.pointerId);
      schedule();
      return;
    }
  }
  function end(e: PointerEvent) {
    if (drag?.pointer !== e.pointerId) return;
    drag = undefined;
    hide();
  }
  function scroll(e: Event) { show(e.target); }
  function toggle() {
    if (media.matches) {
      document.head.append(style);
      document.body.append(...bars.map(bar => bar.el));
      document.addEventListener('scroll', scroll, true);
      document.addEventListener('pointermove', move, true);
      document.addEventListener('pointerdown', start, true);
      document.addEventListener('lostpointercapture', end, true);
      window.addEventListener('resize', schedule);
    } else {
      drag = undefined;
      hide();
      style.remove();
      for (const bar of bars) bar.el.remove();
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('pointermove', move, true);
      document.removeEventListener('pointerdown', start, true);
      document.removeEventListener('lostpointercapture', end, true);
      window.removeEventListener('resize', schedule);
    }
  }
  if (bars[0].ctx.roundRect) {
    toggle();
    media.addEventListener('change', toggle);
  }
}
