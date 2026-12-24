import type { AuthSession } from '@/types/forms';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
const DEMO_SESSION_KEY = 'ai_forms_tenant_session';

// Access token lives in module memory only (protected from XSS reading localStorage).
let memoryAccessToken: string | null = null;
let refreshPromise: Promise<string> | null = null;

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export function setMemoryAccessToken(token: string | null): void {
  memoryAccessToken = token;
}

export function saveDemoSession(session: AuthSession): void {
  memoryAccessToken = session.accessToken;
  if (typeof window !== 'undefined') {
    window.sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(session));
  }
}

export function loadDemoSession(): AuthSession | null {
  if (typeof window === 'undefined') return null;
  const raw = window.sessionStorage.getItem(DEMO_SESSION_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as AuthSession;
    memoryAccessToken = parsed.accessToken || null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearSessionStorage(): void {
  memoryAccessToken = null;
  if (typeof window !== 'undefined') {
    window.sessionStorage.removeItem(DEMO_SESSION_KEY);
  }
}

export function buildDemoTokens(
  user: AuthSession['user'],
  tenant: AuthSession['tenant']
): Pick<AuthSession, 'accessToken' | 'accessTokenExpiresAt' | 'refreshTokenExpiresAt'> {
  const now = Date.now();
  return {
    accessToken: `demo_acc_${btoa(`${tenant.slug}:${user.email}:${now}`).slice(0, 24)}`,
    accessTokenExpiresAt: now + 15 * 60 * 1000,
    refreshTokenExpiresAt: now + 7 * 24 * 60 * 60 * 1000,
  };
}

/**
 * Single-flight token refresh: concurrent 401 calls share one refresh request.
 */
export async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    const existing = loadDemoSession();

    if (
      existing &&
      existing.accessToken?.startsWith('demo_acc_') &&
      existing.refreshTokenExpiresAt > Date.now()
    ) {
      const rotated = buildDemoTokens(existing.user, existing.tenant);
      const nextSession: AuthSession = { ...existing, ...rotated };
      saveDemoSession(nextSession);
      return nextSession.accessToken;
    }

    const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    });

    if (!response.ok) {
      clearSessionStorage();
      throw new Error('Session expired. Please log in again.');
    }

    const data = (await response.json()) as {
      accessToken: string;
      user?: AuthSession['user'];
      tenant?: AuthSession['tenant'];
    };
    setMemoryAccessToken(data.accessToken);
    if (existing && data.user && data.tenant) {
      saveDemoSession({
        ...existing,
        user: data.user,
        tenant: data.tenant,
        accessToken: data.accessToken,
        accessTokenExpiresAt: Date.now() + 15 * 60 * 1000,
      });
    }
    return data.accessToken;
  })();

  try {
    return await refreshPromise;
  } finally {
    refreshPromise = null;
  }
}

interface ApiFetchOptions extends RequestInit {
  _retried?: boolean;
}

export async function apiFetch(
  endpoint: string,
  options: ApiFetchOptions = {},
  tenantSlug = ''
): Promise<Response> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAccessToken) {
    headers.set('Authorization', `Bearer ${memoryAccessToken}`);
  }
  if (tenantSlug) {
    headers.set('x-tenant-slug', tenantSlug);
  }

  let response = await fetch(`${API_BASE_URL}${endpoint}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && !options._retried) {
    const newToken = await refreshAccessToken();
    headers.set('Authorization', `Bearer ${newToken}`);
    response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include',
    });
  }

  return response;
}
