import axios from 'axios';
import { requestSecurityPin } from './securityPinPrompt';
import { requestWorkflowOtp } from './workflowOtpPrompt';
import { PasskeyCancelled, explainPasskeyError, isPasskeySupported, requestOptionsFromJson, serializeAssertion } from '../utils/webauthnEncoding';

type SecurityPinRetryConfig = NonNullable<Parameters<typeof axios.request>[0]> & {
  __securityPinPromptCount?: number;
};

type WorkflowOtpRetryConfig = NonNullable<Parameters<typeof axios.request>[0]> & {
  __workflowOtpPromptCount?: number;
};

const rawBaseUrl = String((import.meta as any).env?.BASE_URL || '/');
export const getAppBasePath = (): string => rawBaseUrl.replace(/\/+$/, '');
export const isDemoModeEnabled = (): boolean => String((import.meta as any).env?.VITE_DEMO_MODE || '').toLowerCase() === 'true';

const DEMO_BROWSER_ID_KEY = 'kiyovn_demo_browser_id';

export const getOrCreateDemoBrowserId = (): string => {
  if (typeof window === 'undefined' || !isDemoModeEnabled()) return '';
  try {
    let sid = window.localStorage.getItem(DEMO_BROWSER_ID_KEY) || '';
    if (!/^[a-zA-Z0-9_-]{12,64}$/.test(sid)) {
      sid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      window.localStorage.setItem(DEMO_BROWSER_ID_KEY, sid);
    }
    const cookiePath = getAppBasePath() || '/';
    document.cookie = `kiyovn_demo_sid=${encodeURIComponent(sid)}; path=${cookiePath}; SameSite=Lax`;
    return sid;
  } catch {
    return '';
  }
};

export const rotateDemoBrowserId = (): string => {
  if (typeof window === 'undefined' || !isDemoModeEnabled()) return '';
  try {
    window.localStorage.removeItem(DEMO_BROWSER_ID_KEY);
  } catch {}
  return getOrCreateDemoBrowserId();
};

// ===== Axios instance =====
const api = axios.create({
  baseURL: (import.meta as any).env.VITE_API_URL ?? `${getAppBasePath()}/api/v1`,
  timeout: 15000,
});

// ===== Bằng chứng passkey =====
// Máy chủ yêu cầu bằng chứng vừa xác thực bằng khóa truy cập khi người dùng bật bảo vệ chữ ký số. Bằng chứng gắn với phiên và
// hết hạn sau vài phút nên được giữ trong bộ nhớ để một thao tác nhiều lần ghi chỉ hỏi khóa một lần.
let passkeyProof: { token: string; expiresAt: number } | null = null;
let passkeyProofPending: Promise<string> | null = null;

export const clearPasskeyProof = () => { passkeyProof = null; };

const SENSITIVE_STORAGE_PREFIXES = [
  'kiyovn_cache_',
  'kiyovn_datastore_cache',
  'ekyc_token_',
  'ekyc_token_verified_',
  'ekyc_verified_',
  'emp_note_',
  'doc_snapshot_',
  'doc_meta_',
  '2fa_',
  'kiyovn_2sv_',
  'kiyovn.chat.',
];

const SENSITIVE_STORAGE_EXACT_KEYS = [
  'kiyovn_datastore_cache',
  'kiyovn_cache_system_broadcasts',
  'employee_ekyc_verified',
  'employee_identity_history',
  'minepanel_recent_paths',
];

