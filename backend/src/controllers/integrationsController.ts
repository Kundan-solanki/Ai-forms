import type { NextFunction, Request, Response } from 'express';
import { tenantQuery } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import { generateRandomToken } from '../services/tokenService.js';
import { signWebhookPayload } from '../services/webhookWorker.js';

export async function listFormWebhooks(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = String(req.params.id);

    const { rows } = await tenantQuery(
      tenantId,
      `SELECT id, form_id, url, enabled, created_at
       FROM webhooks
       WHERE tenant_id = $1 AND form_id = $2
       ORDER BY created_at DESC`,
      [formId]
    );
    res.json({ webhooks: rows });
  } catch (err) {
    next(err);
  }
}

export async function createFormWebhook(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = String(req.params.id);
    const { url, secret } = req.body as { url: string; secret?: string };

    const formCheck = await tenantQuery(
      tenantId,
      `SELECT id FROM forms WHERE tenant_id = $1 AND id = $2`,
      [formId]
    );
    if (!formCheck.rows[0]) throw new AppError('Form not found.', 404);

    const finalSecret = secret?.trim() || `whsec_${generateRandomToken(20)}`;
    const { rows } = await tenantQuery(
      tenantId,
      `INSERT INTO webhooks (tenant_id, form_id, url, secret, enabled)
       VALUES ($1, $2, $3, $4, TRUE)
       RETURNING id, form_id, url, enabled, created_at`,
      [formId, url.trim(), finalSecret]
    );

    res.status(201).json({
      webhook: rows[0],
      signingSecret: finalSecret, // Shown on creation
    });
  } catch (err) {
    next(err);
  }
}

export async function updateFormWebhook(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const webhookId = String(req.params.id);
    const { url, enabled } = req.body as { url?: string; enabled?: boolean };

    const sets: string[] = [];
    const params: unknown[] = [];
    if (url !== undefined) {
      params.push(url.trim());
      sets.push(`url = $${params.length + 1}`);
    }
    if (enabled !== undefined) {
      params.push(enabled);
      sets.push(`enabled = $${params.length + 1}`);
    }
    if (sets.length === 0) throw new AppError('Nothing to update.', 400);

    params.push(webhookId);
    const { rows } = await tenantQuery(
      tenantId,
      `UPDATE webhooks SET ${sets.join(', ')}
       WHERE tenant_id = $1 AND id = $${params.length + 1}
       RETURNING id, form_id, url, enabled, created_at`,
      params
    );
    if (!rows[0]) throw new AppError('Webhook not found.', 404);
    res.json({ webhook: rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function deleteFormWebhook(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const webhookId = String(req.params.id);
    const { rows } = await tenantQuery(
      tenantId,
      `DELETE FROM webhooks WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [webhookId]
    );
    if (!rows[0]) throw new AppError('Webhook not found.', 404);
    res.json({ message: 'Webhook deleted.' });
  } catch (err) {
    next(err);
  }
}

export async function listWebhookDeliveries(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const webhookId = String(req.params.id);

    const { rows } = await tenantQuery(
      tenantId,
      `SELECT d.id, d.webhook_id, d.entry_id, d.status_code, d.attempts, d.last_attempt_at
       FROM webhook_deliveries d
       JOIN webhooks w ON w.id = d.webhook_id
       WHERE w.tenant_id = $1 AND w.id = $2
       ORDER BY d.last_attempt_at DESC NULLS LAST
       LIMIT 50`,
      [webhookId]
    );

    res.json({ deliveries: rows });
  } catch (err) {
    next(err);
  }
}

export async function testWebhook(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const webhookId = String(req.params.id);
    const { rows } = await tenantQuery<{ id: string; url: string; secret: string; form_id: string }>(
      tenantId,
      `SELECT id, url, secret, form_id FROM webhooks WHERE tenant_id = $1 AND id = $2`,
      [webhookId]
    );
    const hook = rows[0];
    if (!hook) throw new AppError('Webhook not found.', 404);

    const payload = JSON.stringify({
      event: 'webhook.test',
      timestamp: new Date().toISOString(),
      formId: hook.form_id,
      sample: { name: 'Test Respondent', email: 'test@example.com' },
    });

    const response = await fetch(hook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AIForms-Event': 'webhook.test',
        'X-AIForms-Signature': signWebhookPayload(payload, hook.secret),
      },
      body: payload,
    });

    res.json({
      ok: response.ok,
      statusCode: response.status,
    });
  } catch (err) {
    next(err);
  }
}

export async function getFormConnectors(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = String(req.params.id);
    const { rows } = await tenantQuery<{ settings: Record<string, unknown> }>(
      tenantId,
      `SELECT settings FROM forms WHERE tenant_id = $1 AND id = $2`,
      [formId]
    );
    if (!rows[0]) throw new AppError('Form not found.', 404);
    const s = rows[0].settings || {};

    res.json({
      connectors: {
        slackWebhookUrl: typeof s.slackWebhookUrl === 'string' ? s.slackWebhookUrl : '',
        googleSheetWebhookUrl:
          typeof s.googleSheetWebhookUrl === 'string' ? s.googleSheetWebhookUrl : '',
        notifyEmails: Array.isArray(s.notifyEmails) ? s.notifyEmails : [],
        sendConfirmationEmail: s.sendConfirmationEmail !== false,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updateFormConnectors(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const formId = String(req.params.id);
    const body = req.body as {
      slackWebhookUrl?: string;
      googleSheetWebhookUrl?: string;
      notifyEmails?: string[];
      sendConfirmationEmail?: boolean;
    };

    const { rows } = await tenantQuery<{ settings: Record<string, unknown> }>(
      tenantId,
      `UPDATE forms
       SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb,
           updated_at = NOW()
       WHERE tenant_id = $1 AND id = $3
       RETURNING settings`,
      [JSON.stringify(body), formId]
    );
    if (!rows[0]) throw new AppError('Form not found.', 404);

    res.json({ connectors: body });
  } catch (err) {
    next(err);
  }
}
