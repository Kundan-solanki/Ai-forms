'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { z } from 'zod';
import { toast } from 'sonner';
import AuthSplitLayout from '@/components/AuthSplitLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { saveDemoSession } from '@/lib/authClient';
import type { AuthSession, Tenant, TenantUser } from '@/types/forms';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const joinSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name (2+ characters).'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

function AcceptInviteForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';

  const [loadingInfo, setLoadingInfo] = useState(Boolean(token));
  const [inviteMeta, setInviteMeta] = useState<{
    email: string;
    tenantName: string;
    tenantSlug: string;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    token ? null : 'Invitation token is missing from this link.'
  );
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) return;
    let active = true;
    fetch(`${API_BASE_URL}/auth/invite-info?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          email?: string;
          tenantName?: string;
          tenantSlug?: string;
          error?: string;
        };
        if (!active) return;
        if (!res.ok || !data.email) {
          setErrorMsg(data.error || 'Invite link is invalid or expired.');
        } else {
          setInviteMeta({
            email: data.email,
            tenantName: data.tenantName || 'Workspace',
            tenantSlug: data.tenantSlug || '',
          });
        }
      })
      .catch(() => {
        if (!active) return;
        setErrorMsg('Could not verify invitation with server.');
      })
      .finally(() => {
        if (active) setLoadingInfo(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const parsed = joinSchema.safeParse({ name, password });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Check your details.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/accept-invite`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          token,
          name: parsed.data.name,
          password: parsed.data.password,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        accessToken?: string;
        user?: TenantUser;
        tenant?: Tenant;
        error?: string;
      };
      if (!res.ok || !data.accessToken || !data.user || !data.tenant) {
        throw new Error(data.error || 'Could not join workspace.');
      }

      const session: AuthSession = {
        user: data.user,
        tenant: data.tenant,
        accessToken: data.accessToken,
        accessTokenExpiresAt: Date.now() + 15 * 60 * 1000,
        refreshTokenExpiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
      };
      saveDemoSession(session);
      toast.success(`Joined "${data.tenant.name}"!`);
      router.replace('/dashboard');
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to join workspace.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout
      title={inviteMeta ? `Join ${inviteMeta.tenantName}` : 'Accept workspace invite'}
      subtitle={
        inviteMeta
          ? `Create your member account for ${inviteMeta.email}`
          : 'Complete your workspace invitation'
      }
      footerText="Already joined?"
      footerLinkText="Log in"
      footerHref="/login"
    >
      {loadingInfo ? (
        <p className="text-xs text-muted-foreground">Verifying invitation...</p>
      ) : errorMsg ? (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-4 text-xs text-destructive">
          {errorMsg}
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Invited Email</Label>
            <Input value={inviteMeta?.email || ''} disabled />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="name">Your Full Name</Label>
            <Input
              id="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Priya Patel"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Create Password</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
            />
          </div>
          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Joining...' : 'Join Workspace'}
          </Button>
        </form>
      )}
    </AuthSplitLayout>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
          Loading invite...
        </main>
      }
    >
      <AcceptInviteForm />
    </Suspense>
  );
}
