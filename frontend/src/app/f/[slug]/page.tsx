'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'next/navigation';
import { CheckCircle2, Lock, RotateCcw } from 'lucide-react';
import { z } from 'zod';
import { toast } from 'sonner';
import FormLivePreview from '@/components/builder/FormLivePreview';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  fetchPublicFormBySlug,
  sendPublicAnalyticsEvent,
  submitPublicEntry,
  uploadRespondentFile,
} from '@/lib/api';
import { HERO_PRESETS } from '@/lib/formSchema';
import type { AnswerValue, FormAccessConfig, FormConfig, FormField, SavedFormRecord } from '@/types/forms';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';

interface LoadedPublicForm {
  id: string;
  versionId?: string;
  title: string;
  description: string;
  heroBgUrl?: string;
  pageBgUrl?: string;
  visibility: 'public' | 'private';
  accessMode?: 'key' | 'respondent_id' | 'email_otp';
  locked: boolean;
  respondentEmail?: string | null;
  captcha?: { enabled?: boolean; provider?: 'turnstile' | 'recaptcha'; siteKey?: string };
  schema?: SavedFormRecord['schema'];
  draftAnswers?: Record<string, AnswerValue> | null;
  demoAccessConfig?: FormAccessConfig;
}

export default function PublicFormPage() {
  const params = useParams<{ slug: string }>();
  const slug = String(params?.slug || '');

  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<LoadedPublicForm | null>(null);
  const [respondentToken, setRespondentToken] = useState<string>('');
  const [draftRestored, setDraftRestored] = useState(false);
  const [initialAnswers, setInitialAnswers] = useState<Record<string, AnswerValue>>({});
  const [resetKey, setResetKey] = useState(0);
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null);

  // Private gate inputs
  const [accessInput, setAccessInput] = useState('');
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);

  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionIdRef = useRef<string>(`sess_${Math.random().toString(36).slice(2, 12)}`);
  const openedAtRef = useRef<number>(Date.now());
  const viewedFormRef = useRef<string>('');
  const completedNodesRef = useRef<Set<string>>(new Set());

  const draftStorageKey = form
    ? `ai_forms_public_draft_${form.id}_${form.versionId || 'v1'}`
    : '';

  useEffect(() => {
    if (!slug) return;
    let active = true;
    const savedToken =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem(`ai_forms_resp_tok_${slug}`) || ''
        : '';

    if (savedToken && !respondentToken) {
      setRespondentToken(savedToken);
    }

    fetchPublicFormBySlug(slug, savedToken || respondentToken).then((loaded) => {
      if (!active) return;
      setForm(loaded as LoadedPublicForm | null);

      if (loaded && !loaded.locked) {
        if (viewedFormRef.current !== loaded.id) {
          viewedFormRef.current = loaded.id;
          openedAtRef.current = Date.now();
          const urlParams =
            typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
          const device =
            typeof window !== 'undefined' && window.innerWidth < 768 ? 'Mobile' : 'Desktop';
          sendPublicAnalyticsEvent({
            formId: loaded.id,
            sessionId: sessionIdRef.current,
            type: 'view',
            meta: {
              referrer: (typeof document !== 'undefined' && document.referrer) || 'Direct',
              utmSource: urlParams?.get('utm_source') || undefined,
              device,
            },
          });
        }
        if (loaded.visibility === 'private' && loaded.draftAnswers) {
          setInitialAnswers(loaded.draftAnswers);
          setDraftRestored(true);
        } else if (loaded.visibility === 'public' && typeof window !== 'undefined') {
          const raw = window.localStorage.getItem(
            `ai_forms_public_draft_${loaded.id}_${loaded.versionId || 'v1'}`
          );
          if (raw) {
            try {
              const parsed = JSON.parse(raw) as Record<string, AnswerValue>;
              if (Object.keys(parsed).length > 0) {
                setInitialAnswers(parsed);
                setDraftRestored(true);
              }
            } catch {
              // Ignore corrupted local draft
            }
          }
        }
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [slug, respondentToken]);

  const parsedFields: FormField[] = useMemo(() => {
    if (!form?.schema?.nodes) return [];
    return form.schema.nodes
      .filter((n) => n.type !== 'heroNode' && n.type !== 'endNode' && n.type !== 'section')
      .sort((a, b) => a.position.y - b.position.y)
      .map((n) => {
        const d = n.data as { field?: FormField } & Partial<FormField>;
        if (d.field) return d.field;
        return {
          id: n.id,
          key: d.key || n.id,
          type: n.type as FormField['type'],
          label: d.label || 'Question',
          helpText: d.helpText || '',
          placeholder: d.placeholder || '',
          required: Boolean(d.required),
          options: Array.isArray(d.options) ? d.options : [],
          validation: d.validation || {},
        };
      });
  }, [form]);

  const formConfig: FormConfig = useMemo(
    () => ({
      name: form?.title || '',
      title: form?.title || '',
      description: form?.description || '',
      heroBgUrl: form?.heroBgUrl || '',
      pageBgUrl: form?.pageBgUrl || '',
      heroPreset: form?.schema?.settings?.heroPreset || HERO_PRESETS[0].id,
      purpose: 'public',
      submitLabel: form?.schema?.settings?.submitLabel || 'Submit',
      captchaEnabled: Boolean(form?.captcha?.enabled ?? form?.schema?.settings?.captchaEnabled),
      captchaProvider: form?.captcha?.provider || form?.schema?.settings?.captchaProvider || 'turnstile',
      captchaSiteKey: form?.captcha?.siteKey || form?.schema?.settings?.captchaSiteKey || '',
    }),
    [form]
  );

  function handleAnswersAutosave(nextAnswers: Record<string, AnswerValue>) {
    if (!form || form.locked) return;

    if (form.visibility === 'public' && draftStorageKey) {
      window.localStorage.setItem(draftStorageKey, JSON.stringify(nextAnswers));
      return;
    }

    if (form.visibility === 'private' && respondentToken && !respondentToken.startsWith('demo_resp_')) {
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
      draftTimerRef.current = setTimeout(() => {
        fetch(`${API_URL}/public/forms/${encodeURIComponent(slug)}/draft`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'x-respondent-token': respondentToken,
          },
          body: JSON.stringify({ answers: nextAnswers }),
        }).catch(() => {});
      }, 600);
    }
  }

  function handleStartOver() {
    if (draftStorageKey && typeof window !== 'undefined') {
      window.localStorage.removeItem(draftStorageKey);
    }
    setInitialAnswers({});
    setDraftRestored(false);
    setResetKey((k) => k + 1);
    toast.info('Cleared saved draft.');
  }

  async function handleUnlockKeyOrId(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    if (!accessInput.trim()) {
      toast.error('Please enter your access credential.');
      return;
    }

    try {
      const payload =
        form.accessMode === 'respondent_id'
          ? { respondentId: accessInput.trim() }
          : { accessKey: accessInput.trim() };

      const res = await fetch(`${API_URL}/public/forms/${encodeURIComponent(slug)}/access`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = (await res.json()) as { respondentToken: string };
        window.sessionStorage.setItem(`ai_forms_resp_tok_${slug}`, data.respondentToken);
        setRespondentToken(data.respondentToken);
        toast.success('Access granted.');
        return;
      }

      if (res.status >= 400 && res.status < 500) {
        const err = (await res.json()) as { error?: string };
        toast.error(err.error || 'Access denied.');
        return;
      }
    } catch {
      // Demo fallback when backend is offline
      const cfg = form.demoAccessConfig;
      const ok =
        form.accessMode === 'respondent_id'
          ? (cfg?.allowedIds || []).includes(accessInput.trim())
          : accessInput.trim() === (cfg?.accessKey || '');
      if (!ok) {
        toast.error('Invalid credential.');
        return;
      }
      const demoTok = `demo_resp_${Date.now()}`;
      window.sessionStorage.setItem(`ai_forms_resp_tok_${slug}`, demoTok);
      setRespondentToken(demoTok);
      toast.success('Access granted.');
    }
  }

  async function handleRequestOtp(e: FormEvent) {
    e.preventDefault();
    const emailCheck = z.string().trim().email('Enter a valid email address.').safeParse(otpEmail);
    if (!emailCheck.success) {
      toast.error(emailCheck.error.issues[0]?.message || 'Invalid email.');
      return;
    }

    try {
      const res = await fetch(`${API_URL}/public/forms/${encodeURIComponent(slug)}/otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailCheck.data }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        toast.error(err.error || 'Failed to send OTP.');
        return;
      }
      setOtpSent(true);
      toast.success('6-digit OTP sent to your email.');
    } catch {
      toast.error('OTP requires the Express backend server to be running.');
    }
  }

  async function handleVerifyOtp(e: FormEvent) {
    e.preventDefault();
    const codeCheck = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.').safeParse(otpCode);
    if (!codeCheck.success) {
      toast.error(codeCheck.error.issues[0]?.message || 'Invalid OTP.');
      return;
    }

    try {
      const res = await fetch(`${API_URL}/public/forms/${encodeURIComponent(slug)}/otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: otpEmail.trim().toLowerCase(), code: codeCheck.data }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        toast.error(err.error || 'Invalid OTP.');
        return;
      }
      const data = (await res.json()) as { respondentToken: string };
      window.sessionStorage.setItem(`ai_forms_resp_tok_${slug}`, data.respondentToken);
      setRespondentToken(data.respondentToken);
      toast.success('Email verified.');
    } catch {
      toast.error('Verification failed. Is backend running?');
    }
  }

  async function handleSubmit(answers: Record<string, AnswerValue>, captchaToken?: string) {
    if (!form) return;
    try {
      const res = await submitPublicEntry(
        slug,
        {
          id: form.id,
          title: form.title,
          versionId: form.versionId || 'v1',
        },
        answers,
        form.respondentEmail || undefined,
        respondentToken || undefined,
        captchaToken
      );

      const elapsedSec = Math.max(1, Math.round((Date.now() - openedAtRef.current) / 1000));
      sendPublicAnalyticsEvent({
        formId: form.id,
        sessionId: sessionIdRef.current,
        type: 'submit',
        meta: { elapsedSec },
      });

      if (draftStorageKey && typeof window !== 'undefined') {
        window.localStorage.removeItem(draftStorageKey);
      }
      setSubmittedMessage(
        (res as { successMessage?: string }).successMessage ||
          'Thank you! Your response has been recorded.'
      );
      toast.success('Response submitted.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit form.');
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-muted/40 text-sm text-muted-foreground">
        Loading form...
      </main>
    );
  }

  if (!form) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-muted/40 p-4">
        <Card className="max-w-md w-full text-center">
          <CardHeader>
            <CardTitle>Form not found</CardTitle>
            <CardDescription>
              This form may be unpublished, closed, or the link is incorrect.
            </CardDescription>
          </CardHeader>
        </Card>
      </main>
    );
  }

  if (submittedMessage) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-muted/40 p-4">
        <Card className="max-w-md w-full text-center">
          <CardHeader className="items-center">
            <CheckCircle2 className="h-10 w-10 text-zinc-900 mb-2" />
            <CardTitle>Submitted</CardTitle>
            <CardDescription>{submittedMessage}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setSubmittedMessage(null);
                setInitialAnswers({});
                setDraftRestored(false);
                setResetKey((k) => k + 1);
              }}
            >
              Submit another response
            </Button>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (form.locked) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-muted/40 p-4">
        <Card className="max-w-md w-full">
          <CardHeader>
            <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-md border bg-muted">
              <Lock className="h-4 w-4" />
            </div>
            <CardTitle>{form.title}</CardTitle>
            <CardDescription>
              This is a private form. Verify access to continue.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {form.accessMode === 'email_otp' ? (
              <form
                onSubmit={otpSent ? handleVerifyOtp : handleRequestOtp}
                className="space-y-3"
              >
                <div className="space-y-1.5">
                  <Label>Email Address</Label>
                  <Input
                    type="email"
                    value={otpEmail}
                    onChange={(e) => setOtpEmail(e.target.value)}
                    placeholder="you@company.com"
                    disabled={otpSent}
                  />
                </div>
                {otpSent && (
                  <div className="space-y-1.5">
                    <Label>6-Digit Verification Code</Label>
                    <Input
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      maxLength={6}
                    />
                  </div>
                )}
                <Button type="submit" className="w-full">
                  {otpSent ? 'Verify & Open Form' : 'Send Verification Code'}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleUnlockKeyOrId} className="space-y-3">
                <div className="space-y-1.5">
                  <Label>
                    {form.accessMode === 'respondent_id' ? 'Respondent ID' : 'Access Key'}
                  </Label>
                  <Input
                    value={accessInput}
                    onChange={(e) => setAccessInput(e.target.value)}
                    placeholder={
                      form.accessMode === 'respondent_id' ? 'Enter your ID' : 'Enter access key'
                    }
                  />
                </div>
                <Button type="submit" className="w-full">
                  Unlock Form
                </Button>
              </form>
            )}
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <div>
      {draftRestored && (
        <div className="border-b bg-background px-4 py-2 text-center text-xs text-muted-foreground flex items-center justify-center gap-3">
          <span>Draft restored from your last session.</span>
          <button
            type="button"
            onClick={handleStartOver}
            className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-4 cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Start over</span>
          </button>
        </div>
      )}

      <FormLivePreview
        key={resetKey}
        config={formConfig}
        fields={parsedFields}
        edges={form.schema?.edges || []}
        submitMode="live"
        initialAnswers={initialAnswers}
        onAnswersChange={handleAnswersAutosave}
        onFirstStart={() => {
          sendPublicAnalyticsEvent({
            formId: form.id,
            sessionId: sessionIdRef.current,
            type: 'start',
          });
        }}
        onFieldComplete={(field) => {
          if (completedNodesRef.current.has(field.id)) return;
          completedNodesRef.current.add(field.id);
          sendPublicAnalyticsEvent({
            formId: form.id,
            sessionId: sessionIdRef.current,
            type: 'field_complete',
            nodeId: field.id,
          });
        }}
        onUploadFile={(file, field) => uploadRespondentFile(slug, file, field.key, respondentToken)}
        onValidSubmit={handleSubmit}
      />
    </div>
  );
}
