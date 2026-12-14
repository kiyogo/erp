import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from '../api/endpoints';
import api, { clearPasskeyProof, isDemoModeEnabled, purgeStoredSessionCaches } from '../api/axios';
import { dataService } from '../services/dataService';
import { normalizeRolePermissions, type RolePermissions } from '../modules/admin/delegatedAccess';

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  employeeCode?: string;
  code?: string;
  onboardingCompleted?: boolean;
  /** Mã vai trò nghiệp vụ do quản trị viên gán (nếu có). */
  roleCode?: string;
  /** Quyền theo module của vai trò nghiệp vụ; rỗng khi không có vai trò hoặc vai trò đang bị khóa. */
  delegatedPermissions?: RolePermissions | null;
}

interface AuthCtx {
  user: User | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  loginWithGoogle: (data?: any) => Promise<LoginResult>;
  verifyMfaLogin: (challengeToken: string, code: string) => Promise<User>;
  establishSession: (token: string, user: unknown) => void;
  logout: () => void;
  isLoggedIn: boolean;
}

export type LoginResult =
  | { mfaRequired: true; challengeToken: string; user: User }
  | { mfaRequired: false; user: User };

const TOKEN_KEY = 'minepanel_token';
const USER_KEY = 'minepanel_user';
const AuthContext = createContext<AuthCtx | null>(null);

const normalizeUser = (value: unknown): User | null => {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  const id = typeof candidate.id === 'string' || typeof candidate.id === 'number' ? String(candidate.id) : '';
  const email = typeof candidate.email === 'string' ? candidate.email.trim() : '';
  const name = typeof candidate.name === 'string' ? candidate.name.trim() : typeof candidate.fullName === 'string' ? candidate.fullName.trim() : '';
  const role = typeof candidate.role === 'string' ? candidate.role.trim() : '';
  const employeeCode = typeof candidate.employeeCode === 'string' ? candidate.employeeCode.trim() : typeof candidate.code === 'string' ? candidate.code.trim() : undefined;
  const code = typeof candidate.code === 'string' ? candidate.code.trim() : typeof candidate.employeeCode === 'string' ? candidate.employeeCode.trim() : undefined;
  const onboardingCompleted = candidate.onboardingCompleted === true || candidate.onboardingDone === true;
  const roleCode = typeof candidate.roleCode === 'string' ? candidate.roleCode.trim() : '';
  const delegatedPermissions = normalizeRolePermissions(candidate.delegatedPermissions);
  return id && email && name && role ? { id, email, name, role, employeeCode: employeeCode || code, code: code || employeeCode, onboardingCompleted, roleCode, delegatedPermissions } : null;
};

const readStoredSession = (): { token: string; user: User } | null => {
  try {
    const token = localStorage.getItem(TOKEN_KEY);
    const rawUser = localStorage.getItem(USER_KEY);
    if (!token || !rawUser) return null;
    const user = normalizeUser(JSON.parse(rawUser));
    return user ? { token, user } : null;
  } catch {
    return null;
  }
};

const clearStoredSession = () => {
  clearPasskeyProof();
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    // Remove legacy demo values so they can never restore an authenticated session.
    localStorage.removeItem('kiyovn_token');
    localStorage.removeItem('kiyovn_user');
  } catch {
    // Storage can be unavailable in a private browser context; in-memory state is still cleared.
  }
  purgeStoredSessionCaches();
  dataService.clearAllCaches();
};

const persistSession = (token: string, user: User) => {
  try {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  } catch {
    // An authenticated session still remains available until the tab is closed.
  }
};

