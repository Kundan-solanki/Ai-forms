import type { NextFunction, Request, Response } from 'express';
import { query, tenantQuery, withTransaction } from '../config/db.js';
import { validatePublishGraph } from '../lib/formValidation.js';
import { AppError } from '../middleware/errorHandler.js';
import type { FormSchemaDocument } from '../types/forms.js';

function makeSlug(text: string): string {
  const base =
    text
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'form';
  const suffix = Math.random().toString(36).slice(2, 7);
  return `${base}-${suffix}`;
}

function defaultEmptySchema(title: string, description: string): FormSchemaDocument {
  return {
    schemaVersion: 1,
    nodes: [
      {
        id: 'hero-node',
        type: 'heroNode',
        position: { x: 240, y: 40 },
        data: { title, description },
      },
      {
        id: 'end-node',
        type: 'endNode',
        position: { x: 240, y: 260 },
        data: { submitLabel: 'Submit' },
      },
    ],
    edges: [{ id: 'e_hero_end', source: 'hero-node', target: 'end-node', condition: null }],
    pages: [],
    settings: { submitLabel: 'Submit', showProgress: true },
  };
}

export async function listForms(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const visibility =
      typeof req.query.visibility === 'string' ? req.query.visibility : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';

    const conditions = ['f.tenant_id = $1'];
    const params: unknown[] = [];

    if (status && status !== 'all') {
      params.push(status);
      conditions.push(`f.status = $${params.length + 1}`);
    }
    if (visibility && visibility !== 'all') {
      params.push(visibility);
      conditions.push(`f.visibility = $${params.length + 1}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(f.name ILIKE $${params.length + 1} OR f.title ILIKE $${params.length + 1})`);
    }

    const { rows } = await tenantQuery(
      tenantId,
      `SELECT f.id, f.name, f.title, f.description, f.slug, f.status, f.visibility,
              f.updated_at, f.created_at, u.name AS owner_name,
              COUNT(e.id)::int AS entry_count
       FROM forms f
       LEFT JOIN users u ON u.id = f.created_by
       LEFT JOIN entries e ON e.form_id = f.id
       WHERE ${conditions.join(' AND ')}
       GROUP BY f.id, u.name
       ORDER BY f.updated_at DESC`,
      params
    );

    res.json({ forms: rows });
  } catch (err) {
    next(err);
  }
}

