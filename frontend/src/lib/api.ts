import { apiFetch, getAccessToken } from '@/lib/authClient';
import {
  addDemoEntry,
  addDemoInvite,
  addDemoWebhook,
  buildDemoDashboardSummary,
  bulkStatusDemoEntries,
  bulkTagDemoEntries,
  createDemoApiKey,
  deleteDemoEntries,
  deleteDemoForm,
  deleteDemoWebhook,
  getDemoAbandonedDrafts,
  getDemoApiKeys,
  getDemoConnectors,
  getDemoContacts,
  getDemoEntries,
  getDemoFormAnalytics,
  getDemoFormById,
  getDemoFormBySlug,
  getDemoFormVersions,
  getDemoForms,
  getDemoTeamState,
  getDemoTemplates,
  getDemoWebhooks,
  recordDemoAnalyticsEvent,
  removeDemoInvite,
  revokeDemoApiKey,
  saveDemoConnectors,
  saveDemoTemplate,
  snapshotDemoFormVersion,
  toggleDemoWebhook,
  updateDemoEntry,
  upsertDemoContact,
  upsertDemoForm,
} from '@/lib/demoStore';
import type {
  ActivityLogRecord,
  ApiKeyRecord,
  ContactRecord,
  DraftRecord,
  EntryRecord,
  FormAnalyticsReport,
  FormConnectorsConfig,
  FormVersionRecord,
  SavedFormRecord,
  TeamInviteRecord,
  TeamMemberRecord,
  TemplateRecord,
  Tenant,
  TenantUser,
  UploadedFileValue,
  WebhookDeliveryRecord,
  WebhookRecord,
} from '@/types/forms';

function isDemoSession(): boolean {
  const token = getAccessToken();
  return !token || token.startsWith('demo_acc_');
}

async function tryApi<T>(fn: () => Promise<T>, fallback: () => T): Promise<T> {
  if (isDemoSession()) return fallback();
  try {
    return await fn();
  } catch {
    return fallback();
  }
}

export async function fetchDashboardSummary(
  days: number,
  tenant: Tenant | null,
  user: TenantUser | null
) {
  return tryApi(
    async () => {
      const res = await apiFetch(`/dashboard/summary?days=${days}`, {}, tenant?.slug);
      if (!res.ok) throw new Error('Failed to load dashboard');
      return res.json();
    },
    () => buildDemoDashboardSummary(days, tenant, user)
  );
}

export async function fetchFormsList(tenantSlug?: string): Promise<SavedFormRecord[]> {
  return tryApi(
    async () => {
      const res = await apiFetch('/forms', {}, tenantSlug);
      if (!res.ok) throw new Error('Failed to load forms');
      const data = (await res.json()) as { forms: SavedFormRecord[] };
      return data.forms;
    },
    () => getDemoForms()
  );
}

