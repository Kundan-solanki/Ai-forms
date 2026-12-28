import crypto from 'node:crypto';
import { isDbConfigured, pool, query, tenantQuery } from '../config/db.js';

interface WebhookJobPayload {
  webhookId: string;
  url: string;
  secret: string;
  entryId: string;
  formId: string;
  formName: string;
  answers: Record<string, unknown>;
  respondentEmail?: string | null;
}

interface ConnectorJobPayload {
  kind: 'slack' | 'google_sheets';
  url: string;
  formId: string;
  formName: string;
  entryId: string;
  answers: Record<string, unknown>;
  respondentEmail?: string | null;
}

export function signWebhookPayload(payloadString: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(payloadString).digest('hex')}`;
}

export async function enqueueSubmissionJobs(params: {
  tenantId: string;
  formId: string;
  formName: string;
  entryId: string;
  answers: Record<string, unknown>;
  respondentEmail?: string | null;
  settings?: Record<string, unknown>;
}): Promise<void> {
  const { tenantId, formId, formName, entryId, answers, respondentEmail, settings } = params;

  const hooksRes = await tenantQuery<{ id: string; url: string; secret: string }>(
    tenantId,
    `SELECT id, url, secret FROM webhooks WHERE tenant_id = $1 AND form_id = $2 AND enabled = TRUE`,
    [formId]
  );

  for (const hook of hooksRes.rows) {
    const payload: WebhookJobPayload = {
      webhookId: hook.id,
      url: hook.url,
      secret: hook.secret,
      entryId,
      formId,
      formName,
      answers,
      respondentEmail,
    };
    await query(
      `INSERT INTO background_jobs (tenant_id, type, payload, status, attempts, run_at)
       VALUES ($1, 'webhook_delivery', $2::jsonb, 'pending', 0, NOW())`,
      [tenantId, JSON.stringify(payload)]
    );
  }

  const slackUrl = typeof settings?.slackWebhookUrl === 'string' ? settings.slackWebhookUrl.trim() : '';
  if (slackUrl) {
    const payload: ConnectorJobPayload = {
      kind: 'slack',
      url: slackUrl,
      formId,
      formName,
      entryId,
      answers,
      respondentEmail,
    };
    await query(
      `INSERT INTO background_jobs (tenant_id, type, payload, status, attempts, run_at)
       VALUES ($1, 'connector_delivery', $2::jsonb, 'pending', 0, NOW())`,
      [tenantId, JSON.stringify(payload)]
    );
  }

  const sheetsUrl =
    typeof settings?.googleSheetWebhookUrl === 'string'
      ? settings.googleSheetWebhookUrl.trim()
      : '';
  if (sheetsUrl) {
    const payload: ConnectorJobPayload = {
      kind: 'google_sheets',
      url: sheetsUrl,
      formId,
      formName,
      entryId,
      answers,
      respondentEmail,
    };
    await query(
      `INSERT INTO background_jobs (tenant_id, type, payload, status, attempts, run_at)
       VALUES ($1, 'connector_delivery', $2::jsonb, 'pending', 0, NOW())`,
      [tenantId, JSON.stringify(payload)]
    );
  }

  if (hooksRes.rows.length > 0 || slackUrl || sheetsUrl) {
    setTimeout(() => {
      processPendingJobs().catch(() => {});
    }, 100);
  }
}

async function deliverWebhookJob(payload: WebhookJobPayload, attemptNumber: number): Promise<void> {
  const bodyObj = {
    event: 'entry.created',
    timestamp: new Date().toISOString(),
    formId: payload.formId,
    formName: payload.formName,
    entryId: payload.entryId,
    respondentEmail: payload.respondentEmail || null,
    answers: payload.answers,
  };
  const rawBody = JSON.stringify(bodyObj);
  const signature = signWebhookPayload(rawBody, payload.secret);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  let statusCode = 0;

  try {
    const res = await fetch(payload.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AIForms-Event': 'entry.created',
        'X-AIForms-Signature': signature,
      },
      signal: controller.signal,
      body: rawBody,
    });
    statusCode = res.status;

    await query(
      `INSERT INTO webhook_deliveries (webhook_id, entry_id, status_code, attempts, last_attempt_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [payload.webhookId, payload.entryId, statusCode, attemptNumber]
    ).catch(() => {});

    if (!res.ok) {
      throw new Error(`Webhook endpoint returned HTTP ${res.status}`);
    }
  } catch (err) {
    if (statusCode === 0) {
      await query(
        `INSERT INTO webhook_deliveries (webhook_id, entry_id, status_code, attempts, last_attempt_at)
         VALUES ($1, $2, 0, $3, NOW())`,
        [payload.webhookId, payload.entryId, attemptNumber]
      ).catch(() => {});
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

async function deliverConnectorJob(payload: ConnectorJobPayload): Promise<void> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);

  try {
    const body =
      payload.kind === 'slack'
        ? {
            text: `*New submission on ${payload.formName}*\nRespondent: ${
              payload.respondentEmail || 'Anonymous'
            }\nEntry ID: \`${payload.entryId}\`\n\`\`\`${JSON.stringify(payload.answers, null, 2).slice(0, 1200)}\`\`\``,
          }
        : {
            event: 'append_row',
            submittedAt: new Date().toISOString(),
            formId: payload.formId,
            formName: payload.formName,
            entryId: payload.entryId,
            respondentEmail: payload.respondentEmail || '',
            answers: payload.answers,
          };

    const res = await fetch(payload.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`${payload.kind} webhook returned HTTP ${res.status}`);
    }
  } finally {
    clearTimeout(timeout);
  }
}

