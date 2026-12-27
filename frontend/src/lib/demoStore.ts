import type {
  ActivityLogRecord,
  ApiKeyRecord,
  ContactRecord,
  DraftRecord,
  EntryRecord,
  FormAnalyticsReport,
  FormConnectorsConfig,
  FormField,
  FormVersionRecord,
  SavedFormRecord,
  TeamInviteRecord,
  TeamMemberRecord,
  TemplateRecord,
  Tenant,
  TenantUser,
  WebhookRecord,
} from '@/types/forms';

const FORMS_KEY = 'ai_forms_demo_forms_v1';
const ENTRIES_KEY = 'ai_forms_demo_entries_v1';
const KEYS_KEY = 'ai_forms_demo_apikeys_v1';
const WEBHOOKS_KEY = 'ai_forms_demo_webhooks_v1';
const CONNECTORS_KEY = 'ai_forms_demo_connectors_v1';
const EVENTS_KEY = 'ai_forms_demo_events_v1';
const VERSIONS_KEY = 'ai_forms_demo_versions_v1';
const CONTACTS_KEY = 'ai_forms_demo_contacts_v1';
const TEMPLATES_KEY = 'ai_forms_demo_templates_v1';
const TEAM_INVITES_KEY = 'ai_forms_demo_invites_v1';

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(key, JSON.stringify(value));
}

export function getDemoForms(): SavedFormRecord[] {
  return readJson<SavedFormRecord[]>(FORMS_KEY, []);
}

export function upsertDemoForm(record: SavedFormRecord): SavedFormRecord {
  const forms = getDemoForms();
  const idx = forms.findIndex((f) => f.id === record.id);
  const next = idx >= 0 ? forms.map((f) => (f.id === record.id ? record : f)) : [record, ...forms];
  writeJson(FORMS_KEY, next);
  return record;
}

export function deleteDemoForm(id: string): void {
  writeJson(
    FORMS_KEY,
    getDemoForms().filter((f) => f.id !== id)
  );
}

export function getDemoFormById(id: string): SavedFormRecord | null {
  return getDemoForms().find((f) => f.id === id) || null;
}

export function getDemoFormBySlug(slug: string): SavedFormRecord | null {
  return getDemoForms().find((f) => f.slug === slug && f.status === 'published') || null;
}

export function getDemoEntries(formId?: string): EntryRecord[] {
  const all = readJson<EntryRecord[]>(ENTRIES_KEY, []);
  return formId ? all.filter((e) => e.form_id === formId) : all;
}

export function addDemoEntry(entry: EntryRecord): void {
  const entries = getDemoEntries();
  writeJson(ENTRIES_KEY, [entry, ...entries]);

  const form = getDemoFormById(entry.form_id);
  if (form) {
    upsertDemoForm({
      ...form,
      entry_count: (form.entry_count || 0) + 1,
      updated_at: new Date().toISOString(),
    });
  }
}

export function updateDemoEntry(id: string, patch: Partial<EntryRecord>): void {
  const next = getDemoEntries().map((e) => (e.id === id ? { ...e, ...patch } : e));
  writeJson(ENTRIES_KEY, next);
}

export function deleteDemoEntries(ids: string[]): void {
  const set = new Set(ids);
  writeJson(
    ENTRIES_KEY,
    getDemoEntries().filter((e) => !set.has(e.id))
  );
}

export function bulkStatusDemoEntries(ids: string[], status: string): void {
  const set = new Set(ids);
  writeJson(
    ENTRIES_KEY,
    getDemoEntries().map((e) => (set.has(e.id) ? { ...e, status } : e))
  );
}

export function bulkTagDemoEntries(ids: string[], tag: string): void {
  const set = new Set(ids);
  writeJson(
    ENTRIES_KEY,
    getDemoEntries().map((e) =>
      set.has(e.id) && !e.tags.includes(tag) ? { ...e, tags: [...e.tags, tag] } : e
    )
  );
}

export function getDemoApiKeys(): ApiKeyRecord[] {
  return readJson<ApiKeyRecord[]>(KEYS_KEY, []);
}

