import { toServerUrl } from './server.js';

// Web gọi /api cùng nguồn. Trong ứng dụng, trang chạy tại chỗ nên mọi lời gọi /api được chuyển tới máy chủ đã chọn.
export function installNetwork(server) {
  const map = (url) => toServerUrl(typeof url === 'string' ? url : url instanceof URL ? url.href : url, server, location.origin);

  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    if (input instanceof Request) {
      const target = map(input.url);
      return nativeFetch(target === input.url ? input : new Request(target, input), init);
    }
    const target = map(input);
    // Vị trí đọc luồng sự kiện đã nằm trên URL (sinceCursor); máy chủ không cho phép header này khi gọi khác nguồn.
    if (target !== input && init?.headers) {
      const headers = new Headers(init.headers);
      headers.delete('Last-Event-ID');
      return nativeFetch(target, { ...init, headers });
    }
    return nativeFetch(target, init);
  };

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    return open.call(this, method, map(url), ...rest);
  };

  if (window.EventSource) {
    const NativeEventSource = window.EventSource;
    window.EventSource = class extends NativeEventSource {
      constructor(url, options) { super(map(url), options); }
    };
  }

  // Ảnh, video và khung nhúng trỏ thẳng tới /api.
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    return setAttribute.call(this, name, /^src$/i.test(name) ? map(value) : value);
  };
  for (const type of [HTMLImageElement, HTMLMediaElement, HTMLIFrameElement]) {
    const descriptor = Object.getOwnPropertyDescriptor(type.prototype, 'src');
    if (descriptor?.set) Object.defineProperty(type.prototype, 'src', { ...descriptor, set(value) { descriptor.set.call(this, map(value)); } });
  }
}
