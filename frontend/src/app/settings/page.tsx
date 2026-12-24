'use client';

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  KeyRound,
  Plus,
  Trash2,
  Copy,
  Download,
  ShieldAlert,
  MailCheck,
  Send,
  Upload,
  Server,
} from 'lucide-react';
import { z } from 'zod';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import {
  createNewApiKey,
  fetchApiKeysList,
  fetchEntriesList,
  fetchFormsList,
  revokeTenantApiKey,
  uploadWorkspaceImage,
} from '@/lib/api';
import { apiFetch, getAccessToken } from '@/lib/authClient';
import type { ApiKeyRecord } from '@/types/forms';

const AVAILABLE_SCOPES = [
  'forms:read',
  'forms:write',
  'entries:read',
  'entries:write',
  'contacts:read',
] as const;

const orgSchema = z.object({
  name: z.string().trim().min(2, 'Company name must be at least 2 characters.'),
  default_sender_name: z.string().trim().min(2, 'Sender name must be at least 2 characters.'),
  logo_url: z.string().optional(),
  timezone: z.string().trim().min(1),
  date_format: z.string().trim().min(1),
  mask_mcp_pii: z.boolean().default(false),
});

const profileSchema = z.object({
  name: z.string().trim().min(2, 'Your name must be at least 2 characters.'),
});

const passwordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required.'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters.'),
});

const keySchema = z.object({
  name: z.string().trim().min(2, 'Key name must be at least 2 characters.'),
  scopes: z.array(z.string()).min(1, 'Select at least one scope.'),
});

interface ServiceStatusResponse {
  database: { configured: boolean; connected: boolean; existing?: string[]; missing?: string[]; error?: string };
  smtp: { configured: boolean; connected: boolean; error?: string };
  cloudinary: { configured: boolean; connected: boolean; error?: string };
  ai: { configured: boolean; model?: string };
}