export function createDemoApiKey(name: string, scopes: string[]): {
  apiKey: ApiKeyRecord;
  plainKey: string;
} {
  const plainKey = `aif_${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}`;
  const apiKey: ApiKeyRecord = {
    id: `key_${Date.now()}`,
    name,
    key_prefix: plainKey.slice(0, 10),
    scopes,
    last_used_at: null,
    revoked_at: null,
    created_at: new Date().toISOString(),
  };
  writeJson(KEYS_KEY, [apiKey, ...getDemoApiKeys()]);
  return { apiKey, plainKey };
}

export function revokeDemoApiKey(id: string): void {
  writeJson(
    KEYS_KEY,
    getDemoApiKeys().map((k) =>
      k.id === id ? { ...k, revoked_at: new Date().toISOString() } : k
    )
  );
}

export function extractFieldsFromRecord(record: SavedFormRecord): FormField[] {
  return record.schema.nodes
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
}

export function buildDemoDashboardSummary(days: number, tenant: Tenant | null, user: TenantUser | null) {
  const forms = getDemoForms();
  const entries = getDemoEntries();
  const now = Date.now();
  const entries7d = entries.filter((e) => now - new Date(e.submitted_at).getTime() <= 7 * 86400000).length;
  const entries30d = entries.filter((e) => now - new Date(e.submitted_at).getTime() <= 30 * 86400000).length;

  const seriesMap = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now - i * 86400000).toISOString().slice(0, 10);
    seriesMap.set(d, 0);
  }
  for (const entry of entries) {
    const day = new Date(entry.submitted_at).toISOString().slice(0, 10);
    if (seriesMap.has(day)) {
      seriesMap.set(day, (seriesMap.get(day) || 0) + 1);
    }
  }

  return {
    tenant,
    user,
    stats: {
      total_forms: forms.length,
      total_entries: entries.length,
      entries_7d: entries7d,
      entries_30d: entries30d,
      completion_rate: entries.length > 0 ? 100 : 0,
    },
    series: Array.from(seriesMap.entries()).map(([day, count]) => ({ day, count })),
    recentEntries: entries.slice(0, 5),
    topForms: [...forms]
      .sort((a, b) => (b.entry_count || 0) - (a.entry_count || 0))
      .slice(0, 5),
  };
}

export function getDemoWebhooks(formId: string): WebhookRecord[] {
  return readJson<WebhookRecord[]>(WEBHOOKS_KEY, []).filter((w) => w.form_id === formId);
}

export function addDemoWebhook(formId: string, url: string): { webhook: WebhookRecord; signingSecret: string } {
  const all = readJson<WebhookRecord[]>(WEBHOOKS_KEY, []);
  const webhook: WebhookRecord = {
    id: `wh_${Date.now()}`,
    form_id: formId,
    url,
    enabled: true,
    created_at: new Date().toISOString(),
  };
  writeJson(WEBHOOKS_KEY, [webhook, ...all]);
  return { webhook, signingSecret: `whsec_demo_${Math.random().toString(36).slice(2, 14)}` };
}

export function toggleDemoWebhook(id: string, enabled: boolean): WebhookRecord | null {
  const all = readJson<WebhookRecord[]>(WEBHOOKS_KEY, []);
  let updated: WebhookRecord | null = null;
  const next = all.map((w) => {
    if (w.id === id) {
      updated = { ...w, enabled };
      return updated;
    }
    return w;
  });
  writeJson(WEBHOOKS_KEY, next);
  return updated;
}

export function deleteDemoWebhook(id: string): void {
  const all = readJson<WebhookRecord[]>(WEBHOOKS_KEY, []);
  writeJson(WEBHOOKS_KEY, all.filter((w) => w.id !== id));
}

export function getDemoConnectors(formId: string): FormConnectorsConfig {
  const map = readJson<Record<string, FormConnectorsConfig>>(CONNECTORS_KEY, {});
  return (
    map[formId] || {
      slackWebhookUrl: '',
      googleSheetWebhookUrl: '',
      notifyEmails: [],
      sendConfirmationEmail: true,
    }
  );
}

export function saveDemoConnectors(formId: string, cfg: FormConnectorsConfig): FormConnectorsConfig {
  const map = readJson<Record<string, FormConnectorsConfig>>(CONNECTORS_KEY, {});
  map[formId] = cfg;
  writeJson(CONNECTORS_KEY, map);
  return cfg;
}

interface DemoEvent {
  formId: string;
  sessionId: string;
  type: 'view' | 'start' | 'field_complete' | 'submit';
  nodeId?: string;
  ts: string;
  meta?: { referrer?: string; utmSource?: string; device?: string; elapsedSec?: number };
}

