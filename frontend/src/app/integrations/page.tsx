'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  Plug,
  Webhook,
  Plus,
  Trash2,
  Send,
  Copy,
  CheckCircle2,
  Mail,
  Table2,
  MessageSquare,
  Code2,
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
  createFormWebhookRecord,
  fetchFormConnectors,
  fetchFormWebhooks,
  fetchFormsList,
  fetchWebhookDeliveries,
  removeFormWebhookRecord,
  saveFormConnectors,
  testWebhookRecord,
  toggleFormWebhookRecord,
} from '@/lib/api';
import type {
  FormConnectorsConfig,
  SavedFormRecord,
  WebhookDeliveryRecord,
  WebhookRecord,
} from '@/types/forms';

const webhookUrlSchema = z.object({
  url: z.string().trim().url('Enter a valid https:// or http:// webhook URL.'),
});

export default function IntegrationsPage() {
  const { tenant } = useAuth();
  const [forms, setForms] = useState<SavedFormRecord[]>([]);
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [webhooks, setWebhooks] = useState<WebhookRecord[]>([]);
  const [newUrl, setNewUrl] = useState('');
  const [newSecret, setNewSecret] = useState<string | null>(null);
  const [selectedHookId, setSelectedHookId] = useState<string | null>(null);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRecord[]>([]);

  const [connectors, setConnectors] = useState<FormConnectorsConfig>({
    slackWebhookUrl: '',
    googleSheetWebhookUrl: '',
    notifyEmails: [],
    sendConfirmationEmail: true,
  });
  const [notifyInput, setNotifyInput] = useState('');

  useEffect(() => {
    fetchFormsList(tenant?.slug).then((list) => {
      setForms(list);
      if (list[0]?.id) setSelectedFormId(list[0].id);
    });
  }, [tenant?.slug]);

  useEffect(() => {
    if (!selectedFormId) return;
    fetchFormWebhooks(selectedFormId, tenant?.slug).then(setWebhooks);
    fetchFormConnectors(selectedFormId, tenant?.slug).then((cfg) => {
      setConnectors(cfg);
      setNotifyInput((cfg.notifyEmails || []).join(', '));
    });
    setSelectedHookId(null);
    setDeliveries([]);
  }, [selectedFormId, tenant?.slug]);

  async function handleAddWebhook(e: FormEvent) {
    e.preventDefault();
    if (!selectedFormId) return;
    const parsed = webhookUrlSchema.safeParse({ url: newUrl });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid URL.');
      return;
    }

    try {
      const created = await createFormWebhookRecord(selectedFormId, parsed.data.url, tenant?.slug);
      setWebhooks((prev) => [created.webhook, ...prev]);
      setNewSecret(created.signingSecret);
      setNewUrl('');
      toast.success('Webhook created. Save the signing secret below.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create webhook.');
    }
  }

  async function handleToggleWebhook(hook: WebhookRecord, enabled: boolean) {
    await toggleFormWebhookRecord(hook.id, enabled, tenant?.slug);
    setWebhooks((prev) => prev.map((w) => (w.id === hook.id ? { ...w, enabled } : w)));
    toast.success(enabled ? 'Webhook enabled.' : 'Webhook paused.');
  }

  async function handleDeleteWebhook(id: string) {
    await removeFormWebhookRecord(id, tenant?.slug);
    setWebhooks((prev) => prev.filter((w) => w.id !== id));
    if (selectedHookId === id) {
      setSelectedHookId(null);
      setDeliveries([]);
    }
    toast.success('Webhook removed.');
  }

  async function handleInspectDeliveries(hookId: string) {
    setSelectedHookId(hookId);
    const list = await fetchWebhookDeliveries(hookId, tenant?.slug);
    setDeliveries(list);
  }

  async function handleTestWebhook(hookId: string) {
    try {
      const res = await testWebhookRecord(hookId, tenant?.slug);
      toast.success(`Test ping returned HTTP ${res.statusCode}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Webhook test failed.');
    }
  }

  async function handleSaveConnectors(e: FormEvent) {
    e.preventDefault();
    if (!selectedFormId) return;
    const emails = notifyInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload: FormConnectorsConfig = {
      ...connectors,
      notifyEmails: emails,
    };

    try {
      await saveFormConnectors(selectedFormId, payload, tenant?.slug);
      setConnectors(payload);
      toast.success('Form connectors and notifications saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save connectors.');
    }
  }

  return (
    <AppShell title="Integrations">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Plug className="h-4 w-4" />
              <span>Integrations &amp; Webhooks</span>
            </h2>
            <p className="text-sm text-muted-foreground">
              Configure signed webhooks, Slack alerts, Google Sheets sync, email notifications, and REST APIs.
            </p>
          </div>

          <select
            value={selectedFormId}
            onChange={(e) => setSelectedFormId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium min-w-[220px]"
          >
            {forms.length === 0 ? (
              <option value="">No forms created yet</option>
            ) : (
              forms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))
            )}
          </select>
        </div>

        {/* Webhooks Section */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Webhook className="h-4 w-4" />
              <span>Per-Form Webhooks</span>
            </CardTitle>
            <CardDescription>
              Fires `POST` with `X-AIForms-Signature` HMAC-SHA256 and exponential retry via `background_jobs`.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleAddWebhook} className="flex flex-wrap gap-2">
              <Input
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="https://hooks.zapier.com/hooks/catch/..."
                className="flex-1 min-w-[240px]"
              />
              <Button type="submit" size="sm" disabled={!selectedFormId}>
                <Plus className="h-3.5 w-3.5" />
                <span>Add Webhook</span>
              </Button>
            </form>

            {newSecret && (
              <div className="flex items-center justify-between gap-2 rounded-md border bg-zinc-950 p-3 text-xs text-zinc-100">
                <div className="truncate">
                  <span className="text-zinc-400 mr-2">Signing Secret:</span>
                  <span className="font-mono">{newSecret}</span>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    navigator.clipboard?.writeText(newSecret);
                    toast.success('Signing secret copied.');
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Copy</span>
                </Button>
              </div>
            )}

            {webhooks.length === 0 ? (
              <p className="text-xs text-muted-foreground">No webhooks configured for this form.</p>
            ) : (
              <div className="divide-y rounded-md border">
                {webhooks.map((hook) => (
                  <div key={hook.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-mono font-medium">{hook.url}</p>
                      <p className="text-muted-foreground">
                        Added {new Date(hook.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Switch
                        checked={hook.enabled}
                        onCheckedChange={(val) => handleToggleWebhook(hook, val)}
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleTestWebhook(hook.id)}
                      >
                        <Send className="h-3 w-3" />
                        <span>Ping</span>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleInspectDeliveries(hook.id)}
                      >
                        Logs
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => handleDeleteWebhook(hook.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {selectedHookId && (
              <div className="rounded-md border bg-muted/20 p-3 space-y-2">
                <p className="text-xs font-semibold">Recent Delivery Logs</p>
                {deliveries.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No webhook deliveries recorded yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {deliveries.map((d) => (
                      <div key={d.id} className="flex items-center justify-between text-xs border-b pb-1 last:border-none">
                        <span className="font-mono text-muted-foreground">Entry {d.entry_id.slice(0, 8)}</span>
                        <div className="flex items-center gap-2">
                          <Badge variant={d.status_code && d.status_code >= 200 && d.status_code < 300 ? 'default' : 'destructive'}>
                            HTTP {d.status_code ?? 'ERR'}
                          </Badge>
                          <span className="text-muted-foreground">Attempts: {d.attempts}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Connectors & Email Notifications */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Slack, Google Sheets &amp; Email Alerts</CardTitle>
            <CardDescription>
              Automatically notify channels or append rows when this form receives a new entry.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveConnectors} className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5 text-xs">
                    <MessageSquare className="h-3.5 w-3.5" />
                    <span>Slack Incoming Webhook URL</span>
                  </Label>
                  <Input
                    value={connectors.slackWebhookUrl}
                    onChange={(e) =>
                      setConnectors((p) => ({ ...p, slackWebhookUrl: e.target.value }))
                    }
                    placeholder="https://hooks.slack.com/services/..."
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="flex items-center gap-1.5 text-xs">
                    <Table2 className="h-3.5 w-3.5" />
                    <span>Google Sheets / Apps Script Webhook URL</span>
                  </Label>
                  <Input
                    value={connectors.googleSheetWebhookUrl}
                    onChange={(e) =>
                      setConnectors((p) => ({ ...p, googleSheetWebhookUrl: e.target.value }))
                    }
                    placeholder="https://script.google.com/macros/s/.../exec"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="flex items-center gap-1.5 text-xs">
                  <Mail className="h-3.5 w-3.5" />
                  <span>Team Email Notification Recipients (comma-separated)</span>
                </Label>
                <Input
                  value={notifyInput}
                  onChange={(e) => setNotifyInput(e.target.value)}
                  placeholder="ops@company.com, lead@company.com"
                />
              </div>

              <div className="flex items-center justify-between rounded-md border px-3 py-2">
                <div>
                  <p className="text-xs font-medium">Send Respondent Confirmation Email</p>
                  <p className="text-[11px] text-muted-foreground">
                    Email confirmation copy when respondent email is collected
                  </p>
                </div>
                <Switch
                  checked={connectors.sendConfirmationEmail}
                  onCheckedChange={(val) =>
                    setConnectors((p) => ({ ...p, sendConfirmationEmail: val }))
                  }
                />
              </div>

              <Button type="submit" size="sm" disabled={!selectedFormId}>
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Save Connectors</span>
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Public REST API Reference */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Code2 className="h-4 w-4" />
              <span>Public REST API (API Key Auth)</span>
            </CardTitle>
            <CardDescription>
              Use scoped API keys created in Settings with `Authorization: Bearer &lt;key&gt;` or `x-api-key`.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-md border bg-zinc-950 p-3 text-xs text-zinc-200 leading-relaxed">{`GET  /api/v1/forms                   # scope: forms:read
GET  /api/v1/forms/:id               # scope: forms:read
GET  /api/v1/forms/:id/entries       # scope: entries:read
POST /api/v1/forms/:slug/submit      # scope: entries:write
POST /mcp                            # MCP Streamable HTTP (Claude / ChatGPT)`}</pre>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
