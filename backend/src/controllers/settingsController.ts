import type { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { isDbConfigured, query, tenantQuery, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { checkDatabaseTables } from '../db/migrate.js';
import { AppError } from '../middleware/errorHandler.js';
import { verifyCloudinaryConnection } from '../services/cloudinaryService.js';
import { sendEmail, verifySmtpConnection } from '../services/emailService.js';
import {
  clearRefreshCookie,
  generateRandomToken,
  hashToken,
  revokeAllUserSessions,
} from '../services/tokenService.js';

export async function getSettings(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;

    const tenantRes = await query(
      `SELECT id, name, slug, logo_url, default_sender_name, plan, timezone, date_format, mask_mcp_pii, created_at
       FROM tenants WHERE id = $1`,
      [tenantId]
    );
    const userRes = await tenantQuery(
      tenantId,
      `SELECT id, name, email, email_verified_at, created_at
       FROM users WHERE tenant_id = $1 AND id = $2`,
      [userId]
    );
    const keysRes = await tenantQuery(
      tenantId,
      `SELECT id, name, key_prefix, scopes, last_used_at, revoked_at, created_at
       FROM api_keys WHERE tenant_id = $1 ORDER BY created_at DESC`,
      []
    );

    res.json({
      tenant: tenantRes.rows[0],
      user: userRes.rows[0],
      apiKeys: keysRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function updateOrgSettings(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const body = req.body as Record<string, unknown>;

    const map: Record<string, string> = {
      name: 'name',
      defaultSenderName: 'default_sender_name',
      logoUrl: 'logo_url',
      timezone: 'timezone',
      dateFormat: 'date_format',
      maskMcpPii: 'mask_mcp_pii',
    };

    const sets: string[] = [];
    const params: unknown[] = [];

    for (const [key, col] of Object.entries(map)) {
      if (body[key] !== undefined) {
        params.push(body[key]);
        sets.push(`${col} = $${params.length + 1}`);
      }
    }

    if (sets.length === 0) throw new AppError('No organization fields to update.', 400);

    const { rows } = await tenantQuery(
      tenantId,
      `UPDATE tenants SET ${sets.join(', ')} WHERE id = $1
       RETURNING id, name, slug, logo_url, default_sender_name, timezone, date_format, mask_mcp_pii`,
      params
    );

    res.json({ tenant: rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function updateProfile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const { name } = req.body as { name: string };

    const { rows } = await tenantQuery(
      tenantId,
      `UPDATE users SET name = $2 WHERE tenant_id = $1 AND id = $3 RETURNING id, name, email`,
      [name, userId]
    );
    res.json({ user: rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function createApiKey(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const { name, scopes } = req.body as { name: string; scopes: string[] };

    const rawKey = `aif_${generateRandomToken(24)}`;
    const prefix = rawKey.slice(0, 10);
    const keyHash = hashToken(rawKey);

    const { rows } = await tenantQuery(
      tenantId,
      `INSERT INTO api_keys (tenant_id, name, key_prefix, key_hash, scopes)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, key_prefix, scopes, created_at`,
      [name, prefix, keyHash, scopes]
    );

    res.status(201).json({
      apiKey: rows[0],
      plainKey: rawKey, // Shown once only
    });
  } catch (err) {
    next(err);
  }
}

export async function revokeApiKey(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const keyId = req.params.id;
    const { rows } = await tenantQuery(
      tenantId,
      `UPDATE api_keys SET revoked_at = NOW()
       WHERE tenant_id = $1 AND id = $2 AND revoked_at IS NULL
       RETURNING id`,
      [keyId]
    );
    if (!rows[0]) throw new AppError('API key not found or already revoked.', 404);
    res.json({ message: 'API key revoked.' });
  } catch (err) {
    next(err);
  }
}

export async function exportTenantData(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const [forms, entries, contacts] = await Promise.all([
      tenantQuery(tenantId, `SELECT * FROM forms WHERE tenant_id = $1`),
      tenantQuery(tenantId, `SELECT * FROM entries WHERE tenant_id = $1`),
      tenantQuery(tenantId, `SELECT * FROM contacts WHERE tenant_id = $1`),
    ]);

    res.json({
      exportedAt: new Date().toISOString(),
      forms: forms.rows,
      entries: entries.rows,
      contacts: contacts.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function getServicesStatus(
  _req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const [dbStatus, smtpStatus, cloudinaryStatus] = await Promise.all([
      isDbConfigured()
        ? checkDatabaseTables().catch((err) => ({
            connected: false,
            existing: [],
            missing: [],
            error: err instanceof Error ? err.message : 'Database connection failed',
          }))
        : Promise.resolve({
            connected: false,
            existing: [],
            missing: [],
            error: 'DATABASE_URL not set in backend/.env',
          }),
      verifySmtpConnection(),
      verifyCloudinaryConnection(),
    ]);

    const aiConfigured = Boolean(env.GROK_API_KEY || env.GROQ_API_KEY);

    res.json({
      database: {
        configured: isDbConfigured(),
        ...dbStatus,
      },
      smtp: smtpStatus,
      cloudinary: cloudinaryStatus,
      ai: {
        configured: aiConfigured,
        model: env.GROK_MODEL,
        baseUrl: env.GROK_BASE_URL,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function sendTestEmail(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const targetEmail = (req.body as { to?: string })?.to || req.auth!.email;
    const result = await sendEmail({
      to: targetEmail,
      subject: 'AI Forms SMTP Test Email',
      text: `This is a test email from your AI Forms workspace (${req.auth!.tenantSlug}). SMTP delivery is working!`,
    });

    res.json({
      sentTo: targetEmail,
      delivered: result.delivered,
      previewOnly: result.previewOnly,
      message: result.previewOnly
        ? 'SMTP is not configured yet; message logged to backend console.'
        : `Test email sent to ${targetEmail}.`,
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteAccount(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const { password } = req.body as { password: string };

    const userRes = await tenantQuery<{ id: string; password_hash: string }>(
      tenantId,
      `SELECT id, password_hash FROM users WHERE tenant_id = $1 AND id = $2`,
      [userId]
    );
    const user = userRes.rows[0];
    if (!user) throw new AppError('Account not found.', 404);

    const valid = await bcrypt.compare(password, user.password_hash);
    if (!valid) throw new AppError('Incorrect password.', 403);

    await revokeAllUserSessions(userId);
    let tenantDeleted = false;

    await withTransaction(async (client) => {
      await client.query(`DELETE FROM users WHERE id = $1 AND tenant_id = $2`, [
        userId,
        tenantId,
      ]);
      const remRes = await client.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total FROM users WHERE tenant_id = $1`,
        [tenantId]
      );
      if ((remRes.rows[0]?.total || 0) === 0) {
        await client.query(`DELETE FROM tenants WHERE id = $1`, [tenantId]);
        tenantDeleted = true;
      }
    });

    clearRefreshCookie(res);
    res.json({
      deleted: true,
      tenantDeleted,
      message: tenantDeleted
        ? 'Account and company workspace permanently deleted.'
        : 'Your member account has been removed from the workspace.',
    });
  } catch (err) {
    next(err);
  }
}
