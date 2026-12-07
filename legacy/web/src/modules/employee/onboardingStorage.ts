export type EmployeeOnboardingStorage = {
  done: string;
  step: string;
  data: string;
};

const KEY_PREFIX = 'kiyovn_profile_wizard_v4';

/**
 * Onboarding belongs to an authenticated account.
 * Scopes by user ID, user email, or fallback to ensure stability across re-logins.
 */
export function getEmployeeOnboardingStorage(userOrId?: string | { id?: string | number; email?: string } | null): EmployeeOnboardingStorage {
  let scope = 'unauthenticated';
  if (typeof userOrId === 'string' && userOrId.trim()) {
    scope = userOrId.trim();
  } else if (userOrId && typeof userOrId === 'object') {
    scope = String(userOrId.email || userOrId.id || 'unauthenticated').trim();
  }
  const cleanScope = encodeURIComponent(scope.toLowerCase());
  return {
    done: `${KEY_PREFIX}:${cleanScope}:done`,
    step: `${KEY_PREFIX}:${cleanScope}:step`,
    data: `${KEY_PREFIX}:${cleanScope}:data`,
  };
}

export function isEmployeeOnboardingComplete(
  storage: EmployeeOnboardingStorage,
  user?: { id?: string | number; email?: string; employeeCode?: string; code?: string; role?: string; onboardingCompleted?: boolean } | null,
  profile?: any
): boolean {
  try {
    if (user?.role === 'ADMIN') return true;
    // Server profile reset flag ALWAYS overrides localStorage / cached user
    if (profile && typeof profile === 'object') {
      const d = profile.details && typeof profile.details === 'object' ? profile.details : {};
      if (d.profileResetRequired === true || d.onboardingCompleted === false || d.onboardingDone === false) {
        try {
          localStorage.removeItem(storage.done);
          localStorage.removeItem(storage.step);
          if (user?.email) localStorage.removeItem(`${KEY_PREFIX}:${encodeURIComponent(user.email.trim().toLowerCase())}:done`);
          if (user?.id) localStorage.removeItem(`${KEY_PREFIX}:${encodeURIComponent(String(user.id).trim().toLowerCase())}:done`);
          const ec = user?.employeeCode || user?.code;
          if (ec) localStorage.removeItem(`${KEY_PREFIX}:${encodeURIComponent(String(ec).trim().toLowerCase())}:done`);
        } catch {}
        return false;
      }
    }
    if (user?.onboardingCompleted === true) {
      try { localStorage.setItem(storage.done, 'true'); } catch {}
      return true;
    }

    // 1. Direct storage key check
    if (localStorage.getItem(storage.done) === 'true') return true;

    // 2. Check by user email or id scopes
    if (user?.email) {
      const emailScope = encodeURIComponent(user.email.trim().toLowerCase());
      if (localStorage.getItem(`${KEY_PREFIX}:${emailScope}:done`) === 'true') {
        try { localStorage.setItem(storage.done, 'true'); } catch {}
        return true;
      }
    }
    if (user?.id) {
      const idScope = encodeURIComponent(String(user.id).trim().toLowerCase());
      if (localStorage.getItem(`${KEY_PREFIX}:${idScope}:done`) === 'true') {
        try { localStorage.setItem(storage.done, 'true'); } catch {}
        return true;
      }
    }
    const empCode = user?.employeeCode || user?.code;
    if (empCode) {
      const codeScope = encodeURIComponent(String(empCode).trim().toLowerCase());
      if (localStorage.getItem(`${KEY_PREFIX}:${codeScope}:done`) === 'true') {
        try { localStorage.setItem(storage.done, 'true'); } catch {}
        return true;
      }
    }

    // 3. Fallback generic stored user check
    const rawStoredUser = localStorage.getItem('minepanel_user');
    if (rawStoredUser) {
      try {
        const parsed = JSON.parse(rawStoredUser);
        if (parsed?.onboardingCompleted === true) {
          try { localStorage.setItem(storage.done, 'true'); } catch {}
          return true;
        }
        if (parsed?.email) {
          const emailScope = encodeURIComponent(parsed.email.trim().toLowerCase());
          if (localStorage.getItem(`${KEY_PREFIX}:${emailScope}:done`) === 'true') {
            try { localStorage.setItem(storage.done, 'true'); } catch {}
            return true;
          }
        }
        if (parsed?.employeeCode || parsed?.code) {
          const codeScope = encodeURIComponent(String(parsed.employeeCode || parsed.code).trim().toLowerCase());
          if (localStorage.getItem(`${KEY_PREFIX}:${codeScope}:done`) === 'true') {
            try { localStorage.setItem(storage.done, 'true'); } catch {}
            return true;
          }
        }
      } catch {}
    }

    // 4. Server profile is authoritative: explicit reset or completion overrides stale localStorage
    if (profile && typeof profile === 'object') {
      const details = profile.details && typeof profile.details === 'object' ? profile.details : {};
      const explicitlyReset =
        details.profileResetRequired === true ||
        details.onboardingCompleted === false ||
        details.onboardingDone === false;
      if (explicitlyReset) {
        try {
          localStorage.removeItem(storage.done);
          localStorage.removeItem(storage.step);
          if (user?.email) {
            localStorage.removeItem(`${KEY_PREFIX}:${encodeURIComponent(user.email.trim().toLowerCase())}:done`);
          }
          if (user?.id) {
            localStorage.removeItem(`${KEY_PREFIX}:${encodeURIComponent(String(user.id).trim().toLowerCase())}:done`);
          }
          const empCode2 = user?.employeeCode || user?.code;
          if (empCode2) {
            localStorage.removeItem(`${KEY_PREFIX}:${encodeURIComponent(String(empCode2).trim().toLowerCase())}:done`);
          }
        } catch {}
        return false;
      }
      const serverCompleted = Boolean(
        details.onboardingCompleted === true ||
        details.onboardingDone === true ||
        details.ekycVerified === true ||
        profile.onboardingCompleted === true
      );
      if (serverCompleted) {
        try {
          localStorage.setItem(storage.done, 'true');
          if (user?.email) {
            localStorage.setItem(`${KEY_PREFIX}:${encodeURIComponent(user.email.trim().toLowerCase())}:done`, 'true');
          }
        } catch {}
        return true;
      }
    }

    return false;
  } catch {
    return false;
  }
}

export function markEmployeeOnboardingComplete(
  storage: EmployeeOnboardingStorage,
  user?: { id?: string | number; email?: string } | null
) {
  try {
    localStorage.setItem(storage.done, 'true');
    if (user?.email) {
      const emailScope = encodeURIComponent(user.email.trim().toLowerCase());
      localStorage.setItem(`${KEY_PREFIX}:${emailScope}:done`, 'true');
    }
    if (user?.id) {
      const idScope = encodeURIComponent(String(user.id).trim().toLowerCase());
      localStorage.setItem(`${KEY_PREFIX}:${idScope}:done`, 'true');
    }
    localStorage.removeItem(storage.step);
    localStorage.removeItem(storage.data);
  } catch {}
}
