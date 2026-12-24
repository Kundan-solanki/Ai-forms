import type { NextFunction, Request, Response } from 'express';
import { tenantQuery } from '../config/db.js';

export async function getDashboardSummary(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const days = Math.min(90, Math.max(7, Number(req.query.days || 30)));

    const [statsRes, seriesRes, recentRes, topFormsRes] = await Promise.all([
      tenantQuery<{
        total_forms: number;
        total_entries: number;
        entries_7d: number;
        entries_30d: number;
      }>(
        tenantId,
        `SELECT
           (SELECT COUNT(*)::int FROM forms WHERE tenant_id = $1) AS total_forms,
           (SELECT COUNT(*)::int FROM entries WHERE tenant_id = $1) AS total_entries,
           (SELECT COUNT(*)::int FROM entries WHERE tenant_id = $1 AND submitted_at >= NOW() - INTERVAL '7 days') AS entries_7d,
           (SELECT COUNT(*)::int FROM entries WHERE tenant_id = $1 AND submitted_at >= NOW() - INTERVAL '30 days') AS entries_30d`,
        []
      ),
      tenantQuery<{ day: string; count: number }>(
        tenantId,
        `SELECT TO_CHAR(submitted_at::date, 'YYYY-MM-DD') AS day, COUNT(*)::int AS count
         FROM entries
         WHERE tenant_id = $1 AND submitted_at >= NOW() - ($2 || ' days')::interval
         GROUP BY submitted_at::date
         ORDER BY submitted_at::date ASC`,
        [days]
      ),
      tenantQuery(
        tenantId,
        `SELECT e.id, e.form_id, f.name AS form_name, e.respondent_email, e.status, e.submitted_at
         FROM entries e
         JOIN forms f ON f.id = e.form_id
         WHERE e.tenant_id = $1
         ORDER BY e.submitted_at DESC
         LIMIT 5`,
        []
      ),
      tenantQuery(
        tenantId,
        `SELECT f.id, f.name, f.status, COUNT(e.id)::int AS entry_count
         FROM forms f
         LEFT JOIN entries e ON e.form_id = f.id
         WHERE f.tenant_id = $1
         GROUP BY f.id
         ORDER BY entry_count DESC
         LIMIT 5`,
        []
      ),
    ]);

    const eventsRes = await tenantQuery<{ views: number; submits: number }>(
      tenantId,
      `SELECT
         COUNT(*) FILTER (WHERE type = 'view')::int AS views,
         COUNT(*) FILTER (WHERE type = 'submit')::int AS submits
       FROM form_events WHERE tenant_id = $1`,
      []
    );
    const views = eventsRes.rows[0]?.views || 0;
    const submits = eventsRes.rows[0]?.submits || 0;
    const completionRate = views > 0 ? Math.round((submits / views) * 100) : 0;

    res.json({
      stats: {
        ...statsRes.rows[0],
        completion_rate: completionRate,
      },
      series: seriesRes.rows,
      recentEntries: recentRes.rows,
      topForms: topFormsRes.rows,
    });
  } catch (err) {
    next(err);
  }
}
