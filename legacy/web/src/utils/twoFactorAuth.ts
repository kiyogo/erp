// =========================================================================
// Two-Factor Authentication (2FA / 2SV) RFC 6238 TOTP & Device Helper
// Mọi bí mật TOTP và mã dự phòng được quản lý hoàn toàn trên máy chủ (/auth/2fa/*).
// Tuyệt đối không lưu secret TOTP hay backup codes dạng rõ trong localStorage trình duyệt.
// =========================================================================

export interface TwoFactorPasskey {
  id: string;
  name: string;
  addedAt: string;
}

export interface TwoFactorDevice {
  id: string;
  name: string;
  location: string;
  status: string;
  iconType: 'desktop' | 'laptop' | 'mobile';
}

export interface User2FAState {
  isEnabled: boolean;
  authenticatorConfigured: boolean;
  secretKey: string;
  backupCodes: string[];
  passkeys: TwoFactorPasskey[];
  devices: TwoFactorDevice[];
  phoneNumber: string;
  smsOtpEnabled: boolean;
  emailOtpEnabled: boolean;
}

function getCryptoProvider(): Crypto {
  const provider = (typeof window !== 'undefined' && window.crypto) || (typeof globalThis !== 'undefined' ? globalThis.crypto : undefined);
  if (!provider || typeof provider.getRandomValues !== 'function') {
    throw new Error('Trình duyệt không hỗ trợ Web Crypto an toàn (CSPRNG).');
  }
  return provider;
}

// Chuyển đổi chuỗi Base32 sang Uint8Array
export function base32ToBytes(base32: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  const clean = (base32 || '').toUpperCase().replace(/=+$/, '');
  for (let i = 0; i < clean.length; i++) {
    const val = alphabet.indexOf(clean.charAt(i));
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.substring(i, i + 8), 2));
  }
  return new Uint8Array(bytes);
}

// Sinh mã bí mật Base32 ngẫu nhiên an toàn bằng Web Crypto CSPRNG chuẩn RFC
export function generateBase32Secret(length = 20): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const randomBytes = new Uint8Array(length);
  getCryptoProvider().getRandomValues(randomBytes);
  return Array.from(randomBytes).map((b) => alphabet[b % alphabet.length]).join('');
}

// Sinh mã TOTP 6 số chuẩn RFC 6238 dựa trên Web Crypto API
export async function generateTOTP(secret: string, timeStepOffset = 0): Promise<string> {
  try {
    const keyBytes = base32ToBytes(secret);
    if (!keyBytes || keyBytes.length === 0) return '';

    const cryptoProvider = getCryptoProvider();
    const cryptoKey = await cryptoProvider.subtle.importKey(
      'raw',
      new Uint8Array(keyBytes).buffer,
      { name: 'HMAC', hash: 'SHA-1' },
      false,
      ['sign']
    );

    const epoch = Math.floor(Date.now() / 1000 / 30) + timeStepOffset;
    const timeBuffer = new ArrayBuffer(8);
    const timeView = new DataView(timeBuffer);
    timeView.setBigUint64(0, BigInt(epoch));

    const hmac = await cryptoProvider.subtle.sign('HMAC', cryptoKey, timeBuffer);
    const hmacBytes = new Uint8Array(hmac);
    const offset = hmacBytes[hmacBytes.length - 1] & 0x0f;
    const code =
      ((hmacBytes[offset] & 0x7f) << 24) |
      ((hmacBytes[offset + 1] & 0xff) << 16) |
      ((hmacBytes[offset + 2] & 0xff) << 8) |
      (hmacBytes[offset + 3] & 0xff);

    return String(code % 1000000).padStart(6, '0');
  } catch (error) {
    console.error('[2FA] Error calculating TOTP:', error);
    return '';
  }
}

// Xác thực mã OTP người dùng nhập (hỗ trợ bù trừ lệch giờ -1, 0, +1 chu kỳ 30s)
export async function verifyTOTP(secret: string, enteredCode: string): Promise<boolean> {
  const clean = (enteredCode || '').trim();
  if (!/^\d{6}$/.test(clean)) return false;

  for (const offset of [0, -1, 1]) {
    const expected = await generateTOTP(secret, offset);
    if (expected && expected === clean) {
      return true;
    }
  }
  return false;
}

