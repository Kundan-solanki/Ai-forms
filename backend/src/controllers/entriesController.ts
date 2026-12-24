import type { NextFunction, Request, Response } from 'express';
import { tenantQuery } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';

function escapeCsvCell(value: unknown): string {
  const str = Array.isArray(value)
    ? value.join('; ')
    : value && typeof value === 'object'
    ? JSON.stringify(value)
    : String(value ?? '');

  // Neutralize CSV formula injection (=, +, -, @) and quote safely
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

export async function listEntries(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = (req.params.id as string | undefined) ||
      (typeof req.query.formId === 'string' ? req.query.formId : undefined);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 25)));
    const offset = (page - 1) * limit;

    const conditions = ['e.tenant_id = $1'];
    const params: unknown[] = [];

    if (formId) {
      params.push(formId);
      conditions.push(`e.form_id = $${params.length + 1}`);
    }
    if (status && status !== 'all') {
      params.push(status);
      conditions.push(`e.status = $${params.length + 1}`);
    }
    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(e.respondent_email ILIKE $${params.length + 1} OR e.answers::text ILIKE $${params.length + 1})`
      );
    }

    const whereClause = conditions.join(' AND ');
    const countRes = await tenantQuery<{ total: number }>(
      tenantId,
      `SELECT COUNT(*)::int AS total FROM entries e WHERE ${whereClause}`,
      params
    );

    const rowsRes = await tenantQuery(
      tenantId,
      `SELECT e.id, e.form_id, f.name AS form_name, e.form_version_id, e.answers,
              e.respondent_email, e.status, e.tags, e.assignee_id, e.notes, e.submitted_at
       FROM entries e
       JOIN forms f ON f.id = e.form_id
       WHERE ${whereClause}
       ORDER BY e.submitted_at DESC
       LIMIT $${params.length + 2} OFFSET $${params.length + 3}`,
      [...params, limit, offset]
    );

    res.json({
      entries: rowsRes.rows,
      total: countRes.rows[0]?.total || 0,
      page,
      limit,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateEntry(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const entryId = req.params.id;
    const { status, tags, assigneeId, notes } = req.body as {
      status?: string;
      tags?: string[];
      assigneeId?: string | null;
      notes?: string;
    };

    const sets: string[] = [];
    const params: unknown[] = [];

    if (status !== undefined) {
      params.push(status);
      sets.push(`status = $${params.length + 1}`);
    }
    if (tags !== undefined) {
      params.push(tags);
      sets.push(`tags = $${params.length + 1}`);
    }
    if (assigneeId !== undefined) {
      params.push(assigneeId);
      sets.push(`assignee_id = $${params.length + 1}`);
    }
    if (notes !== undefined) {
      params.push(notes);
      sets.push(`notes = $${params.length + 1}`);
    }

    if (sets.length === 0) throw new AppError('No entry fields to update.', 400);

    params.push(entryId);
    const result = await tenantQuery(
      tenantId,
      `UPDATE entries SET ${sets.join(', ')}
       WHERE tenant_id = $1 AND id = $${params.length + 1}
       RETURNING id, status, tags, assignee_id, notes`,
      params
    );

    if (!result.rows[0]) throw new AppError('Entry not found.', 404);
    res.json({ entry: result.rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function deleteEntry(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const entryId = req.params.id;
    const result = await tenantQuery(
      tenantId,
      `DELETE FROM entries WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [entryId]
    );
    if (!result.rows[0]) throw new AppError('Entry not found.', 404);
    res.json({ message: 'Entry deleted.' });
  } catch (err) {
    next(err);
  }
}

export async function bulkUpdateEntries(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const { entryIds, action, value } = req.body as {
      entryIds: string[];
      action: 'status' | 'add_tag' | 'delete';
      value?: string;
    };

    if (action === 'delete') {
      await tenantQuery(
        tenantId,
        `DELETE FROM entries WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [entryIds]
      );
    } else if (action === 'status') {
      if (!value) throw new AppError('Status value is required.', 400);
      await tenantQuery(
        tenantId,
        `UPDATE entries SET status = $2 WHERE tenant_id = $1 AND id = ANY($3::uuid[])`,
        [value, entryIds]
      );
    } else if (action === 'add_tag') {
      if (!value) throw new AppError('Tag value is required.', 400);
      await tenantQuery(
        tenantId,
        `UPDATE entries
         SET tags = CASE WHEN NOT ($2 = ANY(tags)) THEN array_append(tags, $2) ELSE tags END
         WHERE tenant_id = $1 AND id = ANY($3::uuid[])`,
        [value, entryIds]
      );
    }

    res.json({ message: 'Bulk action completed.' });
  } catch (err) {
    next(err);
  }
}

export async function exportEntriesCsv(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = req.params.id;

    const entriesRes = await tenantQuery<{
      id: string;
      status: string;
      respondent_email: string | null;
      submitted_at: Date;
      answers: Record<string, unknown>;
    }>(
      tenantId,
      `SELECT id, status, respondent_email, submitted_at, answers
       FROM entries
       WHERE tenant_id = $1 AND form_id = $2
       ORDER BY submitted_at DESC`,
      [formId]
    );

    const keySet = new Set<string>();
    for (const row of entriesRes.rows) {
      for (const k of Object.keys(row.answers || {})) keySet.add(k);
    }
    const answerKeys = Array.from(keySet);
    const headers = ['entry_id', 'submitted_at', 'status', 'respondent_email', ...answerKeys];

    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const row of entriesRes.rows) {
      const cells = [
        row.id,
        new Date(row.submitted_at).toISOString(),
        row.status,
        row.respondent_email || '',
        ...answerKeys.map((k) => row.answers?.[k] ?? ''),
      ];
      lines.push(cells.map(escapeCsvCell).join(','));
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="entries-${formId}.csv"`);
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
}

export async function listFormDrafts(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = req.params.id;
    const { rows } = await tenantQuery(
      tenantId,
      `SELECT d.id, d.form_id, f.name AS form_name, d.respondent_key, d.answers, d.updated_at
       FROM drafts d
       JOIN forms f ON f.id = d.form_id
       WHERE d.tenant_id = $1 AND d.form_id = $2
       ORDER BY d.updated_at DESC`,
      [formId]
    );
    res.json({ drafts: rows });
  } catch (err) {
    next(err);
  }
}

export async function listAllDrafts(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = typeof req.query.formId === 'string' ? req.query.formId : undefined;
    const params: unknown[] = [];
    let where = 'd.tenant_id = $1';
    if (formId && formId !== 'all') {
      params.push(formId);
      where += ` AND d.form_id = $${params.length + 1}`;
    }

    const { rows } = await tenantQuery(
      tenantId,
      `SELECT d.id, d.form_id, f.name AS form_name, d.respondent_key, d.answers, d.updated_at
       FROM drafts d
       JOIN forms f ON f.id = d.form_id
       WHERE ${where}
       ORDER BY d.updated_at DESC
       LIMIT 100`,
      params
    );
    res.json({ drafts: rows });
  } catch (err) {
    next(err);
  }
}