/** Xóa sạch mọi bộ nhớ đệm localStorage gắn với phiên người dùng khi đăng xuất hoặc hết phiên. */
export const purgeStoredSessionCaches = (): void => {
  if (typeof window === 'undefined' || typeof window.localStorage === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (
        SENSITIVE_STORAGE_EXACT_KEYS.includes(key) ||
        SENSITIVE_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Storage có thể bị chặn trong chế độ duyệt web riêng tư.
  }
};

/** Xác thực bằng khóa truy cập đã đăng ký và nhận bằng chứng từ máy chủ. Ném PasskeyCancelled nếu người dùng hủy. */
export const requestPasskeyProof = (): Promise<string> => {
  if (passkeyProof && passkeyProof.expiresAt > Date.now() + 5_000) return Promise.resolve(passkeyProof.token);
  if (passkeyProofPending) return passkeyProofPending;
  passkeyProofPending = (async () => {
    if (!isPasskeySupported()) throw new Error('Trình duyệt này không hỗ trợ khóa truy cập (passkey).');
    try {
      const { data: options } = await api.post('/auth/passkeys/assertion/options', {});
      const credential = await navigator.credentials.get({ publicKey: requestOptionsFromJson(options.publicKey) }) as PublicKeyCredential | null;
      if (!credential) throw new PasskeyCancelled('Đã hủy thao tác khóa truy cập.');
      const { data } = await api.post('/auth/passkeys/assertion/verify', { challengeId: options.challengeId, credential: serializeAssertion(credential) });
      passkeyProof = { token: data.proof, expiresAt: Date.now() + Number(data.expiresInSeconds || 120) * 1000 };
      return data.proof as string;
    } catch (error) {
      throw explainPasskeyError(error);
    }
  })().finally(() => { passkeyProofPending = null; });
  return passkeyProofPending;
};

// ===== Request interceptor – tự gắn JWT, X-Demo-Browser-Id (chỉ khi demo) và X-Request-Key chống ghi trùng =====
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('minepanel_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  if (isDemoModeEnabled()) {
    const demoSid = getOrCreateDemoBrowserId();
    if (demoSid) config.headers['X-Demo-Browser-Id'] = demoSid;
  }
  if (passkeyProof && passkeyProof.expiresAt > Date.now() && !config.headers['X-Passkey-Proof']) config.headers['X-Passkey-Proof'] = passkeyProof.token;
  const method = String(config.method || 'get').toUpperCase();
  if (['POST', 'PUT', 'PATCH'].includes(method) && !config.headers['X-Request-Key'] && !config.headers['Idempotency-Key']) {
    const reqKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    config.headers['X-Request-Key'] = reqKey;
  }
  return config;
});

const isPublicPath = (pathname: string) => {
  const base = getAppBasePath().toLowerCase();
  let path = (pathname || '').toLowerCase();
  if (base && path.startsWith(base)) {
    path = path.slice(base.length) || '/';
  }
  return (
    path === '/login' ||
    path.startsWith('/login') ||
    path === '/activate-account' ||
    path.startsWith('/activate-account') ||
    path === '/careers' ||
    path.startsWith('/careers/') ||
    path.includes('/employee/identity/verification') ||
    path.startsWith('/files/document')
  );
};

