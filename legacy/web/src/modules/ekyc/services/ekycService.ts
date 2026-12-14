/**
 * eKYC Service - Điều phối xác thực và so khớp sinh trắc học
 */

import { BiometricMatchResult } from '../types/ekyc.types';

type FaceApi = typeof import('@vladmandic/face-api');

const publicAsset = (p: string): string => {
  const b = String((import.meta as any).env?.BASE_URL || '/').replace(/\/+$/, '');
  return b ? `${b}${p}` : p;
};

const MODEL_URL = publicAsset('/models/face-api');
/** Ngưỡng khoảng cách vector đặc trưng; mặc định của face-api là 0,6, ở đây dùng 0,5 để chặt hơn. */
export const FACE_MATCH_DISTANCE_THRESHOLD = 0.5;

let faceApiPromise: Promise<FaceApi> | null = null;

const loadFaceApi = (): Promise<FaceApi> => {
  if (!faceApiPromise) {
    faceApiPromise = (async () => {
      const faceapi = await import('@vladmandic/face-api');
      await (faceapi.tf as unknown as { ready: () => Promise<void> }).ready();
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
        faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      ]);
      return faceapi;
    })().catch((error) => { faceApiPromise = null; throw error; });
  }
  return faceApiPromise;
};

const loadImage = (source: string): Promise<HTMLImageElement> => new Promise((resolve, reject) => {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => resolve(image);
  image.onerror = () => reject(new Error('Không đọc được ảnh để so khớp khuôn mặt.'));
  image.src = source;
});

const LEGACY_GLOBAL_EKYC_KEY = 'employee_ekyc_verified';
const SCOPED_EKYC_PREFIX = 'ekyc_verified_';

const sanitizeEkycScope = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');

const resolveEkycUserId = (explicitUserId?: string): string => {
  const direct = sanitizeEkycScope(explicitUserId);
  if (direct) return direct;
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return '';
  try {
    const raw = window.localStorage.getItem('minepanel_user');
    if (!raw) return '';
    const parsed = JSON.parse(raw);
    return sanitizeEkycScope(parsed?.id);
  } catch {
    return '';
  }
};

export function getScopedEkycVerifiedKey(userId?: string): string | null {
  const resolved = resolveEkycUserId(userId);
  return resolved ? `${SCOPED_EKYC_PREFIX}${resolved}` : null;
}

export function clearLegacyGlobalEkycKey(): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_GLOBAL_EKYC_KEY);
  } catch {}
}

export function readScopedEkycVerified<T = any>(userId?: string): T | null {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return null;
  clearLegacyGlobalEkycKey();
  const key = getScopedEkycVerifiedKey(userId);
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeScopedEkycVerified(data: unknown, userId?: string): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  clearLegacyGlobalEkycKey();
  const key = getScopedEkycVerifiedKey(userId);
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch {}
}

export function clearScopedEkycVerified(userId?: string): void {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  clearLegacyGlobalEkycKey();
  const key = getScopedEkycVerifiedKey(userId);
  if (!key) return;
  try {
    window.localStorage.removeItem(key);
  } catch {}
}

const referenceCode = (): string => {
  const cryptoProvider = (typeof window !== 'undefined' && window.crypto) || (typeof globalThis !== 'undefined' ? globalThis.crypto : undefined);
  if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== 'function') {
    throw new Error('Trình duyệt không hỗ trợ tạo mã sinh trắc học an toàn.');
  }
  const bytes = new Uint8Array(8);
  cryptoProvider.getRandomValues(bytes);
  return `EKYC-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
};

const failure = (reason: string): BiometricMatchResult => ({
  matchScore: 0, isMatch: false, certId: '', verifiedAt: new Date().toISOString(), confidenceGrade: 'C', reason,
});

export class EkycService {
  /**
   * So khớp sinh trắc học giữa ảnh chân dung camera và ảnh thẻ CCCD bằng vector đặc trưng khuôn mặt
   * (mạng nhận diện khuôn mặt của face-api), không dùng so sánh điểm ảnh.
   */
  static async matchFaces(livePhotoBase64: string, cardAvatarBase64?: string): Promise<BiometricMatchResult> {
    if (!cardAvatarBase64) return failure('Chưa có ảnh chân dung trên thẻ để đối chiếu.');
    try {
      const faceapi = await loadFaceApi();
      const options = new faceapi.TinyFaceDetectorOptions({ inputSize: 416, scoreThreshold: 0.4 });
      const describe = async (source: string) => faceapi.detectSingleFace(await loadImage(source), options).withFaceLandmarks().withFaceDescriptor();
      const [live, card] = [await describe(livePhotoBase64), await describe(cardAvatarBase64)];
      if (!live) return failure('Không phát hiện khuôn mặt trong ảnh chụp trực tiếp.');
      if (!card) return failure('Không phát hiện khuôn mặt trên ảnh chân dung của thẻ.');
      const distance = Number(faceapi.euclideanDistance(live.descriptor, card.descriptor).toFixed(3));
      const isMatch = distance <= FACE_MATCH_DISTANCE_THRESHOLD;
      return {
        matchScore: Number((Math.max(0, 1 - distance) * 100).toFixed(1)),
        isMatch,
        certId: isMatch ? referenceCode() : '',
        verifiedAt: new Date().toISOString(),
        confidenceGrade: distance < 0.35 ? 'A+' : distance < 0.45 ? 'A' : distance <= FACE_MATCH_DISTANCE_THRESHOLD ? 'B' : 'C',
        distance,
        reason: isMatch ? undefined : 'Khuôn mặt chụp trực tiếp không khớp với ảnh trên thẻ.',
      };
    } catch (error: any) {
      return failure(error?.message || 'Không chạy được mô hình so khớp khuôn mặt.');
    }
  }

  /**
   * Sinh mã token ngẫu nhiên bằng Web Crypto CSPRNG độ dài n bytes (mặc định 128 bytes = 256 ký tự hex)
   */
  static generateToken(bytesCount = 128): string {
    const cryptoProvider = (typeof window !== 'undefined' && window.crypto) || (typeof globalThis !== 'undefined' ? globalThis.crypto : undefined);
    if (!cryptoProvider || typeof cryptoProvider.getRandomValues !== 'function') {
      throw new Error('Trình duyệt không hỗ trợ Web Crypto an toàn (CSPRNG) để tạo phiên eKYC.');
    }
    const array = new Uint8Array(bytesCount);
    cryptoProvider.getRandomValues(array);
    return Array.from(array, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Kiểm tra thiết bị hiện tại có phải điện thoại / thiết bị di động hay không:
   * - Trên máy tính PC (kể cả khi mở F12, chia đôi màn hình hoặc thu nhỏ cửa sổ): Vẫn nhận diện là Máy tính (hiện mã QR).
   * - Khi trên điện thoại thật hoặc khi bật F12 chọn giả lập thiết bị di động (iPhone / Pixel / Galaxy / iPad): Nhận diện là Mobile.
   */
  static isMobileDevice(): boolean {
    if (typeof window === 'undefined') return false;

    // 1. Kiểm tra User Agent (Điện thoại thật hoặc F12 giả lập thiết bị di động)
    const ua = navigator.userAgent || navigator.vendor || (window as any).opera || '';
    const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile|CriOS/i.test(ua);
    if (isMobileUA) {
      return true;
    }

    // 2. Nếu là máy tính thông thường (Windows NT, Macintosh, Desktop Linux)
    // Kể cả khi mở F12 hoặc thu nhỏ cửa sổ, vẫn giữ nguyên chế độ Máy tính.
    return false;
  }
}

