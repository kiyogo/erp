import { normalizeServer } from './server.js';
import { el } from './ui.js';

/** Kiểm tra máy chủ trước khi vào ứng dụng, phân biệt không kết nối được với máy chủ chưa cho phép ứng dụng. */
export async function checkServer(server) {
  const url = `${server}/api/v1/health`;
  const signal = () => AbortSignal.timeout(8000);
  try {
    const response = await fetch(url, { signal: signal(), cache: 'no-store' });
    const type = response.headers.get('content-type') || '';
    if (!response.ok || !type.includes('json')) return 'Địa chỉ này có phản hồi nhưng không phải máy chủ KIYO ERP.';
    return '';
  } catch {
    try {
      await fetch(url, { signal: signal(), mode: 'no-cors', cache: 'no-store' });
      return `Máy chủ đang chạy nhưng chưa cho phép ứng dụng này. Thêm ${location.origin} vào biến CORS_ORIGIN của máy chủ rồi khởi động lại.`;
    } catch {
      return 'Không kết nối được máy chủ. Kiểm tra địa chỉ, cổng, và điện thoại có cùng mạng Wi-Fi với máy chủ không.';
    }
  }
}

/** Màn hình nhập địa chỉ máy chủ. Hoàn tất khi máy chủ trả lời đúng. */
export function askServer({ value = '', error = '', onCancel } = {}) {
  return new Promise((resolve) => {
    const input = el('input', { id: 'kiyo-server', type: 'url', value, placeholder: '192.168.1.10:8080', autocomplete: 'off', autocapitalize: 'off', spellcheck: false,
      style: 'box-sizing:border-box;width:100%;height:40px;padding:4px 11px;border:1px solid #d9d9d9;border-radius:6px;background:#fff;color:#212121;font-size:16px' });
    const note = el('div', { role: 'alert', textContent: error, style: 'min-height:21px;margin:10px 0;color:#b91c1c;overflow-wrap:anywhere' });
    const submit = el('button', { type: 'submit', textContent: 'Kết nối', style: 'width:100%;height:40px;border:0;border-radius:6px;background:#009688;color:#fff;font-size:14px' });
    const form = el('form', { noValidate: true, style: 'width:100%;max-width:360px' },
      el('div', { textContent: 'KIYO ERP', style: 'font-size:22px;margin-bottom:6px' }),
      el('div', { textContent: 'Nhập địa chỉ bạn dùng để mở ERP trên trình duyệt.', style: 'color:#757575;margin-bottom:20px' }),
      el('label', { htmlFor: 'kiyo-server', textContent: 'Địa chỉ máy chủ', style: 'display:block;margin-bottom:6px' }), input, note, submit);
    const root = el('div', { id: 'kiyo-setup', style: 'position:fixed;inset:0;z-index:2147482000;display:flex;align-items:center;justify-content:center;padding:24px;background:#fdfdfd;color:#212121;font:14px/1.5 Inter,system-ui,sans-serif' }, form);
    if (onCancel) form.append(el('button', { type: 'button', textContent: 'Quay lại', style: 'width:100%;height:40px;margin-top:10px;border:1px solid #d9d9d9;border-radius:6px;background:#fff;color:#212121;font-size:14px', onclick: () => { root.remove(); onCancel(); } }));
    form.onsubmit = async (event) => {
      event.preventDefault();
      input.blur();
      let server;
      try { server = normalizeServer(input.value); } catch (problem) { note.textContent = problem.message; return; }
      submit.disabled = true;
      submit.textContent = 'Đang kết nối...';
      note.textContent = '';
      const problem = await checkServer(server);
      submit.disabled = false;
      submit.textContent = 'Kết nối';
      if (problem) { note.textContent = problem; return; }
      root.remove();
      resolve(server);
    };
    document.body.append(root);
  });
}
