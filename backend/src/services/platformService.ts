import { query, tenantQuery, withTransaction } from '../config/db.js';
import { validatePublishGraph } from '../lib/formValidation.js';
import { AppError } from '../middleware/errorHandler.js';
import type { FormSchemaDocument } from '../types/forms.js';
import {
  aiFlatFormSpecSchema,
  aiPatchResponseSchema,
  applySchemaPatch,
  compileFlatSpecToSchema,
} from './ai/formCompiler.js';
import { hashToken } from './tokenService.js';

export interface McpAuthContext {
  tenantId: string;
  tenantSlug: string;
  tenantName: string;
  maskMcpPii: boolean;
  apiKeyId: string;
  apiKeyName: string;
  scopes: string[];
}

export async function authenticateApiKey(rawKey: string): Promise<McpAuthContext> {
  const cleaned = rawKey.trim();
  if (!cleaned) {
    throw new AppError('API key is required.', 401);
  }

  const keyHash = hashToken(cleaned);
  const { rows } = await query<{
    id: string;
    tenant_id: string;
    name: string;
    scopes: string[];
    revoked_at: Date | null;
    tenant_slug: string;
    tenant_name: string;
    mask_mcp_pii: boolean;
  }>(
    `SELECT k.id, k.tenant_id, k.name, k.scopes, k.revoked_at,
            t.slug AS tenant_slug, t.name AS tenant_name, t.mask_mcp_pii
     FROM api_keys k
     JOIN tenants t ON t.id = k.tenant_id
     WHERE k.key_hash = $1`,
    [keyHash]
  );

  const row = rows[0];
  if (!row || row.revoked_at) {
    throw new AppError('Invalid or revoked API key.', 401);
  }

  await query(`UPDATE api_keys SET last_used_at = NOW() WHERE id = $1`, [row.id]).catch(() => {});

  return {
    tenantId: row.tenant_id,
    tenantSlug: row.tenant_slug,
    tenantName: row.tenant_name,
    maskMcpPii: Boolean(row.mask_mcp_pii),
    apiKeyId: row.id,
    apiKeyName: row.name,
    scopes: Array.isArray(row.scopes) ? row.scopes : [],
  };
}

export async function logMcpActivity(
  ctx: McpAuthContext,
  toolName: string,
  meta: Record<string, unknown> = {}
): Promise<void> {
  await tenantQuery(
    ctx.tenantId,
    `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id, meta)
     VALUES ($1, NULL, $2, 'mcp_tool', $3, $4::jsonb)`,
    [
      `mcp.${toolName}`,
      ctx.apiKeyId,
      JSON.stringify({ apiKeyName: ctx.apiKeyName, ...meta }),
    ]
  ).catch(() => {});
}

export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const shown = local.slice(0, 2);
  return `${shown}***@${domain}`;
}

export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\s+/g, '');
  if (digits.length <= 4) return '****';
  return `${'*'.repeat(digits.length - 4)}${digits.slice(-4)}`;
}

function maskAnswers(
  answers: Record<string, unknown>,
  maskPii: boolean
): Record<string, unknown> {
  if (!maskPii || !answers) return answers;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(answers)) {
    if (typeof v === 'string' && v.includes('@') && v.includes('.')) {
      copy[k] = maskEmail(v);
    } else if (
      (k.includes('phone') || k.includes('mobile') || k.includes('tel')) &&
      typeof v === 'string'
    ) {
      copy[k] = maskPhone(v);
    } else {
      copy[k] = v;
    }
  }
  return copy;
}

export async function mcpListForms(
  tenantId: string,
  opts: { search?: string; status?: string; visibility?: string; limit?: number }
) {
  const limit = Math.min(Math.max(opts.limit || 25, 1), 100);
  const conditions = ['f.tenant_id = $1'];
  const params: unknown[] = [];

  if (opts.status) {
    params.push(opts.status);
    conditions.push(`f.status = $${params.length + 1}`);
  }
  if (opts.visibility) {
    params.push(opts.visibility);
    conditions.push(`f.visibility = $${params.length + 1}`);
  }
  if (opts.search) {
    params.push(`%${opts.search}%`);
    conditions.push(`(f.name ILIKE $${params.length + 1} OR f.title ILIKE $${params.length + 1})`);
  }

  params.push(limit);
  const { rows } = await tenantQuery(
    tenantId,
    `SELECT f.id, f.name, f.title, f.slug, f.status, f.visibility, f.source, f.updated_at,
            COUNT(e.id)::int AS entry_count
     FROM forms f
     LEFT JOIN entries e ON e.form_id = f.id
     WHERE ${conditions.join(' AND ')}
     GROUP BY f.id
     ORDER BY f.updated_at DESC
     LIMIT $${params.length + 1}`,
    params
  );

  return { count: rows.length, forms: rows };
}

