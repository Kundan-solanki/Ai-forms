import crypto from 'node:crypto';
import type { Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query, withTransaction } from '../config/db.js';
import type { AuthContext } from '../middleware/auth.js';

export const REFRESH_COOKIE_NAME = 'aiforms_refresh_token';

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateRandomToken(bytes = 40): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function signAccessToken(payload: AuthContext): string {
  const options: SignOptions = {
    expiresIn: env.ACCESS_TOKEN_TTL as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, options);
}

export function setRefreshCookie(res: Response, rawRefreshToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, rawRefreshToken, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth',
    maxAge: env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/auth',
  });
}

export async function createRefreshSession(
  userId: string,
  tenantId: string
): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateRandomToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);

  await query(
    `INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [userId, tenantId, tokenHash, expiresAt]
  );

  return { rawToken, expiresAt };
}

interface RefreshTokenRow {
  id: string;
  user_id: string;
  tenant_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  email: string;
  name: string;
  tenant_name: string;
  tenant_slug: string;
}

/**
 * Validates and rotates a refresh token atomically.
 * If an already-revoked token is replayed, revokes all active sessions for that user.
 */
export async function rotateRefreshSession(rawToken: string): Promise<{
  rawRefreshToken: string;
  accessToken: string;
  user: { id: string; tenantId: string; name: string; email: string };
  tenant: { id: string; name: string; slug: string };
} | null> {
  const oldHash = hashToken(rawToken);

  return withTransaction(async (client) => {
    const { rows } = await client.query<RefreshTokenRow>(
      `SELECT rt.id, rt.user_id, rt.tenant_id, rt.expires_at, rt.revoked_at,
              u.email, u.name, t.name AS tenant_name, t.slug AS tenant_slug
       FROM refresh_tokens rt
       JOIN users u ON u.id = rt.user_id
       JOIN tenants t ON t.id = rt.tenant_id
       WHERE rt.token_hash = $1
       FOR UPDATE`,
      [oldHash]
    );

    const record = rows[0];
    if (!record) return null;

    if (record.revoked_at) {
      // Reuse detection: revoke all sessions for this user
      await client.query(
        `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
        [record.user_id]
      );
      return null;
    }

    if (new Date(record.expires_at).getTime() <= Date.now()) {
      await client.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = $1`, [
        record.id,
      ]);
      return null;
    }

    const nextRawToken = generateRandomToken();
    const nextHash = hashToken(nextRawToken);
    const nextExpires = new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000);

    const inserted = await client.query<{ id: string }>(
      `INSERT INTO refresh_tokens (user_id, tenant_id, token_hash, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [record.user_id, record.tenant_id, nextHash, nextExpires]
    );

    await client.query(
      `UPDATE refresh_tokens SET revoked_at = NOW(), replaced_by_id = $1 WHERE id = $2`,
      [inserted.rows[0].id, record.id]
    );

    const accessToken = signAccessToken({
      userId: record.user_id,
      tenantId: record.tenant_id,
      tenantSlug: record.tenant_slug,
      email: record.email,
    });

    return {
      rawRefreshToken: nextRawToken,
      accessToken,
      user: {
        id: record.user_id,
        tenantId: record.tenant_id,
        name: record.name,
        email: record.email,
      },
      tenant: {
        id: record.tenant_id,
        name: record.tenant_name,
        slug: record.tenant_slug,
      },
    };
  });
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  await query(
    `UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`,
    [hashToken(rawToken)]
  );
}

export async function revokeAllUserSessions(userId: string): Promise<void> {
  await query(
    `UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
    [userId]
  );
}