// ===== Response interceptor – handle 401 =====
api.interceptors.response.use(
  (res) => {
    if (typeof res.data === 'string' && String(res.headers['content-type'] ?? '').includes('text/html')) {
      return Promise.reject(new Error('Máy chủ API trả về dữ liệu không hợp lệ.'));
    }
    return res;
  },
  async (err) => {
    const securityCode = err.response?.data?.code;
    if (securityCode === 'WORKFLOW_OTP_REQUIRED' || securityCode === 'WORKFLOW_OTP_INVALID') {
      const config = err.config as WorkflowOtpRetryConfig | undefined;
      const promptCount = Number(config?.__workflowOtpPromptCount || 0);
      if (!config || promptCount >= 8) return Promise.reject(err);
      try {
        const code = await requestWorkflowOtp(securityCode === 'WORKFLOW_OTP_INVALID' ? err.response?.data?.message : '');
        config.headers = { ...config.headers, 'X-Workflow-Otp': code } as any;
        config.__workflowOtpPromptCount = promptCount + 1;
        return await api.request(config as any);
      } catch (promptError) {
        return Promise.reject(promptError);
      }
    }
    if (securityCode === 'PASSKEY_PROOF_REQUIRED') {
      const config = err.config as (SecurityPinRetryConfig & { __passkeyPromptCount?: number }) | undefined;
      const promptCount = Number(config?.__passkeyPromptCount || 0);
      if (!config || promptCount >= 2) return Promise.reject(err);
      try {
        clearPasskeyProof();
        const proof = await requestPasskeyProof();
        config.headers = { ...config.headers, 'X-Passkey-Proof': proof } as any;
        config.__passkeyPromptCount = promptCount + 1;
        return await api.request(config as any);
      } catch (promptError) {
        return Promise.reject(promptError);
      }
    }
    if (securityCode === 'SECURITY_PIN_REQUIRED' || securityCode === 'SECURITY_PIN_INVALID') {
      const config = err.config as SecurityPinRetryConfig | undefined;
      const promptCount = Number(config?.__securityPinPromptCount || 0);
      if (!config || promptCount >= 8) return Promise.reject(err);
      try {
        const pin = await requestSecurityPin(securityCode === 'SECURITY_PIN_INVALID' ? err.response?.data?.message : '');
        config.headers = { ...config.headers, 'X-Security-Pin': pin } as any;
        config.__securityPinPromptCount = promptCount + 1;
        return await api.request(config as any);
      } catch (promptError) {
        return Promise.reject(promptError);
      }
    }
    if (err.response?.status === 409 || err.response?.status === 422) {
      const serverMsg = String(err.response?.data?.message || '');
      if (serverMsg.includes('Cần hoàn tất Hồ sơ kế toán') || securityCode === 'ACCOUNTING_PROFILE_INCOMPLETE') {
        try {
          window.dispatchEvent(new CustomEvent('kiyovn:open-accounting-profile-gate', { detail: { message: serverMsg } }));
        } catch {}
      } else if (/chưa gắn Nguồn thu|chọn Nguồn thu|Nguồn thu.*không tồn tại|NO_REVENUE_SOURCE/i.test(serverMsg)) {
        try {
          window.dispatchEvent(new CustomEvent('kiyovn:open-prerequisite-repair', { detail: { kind: 'shop_source', message: serverMsg } }));
        } catch {}
      } else if (/Kỳ kế toán đã khóa|Mở khóa kỳ kế toán|PERIOD_LOCKED/i.test(serverMsg)) {
        try {
          window.dispatchEvent(new CustomEvent('kiyovn:open-prerequisite-repair', { detail: { kind: 'period_lock', message: serverMsg } }));
        } catch {}
      } else if (/chứng thư số|chữ ký số/i.test(serverMsg) && !/đã được đăng ký/i.test(serverMsg)) {
        try {
          window.dispatchEvent(new CustomEvent('kiyovn:open-prerequisite-repair', { detail: { kind: 'digital_cert', message: serverMsg } }));
        } catch {}
      } else if (/Chọn tài khoản ngân hàng đang hoạt động|Tài khoản ngân hàng của sao kê không còn tồn tại/i.test(serverMsg)) {
        try {
          window.dispatchEvent(new CustomEvent('kiyovn:open-prerequisite-repair', { detail: { kind: 'bank_account', message: serverMsg } }));
        } catch {}
      }
    }
    if (err.response?.status === 401) {
      const isPublic = isPublicPath(window.location.pathname);
      if (!isPublic) {
        clearPasskeyProof();
        try {
          localStorage.removeItem('minepanel_token');
          localStorage.removeItem('minepanel_user');
          localStorage.removeItem('kiyovn_token');
          localStorage.removeItem('kiyovn_user');
        } catch {}
        purgeStoredSessionCaches();
        try {
          window.dispatchEvent(new Event('kiyovn:session-cleared'));
        } catch {}
        window.location.href = `${getAppBasePath()}/login`;
      }
    }
    return Promise.reject(err);
  },
);

export default api;