export function recordDemoAnalyticsEvent(event: DemoEvent): void {
  const all = readJson<DemoEvent[]>(EVENTS_KEY, []);
  all.push(event);
  writeJson(EVENTS_KEY, all.slice(-2000));
}

export function getDemoFormAnalytics(formId: string, days: number): FormAnalyticsReport {
  const form = getDemoFormById(formId);
  const cutoff = Date.now() - days * 86400000;
  const events = readJson<DemoEvent[]>(EVENTS_KEY, []).filter(
    (e) => e.formId === formId && new Date(e.ts).getTime() >= cutoff
  );

  const views = new Set<string>();
  const starts = new Set<string>();
  const submits = new Set<string>();
  const nodeMap = new Map<string, Set<string>>();
  const sources: Record<string, number> = {};
  const devices: Record<string, number> = {};
  const secs: number[] = [];
  const daily = new Map<string, { views: number; completions: number }>();

  for (const ev of events) {
    const day = ev.ts.slice(0, 10);
    const bucket = daily.get(day) || { views: 0, completions: 0 };
    if (ev.type === 'view') {
      views.add(ev.sessionId);
      bucket.views += 1;
      const src = ev.meta?.utmSource || ev.meta?.referrer || 'Direct';
      sources[src] = (sources[src] || 0) + 1;
      const dev = ev.meta?.device || 'Desktop';
      devices[dev] = (devices[dev] || 0) + 1;
    } else if (ev.type === 'start') {
      starts.add(ev.sessionId);
    } else if (ev.type === 'field_complete' && ev.nodeId) {
      const set = nodeMap.get(ev.nodeId) || new Set<string>();
      set.add(ev.sessionId);
      nodeMap.set(ev.nodeId, set);
    } else if (ev.type === 'submit') {
      submits.add(ev.sessionId);
      bucket.completions += 1;
      if (typeof ev.meta?.elapsedSec === 'number') secs.push(ev.meta.elapsedSec);
    }
    daily.set(day, bucket);
  }

  const questionNodes = (form?.schema?.nodes || []).filter(
    (n) => n.type !== 'heroNode' && n.type !== 'endNode' && n.type !== 'section'
  );
  const base = starts.size || views.size || 1;
  const funnel = questionNodes.map((n, idx) => {
    const f = (n.data as { field?: FormField }).field;
    const label = f?.label || (n.data?.label as string) || `Question ${idx + 1}`;
    const c = nodeMap.get(n.id)?.size || 0;
    return { nodeId: n.id, label, completions: c, rate: Math.min(100, Math.round((c / base) * 100)) };
  });

  return {
    form: { id: formId, name: form?.name || 'Form', title: form?.title || 'Form' },
    days,
    summary: {
      views: views.size,
      starts: starts.size,
      completions: submits.size,
      completionRate: views.size > 0 ? Math.round((submits.size / views.size) * 100) : 0,
      avgCompletionSec: secs.length > 0 ? Math.round(secs.reduce((a, b) => a + b, 0) / secs.length) : 0,
    },
    funnel,
    sources: Object.entries(sources).map(([name, count]) => ({ name, count })),
    devices: Object.entries(devices).map(([name, count]) => ({ name, count })),
    countries: [],
    daily: Array.from(daily.entries()).map(([date, stats]) => ({ date, ...stats })),
  };
}

export function snapshotDemoFormVersion(record: SavedFormRecord, isPublished: boolean): void {
  const map = readJson<Record<string, FormVersionRecord[]>>(VERSIONS_KEY, {});
  const list = map[record.id] || [];
  const nextNo = (list[0]?.version_no || 0) + 1;
  const ver: FormVersionRecord = {
    id: `ver_${Date.now()}`,
    version_no: nextNo,
    is_published: isPublished,
    published_at: isPublished ? new Date().toISOString() : null,
    created_at: new Date().toISOString(),
    node_count: record.schema.nodes.length,
    schema: record.schema,
  };
  map[record.id] = [ver, ...list].slice(0, 20);
  writeJson(VERSIONS_KEY, map);
}

export function getDemoFormVersions(formId: string): FormVersionRecord[] {
  const map = readJson<Record<string, FormVersionRecord[]>>(VERSIONS_KEY, {});
  return map[formId] || [];
}