export async function fetchFormDetail(
  id: string,
  tenantSlug?: string
): Promise<SavedFormRecord | null> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/forms/${id}`, {}, tenantSlug);
      if (!res.ok) throw new Error('Not found');
      const data = (await res.json()) as {
        form: SavedFormRecord;
        version?: { id: string; version_no: number; schema: SavedFormRecord['schema'] };
      };
      return {
        ...data.form,
        version_no: data.version?.version_no || 1,
        schema: data.version?.schema || data.form.schema,
      };
    },
    () => getDemoFormById(id)
  );
}

export async function saveOrUpdateForm(
  record: SavedFormRecord,
  isExisting: boolean,
  tenantSlug?: string
): Promise<SavedFormRecord> {
  return tryApi(
    async () => {
      const endpoint = isExisting ? `/forms/${record.id}` : '/forms';
      const method = isExisting ? 'PATCH' : 'POST';
      const res = await apiFetch(
        endpoint,
        {
          method,
          body: JSON.stringify({
            name: record.name,
            title: record.title,
            description: record.description,
            heroBgUrl: record.hero_bg_url,
            pageBgUrl: record.page_bg_url,
            status: record.status,
            visibility: record.visibility,
            accessConfig: record.access_config,
            settings: record.schema?.settings || {},
            schema: record.schema,
          }),
        },
        tenantSlug
      );
      if (!res.ok) throw new Error('Save failed');
      const data = (await res.json()) as { id?: string; slug?: string };
      return { ...record, id: data.id || record.id, slug: data.slug || record.slug };
    },
    () => upsertDemoForm(record)
  );
}

export async function publishFormRecord(
  record: SavedFormRecord,
  tenantSlug?: string
): Promise<SavedFormRecord> {
  const published: SavedFormRecord = {
    ...record,
    status: 'published',
    updated_at: new Date().toISOString(),
  };

  return tryApi(
    async () => {
      await saveOrUpdateForm(record, true, tenantSlug);
      const res = await apiFetch(
        `/forms/${record.id}/publish`,
        {
          method: 'POST',
          body: JSON.stringify({ slug: record.slug, visibility: record.visibility }),
        },
        tenantSlug
      );
      if (!res.ok) throw new Error('Publish failed');
      return published;
    },
    () => {
      snapshotDemoFormVersion(published, true);
      return upsertDemoForm(published);
    }
  );
}

export async function removeFormRecord(id: string, tenantSlug?: string): Promise<void> {
  await tryApi(
    async () => {
      const res = await apiFetch(`/forms/${id}`, { method: 'DELETE' }, tenantSlug);
      if (!res.ok) throw new Error('Delete failed');
    },
    () => deleteDemoForm(id)
  );
}

export async function duplicateFormRecord(
  record: SavedFormRecord,
  tenantSlug?: string
): Promise<SavedFormRecord> {
  const copy: SavedFormRecord = {
    ...record,
    id: `form_${Date.now()}`,
    name: `${record.name} (Copy)`,
    slug: `${record.slug}-copy-${Math.random().toString(36).slice(2, 5)}`,
    status: 'draft',
    entry_count: 0,
    updated_at: new Date().toISOString(),
  };

  return tryApi(
    async () => {
      const res = await apiFetch(`/forms/${record.id}/duplicate`, { method: 'POST' }, tenantSlug);
      if (!res.ok) throw new Error('Duplicate failed');
      const data = (await res.json()) as { id: string; slug: string };
      return { ...copy, id: data.id, slug: data.slug };
    },
    () => upsertDemoForm(copy)
  );
}

export async function fetchEntriesList(
  formId?: string,
  tenantSlug?: string
): Promise<EntryRecord[]> {
  return tryApi(
    async () => {
      const qs = formId ? `?formId=${encodeURIComponent(formId)}` : '';
      const res = await apiFetch(`/entries${qs}`, {}, tenantSlug);
      if (!res.ok) throw new Error('Failed to load entries');
      const data = (await res.json()) as { entries: EntryRecord[] };
      return data.entries;
    },
    () => getDemoEntries(formId)
  );
}

export async function patchEntryRecord(
  id: string,
  patch: Partial<EntryRecord>,
  tenantSlug?: string
): Promise<void> {
  await tryApi(
    async () => {
      const apiPatch = {
        status: patch.status,
        tags: patch.tags,
        assigneeId: patch.assignee_id,
        notes: patch.notes,
      };
      const res = await apiFetch(
        `/entries/${id}`,
        { method: 'PATCH', body: JSON.stringify(apiPatch) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Update failed');
    },
    () => updateDemoEntry(id, patch)
  );
}

export async function runBulkEntryAction(
  entryIds: string[],
  action: 'status' | 'add_tag' | 'delete',
  value?: string,
  tenantSlug?: string
): Promise<void> {
  await tryApi(
    async () => {
      const res = await apiFetch(
        '/entries/bulk',
        { method: 'POST', body: JSON.stringify({ entryIds, action, value }) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Bulk failed');
    },
    () => {
      if (action === 'delete') deleteDemoEntries(entryIds);
      else if (action === 'status' && value) bulkStatusDemoEntries(entryIds, value);
      else if (action === 'add_tag' && value) bulkTagDemoEntries(entryIds, value);
    }
  );
}

export async function fetchApiKeysList(tenantSlug?: string): Promise<ApiKeyRecord[]> {
  return tryApi(
    async () => {
      const res = await apiFetch('/settings', {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { apiKeys: ApiKeyRecord[] };
      return data.apiKeys;
    },
    () => getDemoApiKeys()
  );
}

export async function createNewApiKey(
  name: string,
  scopes: string[],
  tenantSlug?: string
): Promise<{ apiKey: ApiKeyRecord; plainKey: string }> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        '/settings/api-keys',
        { method: 'POST', body: JSON.stringify({ name, scopes }) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    () => createDemoApiKey(name, scopes)
  );
}

export async function revokeTenantApiKey(id: string, tenantSlug?: string): Promise<void> {
  await tryApi(
    async () => {
      await apiFetch(`/settings/api-keys/${id}`, { method: 'DELETE' }, tenantSlug);
    },
    () => revokeDemoApiKey(id)
  );
}

export async function fetchPublicFormBySlug(slug: string, respondentToken?: string) {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
  try {
    const res = await fetch(`${apiUrl}/public/forms/${encodeURIComponent(slug)}`, {
      headers: respondentToken ? { 'x-respondent-token': respondentToken } : undefined,
    });
    if (res.ok) return await res.json();
  } catch {
    // Fallback to localStorage demo forms when backend is offline
  }

  const demo = getDemoFormBySlug(slug);
  if (!demo) return null;

  return {
    id: demo.id,
    versionId: demo.current_version_id,
    title: demo.title,
    description: demo.description,
    heroBgUrl: demo.hero_bg_url,
    pageBgUrl: demo.page_bg_url,
    visibility: demo.visibility,
    accessMode: demo.access_config?.mode || 'key',
    locked: demo.visibility === 'private' && !respondentToken,
    captcha: {
      enabled: Boolean(demo.schema?.settings?.captchaEnabled),
      provider: demo.schema?.settings?.captchaProvider || 'turnstile',
      siteKey: demo.schema?.settings?.captchaSiteKey || '',
    },
    schema: demo.schema,
    demoAccessConfig: demo.access_config,
  };
}

export async function submitPublicEntry(
  slug: string,
  form: { id: string; title: string; versionId: string },
  answers: Record<string, unknown>,
  respondentEmail?: string,
  respondentToken?: string,
  captchaToken?: string
) {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
  try {
    const res = await fetch(`${apiUrl}/public/forms/${encodeURIComponent(slug)}/submit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(respondentToken ? { 'x-respondent-token': respondentToken } : {}),
      },
      body: JSON.stringify({ answers, respondentEmail, captchaToken }),
    });
    if (res.ok) return await res.json();
    if (res.status >= 400 && res.status < 500) {
      const err = (await res.json()) as { error?: string };
      throw new Error(err.error || 'Submission failed.');
    }
  } catch (err) {
    if (err instanceof Error && err.message !== 'Failed to fetch') throw err;
  }

  const entry: EntryRecord = {
    id: `ent_${Date.now()}`,
    form_id: form.id,
    form_name: form.title,
    form_version_id: form.versionId,
    answers: answers as EntryRecord['answers'],
    respondent_email: respondentEmail || null,
    status: 'New',
    tags: [],
    assignee_id: null,
    notes: '',
    submitted_at: new Date().toISOString(),
  };
  addDemoEntry(entry);
  return {
    submitted: true,
    entryId: entry.id,
    successMessage: 'Thank you! Your response has been recorded.',
  };
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

