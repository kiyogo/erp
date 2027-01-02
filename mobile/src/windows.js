import { Browser } from '@capacitor/browser';
import { KiyoNative, blobToDataUrl, readBlob, saveBlob } from './files.js';
import { toServerUrl } from './server.js';
import { el, toast } from './ui.js';

const overlays = [];
export const closeTopOverlay = () => { const top = overlays.pop(); top?.(); return Boolean(top); };

async function inlineImages(root) {
  await Promise.all([...root.querySelectorAll('img')].map(async (image) => {
    if (!image.src || image.src.startsWith('data:')) return;
    try { image.setAttribute('src', await blobToDataUrl(await readBlob(image.src))); } catch { /* ảnh lỗi thì in phần còn lại */ }
  }));
}

async function printDocument(doc) {
  try {
    await inlineImages(doc);
    await KiyoNative.print({ html: `<!doctype html>${doc.documentElement.outerHTML}`, title: doc.title || 'KIYO ERP' });
  } catch (error) {
    toast(`Không in được: ${error?.message || error}`);
  }
}

/** Ứng dụng không có cửa sổ phụ: cửa sổ bật lên của web được hiện thành lớp phủ toàn màn hình. */
function openOverlay() {
  const frame = el('iframe', { style: 'flex:1;border:0;width:100%;background:#fff' });
  const button = 'height:36px;padding:0 14px;border:1px solid #d9d9d9;border-radius:6px;background:#fff;color:#212121;font-size:14px';
  const print = el('button', { type: 'button', style: button, textContent: 'In' });
  const close = el('button', { type: 'button', style: button, textContent: 'Đóng' });
  const root = el('div', { style: 'position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:#fff' },
    el('div', { style: 'display:flex;justify-content:space-between;padding:8px 12px;background:#f5f5f5' }, close, print), frame);
  document.body.append(root);
  let closed = false;
  const dispose = () => { closed = true; root.remove(); };
  overlays.push(dispose);
  const remove = () => { const index = overlays.indexOf(dispose); if (index >= 0) overlays.splice(index, 1); dispose(); };
  const popup = frame.contentWindow;
  const runPrint = () => void printDocument(frame.contentDocument);
  popup.print = runPrint;
  popup.close = remove;
  Object.defineProperty(popup, 'closed', { configurable: true, get: () => closed });
  close.onclick = remove;
  print.onclick = runPrint;
  return popup;
}

async function openBlob(url) {
  try {
    const blob = await readBlob(url);
    if (!/^(text\/html|image\/)/.test(blob.type)) { await saveBlob(blob, 'tai_lieu'); return; }
    const popup = openOverlay();
    popup.document.write(blob.type.startsWith('image/')
      ? `<meta name="viewport" content="width=device-width"><img style="max-width:100%" src="${await blobToDataUrl(blob)}">`
      : await blob.text());
    popup.document.close();
  } catch (error) {
    toast(`Không mở được tệp: ${error?.message || error}`);
  }
}

export function installWindows(server) {
  const open = (rawUrl) => {
    const url = String(rawUrl ?? '');
    if (!url || url === 'about:blank') return openOverlay();
    if (url.startsWith('blob:')) { void openBlob(url); return window; }
    const target = new URL(toServerUrl(url, server, location.origin), location.href);
    if (target.origin === location.origin) location.assign(target.href);
    else if (/^https?:$/.test(target.protocol)) void Browser.open({ url: target.href });
    else location.assign(target.href);
    return window;
  };
  window.open = open;
  window.print = () => void KiyoNative.print({ title: document.title }).catch((error) => toast(`Không in được: ${error?.message || error}`));
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[target="_blank"]') : null;
    if (!link || link.hasAttribute('download') || event.defaultPrevented || !link.href) return;
    event.preventDefault();
    open(link.href);
  });
}