export function getDemoAbandonedDrafts(formId?: string): DraftRecord[] {
  if (typeof window === 'undefined') return [];
  const forms = getDemoForms();
  const drafts: DraftRecord[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const key = window.localStorage.key(i);
    if (!key || !key.startsWith('ai_forms_public_draft_')) continue;
    const raw = window.localStorage.getItem(key);
    if (!raw) continue;
    try {
      const answers = JSON.parse(raw) as Record<string, unknown>;
      const matched = forms.find((f) => key.includes(f.id));
      if (formId && formId !== 'all' && matched?.id !== formId) continue;
      drafts.push({
        id: key,
        form_id: matched?.id || 'unknown',
        form_name: matched?.name || 'Public Form',
        respondent_key: 'browser_local_draft',
        answers: answers as DraftRecord['answers'],
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Ignore malformed draft
    }
  }
  return drafts;
}

export function getDemoContacts(): ContactRecord[] {
  const stored = readJson<ContactRecord[]>(CONTACTS_KEY, []);
  const byEmail = new Map<string, ContactRecord>(stored.map((c) => [c.email.toLowerCase(), c]));
  const entries = getDemoEntries();

  for (const e of entries) {
    if (!e.respondent_email) continue;
    const email = e.respondent_email.toLowerCase();
    const existing = byEmail.get(email);
    if (existing) {
      existing.entry_count = (existing.entry_count || 0) + 1;
      existing.last_seen_at =
        e.submitted_at > existing.last_seen_at ? e.submitted_at : existing.last_seen_at;
    } else {
      byEmail.set(email, {
        id: `cnt_${email.replace(/[^a-z0-9]/g, '_')}`,
        email,
        name: null,
        phone: null,
        tags: [],
        notes: '',
        source_form_id: e.form_id,
        source_form_name: e.form_name,
        first_seen_at: e.submitted_at,
        last_seen_at: e.submitted_at,
        entry_count: 1,
      });
    }
  }

  return Array.from(byEmail.values()).sort(
    (a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime()
  );
}

export function upsertDemoContact(input: {
  email: string;
  name?: string;
  phone?: string;
  tags?: string[];
  notes?: string;
}): ContactRecord {
  const stored = readJson<ContactRecord[]>(CONTACTS_KEY, []);
  const email = input.email.trim().toLowerCase();
  const idx = stored.findIndex((c) => c.email.toLowerCase() === email);
  const now = new Date().toISOString();

  const next: ContactRecord =
    idx >= 0
      ? {
          ...stored[idx],
          name: input.name ?? stored[idx].name,
          phone: input.phone ?? stored[idx].phone,
          tags: input.tags ?? stored[idx].tags,
          notes: input.notes ?? stored[idx].notes,
          last_seen_at: now,
        }
      : {
          id: `cnt_${Date.now()}`,
          email,
          name: input.name || null,
          phone: input.phone || null,
          tags: input.tags || [],
          notes: input.notes || '',
          first_seen_at: now,
          last_seen_at: now,
          entry_count: 0,
        };

  const list = idx >= 0 ? stored.map((c, i) => (i === idx ? next : c)) : [next, ...stored];
  writeJson(CONTACTS_KEY, list);
  return next;
}

export function getDemoTemplates(): TemplateRecord[] {
  const custom = readJson<TemplateRecord[]>(TEMPLATES_KEY, []);
  const builtins: TemplateRecord[] = [
    {
      id: 'tpl_builtin_feedback',
      tenant_id: null,
      name: 'Customer Feedback',
      category: 'feedback',
      is_builtin: true,
      created_at: '2026-01-01T00:00:00.000Z',
      schema: {
        schemaVersion: 1,
        nodes: [
          { id: 'hero-node', type: 'heroNode', position: { x: 240, y: 40 }, data: { title: 'Customer Feedback', description: 'Tell us how we did.' } },
          { id: 'n_name', type: 'short_text', position: { x: 240, y: 200 }, data: { key: 'name', label: 'Your Name', required: false, options: [] } },
          { id: 'n_email', type: 'email', position: { x: 240, y: 340 }, data: { key: 'email', label: 'Email Address', required: false, options: [] } },
          { id: 'n_rating', type: 'rating', position: { x: 240, y: 480 }, data: { key: 'satisfaction', label: 'Overall Rating', required: true, options: [], validation: { min: 1, max: 5 } } },
          { id: 'end-node', type: 'endNode', position: { x: 240, y: 620 }, data: { submitLabel: 'Send Feedback' } },
        ],
        edges: [
          { id: 'e1', source: 'hero-node', target: 'n_name', condition: null },
          { id: 'e2', source: 'n_name', target: 'n_email', condition: null },
          { id: 'e3', source: 'n_email', target: 'n_rating', condition: null },
          { id: 'e4', source: 'n_rating', target: 'end-node', condition: null },
        ],
        pages: [],
        settings: { submitLabel: 'Send Feedback', showProgress: false },
      },
    },
    {
      id: 'tpl_builtin_lead',
      tenant_id: null,
      name: 'B2B Lead Capture',
      category: 'lead_capture',
      is_builtin: true,
      created_at: '2026-01-01T00:00:00.000Z',
      schema: {
        schemaVersion: 1,
        nodes: [
          { id: 'hero-node', type: 'heroNode', position: { x: 240, y: 40 }, data: { title: 'Request a Demo', description: 'Share your details and our team will reach out.' } },
          { id: 'n_full_name', type: 'short_text', position: { x: 240, y: 200 }, data: { key: 'full_name', label: 'Full Name', required: true, options: [] } },
          { id: 'n_email', type: 'email', position: { x: 240, y: 340 }, data: { key: 'work_email', label: 'Work Email', required: true, options: [] } },
          { id: 'n_size', type: 'dropdown', position: { x: 240, y: 480 }, data: { key: 'company_size', label: 'Team Size', required: true, options: ['1-10', '11-50', '51-200', '200+'] } },
          { id: 'end-node', type: 'endNode', position: { x: 240, y: 620 }, data: { submitLabel: 'Book Demo' } },
        ],
        edges: [
          { id: 'e1', source: 'hero-node', target: 'n_full_name', condition: null },
          { id: 'e2', source: 'n_full_name', target: 'n_email', condition: null },
          { id: 'e3', source: 'n_email', target: 'n_size', condition: null },
          { id: 'e4', source: 'n_size', target: 'end-node', condition: null },
        ],
        pages: [],
        settings: { submitLabel: 'Book Demo', showProgress: false },
      },
    },
  ];
  return [...custom, ...builtins];
}

export function saveDemoTemplate(name: string, category: string, schema: SavedFormRecord['schema']): TemplateRecord {
  const custom = readJson<TemplateRecord[]>(TEMPLATES_KEY, []);
  const tpl: TemplateRecord = {
    id: `tpl_${Date.now()}`,
    tenant_id: 'demo',
    name,
    category,
    is_builtin: false,
    schema,
    created_at: new Date().toISOString(),
  };
  writeJson(TEMPLATES_KEY, [tpl, ...custom]);
  return tpl;
}

export function getDemoTeamState(user: TenantUser | null): {
  members: TeamMemberRecord[];
  invites: TeamInviteRecord[];
  activity: ActivityLogRecord[];
} {
  const invites = readJson<TeamInviteRecord[]>(TEAM_INVITES_KEY, []);
  const members: TeamMemberRecord[] = user
    ? [
        {
          id: user.id,
          name: user.name,
          email: user.email,
          status: 'active',
          email_verified_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        },
      ]
    : [];
  const activity: ActivityLogRecord[] = getDemoForms().slice(0, 8).map((f) => ({
    id: `act_${f.id}`,
    action: f.status === 'published' ? 'form.published' : 'form.saved',
    entity: 'form',
    entity_id: f.id,
    meta: { name: f.name },
    ts: f.updated_at,
    actor_name: user?.name || 'Owner',
  }));
  return { members, invites, activity };
}

export function addDemoInvite(email: string): TeamInviteRecord {
  const invites = readJson<TeamInviteRecord[]>(TEAM_INVITES_KEY, []);
  const inv: TeamInviteRecord = {
    id: `inv_${Date.now()}`,
    email,
    expires_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    accepted_at: null,
    created_at: new Date().toISOString(),
  };
  writeJson(TEAM_INVITES_KEY, [inv, ...invites]);
  return inv;
}

export function removeDemoInvite(id: string): void {
  const invites = readJson<TeamInviteRecord[]>(TEAM_INVITES_KEY, []);
  writeJson(TEAM_INVITES_KEY, invites.filter((i) => i.id !== id));
}