export async function createForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const { name, title, description, heroBgUrl, pageBgUrl, visibility, schema } =
      req.body as {
        name: string;
        title: string;
        description: string;
        heroBgUrl: string;
        pageBgUrl: string;
        visibility: 'public' | 'private';
        schema?: FormSchemaDocument;
      };

    const slug = makeSlug(name);
    const initialSchema = schema || defaultEmptySchema(title, description);

    const created = await withTransaction(async (client) => {
      const formRes = await client.query<{ id: string }>(
        `INSERT INTO forms
           (tenant_id, name, title, description, hero_bg_url, page_bg_url, slug, visibility, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [tenantId, name, title, description, heroBgUrl, pageBgUrl, slug, visibility, userId]
      );
      const formId = formRes.rows[0].id;

      const verRes = await client.query<{ id: string }>(
        `INSERT INTO form_versions (form_id, tenant_id, version_no, schema, is_published)
         VALUES ($1, $2, 1, $3::jsonb, FALSE)
         RETURNING id`,
        [formId, tenantId, JSON.stringify(initialSchema)]
      );

      await client.query(
        `UPDATE forms SET current_version_id = $1 WHERE id = $2`,
        [verRes.rows[0].id, formId]
      );

      await client.query(
        `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id)
         VALUES ($1, $2, 'form.created', 'form', $3)`,
        [tenantId, userId, formId]
      );

      return { id: formId, slug, versionId: verRes.rows[0].id };
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function getForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = req.params.id;

    const formRes = await tenantQuery(
      tenantId,
      `SELECT id, name, title, description, hero_bg_url, page_bg_url, slug, status,
              visibility, access_config, settings, current_version_id, created_at, updated_at
       FROM forms
       WHERE tenant_id = $1 AND id = $2`,
      [formId]
    );
    const form = formRes.rows[0];
    if (!form) throw new AppError('Form not found.', 404);

    const verRes = await query(
      `SELECT id, version_no, schema, is_published, published_at, created_at
       FROM form_versions
       WHERE form_id = $1 AND tenant_id = $2
       ORDER BY version_no DESC
       LIMIT 1`,
      [formId, tenantId]
    );

    res.json({ form, version: verRes.rows[0] || null });
  } catch (err) {
    next(err);
  }
}

export async function updateForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const formId = req.params.id;
    const body = req.body as Record<string, unknown>;

    const updated = await withTransaction(async (client) => {
      const existingRes = await client.query<{ id: string }>(
        `SELECT id FROM forms WHERE id = $1 AND tenant_id = $2 FOR UPDATE`,
        [formId, tenantId]
      );
      if (!existingRes.rows[0]) throw new AppError('Form not found.', 404);

      const fields: string[] = [];
      const vals: unknown[] = [];

      const columnMap: Record<string, string> = {
        name: 'name',
        title: 'title',
        description: 'description',
        heroBgUrl: 'hero_bg_url',
        pageBgUrl: 'page_bg_url',
        status: 'status',
        visibility: 'visibility',
      };

      for (const [key, col] of Object.entries(columnMap)) {
        if (body[key] !== undefined) {
          vals.push(body[key]);
          fields.push(`${col} = $${vals.length}`);
        }
      }
      if (body.accessConfig !== undefined) {
        vals.push(JSON.stringify(body.accessConfig));
        fields.push(`access_config = $${vals.length}::jsonb`);
      }
      if (body.settings !== undefined) {
        vals.push(JSON.stringify(body.settings));
        fields.push(`settings = $${vals.length}::jsonb`);
      }

      if (fields.length > 0) {
        fields.push('updated_at = NOW()');
        vals.push(formId, tenantId);
        await client.query(
          `UPDATE forms SET ${fields.join(', ')} WHERE id = $${vals.length - 1} AND tenant_id = $${vals.length}`,
          vals
        );
      }

      if (body.schema !== undefined) {
        const latestVerRes = await client.query<{
          id: string;
          version_no: number;
          is_published: boolean;
        }>(
          `SELECT id, version_no, is_published
           FROM form_versions
           WHERE form_id = $1 AND tenant_id = $2
           ORDER BY version_no DESC
           LIMIT 1`,
          [formId, tenantId]
        );

        const latest = latestVerRes.rows[0];
        // Published versions are immutable (Spec Principle #4): create new draft version.
        if (!latest || latest.is_published) {
          const nextNo = (latest?.version_no || 0) + 1;
          await client.query(
            `INSERT INTO form_versions (form_id, tenant_id, version_no, schema, is_published)
             VALUES ($1, $2, $3, $4::jsonb, FALSE)`,
            [formId, tenantId, nextNo, JSON.stringify(body.schema)]
          );
        } else {
          await client.query(
            `UPDATE form_versions SET schema = $1::jsonb WHERE id = $2`,
            [JSON.stringify(body.schema), latest.id]
          );
        }
      }

      await client.query(
        `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id)
         VALUES ($1, $2, 'form.updated', 'form', $3)`,
        [tenantId, userId, formId]
      );

      return { ok: true };
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

export async function publishForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const formId = req.params.id;
    const { slug, visibility } = req.body as {
      slug?: string;
      visibility?: 'public' | 'private';
    };

    const result = await withTransaction(async (client) => {
      const latestRes = await client.query<{
        id: string;
        version_no: number;
        schema: FormSchemaDocument;
      }>(
        `SELECT id, version_no, schema
         FROM form_versions
         WHERE form_id = $1 AND tenant_id = $2
         ORDER BY version_no DESC
         LIMIT 1`,
        [formId, tenantId]
      );
      const latest = latestRes.rows[0];
      if (!latest) throw new AppError('Form has no schema version to publish.', 404);

      const graphCheck = validatePublishGraph(latest.schema);
      if (!graphCheck.valid) {
        throw new AppError(graphCheck.error || 'Form graph validation failed.', 400);
      }

      if (slug) {
        const conflict = await client.query(
          `SELECT id FROM forms WHERE slug = $1 AND id <> $2`,
          [slug, formId]
        );
        if (conflict.rows.length > 0) {
          throw new AppError('This public slug is already in use.', 409);
        }
      }

      await client.query(
        `UPDATE form_versions SET is_published = TRUE, published_at = NOW() WHERE id = $1`,
        [latest.id]
      );

      const formUpdate = await client.query<{ slug: string; visibility: string }>(
        `UPDATE forms
         SET status = 'published',
             current_version_id = $1,
             slug = COALESCE($2, slug),
             visibility = COALESCE($3, visibility),
             updated_at = NOW()
         WHERE id = $4 AND tenant_id = $5
         RETURNING slug, visibility`,
        [latest.id, slug || null, visibility || null, formId, tenantId]
      );

      if (!formUpdate.rows[0]) throw new AppError('Form not found.', 404);

      await client.query(
        `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id)
         VALUES ($1, $2, 'form.published', 'form', $3)`,
        [tenantId, userId, formId]
      );

      return {
        publishedVersion: latest.version_no,
        slug: formUpdate.rows[0].slug,
        visibility: formUpdate.rows[0].visibility,
      };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function duplicateForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const formId = req.params.id;

    const duplicated = await withTransaction(async (client) => {
      const formRes = await client.query<{
        name: string;
        title: string;
        description: string;
        hero_bg_url: string;
        page_bg_url: string;
        visibility: string;
        settings: unknown;
      }>(
        `SELECT name, title, description, hero_bg_url, page_bg_url, visibility, settings
         FROM forms WHERE id = $1 AND tenant_id = $2`,
        [formId, tenantId]
      );
      const orig = formRes.rows[0];
      if (!orig) throw new AppError('Form not found.', 404);

      const verRes = await client.query<{ schema: unknown }>(
        `SELECT schema FROM form_versions WHERE form_id = $1 ORDER BY version_no DESC LIMIT 1`,
        [formId]
      );

      const newName = `${orig.name} (Copy)`;
      const newSlug = makeSlug(newName);

      const insertedForm = await client.query<{ id: string }>(
        `INSERT INTO forms
           (tenant_id, name, title, description, hero_bg_url, page_bg_url, slug, visibility, settings, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
         RETURNING id`,
        [
          tenantId,
          newName,
          orig.title,
          orig.description,
          orig.hero_bg_url,
          orig.page_bg_url,
          newSlug,
          orig.visibility,
          JSON.stringify(orig.settings || {}),
          userId,
        ]
      );

      const newFormId = insertedForm.rows[0].id;
      const insertedVer = await client.query<{ id: string }>(
        `INSERT INTO form_versions (form_id, tenant_id, version_no, schema, is_published)
         VALUES ($1, $2, 1, $3::jsonb, FALSE)
         RETURNING id`,
        [newFormId, tenantId, JSON.stringify(verRes.rows[0]?.schema || defaultEmptySchema(orig.title, orig.description))]
      );

      await client.query(`UPDATE forms SET current_version_id = $1 WHERE id = $2`, [
        insertedVer.rows[0].id,
        newFormId,
      ]);

      return { id: newFormId, slug: newSlug };
    });

    res.status(201).json(duplicated);
  } catch (err) {
    next(err);
  }
}

export async function listVersions(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = req.params.id;
    const { rows } = await tenantQuery<{
      id: string;
      version_no: number;
      is_published: boolean;
      published_at: Date | null;
      created_at: Date;
      schema: FormSchemaDocument;
    }>(
      tenantId,
      `SELECT id, version_no, is_published, published_at, created_at, schema
       FROM form_versions
       WHERE tenant_id = $1 AND form_id = $2
       ORDER BY version_no DESC`,
      [formId]
    );
    res.json({
      versions: rows.map((r) => ({
        id: r.id,
        version_no: r.version_no,
        is_published: r.is_published,
        published_at: r.published_at,
        created_at: r.created_at,
        node_count: Array.isArray(r.schema?.nodes) ? r.schema.nodes.length : 0,
      })),
    });
  } catch (err) {
    next(err);
  }
}

export async function restoreVersion(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const formId = String(req.params.id);
    const versionId = String(req.params.versionId);

    const restored = await withTransaction(async (client) => {
      const targetRes = await client.query<{ schema: FormSchemaDocument; version_no: number }>(
        `SELECT schema, version_no FROM form_versions
         WHERE id = $1 AND form_id = $2 AND tenant_id = $3`,
        [versionId, formId, tenantId]
      );
      const target = targetRes.rows[0];
      if (!target) throw new AppError('Version not found.', 404);

      const latestRes = await client.query<{ max_ver: number }>(
        `SELECT COALESCE(MAX(version_no), 0)::int AS max_ver FROM form_versions WHERE form_id = $1`,
        [formId]
      );
      const nextVersionNo = (latestRes.rows[0]?.max_ver || 0) + 1;

      const createdRes = await client.query<{ id: string }>(
        `INSERT INTO form_versions (form_id, tenant_id, version_no, schema, is_published)
         VALUES ($1, $2, $3, $4::jsonb, FALSE)
         RETURNING id`,
        [formId, tenantId, nextVersionNo, JSON.stringify(target.schema)]
      );

      await client.query(
        `UPDATE forms SET current_version_id = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3`,
        [createdRes.rows[0].id, formId, tenantId]
      );

      await client.query(
        `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id, meta)
         VALUES ($1, $2, 'form.version_restored', 'form', $3, $4::jsonb)`,
        [
          tenantId,
          userId,
          formId,
          JSON.stringify({ fromVersion: target.version_no, newVersion: nextVersionNo }),
        ]
      );

      return {
        versionId: createdRes.rows[0].id,
        versionNo: nextVersionNo,
        schema: target.schema,
      };
    });

    res.status(201).json(restored);
  } catch (err) {
    next(err);
  }
}

export async function deleteForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const formId = req.params.id;
    const result = await tenantQuery(
      tenantId,
      `DELETE FROM forms WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [formId]
    );
    if (result.rows.length === 0) throw new AppError('Form not found.', 404);

    await query(
      `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id)
       VALUES ($1, $2, 'form.deleted', 'form', $3)`,
      [tenantId, userId, formId]
    );
    res.json({ message: 'Form deleted.' });
  } catch (err) {
    next(err);
  }
}
