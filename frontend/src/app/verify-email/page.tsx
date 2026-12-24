'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, AlertCircle } from 'lucide-react';
import AuthSplitLayout from '@/components/AuthSplitLayout';
import { Button } from '@/components/ui/button';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get('token') || '';
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>(
    token ? 'loading' : 'error'
  );
  const [message, setMessage] = useState(
    token ? 'Verifying your email address...' : 'Verification token is missing from the link.'
  );

  useEffect(() => {
    if (!token) return;
    let active = true;

    fetch(`${API_BASE_URL}/auth/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          message?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setStatus('error');
          setMessage(data.error || 'Verification link is invalid or already used.');
        } else {
          setStatus('success');
          setMessage(data.message || 'Your email address has been verified.');
        }
      })
      .catch(() => {
        if (!active) return;
        setStatus('error');
        setMessage('Could not reach the authentication server.');
      });

    return () => {
      active = false;
    };
  }, [token]);

  return (
    <AuthSplitLayout
      title="Email verification"
      subtitle="Confirming your workspace member email address."
      footerText="Proceed to"
      footerLinkText="Log in"
      footerHref="/login"
    >
      <div className="space-y-4 rounded-md border p-4 text-sm">
        <div className="flex items-start gap-2.5">
          {status === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-600 shrink-0" />
          ) : status === 'error' ? (
            <AlertCircle className="mt-0.5 h-4 w-4 text-destructive shrink-0" />
          ) : null}
          <p className="text-xs leading-relaxed text-muted-foreground">{message}</p>
        </div>
        <Button asChild size="sm" className="w-full">
          <Link href="/dashboard">Go to Dashboard</Link>
        </Button>
      </div>
    </AuthSplitLayout>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
          Verifying...
        </main>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}