// Sinh 10 mã khôi phục dự phòng định dạng XXXX-XXXX bằng Web Crypto CSPRNG
export function generateBackupCodes(count = 10): string[] {
  const cryptoProvider = getCryptoProvider();
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const arr = new Uint32Array(1);
    cryptoProvider.getRandomValues(arr);
    const num = String(10000000 + (arr[0] % 90000000));
    codes.push(`${num.slice(0, 4)}-${num.slice(4)}`);
  }
  return codes;
}

// Lấy thông tin thiết bị thực tế đang truy cập
export function getLiveCurrentDevice(): TwoFactorDevice {
  if (typeof navigator === 'undefined') {
    return {
      id: 'current-device',
      name: 'Trình duyệt Web',
      location: 'Việt Nam',
      status: 'Đang hoạt động',
      iconType: 'desktop',
    };
  }

  const ua = navigator.userAgent;
  let browser = 'Chrome';
  if (ua.includes('Edg/')) browser = 'Microsoft Edge';
  else if (ua.includes('Firefox/')) browser = 'Mozilla Firefox';
  else if (ua.includes('Safari/') && !ua.includes('Chrome/')) browser = 'Apple Safari';
  else if (ua.includes('Opera') || ua.includes('OPR/')) browser = 'Opera';

  let os = 'Windows PC';
  let iconType: 'desktop' | 'laptop' | 'mobile' = 'desktop';

  if (ua.includes('Macintosh') || ua.includes('Mac OS')) {
    os = 'macOS';
    iconType = 'laptop';
  } else if (ua.includes('iPhone')) {
    os = 'iPhone';
    iconType = 'mobile';
  } else if (ua.includes('iPad')) {
    os = 'iPad';
    iconType = 'mobile';
  } else if (ua.includes('Android')) {
    os = 'Android';
    iconType = 'mobile';
  } else if (ua.includes('Linux')) {
    os = 'Linux';
    iconType = 'desktop';
  }

  return {
    id: 'current-session-dev',
    name: `${os} (${browser}) - Thiết bị này`,
    location: 'Việt Nam',
    status: 'Đang hoạt động',
    iconType,
  };
}

// Xóa bỏ triệt để mọi khóa 2FA cũ lưu trữ không an toàn trong trình duyệt (cả toàn cục lẫn theo người dùng)
export function cleanupLegacyGlobal2FAKeys(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const legacyExactKeys = new Set([
      'two_factor_auth_enabled',
      'two_factor_authenticator_configured',
      'two_factor_backup_codes',
      'two_factor_passkeys',
      'two_factor_devices',
      'two_factor_phone',
      'two_factor_secret',
      'two_factor_email_otp_enabled',
    ]);
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (legacyExactKeys.has(k) || k.startsWith('2fa_') || k.startsWith('kiyovn_2sv_')) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }
  } catch {
    // Bỏ qua khi storage bị chặn.
  }
}

// Lấy tiền tố định danh tham chiếu (không còn dùng để ghi localStorage)
export function getUser2FAScopeKey(userKey?: string): string {
  const key = (userKey || '').trim() || 'default_user';
  return `2fa_${key}`;
}

// Trạng thái khởi tạo mặc định an toàn; nguồn sự thật 2FA lấy từ authApi.getTwoFactor() trên máy chủ.
export function getUser2FAState(_userKey: string, fallbackPhone = '', _fallbackEmail = ''): User2FAState {
  cleanupLegacyGlobal2FAKeys();
  return {
    isEnabled: false,
    authenticatorConfigured: false,
    secretKey: '',
    backupCodes: [],
    passkeys: [],
    devices: [getLiveCurrentDevice()],
    phoneNumber: fallbackPhone || '',
    smsOtpEnabled: false,
    emailOtpEnabled: false,
  };
}

// Không bao giờ lưu bí mật 2FA hay mã dự phòng xuống localStorage; chỉ dọn dẹp dữ liệu cũ nếu còn sót.
export function saveUser2FAState(_userKey: string, _patch: Partial<User2FAState>): void {
  cleanupLegacyGlobal2FAKeys();
}
