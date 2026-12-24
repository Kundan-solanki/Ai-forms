'use client';

import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import { toast } from 'sonner';
import AuthSplitLayout from '@/components/AuthSplitLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

const forgotSchema = z.object({
  companySlug: z.string().trim().optional(),
  email: z.string().trim().email('Please enter a valid work email address.'),
});

export default function ForgotPasswordPage() {
  const [companySlug, setCompanySlug] = useState('');
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = forgotSchema.safeParse({ companySlug, email });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Please enter a valid email.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/forgot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: parsed.data.email,
          companySlug: parsed.data.companySlug || undefined,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Could not process request.');
      }
      setSent(true);
      toast.success('If that account exists, a reset link has been sent.');
    } catch (err) {
      if (err instanceof Error && err.message === 'Failed to fetch') {
        setSent(true);
        toast.info('Backend offline: simulated reset request in preview mode.');
      } else {
        toast.error(err instanceof Error ? err.message : 'Request failed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthSplitLayout
      title="Reset your password"
      subtitle="Enter your work email and we will send a password reset link."
      footerText="Remembered your password?"
      footerLinkText="Back to login"
      footerHref="/login"
    >
      {sent ? (
        <div className="space-y-4 rounded-md border bg-muted/30 p-4 text-sm">
          <p className="font-medium">Check your inbox</p>
          <p className="text-xs text-muted-foreground">
            If an account exists for <span className="font-medium text-foreground">{email}</span>, a reset link valid for 1 hour has been sent via SMTP.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => setSent(false)}>
            Send another link
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="companySlug">
              Tenant Slug <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="companySlug"
              type="text"
              value={companySlug}
              onChange={(e) => setCompanySlug(e.target.value)}
              placeholder="acme-studio"
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="email">Work Email</Label>
            <Input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
            />
          </div>

          <Button type="submit" className="w-full" disabled={submitting}>
            {submitting ? 'Sending link...' : 'Send Reset Link'}
          </Button>
        </form>
      )}
    </AuthSplitLayout>
  );
}
