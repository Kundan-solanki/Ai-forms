import type { NextFunction, Request, Response } from 'express';
import { tenantQuery } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import type { FormSchemaDocument } from '../types/forms.js';

interface EventRow {
  type: string;
  node_id: string | null;
  session_id: string;
  ts: Date;
  meta: {
    referrer?: string;
    utmSource?: string;
    device?: string;
    country?: string;
    elapsedSec?: number;
  } | null;
}

export async function getFormAnalytics(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = String(req.params.id);
    const days = Math.min(365, Math.max(1, Number(req.query.days || 30)));

    const formRes = await tenantQuery<{
      id: string;
      name: string;
      title: string;
      schema: FormSchemaDocument;
    }>(
      tenantId,
      `SELECT f.id, f.name, f.title, fv.schema
       FROM forms f
       LEFT JOIN form_versions fv ON fv.id = f.current_version_id
       WHERE f.tenant_id = $1 AND f.id = $2`,
      [formId]
    );
    const form = formRes.rows[0];
    if (!form) throw new AppError('Form not found.', 404);

    const eventsRes = await tenantQuery<EventRow>(
      tenantId,
      `SELECT type, node_id, session_id, ts, meta
       FROM form_events
       WHERE tenant_id = $1
         AND form_id = $2
         AND ts >= NOW() - ($3 || ' days')::interval
       ORDER BY ts ASC`,
      [formId, String(days)]
    );

    const viewSessions = new Set<string>();
    const startSessions = new Set<string>();
    const submitSessions = new Set<string>();
    const nodeSessions = new Map<string, Set<string>>();
    const sources: Record<string, number> = {};
    const devices: Record<string, number> = {};
    const countries: Record<string, number> = {};
    const completionSeconds: number[] = [];
    const dailyMap = new Map<string, { views: number; completions: number }>();

    for (const ev of eventsRes.rows) {
      const dayKey = new Date(ev.ts).toISOString().slice(0, 10);
      const dayBucket = dailyMap.get(dayKey) || { views: 0, completions: 0 };

      if (ev.type === 'view') {
        viewSessions.add(ev.session_id);
        dayBucket.views += 1;

        const src = ev.meta?.utmSource || ev.meta?.referrer || 'Direct';
        sources[src] = (sources[src] || 0) + 1;

        const dev = ev.meta?.device || 'Desktop';
        devices[dev] = (devices[dev] || 0) + 1;

        const country = ev.meta?.country || 'Unknown';
        countries[country] = (countries[country] || 0) + 1;
      } else if (ev.type === 'start') {
        startSessions.add(ev.session_id);
      } else if (ev.type === 'field_complete' && ev.node_id) {
        const set = nodeSessions.get(ev.node_id) || new Set<string>();
        set.add(ev.session_id);
        nodeSessions.set(ev.node_id, set);
      } else if (ev.type === 'submit') {
        submitSessions.add(ev.session_id);
        dayBucket.completions += 1;
        if (typeof ev.meta?.elapsedSec === 'number' && ev.meta.elapsedSec >= 0) {
          completionSeconds.push(ev.meta.elapsedSec);
        }
      }

      dailyMap.set(dayKey, dayBucket);
    }

    const views = viewSessions.size;
    const starts = startSessions.size;
    const completions = submitSessions.size;
    const completionRate = views > 0 ? Math.round((completions / views) * 100) : 0;
    const avgCompletionSec =
      completionSeconds.length > 0
        ? Math.round(completionSeconds.reduce((a, b) => a + b, 0) / completionSeconds.length)
        : 0;

    const questionNodes = (form.schema?.nodes || [])
      .filter((n) => n.type !== 'heroNode' && n.type !== 'endNode' && n.type !== 'section')
      .sort((a, b) => a.position.y - b.position.y);

    const funnel = questionNodes.map((n, index) => {
      const nested = (n.data as { field?: { label?: string; key?: string } }).field;
      const label = nested?.label || n.data?.label || `Question ${index + 1}`;
      const reached = nodeSessions.get(n.id)?.size || 0;
      const baseline = starts || views || 1;
      return {
        nodeId: n.id,
        label: String(label),
        completions: reached,
        rate: Math.min(100, Math.round((reached / baseline) * 100)),
      };
    });

    res.json({
      form: { id: form.id, name: form.name, title: form.title },
      days,
      summary: { views, starts, completions, completionRate, avgCompletionSec },
      funnel,
      sources: Object.entries(sources).map(([name, count]) => ({ name, count })),
      devices: Object.entries(devices).map(([name, count]) => ({ name, count })),
      countries: Object.entries(countries).map(([name, count]) => ({ name, count })),
      daily: Array.from(dailyMap.entries()).map(([date, stats]) => ({ date, ...stats })),
    });
  } catch (err) {
    next(err);
  }
}

export async function exportFormAnalyticsCsv(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    let payload: unknown;
    await getFormAnalytics(
      req,
      {
        json: (data: unknown) => {
          payload = data;
          return res;
        },
      } as unknown as Response,
      next
    );
    if (!payload) return;

    const report = payload as {
      form: { name: string };
      summary: { views: number; starts: number; completions: number; completionRate: number; avgCompletionSec: number };
      funnel: Array<{ nodeId: string; label: string; completions: number; rate: number }>;
    };

    const lines = [
      'metric,value',
      `"views",${report.summary.views}`,
      `"starts",${report.summary.starts}`,
      `"completions",${report.summary.completions}`,
      `"completion_rate_pct",${report.summary.completionRate}`,
      `"avg_completion_sec",${report.summary.avgCompletionSec}`,
      '',
      'node_id,question_label,completions,reach_rate_pct',
      ...report.funnel.map(
        (f) => `"${f.nodeId}","${f.label.replace(/"/g, '""')}",${f.completions},${f.rate}`
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="analytics-${req.params.id}.csv"`);
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
}