let workerRunning = false;

export async function processPendingJobs(): Promise<void> {
  if (!isDbConfigured() || workerRunning) return;
  workerRunning = true;

  const client = await pool.connect().catch(() => null);
  if (!client) {
    workerRunning = false;
    return;
  }

  const onClientError = (err: Error) => {
    console.warn('[Worker client warning]', err.message);
  };
  client.on('error', onClientError);
  let socketFailed = false;

  try {
    await client.query('BEGIN');
    const jobsRes = await client.query<{
      id: string;
      type: string;
      payload: unknown;
      attempts: number;
    }>(
      `SELECT id, type, payload, attempts
       FROM background_jobs
       WHERE status = 'pending' AND run_at <= NOW()
       ORDER BY run_at ASC
       LIMIT 10
       FOR UPDATE SKIP LOCKED`
    );

    const jobs = jobsRes.rows;
    if (jobs.length === 0) {
      await client.query('COMMIT');
      return;
    }

    const ids = jobs.map((j) => j.id);
    await client.query(`UPDATE background_jobs SET status = 'processing' WHERE id = ANY($1::uuid[])`, [
      ids,
    ]);
    await client.query('COMMIT');

    for (const job of jobs) {
      const nextAttempt = job.attempts + 1;
      try {
        if (job.type === 'webhook_delivery') {
          await deliverWebhookJob(job.payload as WebhookJobPayload, nextAttempt);
        } else if (job.type === 'connector_delivery') {
          await deliverConnectorJob(job.payload as ConnectorJobPayload);
        }
        await query(
          `UPDATE background_jobs SET status = 'completed', attempts = $1, last_error = NULL WHERE id = $2`,
          [nextAttempt, job.id]
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Job failed';
        const maxAttempts = 5;
        if (nextAttempt >= maxAttempts) {
          await query(
            `UPDATE background_jobs SET status = 'failed', attempts = $1, last_error = $2 WHERE id = $3`,
            [nextAttempt, message, job.id]
          );
        } else {
          const backoffSeconds = Math.pow(nextAttempt, 2) * 30;
          await query(
            `UPDATE background_jobs
             SET status = 'pending',
                 attempts = $1,
                 last_error = $2,
                 run_at = NOW() + ($3 || ' seconds')::interval
             WHERE id = $4`,
            [nextAttempt, message, String(backoffSeconds), job.id]
          );
        }
      }
    }
  } catch (err) {
    socketFailed = true;
    await client.query('ROLLBACK').catch(() => {});
    console.warn('[Worker warning]', err instanceof Error ? err.message : err);
  } finally {
    client.off('error', onClientError);
    client.release(socketFailed);
    workerRunning = false;
  }
}

export function startBackgroundWorker(): NodeJS.Timeout {
  const timer = setInterval(() => {
    processPendingJobs().catch(() => {});
  }, 30_000);
  timer.unref();
  return timer;
}