export async function uploadWorkspaceImage(
  file: File,
  folder: 'hero-backgrounds' | 'page-backgrounds' | 'logos',
  tenantSlug?: string
): Promise<{ url: string; viaCloudinary: boolean }> {
  if (!isDemoSession()) {
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await apiFetch(
        `/uploads/image?folder=${encodeURIComponent(folder)}`,
        { method: 'POST', body: formData },
        tenantSlug
      );
      if (res.ok) {
        const data = (await res.json()) as { url: string };
        return { url: data.url, viaCloudinary: true };
      }
      if (res.status >= 400 && res.status < 500) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Image upload failed.');
      }
    } catch (err) {
      if (err instanceof Error && err.message !== 'Failed to fetch') {
        // If Cloudinary isn't configured (503) or network unreachable, fall back for smooth editing
        if (!err.message.toLowerCase().includes('cloudinary')) {
          throw err;
        }
      }
    }
  }

  const dataUrl = await fileToDataUrl(file);
  return { url: dataUrl, viaCloudinary: false };
}

export async function uploadRespondentFile(
  slug: string,
  file: File,
  fieldKey: string,
  respondentToken?: string
): Promise<UploadedFileValue> {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
  try {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('fieldKey', fieldKey);

    const res = await fetch(`${apiUrl}/public/forms/${encodeURIComponent(slug)}/upload`, {
      method: 'POST',
      headers: respondentToken ? { 'x-respondent-token': respondentToken } : undefined,
      body: formData,
    });

    if (res.ok) {
      return (await res.json()) as UploadedFileValue;
    }
    if (res.status >= 400 && res.status < 500) {
      const err = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(err.error || 'File upload failed.');
    }
  } catch (err) {
    if (
      err instanceof Error &&
      err.message !== 'Failed to fetch' &&
      !err.message.toLowerCase().includes('cloudinary')
    ) {
      throw err;
    }
  }

  return {
    name: file.name,
    size: file.size,
    type: file.type,
  };
}

