import { App } from '@capacitor/app';
import { installDownloads, trackBlobs } from './files.js';
import { installNetwork } from './network.js';
import { SERVER_KEY, SESSION_KEYS } from './server.js';
import { askServer, checkServer } from './setup.js';
import { el } from './ui.js';
import { closeTopOverlay, installWindows } from './windows.js';

/** Đổi sang máy chủ khác thì bỏ phiên cũ, để mã đăng nhập không bị gửi cho máy chủ mới. */
function saveServer(server) {
  const previous = localStorage.getItem(SERVER_KEY);
  if (previous && previous !== server) for (const key of SESSION_KEYS) localStorage.removeItem(key);
  localStorage.setItem(SERVER_KEY, server);
}

function installServerButton(server) {
  const button = el('button', { type: 'button', textContent: `Máy chủ: ${server.replace(/^https?:\/\//, '')}`,
    style: 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:2000;max-width:90vw;height:36px;padding:0 14px;border:1px solid #d9d9d9;border-radius:6px;background:#fff;color:#212121;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap' });
  button.onclick = async () => {
    const next = await askServer({ value: server, onCancel() {} });
    saveServer(next);
    location.assign('/login');
  };
  const update = () => { button.hidden = !location.pathname.startsWith('/login'); };
  for (const method of ['pushState', 'replaceState']) {
    const original = history[method].bind(history);
    history[method] = (...args) => { original(...args); update(); };
  }
  window.addEventListener('popstate', update);
  update();
  document.body.append(button);
}

function installBackButton() {
  void App.addListener('backButton', ({ canGoBack }) => {
    if (closeTopOverlay()) return;
    const dialogs = [...document.querySelectorAll('.ant-modal-close, .ant-drawer-close')].filter((node) => node.getClientRects().length);
    if (dialogs.length) { dialogs.at(-1).click(); return; }
    if (canGoBack && !/^\/(login|admin\/dashboard|employee\/home)\/?$/.test(location.pathname)) history.back();
    else void App.minimizeApp();
  });
}

async function boot() {
  installBackButton();
  let server = localStorage.getItem(SERVER_KEY);
  const problem = server ? await checkServer(server) : '';
  if (!server || problem) {
    server = await askServer({ value: server || '', error: problem });
    saveServer(server);
  }
  window.__KIYO_SERVER_ORIGIN__ = server;
  // Khóa truy cập gắn với tên miền của web nên không dùng được trong ứng dụng; web tự ẩn khi trình duyệt không hỗ trợ.
  try { Object.defineProperty(window, 'PublicKeyCredential', { value: undefined, configurable: true }); } catch { /* giữ nguyên */ }
  trackBlobs();
  installNetwork(server);
  installDownloads();
  installWindows(server);
  installServerButton(server);
  await import(window.__KIYO_ENTRY__);
}

void boot();