export default function SettingsPage() {
  const { tenant, user, updateSessionInfo, logout } = useAuth();

  const [orgForm, setOrgForm] = useState({
    name: tenant?.name || '',
    default_sender_name: tenant?.default_sender_name || tenant?.name || 'AI Forms',
    logo_url: tenant?.logo_url || '',
    timezone: tenant?.timezone || 'UTC',
    date_format: tenant?.date_format || 'YYYY-MM-DD',
    mask_mcp_pii: Boolean(tenant?.mask_mcp_pii),
  });
  const [profileName, setProfileName] = useState(user?.name || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [keyName, setKeyName] = useState('');
  const [keyScopes, setKeyScopes] = useState<string[]>(['forms:read', 'entries:read']);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  const [servicesStatus, setServicesStatus] = useState<ServiceStatusResponse | null>(null);
  const [checkingServices, setCheckingServices] = useState(false);
  const [testEmailTo, setTestEmailTo] = useState(user?.email || '');
  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    fetchApiKeysList(tenant?.slug).then(setApiKeys);
  }, [tenant?.slug]);

  async function refreshServicesStatus() {
    const token = getAccessToken();
    if (!token || token.startsWith('demo_acc_')) {
      toast.info('Running in offline demo mode (connect PostgreSQL & Express API for live status).');
      return;
    }
    setCheckingServices(true);
    try {
      const res = await apiFetch('/settings/services-status', {}, tenant?.slug);
      if (res.ok) {
        setServicesStatus((await res.json()) as ServiceStatusResponse);
      }
    } catch {
      toast.error('Failed to check backend services.');
    } finally {
      setCheckingServices(false);
    }
  }

  useEffect(() => {
    const token = getAccessToken();
    if (token && !token.startsWith('demo_acc_')) {
      apiFetch('/settings/services-status', {}, tenant?.slug)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data) setServicesStatus(data as ServiceStatusResponse);
        })
        .catch(() => {});
    }
  }, [tenant?.slug]);

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please select a PNG, JPEG, WEBP, or GIF image.');
      return;
    }
    try {
      const res = await uploadWorkspaceImage(file, 'logos', tenant?.slug);
      setOrgForm((p) => ({ ...p, logo_url: res.url }));
      toast.success(res.viaCloudinary ? 'Logo uploaded to Cloudinary.' : 'Logo updated locally.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Logo upload failed.');
    }
  }

  async function handleSaveOrg(e: FormEvent) {
    e.preventDefault();
    const parsed = orgSchema.safeParse(orgForm);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid organization settings.');
      return;
    }

    const token = getAccessToken();
    if (token && !token.startsWith('demo_acc_')) {
      await apiFetch(
        '/settings/org',
        {
          method: 'PATCH',
          body: JSON.stringify({
            name: parsed.data.name,
            defaultSenderName: parsed.data.default_sender_name,
            logoUrl: parsed.data.logo_url || null,
            timezone: parsed.data.timezone,
            dateFormat: parsed.data.date_format,
            maskMcpPii: parsed.data.mask_mcp_pii,
          }),
        },
        tenant?.slug
      ).catch(() => {});
    }

    updateSessionInfo(parsed.data);
    toast.success('Organization settings saved.');
  }

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    const parsed = profileSchema.safeParse({ name: profileName });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid profile name.');
      return;
    }

    const token = getAccessToken();
    if (token && !token.startsWith('demo_acc_')) {
      await apiFetch(
        '/settings/profile',
        { method: 'PATCH', body: JSON.stringify({ name: parsed.data.name }) },
        tenant?.slug
      ).catch(() => {});
    }

    updateSessionInfo({}, { name: parsed.data.name });
    toast.success('Profile updated.');
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    const parsed = passwordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid password.');
      return;
    }

    const token = getAccessToken();
    if (!token || token.startsWith('demo_acc_')) {
      toast.info('Password changes require a live Express/PostgreSQL connection.');
      return;
    }

    const res = await apiFetch(
      '/auth/change-password',
      { method: 'POST', body: JSON.stringify(parsed.data) },
      tenant?.slug
    );
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) {
      toast.error(body.error || 'Could not change password.');
      return;
    }

    setCurrentPassword('');
    setNewPassword('');
    toast.success(body.message || 'Password updated.');
  }

  async function handleResendVerification() {
    const token = getAccessToken();
    if (!token || token.startsWith('demo_acc_')) {
      toast.info('Email verification requires a live backend connection.');
      return;
    }
    const res = await apiFetch('/auth/resend-verification', { method: 'POST' }, tenant?.slug);
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) {
      toast.error(body.error || 'Failed to send verification email.');
      return;
    }
    toast.success(body.message || 'Verification email sent.');
  }

  async function handleRevokeAllSessions() {
    const token = getAccessToken();
    if (token && !token.startsWith('demo_acc_')) {
      await apiFetch('/auth/revoke-all', { method: 'POST' }, tenant?.slug).catch(() => {});
    }
    await logout();
    toast.success('All active sessions revoked.');
  }

  async function handleSendTestEmail() {
    const token = getAccessToken();
    if (!token || token.startsWith('demo_acc_')) {
      toast.info('Connect Express backend to test SMTP delivery.');
      return;
    }
    const res = await apiFetch(
      '/settings/test-email',
      { method: 'POST', body: JSON.stringify({ to: testEmailTo || undefined }) },
      tenant?.slug
    );
    const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (!res.ok) {
      toast.error(body.error || 'SMTP test failed.');
      return;
    }
    toast.success(body.message || 'Test email processed.');
  }

  async function handleDeleteAccount(e: FormEvent) {
    e.preventDefault();
    if (!deletePassword.trim()) {
      toast.error('Enter your password to confirm deletion.');
      return;
    }

    const token = getAccessToken();
    setDeletingAccount(true);
    try {
      if (token && !token.startsWith('demo_acc_')) {
        const res = await apiFetch(
          '/settings/account',
          { method: 'DELETE', body: JSON.stringify({ password: deletePassword }) },
          tenant?.slug
        );
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        if (!res.ok) {
          toast.error(data.error || 'Could not delete account.');
          return;
        }
        toast.success(data.message || 'Account deleted.');
      } else {
        toast.success('Demo session cleared.');
      }
      await logout();
    } finally {
      setDeletingAccount(false);
    }
  }

  function toggleScope(scope: string) {
    setKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  }

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    const parsed = keySchema.safeParse({ name: keyName, scopes: keyScopes });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid API key settings.');
      return;
    }

    const created = await createNewApiKey(parsed.data.name, parsed.data.scopes, tenant?.slug);
    setApiKeys((prev) => [created.apiKey, ...prev]);
    setRevealedKey(created.plainKey);
    setKeyName('');
    toast.success('API key created. Copy it now — it will not be shown again.');
  }

  async function handleRevokeKey(id: string) {
    await revokeTenantApiKey(id, tenant?.slug);
    setApiKeys((prev) =>
      prev.map((k) => (k.id === id ? { ...k, revoked_at: new Date().toISOString() } : k))
    );
    toast.success('API key revoked.');
  }

  async function handleExportTenant() {
    const [forms, entries] = await Promise.all([
      fetchFormsList(tenant?.slug),
      fetchEntriesList(undefined, tenant?.slug),
    ]);
    const blob = new Blob(
      [JSON.stringify({ exportedAt: new Date().toISOString(), tenant, forms, entries }, null, 2)],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tenant?.slug || 'tenant'}-export.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Tenant data exported.');
  }

  return (
    <AppShell title="Settings">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Organization Profile */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Organization Profile</CardTitle>
              <CardDescription>Tenant workspace defaults, logo &amp; MCP privacy</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveOrg} className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">Company Name</Label>
                  <Input
                    value={orgForm.name}
                    onChange={(e) => setOrgForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Company Logo (Cloudinary)</Label>
                  <div className="flex items-center gap-2">
                    {orgForm.logo_url && (
                      <img
                        src={orgForm.logo_url}
                        alt="Tenant logo"
                        className="h-9 w-9 rounded border object-cover shrink-0"
                      />
                    )}
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs hover:bg-muted">
                      <Upload className="h-3.5 w-3.5" />
                      <span>Upload Logo</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Default Email Sender Name</Label>
                  <Input
                    value={orgForm.default_sender_name}
                    onChange={(e) =>
                      setOrgForm((p) => ({ ...p, default_sender_name: e.target.value }))
                    }
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Timezone</Label>
                    <Input
                      value={orgForm.timezone}
                      onChange={(e) => setOrgForm((p) => ({ ...p, timezone: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Date Format</Label>
                    <Input
                      value={orgForm.date_format}
                      onChange={(e) =>
                        setOrgForm((p) => ({ ...p, date_format: e.target.value }))
                      }
                    />
                  </div>
                </div>
                <div className="flex items-center justify-between rounded-md border px-3 py-2">
                  <div>
                    <p className="text-xs font-medium">Mask PII in MCP responses</p>
                    <p className="text-[11px] text-muted-foreground">
                      Redact respondent emails and phones for external AI assistants
                    </p>
                  </div>
                  <Switch
                    checked={orgForm.mask_mcp_pii}
                    onCheckedChange={(checked) =>
                      setOrgForm((p) => ({ ...p, mask_mcp_pii: checked }))
                    }
                  />
                </div>
                <Button type="submit" size="sm">
                  Save Organization
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Personal Profile + Security */}
          <div className="space-y-6">
            <Card>
              <CardHeader className="flex flex-row items-start justify-between space-y-0">
                <div>
                  <CardTitle className="text-base">Personal Profile</CardTitle>
                  <CardDescription>{user?.email}</CardDescription>
                </div>
                {user?.emailVerified ? (
                  <Badge variant="secondary" className="gap-1">
                    <MailCheck className="h-3 w-3" /> Verified
                  </Badge>
                ) : (
                  <Button type="button" variant="outline" size="sm" onClick={handleResendVerification}>
                    Verify Email
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={handleSaveProfile} className="space-y-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Full Name</Label>
                    <Input
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                    />
                  </div>
                  <Button type="submit" size="sm">
                    Update Profile
                  </Button>
                </form>

                <form onSubmit={handleChangePassword} className="space-y-2.5 border-t pt-3">
                  <Label className="text-xs font-semibold">Change Password</Label>
                  <Input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Current password"
                  />
                  <Input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (6+ characters)"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Button type="submit" size="sm" variant="outline">
                      Update Password
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={handleRevokeAllSessions}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      <span>Revoke All Sessions</span>
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="text-base">Billing &amp; Plan</CardTitle>
                  <CardDescription>Free tier (no billing in v1)</CardDescription>
                </div>
                <Badge variant="secondary">Free Plan</Badge>
              </CardHeader>
              <CardContent>
                <Button type="button" variant="outline" size="sm" onClick={handleExportTenant}>
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Tenant Data (JSON)</span>
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Backend Services Health & Diagnostics */}
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Server className="h-4 w-4" />
                <span>Infrastructure Status (SQL, SMTP, Cloudinary, AI)</span>
              </CardTitle>
              <CardDescription>
                Live backend health check and SMTP email verification.
              </CardDescription>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={checkingServices}
              onClick={refreshServicesStatus}
            >
              {checkingServices ? 'Checking...' : 'Check Connections'}
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {servicesStatus ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-md border p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">PostgreSQL</span>
                    <Badge variant={servicesStatus.database.connected ? 'default' : 'secondary'}>
                      {servicesStatus.database.connected ? 'Connected' : 'Pending'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground">
                    {servicesStatus.database.connected
                      ? `${servicesStatus.database.existing?.length || 0} tables active`
                      : servicesStatus.database.error || 'Set DATABASE_URL & run db:migrate'}
                  </p>
                </div>

                <div className="rounded-md border p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">SMTP Email</span>
                    <Badge variant={servicesStatus.smtp.connected ? 'default' : 'secondary'}>
                      {servicesStatus.smtp.connected
                        ? 'Connected'
                        : servicesStatus.smtp.configured
                        ? 'Error'
                        : 'Console Mode'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground truncate">
                    {servicesStatus.smtp.error || 'Nodemailer ready'}
                  </p>
                </div>

                <div className="rounded-md border p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Cloudinary</span>
                    <Badge variant={servicesStatus.cloudinary.connected ? 'default' : 'secondary'}>
                      {servicesStatus.cloudinary.connected
                        ? 'Connected'
                        : servicesStatus.cloudinary.configured
                        ? 'Error'
                        : 'Unconfigured'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground truncate">
                    {servicesStatus.cloudinary.error || 'Upload stream ready'}
                  </p>
                </div>

                <div className="rounded-md border p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-medium">Phase 2 AI</span>
                    <Badge variant={servicesStatus.ai.configured ? 'default' : 'secondary'}>
                      {servicesStatus.ai.configured ? 'Ready' : 'Key Missing'}
                    </Badge>
                  </div>
                  <p className="text-muted-foreground truncate">
                    Model: {servicesStatus.ai.model || 'grok-3-mini'}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Configure `DATABASE_URL`, `SMTP_*`, `CLOUDINARY_*`, and `GROK_API_KEY` in `backend/.env` and start the Express server to see live diagnostics.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t pt-3">
              <Input
                type="email"
                value={testEmailTo}
                onChange={(e) => setTestEmailTo(e.target.value)}
                placeholder="recipient@company.com"
                className="max-w-xs text-xs"
              />
              <Button type="button" size="sm" variant="outline" onClick={handleSendTestEmail}>
                <Send className="h-3.5 w-3.5" />
                <span>Send Test Email</span>
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Scoped API Keys */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <KeyRound className="h-4 w-4" />
              <span>API Keys</span>
            </CardTitle>
            <CardDescription>
              Scoped keys for REST integrations and Phase 2 MCP server connections (`/mcp`).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreateKey} className="space-y-3 rounded-md border bg-muted/30 p-3">
              <div className="flex flex-wrap gap-2">
                <Input
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="Key name (e.g. Claude MCP Client)"
                  className="flex-1 min-w-[200px]"
                />
                <Button type="submit" size="sm">
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Key</span>
                </Button>
              </div>
              <div className="flex flex-wrap gap-3">
                {AVAILABLE_SCOPES.map((scope) => (
                  <label key={scope} className="flex items-center gap-1.5 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={keyScopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                    />
                    <span className="font-mono">{scope}</span>
                  </label>
                ))}
              </div>
            </form>

            {revealedKey && (
              <div className="flex items-center justify-between gap-2 rounded-md border bg-zinc-950 p-3 text-xs text-zinc-100">
                <span className="font-mono truncate">{revealedKey}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    navigator.clipboard?.writeText(revealedKey);
                    toast.success('API key copied.');
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </Button>
              </div>
            )}

            {apiKeys.length === 0 ? (
              <p className="text-xs text-muted-foreground">No API keys created yet.</p>
            ) : (
              <div className="divide-y rounded-md border">
                {apiKeys.map((k) => (
                  <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                    <div>
                      <p className="font-medium">{k.name}</p>
                      <p className="font-mono text-muted-foreground">
                        {k.key_prefix}•••• · {k.scopes.join(', ')}
                      </p>
                    </div>
                    {k.revoked_at ? (
                      <Badge variant="destructive">Revoked</Badge>
                    ) : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive"
                        onClick={() => handleRevokeKey(k.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Revoke</span>
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Danger Zone: Delete Account / Workspace */}
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base text-destructive">
              <ShieldAlert className="h-4 w-4" />
              <span>Danger Zone</span>
            </CardTitle>
            <CardDescription>
              Permanently delete your user account (and workspace if you are the last member).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleDeleteAccount} className="flex flex-wrap items-center gap-2">
              <Input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Confirm with your current password"
                className="max-w-xs"
              />
              <Button type="submit" variant="destructive" size="sm" disabled={deletingAccount}>
                <Trash2 className="h-3.5 w-3.5" />
                <span>{deletingAccount ? 'Deleting...' : 'Delete Account & Data'}</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