export interface AiGeneratedFormResult {
  formId: string;
  slug: string;
  name: string;
  title: string;
  description: string;
  schema: SavedFormRecord['schema'];
  model: string;
}

export interface AiRefineResult {
  summary: string;
  changes: Array<{
    op: 'add' | 'update' | 'remove' | 'settings';
    key: string;
    label: string;
    detail: string;
  }>;
  nextSchema: SavedFormRecord['schema'];
  titlePatch?: string;
  descriptionPatch?: string;
}

export async function generateFormWithAi(
  prompt: string,
  formName?: string,
  formTitle?: string,
  tenantSlug?: string
): Promise<AiGeneratedFormResult> {
  if (isDemoSession()) {
    throw new Error('Sign in with a live Express/PostgreSQL backend and GROK_API_KEY to use Create with AI.');
  }

  const res = await apiFetch(
    '/ai/forms/generate',
    {
      method: 'POST',
      body: JSON.stringify({
        prompt,
        formName: formName?.trim() || undefined,
        formTitle: formTitle?.trim() || undefined,
      }),
    },
    tenantSlug
  );

  const data = (await res.json().catch(() => ({}))) as AiGeneratedFormResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'AI form generation failed.');
  }
  return data;
}

export async function refineFormWithAi(
  formId: string,
  instruction: string,
  currentSchema: SavedFormRecord['schema'],
  tenantSlug?: string
): Promise<AiRefineResult> {
  if (isDemoSession()) {
    throw new Error('Sign in with a live Express/PostgreSQL backend and GROK_API_KEY to use Ask AI.');
  }

  const res = await apiFetch(
    `/ai/forms/${encodeURIComponent(formId)}/refine`,
    {
      method: 'POST',
      body: JSON.stringify({ instruction, currentSchema }),
    },
    tenantSlug
  );

  const data = (await res.json().catch(() => ({}))) as AiRefineResult & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'AI refinement failed.');
  }
  return data;
}

