const VN_TZ = 'Asia/Ho_Chi_Minh';

/**
 * Trả về ngày hôm nay theo múi giờ Việt Nam (UTC+7) định dạng YYYY-MM-DD.
 * Tránh lỗi lệch lùi 1 ngày từ 00:00 đến 06:59 khi cắt trực tiếp Date#toISOString().
 */
export function todayVietnamIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: VN_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value || String(now.getFullYear());
  const month = parts.find((p) => p.type === 'month')?.value || String(now.getMonth() + 1).padStart(2, '0');
  const day = parts.find((p) => p.type === 'day')?.value || String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Trả về thời điểm hiện tại theo múi giờ Việt Nam (UTC+7) định dạng YYYY-MM-DD HH:mm:ss.
 */
export function nowVietnamDateTime(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: VN_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

/**
 * Trả về ngày hôm nay theo múi giờ Việt Nam định dạng DD/MM/YYYY.
 */
export function todayVietnamDMY(now: Date = new Date()): string {
  const iso = todayVietnamIso(now);
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}