export async function mcpGetForm(tenantId: string, formId: string) {
  const { rows } = await tenantQuery<{
    id: string;
    name: string;
    title: string;
    description: string;
    slug: string;
    status: string;
    visibility: string;
    schema: FormSchemaDocument;
    version_no: number;
  }>(
    tenantId,
    `SELECT f.id, f.name, f.title, f.description, f.slug, f.status, f.visibility,
            fv.schema, fv.version_no
     FROM forms f
     LEFT JOIN form_versions fv ON fv.id = f.current_version_id
     WHERE f.tenant_id = $1 AND f.id = $2`,
    [formId]
  );

  if (!rows[0]) throw new AppError('Form not found.', 404);
  return {
    ...rows[0],
    publicPath: `/f/${rows[0].slug}`,
  };
}

export async function mcpCreateFormFromSpec(tenantId: string, rawSpec: unknown) {
  const parsed = aiFlatFormSpecSchema.safeParse(rawSpec);
  if (!parsed.success) {
    throw new AppError('Invalid form specification.', 400, parsed.error.flatten());
  }

  const spec = parsed.data;
  const schema = compileFlatSpecToSchema(spec);
  const baseSlug =
    (spec.formName || spec.title)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'form';
  const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

  return withTransaction(async (client) => {
    const formRes = await client.query<{ id: string }>(
      `INSERT INTO forms (tenant_id, name, title, description, slug, status, visibility, source)
       VALUES ($1, $2, $3, $4, $5, 'draft', 'public', 'mcp')
       RETURNING id`,
      [tenantId, spec.formName || spec.title, spec.title, spec.description || '', slug]
    );
    const formId = formRes.rows[0].id;

    const verRes = await client.query<{ id: string }>(
      `INSERT INTO form_versions (form_id, tenant_id, version_no, schema, is_published)
       VALUES ($1, $2, 1, $3::jsonb, FALSE)
       RETURNING id`,
      [formId, tenantId, JSON.stringify(schema)]
    );

    await client.query(`UPDATE forms SET current_version_id = $1 WHERE id = $2`, [
      verRes.rows[0].id,
      formId,
    ]);

    return { formId, slug, builderPath: `/form-builder?id=${formId}`, schema };
  });
}

export async function mcpUpdateFormWithPatch(
  tenantId: string,
  formId: string,
  rawPatch: unknown
) {
  const parsed = aiPatchResponseSchema.safeParse(rawPatch);
  if (!parsed.success) {
    throw new AppError('Invalid form patch payload.', 400, parsed.error.flatten());
  }

  const current = await mcpGetForm(tenantId, formId);
  const { nextSchema, changes, titlePatch, descriptionPatch } = applySchemaPatch(
    current.schema,
    parsed.data
  );

  await withTransaction(async (client) => {
    const verRes = await client.query<{ id: string; is_published: boolean; version_no: number }>(
      `SELECT id, is_published, version_no
       FROM form_versions WHERE form_id = $1 ORDER BY version_no DESC LIMIT 1`,
      [formId]
    );
    const latest = verRes.rows[0];

    let nextVersionId = latest?.id;
    if (!latest || latest.is_published) {
      const createdVer = await client.query<{ id: string }>(
        `INSERT INTO form_versions (form_id, tenant_id, version_no, schema, is_published)
         VALUES ($1, $2, $3, $4::jsonb, FALSE)
         RETURNING id`,
        [formId, tenantId, (latest?.version_no || 0) + 1, JSON.stringify(nextSchema)]
      );
      nextVersionId = createdVer.rows[0].id;
    } else {
      await client.query(`UPDATE form_versions SET schema = $1::jsonb WHERE id = $2`, [
        JSON.stringify(nextSchema),
        latest.id,
      ]);
    }

    await client.query(
      `UPDATE forms
       SET current_version_id = $1,
           title = COALESCE($2, title),
           description = COALESCE($3, description),
           updated_at = NOW()
       WHERE id = $4 AND tenant_id = $5`,
      [nextVersionId, titlePatch || null, descriptionPatch ?? null, formId, tenantId]
    );
  });

  return { formId, changes, schema: nextSchema };
}