export async function fetchFormWebhooks(
  formId: string,
  tenantSlug?: string
): Promise<WebhookRecord[]> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/integrations/forms/${formId}/webhooks`, {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { webhooks: WebhookRecord[] };
      return data.webhooks;
    },
    () => getDemoWebhooks(formId)
  );
}

export async function createFormWebhookRecord(
  formId: string,
  url: string,
  tenantSlug?: string
): Promise<{ webhook: WebhookRecord; signingSecret: string }> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        `/integrations/forms/${formId}/webhooks`,
        { method: 'POST', body: JSON.stringify({ url }) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Create failed');
      return res.json();
    },
    () => addDemoWebhook(formId, url)
  );
}

export async function toggleFormWebhookRecord(
  id: string,
  enabled: boolean,
  tenantSlug?: string
): Promise<void> {
  await tryApi(
    async () => {
      await apiFetch(
        `/integrations/webhooks/${id}`,
        { method: 'PATCH', body: JSON.stringify({ enabled }) },
        tenantSlug
      );
    },
    () => {
      toggleDemoWebhook(id, enabled);
    }
  );
}

export async function removeFormWebhookRecord(id: string, tenantSlug?: string): Promise<void> {
  await tryApi(
    async () => {
      await apiFetch(`/integrations/webhooks/${id}`, { method: 'DELETE' }, tenantSlug);
    },
    () => deleteDemoWebhook(id)
  );
}

export async function fetchWebhookDeliveries(
  webhookId: string,
  tenantSlug?: string
): Promise<WebhookDeliveryRecord[]> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/integrations/webhooks/${webhookId}/deliveries`, {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { deliveries: WebhookDeliveryRecord[] };
      return data.deliveries;
    },
    () => []
  );
}

export async function testWebhookRecord(
  webhookId: string,
  tenantSlug?: string
): Promise<{ ok: boolean; statusCode: number }> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/integrations/webhooks/${webhookId}/test`, { method: 'POST' }, tenantSlug);
      if (!res.ok) throw new Error('Webhook ping failed');
      return res.json();
    },
    () => ({ ok: true, statusCode: 200 })
  );
}

export async function fetchFormConnectors(
  formId: string,
  tenantSlug?: string
): Promise<FormConnectorsConfig> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/integrations/forms/${formId}/connectors`, {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { connectors: FormConnectorsConfig };
      return data.connectors;
    },
    () => getDemoConnectors(formId)
  );
}

export async function saveFormConnectors(
  formId: string,
  connectors: FormConnectorsConfig,
  tenantSlug?: string
): Promise<FormConnectorsConfig> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        `/integrations/forms/${formId}/connectors`,
        { method: 'PATCH', body: JSON.stringify(connectors) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Save failed');
      return connectors;
    },
    () => saveDemoConnectors(formId, connectors)
  );
}

export async function fetchFormAnalyticsReport(
  formId: string,
  days = 30,
  tenantSlug?: string
): Promise<FormAnalyticsReport> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/analytics/forms/${formId}?days=${days}`, {}, tenantSlug);
      if (!res.ok) throw new Error('Analytics load failed');
      return res.json();
    },
    () => getDemoFormAnalytics(formId, days)
  );
}

export async function sendPublicAnalyticsEvent(payload: {
  formId: string;
  sessionId: string;
  type: 'view' | 'start' | 'field_complete' | 'submit';
  nodeId?: string;
  meta?: { referrer?: string; utmSource?: string; device?: string; elapsedSec?: number };
}): Promise<void> {
  recordDemoAnalyticsEvent({ ...payload, ts: new Date().toISOString() });
  const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api';
  fetch(`${apiUrl}/public/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch(() => {});
}

