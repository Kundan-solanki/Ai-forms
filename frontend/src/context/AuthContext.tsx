'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  buildDemoTokens,
  clearSessionStorage,
  loadDemoSession,
  refreshAccessToken,
  saveDemoSession,
} from '@/lib/authClient';
import type { AuthSession, Tenant, TenantUser } from '@/types/forms';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

interface RegisterCompanyInput {
  companyName: string;
  companySlug: string;
  name: string;
  email: string;
  password: string;
}

interface LoginInput {
  companySlug?: string;
  email: string;
  password: string;
}

interface AuthContextValue {
  user: TenantUser | null;
  tenant: Tenant | null;
  accessToken: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  registerCompany: (input: RegisterCompanyInput) => Promise<AuthSession>;
  loginUser: (input: LoginInput) => Promise<AuthSession>;
  rotateAccessToken: () => Promise<AuthSession | null>;
  updateSessionInfo: (tenantPatch: Partial<Tenant>, userPatch?: Partial<TenantUser>) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<AuthSession | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const stored = loadDemoSession();
    if (stored && stored.refreshTokenExpiresAt > Date.now()) {
      setSession(stored);
    } else {
      clearSessionStorage();
    }
    setIsLoading(false);
  }, []);

  async function registerCompany({
    companyName,
    companySlug,
    name,
    email,
    password,
  }: RegisterCompanyInput): Promise<AuthSession> {
    try {
      const res = await fetch(`${API_BASE_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ companyName, companySlug, name, email, password }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          accessToken: string;
          user: TenantUser;
          tenant: Tenant;
        };
        const nextSession: AuthSession = {
          user: data.user,
          tenant: data.tenant,
          accessToken: data.accessToken,
          accessTokenExpiresAt: Date.now() + 15 * 60 * 1000,
          refreshTokenExpiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
        };
        saveDemoSession(nextSession);
        setSession(nextSession);
        return nextSession;
      }

      if (res.status >= 400 && res.status < 500) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || 'Registration failed.');
      }
    } catch (err) {
      if (err instanceof Error && err.message !== 'Failed to fetch') {
        throw err;
      }
    }

    // Fallback when Express/Postgres is offline
    const tenantId = `ten_${Date.now()}`;
    const tenant: Tenant = { id: tenantId, name: companyName, slug: companySlug };
    const user: TenantUser = { id: `usr_${Date.now()}`, tenantId, name, email };
    const tokens = buildDemoTokens(user, tenant);
    const nextSession: AuthSession = { user, tenant, ...tokens };
    saveDemoSession(nextSession);
    setSession(nextSession);
    return nextSession;
  }

  async function loginUser({
    companySlug,
    email,
    password,
  }: LoginInput): Promise<AuthSession> {
    try {
      const res = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ companySlug: companySlug || undefined, email, password }),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          accessToken: string;
          user: TenantUser;
          tenant: Tenant;
        };
        const nextSession: AuthSession = {
          user: data.user,
          tenant: data.tenant,
          accessToken: data.accessToken,
          accessTokenExpiresAt: Date.now() + 15 * 60 * 1000,
          refreshTokenExpiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
        };
        saveDemoSession(nextSession);
        setSession(nextSession);
        return nextSession;
      }

      if (res.status >= 400 && res.status < 500) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error || 'Invalid credentials.');
      }
    } catch (err) {
      if (err instanceof Error && err.message !== 'Failed to fetch') {
        throw err;
      }
    }

    const normalizedSlug = companySlug || 'default-company';
    const derivedName = normalizedSlug
      .split('-')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
    const tenantId = `ten_${normalizedSlug}`;
    const tenant: Tenant = { id: tenantId, name: derivedName, slug: normalizedSlug };
    const user: TenantUser = {
      id: `usr_${Date.now()}`,
      tenantId,
      name: email.split('@')[0],
      email,
    };
    const tokens = buildDemoTokens(user, tenant);
    const nextSession: AuthSession = { user, tenant, ...tokens };
    saveDemoSession(nextSession);
    setSession(nextSession);
    return nextSession;
  }

  async function rotateAccessToken(): Promise<AuthSession | null> {
    await refreshAccessToken();
    const updated = loadDemoSession();
    setSession(updated);
    return updated;
  }

  function updateSessionInfo(
    tenantPatch: Partial<Tenant>,
    userPatch: Partial<TenantUser> = {}
  ): void {
    if (!session) return;
    const updated: AuthSession = {
      ...session,
      tenant: { ...session.tenant, ...tenantPatch },
      user: { ...session.user, ...userPatch },
    };
    saveDemoSession(updated);
    setSession(updated);
  }

  async function logout(): Promise<void> {
    try {
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
        credentials: 'include',
      });
    } catch {
      // Ignore offline network error during logout
    }
    clearSessionStorage();
    setSession(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user: session?.user || null,
        tenant: session?.tenant || null,
        accessToken: session?.accessToken || null,
        isAuthenticated: Boolean(session?.accessToken),
        isLoading,
        registerCompany,
        loginUser,
        rotateAccessToken,
        updateSessionInfo,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
