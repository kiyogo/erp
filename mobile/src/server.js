// Địa chỉ máy chủ ERP mà ứng dụng kết nối tới, và cách đổi đường dẫn /api tương đối của web thành đường dẫn tuyệt đối.
export const SERVER_KEY = 'kiyo_mobile_server';
export const SESSION_KEYS = ['minepanel_token', 'minepanel_user', 'kiyovn_token', 'kiyovn_user'];

/** Chuẩn hóa địa chỉ người dùng nhập. Không ghi giao thức thì dùng http cho mạng nội bộ, https cho tên miền. */
export function normalizeServer(input) {
  let text = String(input || '').trim();
  if (!text) throw new Error('Hãy nhập địa chỉ máy chủ.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.split('/')[0].replace(/:\d+$/, '').toLowerCase();
    const isPrivate = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === 'localhost' || host.endsWith('.local') || !host.includes('.');
    text = `${isPrivate ? 'http' : 'https'}://${text}`;
  }
  let url;
  try { url = new URL(text); } catch { throw new Error('Địa chỉ máy chủ không hợp lệ.'); }
  if (!/^https?:$/.test(url.protocol) || !url.hostname || url.username || url.password) throw new Error('Địa chỉ máy chủ không hợp lệ.');
  return url.origin;
}

/** Trả về đường dẫn tuyệt đối nếu url trỏ tới API của web; các đường dẫn khác giữ nguyên. */
export function toServerUrl(url, server, appOrigin) {
  if (!server || typeof url !== 'string') return url;
  if (url === '/api' || url.startsWith('/api/')) return server + url;
  if (url.startsWith(`${appOrigin}/api/`)) return server + url.slice(appOrigin.length);
  return url;
}

export function safeFileName(name) {
  const clean = String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').trim();
  return clean.slice(-120) || 'tai_lieu';
}