export async function fetchFormVersionsList(
  formId: string,
  tenantSlug?: string
): Promise<FormVersionRecord[]> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/forms/${formId}/versions`, {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { versions: FormVersionRecord[] };
      return data.versions;
    },
    () => getDemoFormVersions(formId)
  );
}

export async function restoreFormVersionRecord(
  formId: string,
  versionId: string,
  tenantSlug?: string
): Promise<{ versionNo: number; schema: SavedFormRecord['schema'] } | null> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/forms/${formId}/versions/${versionId}/restore`, { method: 'POST' }, tenantSlug);
      if (!res.ok) throw new Error('Restore failed');
      return res.json();
    },
    () => {
      const target = getDemoFormVersions(formId).find((v) => v.id === versionId);
      if (!target?.schema) return null;
      const existing = getDemoFormById(formId);
      if (existing) {
        upsertDemoForm({
          ...existing,
          schema: target.schema,
          updated_at: new Date().toISOString(),
        });
      }
      return { versionNo: target.version_no, schema: target.schema };
    }
  );
}

export async function fetchAbandonedDrafts(
  formId?: string,
  tenantSlug?: string
): Promise<DraftRecord[]> {
  return tryApi(
    async () => {
      const qs = formId && formId !== 'all' ? `?formId=${encodeURIComponent(formId)}` : '';
      const res = await apiFetch(`/entries/drafts${qs}`, {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { drafts: DraftRecord[] };
      return data.drafts;
    },
    () => getDemoAbandonedDrafts(formId)
  );
}

export async function fetchContactsList(
  search?: string,
  tag?: string,
  tenantSlug?: string
): Promise<ContactRecord[]> {
  return tryApi(
    async () => {
      const qs = new URLSearchParams();
      if (search) qs.set('search', search);
      if (tag && tag !== 'all') qs.set('tag', tag);
      const q = qs.toString();
      const res = await apiFetch(`/contacts${q ? `?${q}` : ''}`, {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { contacts: ContactRecord[] };
      return data.contacts;
    },
    () => getDemoContacts()
  );
}

export async function fetchContactDetail(
  id: string,
  tenantSlug?: string
): Promise<{ contact: ContactRecord; timeline: EntryRecord[] } | null> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/contacts/${id}`, {}, tenantSlug);
      if (!res.ok) throw new Error('Not found');
      return res.json();
    },
    () => {
      const c = getDemoContacts().find((item) => item.id === id);
      if (!c) return null;
      const timeline = getDemoEntries().filter(
        (e) => e.respondent_email?.toLowerCase() === c.email.toLowerCase()
      );
      return { contact: c, timeline };
    }
  );
}

export async function createOrUpdateContactRecord(
  input: { email: string; name?: string; phone?: string; tags?: string[]; notes?: string },
  existingId?: string,
  tenantSlug?: string
): Promise<ContactRecord> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        existingId ? `/contacts/${existingId}` : '/contacts',
        { method: existingId ? 'PATCH' : 'POST', body: JSON.stringify(input) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Save failed');
      const data = (await res.json()) as { contact: ContactRecord };
      return data.contact;
    },
    () => upsertDemoContact(input)
  );
}

export async function mergeContactRecords(
  primaryId: string,
  duplicateIds: string[],
  tenantSlug?: string
): Promise<void> {
  await tryApi(
    async () => {
      const res = await apiFetch(
        '/contacts/merge',
        { method: 'POST', body: JSON.stringify({ primaryId, duplicateIds }) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Merge failed');
    },
    () => undefined
  );
}

export async function importContactRecords(
  contacts: Array<{ email: string; name?: string; phone?: string }>,
  tenantSlug?: string
): Promise<number> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        '/contacts/import',
        { method: 'POST', body: JSON.stringify({ contacts }) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Import failed');
      const data = (await res.json()) as { importedCount: number };
      return data.importedCount;
    },
    () => {
      contacts.forEach((c) => upsertDemoContact(c));
      return contacts.length;
    }
  );
}

export async function fetchTemplatesList(
  category = 'all',
  tenantSlug?: string
): Promise<TemplateRecord[]> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        `/templates?category=${encodeURIComponent(category)}`,
        {},
        tenantSlug
      );
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { templates: TemplateRecord[] };
      return data.templates;
    },
    () =>
      getDemoTemplates().filter((t) => category === 'all' || t.category === category)
  );
}

export async function saveFormAsTemplateRecord(
  input: { name: string; category: string; formId?: string; schema?: SavedFormRecord['schema'] },
  tenantSlug?: string
): Promise<TemplateRecord> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        '/templates',
        { method: 'POST', body: JSON.stringify(input) },
        tenantSlug
      );
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { template: TemplateRecord };
      return data.template;
    },
    () =>
      saveDemoTemplate(
        input.name,
        input.category,
        input.schema || getDemoTemplates()[0].schema
      )
  );
}

export async function useTemplateRecord(
  template: TemplateRecord,
  tenantSlug?: string,
  ownerName = 'Owner'
): Promise<{ formId: string; slug: string }> {
  return tryApi(
    async () => {
      const res = await apiFetch(`/templates/${template.id}/use`, { method: 'POST' }, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    () => {
      const id = `form_${Date.now()}`;
      const slug = `${template.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.slice(-4)}`;
      upsertDemoForm({
        id,
        name: template.name,
        title: template.name,
        description: '',
        hero_bg_url: '',
        page_bg_url: '',
        slug,
        status: 'draft',
        visibility: 'public',
        access_config: { mode: 'key' },
        current_version_id: `ver_${Date.now()}`,
        version_no: 1,
        entry_count: 0,
        owner_name: ownerName,
        updated_at: new Date().toISOString(),
        schema: template.schema,
      });
      return { formId: id, slug };
    }
  );
}

export async function fetchTeamMembersAndInvites(
  tenantSlug?: string,
  currentUser: TenantUser | null = null
): Promise<{ members: TeamMemberRecord[]; invites: TeamInviteRecord[] }> {
  return tryApi(
    async () => {
      const res = await apiFetch('/team/members', {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      return res.json();
    },
    () => {
      const state = getDemoTeamState(currentUser);
      return { members: state.members, invites: state.invites };
    }
  );
}

export async function sendTeamInviteRecord(
  email: string,
  tenantSlug?: string
): Promise<{ invite: TeamInviteRecord; inviteUrl?: string }> {
  return tryApi(
    async () => {
      const res = await apiFetch(
        '/team/invites',
        { method: 'POST', body: JSON.stringify({ email }) },
        tenantSlug
      );
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Invite failed');
      }
      return res.json();
    },
    () => ({ invite: addDemoInvite(email) })
  );
}

export async function revokeTeamInviteRecord(id: string, tenantSlug?: string): Promise<void> {
  await tryApi(
    async () => {
      await apiFetch(`/team/invites/${id}`, { method: 'DELETE' }, tenantSlug);
    },
    () => {
      removeDemoInvite(id);
    }
  );
}

export async function resendTeamInviteRecord(id: string, tenantSlug?: string): Promise<void> {
  await tryApi(
    async () => {
      await apiFetch(`/team/invites/${id}/resend`, { method: 'POST' }, tenantSlug);
    },
    () => undefined
  );
}

export async function removeTeamMemberRecord(id: string, tenantSlug?: string): Promise<void> {
  await tryApi(
    async () => {
      const res = await apiFetch(`/team/members/${id}`, { method: 'DELETE' }, tenantSlug);
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || 'Failed to remove member');
      }
    },
    () => undefined
  );
}

export async function fetchTeamActivityLog(
  tenantSlug?: string,
  currentUser: TenantUser | null = null
): Promise<ActivityLogRecord[]> {
  return tryApi(
    async () => {
      const res = await apiFetch('/team/activity', {}, tenantSlug);
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { activity: ActivityLogRecord[] };
      return data.activity;
    },
    () => getDemoTeamState(currentUser).activity
  );
}