const getResponseUser = (data: unknown): User | null => {
  if (!data || typeof data !== 'object') return null;
  const payload = data as Record<string, unknown>;
  return normalizeUser(payload.user ?? payload.profile ?? payload.data);
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialSession = readStoredSession();
  const [user, setUser] = useState<User | null>(initialSession?.user ?? null);
  const [token, setToken] = useState<string | null>(initialSession?.token ?? null);
  const [loading, setLoading] = useState(true);

  const saveAuthenticatedSession = useCallback((accessToken: string, authenticatedUser: User) => {
    clearPasskeyProof();
    dataService.activateUserSession(authenticatedUser);
    setToken(accessToken);
    setUser(authenticatedUser);
    persistSession(accessToken, authenticatedUser);
    void dataService.syncInitialData();
  }, []);

  const readLoginResult = (data: unknown): LoginResult => {
    const payload = data as Record<string, unknown> | undefined;
    const authenticatedUser = getResponseUser(payload);
    if (!authenticatedUser) throw new Error('Máy chủ trả về thông tin tài khoản không hợp lệ.');
    if (payload?.mfaRequired === true) {
      const challengeToken = typeof payload.challengeToken === 'string' ? payload.challengeToken : '';
      if (!challengeToken) throw new Error('Máy chủ trả về phiên xác minh MFA không hợp lệ.');
      return { mfaRequired: true, challengeToken, user: authenticatedUser };
    }
    const accessToken = typeof payload?.access_token === 'string'
      ? payload.access_token
      : typeof payload?.token === 'string'
        ? payload.token
        : '';
    if (!accessToken) throw new Error('Máy chủ trả về phiên đăng nhập không hợp lệ.');
    saveAuthenticatedSession(accessToken, authenticatedUser);
    return { mfaRequired: false, user: authenticatedUser };
  };

  useEffect(() => {
    let active = true;
    const validationEpoch = dataService.getSessionEpoch();

    const validateStoredSession = async () => {
      if (!initialSession) {
        purgeStoredSessionCaches();
        dataService.clearAllCaches();
        if (isDemoModeEnabled()) {
          let skippedAutoLogin = false;
          try { skippedAutoLogin = sessionStorage.getItem('kiyovn_demo_logged_out') === '1'; } catch {}
          if (!skippedAutoLogin) {
            try {
              const demoRes = await api.post('/demo/auto-login', { role: 'ADMIN' });
              if (active) readLoginResult(demoRes.data);
            } catch {
              // Cho phép đăng nhập thủ công nếu máy chủ demo tạm không khả dụng.
            }
          }
        }
        if (active) setLoading(false);
        return;
      }

      const isSameActiveToken = () => {
        try {
          return localStorage.getItem(TOKEN_KEY) === initialSession.token;
        } catch {
          return true;
        }
      };

      try {
        const response = await authApi.getProfile();
        const verifiedUser = getResponseUser(response.data);
        if (!verifiedUser) throw new Error('Phản hồi hồ sơ đăng nhập không hợp lệ.');
        // Bỏ qua kết quả cũ nếu người dùng đã đăng xuất hoặc chuyển tài khoản trong lúc chờ xác thực phiên.
        if (!active || dataService.getSessionEpoch() !== validationEpoch || !isSameActiveToken()) return;
        dataService.activateUserSession(verifiedUser);
        setUser(verifiedUser);
        persistSession(initialSession.token, verifiedUser);
        void dataService.syncInitialData();
      } catch (err: any) {
        if (!active || dataService.getSessionEpoch() !== validationEpoch || !isSameActiveToken()) return;
        const isOffline = err?.response?.status === 502 || err?.response?.status === 504 || !err?.response || err?.code === 'ERR_NETWORK';
        if (isOffline && initialSession?.user) {
          dataService.activateUserSession(initialSession.user);
          setUser(initialSession.user);
          setToken(initialSession.token);
          void dataService.syncInitialData();
        } else {
          clearStoredSession();
          setUser(null);
          setToken(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void validateStoredSession();
    const handleSessionCleared = () => {
      if (active) {
        setUser(null);
        setToken(null);
      }
    };
    window.addEventListener('kiyovn:session-cleared', handleSessionCleared);
    return () => {
      active = false;
      window.removeEventListener('kiyovn:session-cleared', handleSessionCleared);
    };
  }, [initialSession?.token]);

  const login = useCallback(async (email: string, password: string) => {
    const response = await authApi.login(email, password);
    return readLoginResult(response.data);
  }, [saveAuthenticatedSession]);

  const loginWithGoogle = useCallback(async (googleData?: any) => {
    const response = await authApi.loginGoogle(googleData || {});
    return readLoginResult(response.data);
  }, [saveAuthenticatedSession]);

  const verifyMfaLogin = useCallback(async (challengeToken: string, code: string) => {
    const response = await authApi.verifyMfaLogin(challengeToken, code);
    const result = readLoginResult(response.data);
    if (result.mfaRequired) throw new Error('Máy chủ yêu cầu xác minh MFA thêm lần nữa.');
    return result.user;
  }, [saveAuthenticatedSession]);

  const establishSession = useCallback((accessToken: string, candidate: unknown) => {
    const authenticatedUser = normalizeUser(candidate);
    if (!accessToken || !authenticatedUser) throw new Error('Phiên đăng nhập không hợp lệ.');
    clearPasskeyProof();
    dataService.activateUserSession(authenticatedUser);
    setToken(accessToken);
    setUser(authenticatedUser);
    persistSession(accessToken, authenticatedUser);
    void dataService.syncInitialData();
  }, []);

  const logout = useCallback(() => {
    if (isDemoModeEnabled()) {
      try { sessionStorage.setItem('kiyovn_demo_logged_out', '1'); } catch {}
    }
    if (token) void authApi.logout(token).catch(() => {
      // An offline logout still clears this browser; the server session expires at its existing deadline.
    });
    clearStoredSession();
    setToken(null);
    setUser(null);
  }, [token]);

  return (
    <AuthContext.Provider value={{ user, token, loading, login, loginWithGoogle, verifyMfaLogin, establishSession, logout, isLoggedIn: Boolean(token && user) }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth phải dùng trong AuthProvider');
  return context;
};

/**
 * Trong trang của một module được ủy quyền, giao diện coi tài khoản như quản trị viên để hiện đủ chức năng của module.
 * Máy chủ vẫn quyết định từng thao tác theo quyền xem, thêm, sửa, xóa đã cấp cho vai trò.
 */
export const ElevatedAuthScope: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const context = useAuth();
  const value = useMemo(() => (context.user ? { ...context, user: { ...context.user, role: 'ADMIN' } } : context), [context]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
