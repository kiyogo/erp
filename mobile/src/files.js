import { Capacitor, registerPlugin } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { safeFileName } from './server.js';
import { toast } from './ui.js';

export const KiyoNative = registerPlugin('KiyoNative');

const blobs = new Map();
const EXTENSIONS = { 'application/pdf': 'pdf', 'text/html': 'html', 'text/csv': 'csv', 'text/plain': 'txt', 'application/json': 'json', 'image/png': 'png', 'image/jpeg': 'jpg', 'application/xml': 'xml', 'text/xml': 'xml' };
// Bội số của 3 để nối các đoạn base64 mà không lẫn ký tự đệm.
const CHUNK = 3 * 512 * 1024;

/** Web thu hồi blob URL ngay sau khi bấm tải, nên giữ lại blob cho tới khi ghi xong tệp. */
export function trackBlobs() {
  const create = URL.createObjectURL.bind(URL);
  const revoke = URL.revokeObjectURL.bind(URL);
  URL.createObjectURL = (object) => {
    const url = create(object);
    if (object instanceof Blob) blobs.set(url, object);
    return url;
  };
  URL.revokeObjectURL = (url) => {
    revoke(url);
    setTimeout(() => blobs.delete(url), 10_000);
  };
}

export async function readBlob(url) {
  if (blobs.has(url)) return blobs.get(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Máy chủ trả về lỗi ${response.status}.`);
  return response.blob();
}

export const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result));
  reader.onerror = () => reject(new Error('Không đọc được tệp.'));
  reader.readAsDataURL(blob);
});

const toBase64 = async (blob) => { const url = await blobToDataUrl(blob); return url.slice(url.indexOf(',') + 1); };

async function share(uri, name) {
  try {
    await Share.share({ title: name, files: [uri], dialogTitle: name });
  } catch (error) {
    if (!/cancel/i.test(String(error?.message))) toast(`Không mở được bảng chia sẻ: ${error?.message || error}`);
  }
}

export async function saveBlob(blob, rawName) {
  let name = safeFileName(rawName);
  const type = (blob.type || '').split(';')[0];
  if (!/\.[a-z0-9]{1,8}$/i.test(name) && EXTENSIONS[type]) name = `${name}.${EXTENSIONS[type]}`;
  const path = `exports/${Date.now()}/${name}`;
  const target = { path, directory: Directory.Cache };
  await Filesystem.writeFile({ ...target, data: await toBase64(blob.slice(0, CHUNK)), recursive: true });
  for (let offset = CHUNK; offset < blob.size; offset += CHUNK) {
    await Filesystem.appendFile({ ...target, data: await toBase64(blob.slice(offset, offset + CHUNK)) });
  }
  const { uri } = await Filesystem.getUri(target);
  if (Capacitor.getPlatform() === 'android') {
    try {
      await KiyoNative.saveToDownloads({ uri, name, mimeType: type || 'application/octet-stream' });
      toast(`Đã lưu ${name} vào thư mục Tải về.`, { label: 'Chia sẻ', run: () => share(uri, name) });
      return;
    } catch {
      // Android 9 trở xuống không có kho Tải về dùng chung: dùng bảng chia sẻ.
    }
  }
  await share(uri, name);
}

export async function saveUrl(url, name) {
  try {
    await saveBlob(await readBlob(url), name);
  } catch (error) {
    toast(`Không tải được tệp: ${error?.message || error}`);
  }
}

export function installDownloads() {
  const isDownload = (link) => link.hasAttribute('download') && /^(blob:|data:|https?:|capacitor:)/.test(link.href);
  // Web thường tạo thẻ a rời khỏi trang rồi gọi click(); trường hợp này không đi qua sự kiện của document.
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (isDownload(this)) void saveUrl(this.href, this.download);
    else click.call(this);
  };
  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[download]') : null;
    if (!link || event.defaultPrevented || !isDownload(link)) return;
    event.preventDefault();
    void saveUrl(link.href, link.download);
  });
}