export async function mcpPublishForm(
  tenantId: string,
  formId: string,
  opts: { visibility?: 'public' | 'private'; slug?: string; confirm?: boolean }
) {
  if (opts.confirm !== true) {
    throw new AppError('publish_form requires confirm: true.', 400);
  }

  const form = await mcpGetForm(tenantId, formId);
  const check = validatePublishGraph(form.schema);
  if (!check.valid) {
    throw new AppError(`Cannot publish invalid graph: ${check.error || 'Invalid graph'}`, 400);
  }

  const targetSlug = opts.slug || form.slug;
  const targetVisibility = opts.visibility || (form.visibility as 'public' | 'private');

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE form_versions SET is_published = TRUE, published_at = NOW()
       WHERE form_id = $1 AND tenant_id = $2 AND id = (
         SELECT current_version_id FROM forms WHERE id = $1
       )`,
      [formId, tenantId]
    );
    await client.query(
      `UPDATE forms
       SET status = 'published', slug = $1, visibility = $2, updated_at = NOW()
       WHERE id = $3 AND tenant_id = $4`,
      [targetSlug, targetVisibility, formId, tenantId]
    );
  });

  return { formId, slug: targetSlug, visibility: targetVisibility, publicPath: `/f/${targetSlug}` };
}

export async function mcpListEntries(
  tenantId: string,
  opts: { formId?: string; status?: string; limit?: number; offset?: number },
  maskPii: boolean
) {
  const limit = Math.min(Math.max(opts.limit || 25, 1), 100);
  const offset = Math.max(opts.offset || 0, 0);
  const conditions = ['e.tenant_id = $1'];
  const params: unknown[] = [];

  if (opts.formId) {
    params.push(opts.formId);
    conditions.push(`e.form_id = $${params.length + 1}`);
  }
  if (opts.status) {
    params.push(opts.status);
    conditions.push(`e.status = $${params.length + 1}`);
  }

  params.push(limit, offset);
  const { rows } = await tenantQuery<{
    id: string;
    form_id: string;
    form_name: string;
    answers: Record<string, unknown>;
    respondent_email: string | null;
    status: string;
    tags: string[];
    notes: string;
    submitted_at: string;
  }>(
    tenantId,
    `SELECT e.id, e.form_id, f.name AS form_name, e.answers, e.respondent_email,
            e.status, e.tags, e.notes, e.submitted_at
     FROM entries e
     JOIN forms f ON f.id = e.form_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY e.submitted_at DESC
     LIMIT $${params.length} OFFSET $${params.length + 1}`,
    params
  );

  return {
    count: rows.length,
    nextOffset: rows.length === limit ? offset + limit : null,
    entries: rows.map((row) => ({
      ...row,
      respondent_email: maskPii ? maskEmail(row.respondent_email) : row.respondent_email,
      answers: maskAnswers(row.answers, maskPii),
    })),
  };
}

export async function mcpGetEntry(tenantId: string, entryId: string, maskPii: boolean) {
  const { rows } = await tenantQuery<{
    id: string;
    form_id: string;
    form_version_id: string;
    answers: Record<string, unknown>;
    respondent_email: string | null;
    status: string;
    tags: string[];
    notes: string;
    submitted_at: string;
  }>(
    tenantId,
    `SELECT id, form_id, form_version_id, answers, respondent_email, status, tags, notes, submitted_at
     FROM entries WHERE tenant_id = $1 AND id = $2`,
    [entryId]
  );

  const row = rows[0];
  if (!row) throw new AppError('Entry not found.', 404);
  return {
    ...row,
    respondent_email: maskPii ? maskEmail(row.respondent_email) : row.respondent_email,
    answers: maskAnswers(row.answers, maskPii),
  };
}

export async function mcpUpdateEntry(
  tenantId: string,
  entryId: string,
  patch: { status?: string; tags?: string[]; notes?: string }
) {
  const sets: string[] = [];
  const params: unknown[] = [];

  if (patch.status !== undefined) {
    params.push(patch.status);
    sets.push(`status = $${params.length + 1}`);
  }
  if (patch.tags !== undefined) {
    params.push(patch.tags);
    sets.push(`tags = $${params.length + 1}`);
  }
  if (patch.notes !== undefined) {
    params.push(patch.notes);
    sets.push(`notes = $${params.length + 1}`);
  }

  if (sets.length === 0) {
    throw new AppError('Provide at least one field to update (status, tags, or notes).', 400);
  }

  params.push(entryId);
  const { rows } = await tenantQuery(
    tenantId,
    `UPDATE entries SET ${sets.join(', ')}
     WHERE tenant_id = $1 AND id = $${params.length + 1}
     RETURNING id, status, tags, notes`,
    params
  );

  if (!rows[0]) throw new AppError('Entry not found.', 404);
  return rows[0];
}

export async function mcpSummarizeEntries(tenantId: string, formId: string) {
  const form = await mcpGetForm(tenantId, formId);
  const { rows } = await tenantQuery<{
    status: string;
    answers: Record<string, unknown>;
  }>(
    tenantId,
    `SELECT status, answers FROM entries WHERE tenant_id = $1 AND form_id = $2`,
    [formId]
  );

  const byStatus: Record<string, number> = {};
  for (const r of rows) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1;
  }

  const fieldBreakdowns: Record<string, unknown> = {};
  for (const node of form.schema.nodes) {
    const key = node.data?.key;
    if (!key) continue;

    if (node.type === 'radio' || node.type === 'dropdown' || node.type === 'checkbox' || node.type === 'yes_no') {
      const counts: Record<string, number> = {};
      for (const r of rows) {
        const val = r.answers?.[key];
        if (Array.isArray(val)) {
          val.forEach((v) => {
            counts[String(v)] = (counts[String(v)] || 0) + 1;
          });
        } else if (val !== undefined && val !== null && val !== '') {
          counts[String(val)] = (counts[String(val)] || 0) + 1;
        }
      }
      fieldBreakdowns[key] = counts;
    } else if (node.type === 'rating' || node.type === 'nps' || node.type === 'number') {
      const nums = rows
        .map((r) => Number(r.answers?.[key]))
        .filter((n) => !Number.isNaN(n));
      if (nums.length > 0) {
        const sum = nums.reduce((a, b) => a + b, 0);
        fieldBreakdowns[key] = {
          count: nums.length,
          average: Number((sum / nums.length).toFixed(2)),
          min: Math.min(...nums),
          max: Math.max(...nums),
        };
      }
    }
  }

  return {
    formId,
    formName: form.name,
    totalEntries: rows.length,
    byStatus,
    fieldBreakdowns,
  };
}

export async function mcpListContacts(
  tenantId: string,
  opts: { search?: string; limit?: number },
  maskPii: boolean
) {
  const limit = Math.min(Math.max(opts.limit || 25, 1), 100);
  const params: unknown[] = [];
  let where = 'tenant_id = $1';

  if (opts.search) {
    params.push(`%${opts.search}%`);
    where += ` AND (email ILIKE $${params.length + 1} OR COALESCE(name, '') ILIKE $${params.length + 1})`;
  }
  params.push(limit);

  const { rows } = await tenantQuery<{
    id: string;
    email: string;
    name: string | null;
    phone: string | null;
    tags: string[];
    first_seen_at: string;
    last_seen_at: string;
  }>(
    tenantId,
    `SELECT id, email, name, phone, tags, first_seen_at, last_seen_at
     FROM contacts WHERE ${where}
     ORDER BY last_seen_at DESC
     LIMIT $${params.length + 1}`,
    params
  );

  return {
    count: rows.length,
    contacts: rows.map((c) => ({
      ...c,
      email: maskPii ? maskEmail(c.email) : c.email,
      phone: maskPii ? maskPhone(c.phone) : c.phone,
    })),
  };
}

export async function mcpGetContact(tenantId: string, contactId: string, maskPii: boolean) {
  const { rows } = await tenantQuery<{
    id: string;
    email: string;
    name: string | null;
    phone: string | null;
    tags: string[];
    notes: string;
    first_seen_at: string;
    last_seen_at: string;
  }>(
    tenantId,
    `SELECT id, email, name, phone, tags, notes, first_seen_at, last_seen_at
     FROM contacts WHERE tenant_id = $1 AND id = $2`,
    [contactId]
  );
  const contact = rows[0];
  if (!contact) throw new AppError('Contact not found.', 404);

  const entriesRes = await tenantQuery(
    tenantId,
    `SELECT e.id, e.form_id, f.name AS form_name, e.status, e.submitted_at
     FROM entries e
     JOIN forms f ON f.id = e.form_id
     WHERE e.tenant_id = $1 AND e.contact_id = $2
     ORDER BY e.submitted_at DESC`,
    [contactId]
  );

  return {
    contact: {
      ...contact,
      email: maskPii ? maskEmail(contact.email) : contact.email,
      phone: maskPii ? maskPhone(contact.phone) : contact.phone,
    },
    submissions: entriesRes.rows,
  };
}

export async function mcpGetFormAnalytics(tenantId: string, formId: string) {
  const form = await mcpGetForm(tenantId, formId);
  const { rows } = await tenantQuery<{ type: string; node_id: string | null; count: number }>(
    tenantId,
    `SELECT type, node_id, COUNT(*)::int AS count
     FROM form_events
     WHERE tenant_id = $1 AND form_id = $2
     GROUP BY type, node_id`,
    [formId]
  );

  let views = 0;
  let starts = 0;
  let completions = 0;
  const nodeDropoff: Record<string, number> = {};

  for (const r of rows) {
    if (r.type === 'view') views += r.count;
    else if (r.type === 'start') starts += r.count;
    else if (r.type === 'submit') completions += r.count;
    else if (r.type === 'field_complete' && r.node_id) {
      nodeDropoff[r.node_id] = (nodeDropoff[r.node_id] || 0) + r.count;
    }
  }

  return {
    formId,
    formName: form.name,
    views,
    starts,
    completions,
    completionRate: views > 0 ? Number(((completions / views) * 100).toFixed(1)) : 0,
    fieldCompletionsByNode: nodeDropoff,
  };
}
