// Các chỗ web dùng địa chỉ trang hiện tại để tạo liên kết cho người khác hoặc hệ thống ngoài. Trong ứng dụng, địa chỉ đó phải là máy chủ.
// Không sửa mã nguồn web; nếu web đổi làm mất đoạn cần thay thì build báo lỗi thay vì âm thầm bỏ qua.
const ORIGIN = 'window.__KIYO_SERVER_ORIGIN__';
const PAGE = `(${ORIGIN} + window.location.pathname + window.location.search + window.location.hash)`;

export const FILE_RULES = {
  'modules/hr/RecruitmentModule.tsx': [['new URL(window.location.href)', `new URL(${PAGE})`]],
  'modules/employee/EmployeeProfileWizard.tsx': [["window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'", 'false']],
  // Google chặn đăng nhập trong WebView, nên ẩn nút thay vì để người dùng gặp lỗi.
  'pages/Login.tsx': [['await authApi.getGoogleConfig()', "{ data: { configured: false, clientId: '', allowedDomain: '' } }"],
    ["{!mfaChallenge && <div style={{ margin: '18px 0 14px'", "{false && <div style={{ margin: '18px 0 14px'"]],
};

export function transformSource(relativePath, code) {
  let result = code;
  for (const [from, to] of FILE_RULES[relativePath] || []) {
    if (!result.includes(from)) throw new Error(`Không tìm thấy đoạn cần thay trong ${relativePath}: ${from}`);
    result = result.replaceAll(from, to);
  }
  return result.replaceAll('window.location.origin', ORIGIN);
}

export function transformHtml(html) {
  const entry = /<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/;
  const match = entry.exec(html);
  if (!match) throw new Error('Không tìm thấy tệp khởi động của web trong index.html.');
  return html
    .replace(entry, '')
    .replace(/<meta name="viewport"[^>]*>/, '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />')
    .replace('</body>', `  <script>window.__KIYO_ENTRY__ = ${JSON.stringify(match[1])};</script>\n    <script src="/kiyo-bridge.js"></script>\n  </body>`);
}
