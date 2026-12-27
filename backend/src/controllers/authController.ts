import type { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { sendEmail } from '../services/emailService.js';
import {
  REFRESH_COOKIE_NAME,
  clearRefreshCookie,
  createRefreshSession,
  generateRandomToken,
  hashToken,
  revokeAllUserSessions,
  revokeRefreshToken,
  rotateRefreshSession,
  setRefreshCookie,
  signAccessToken,
} from '../services/tokenService.js';

function slugifyCompany(value: string): string {
  return (
    value
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `org-${Date.now()}`
  );
}

export async function register(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { companyName, companySlug, name, email, password } = req.body as {
      companyName: string;
      companySlug?: string;
      name: string;
      email: string;
      password: string;
    };

    const slug = slugifyCompany(companySlug || companyName);
    const passwordHash = await bcrypt.hash(password, 10);
    const rawVerifyToken = generateRandomToken(24);
    const verifyTokenHash = hashToken(rawVerifyToken);

    const created = await withTransaction(async (client) => {
      const existingTenant = await client.query(
        `SELECT id FROM tenants WHERE slug = $1`,
        [slug]
      );
      if (existingTenant.rows.length > 0) {
        throw new AppError('This company workspace slug is already taken.', 409);
      }

      const tenantRes = await client.query<{ id: string; name: string; slug: string }>(
        `INSERT INTO tenants (name, slug, default_sender_name)
         VALUES ($1, $2, $3)
         RETURNING id, name, slug`,
        [companyName, slug, companyName]
      );
      const tenant = tenantRes.rows[0];

      const userRes = await client.query<{
        id: string;
        tenant_id: string;
        name: string;
        email: string;
      }>(
        `INSERT INTO users (tenant_id, email, password_hash, name, verification_token_hash)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, tenant_id, name, email`,
        [tenant.id, email, passwordHash, name, verifyTokenHash]
      );
      const user = userRes.rows[0];

      await client.query(
        `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id)
         VALUES ($1, $2, 'tenant.registered', 'tenant', $3)`,
        [tenant.id, user.id, tenant.id]
      );

      return { tenant, user };
    });

    const { rawToken } = await createRefreshSession(created.user.id, created.tenant.id);
    setRefreshCookie(res, rawToken);

    const accessToken = signAccessToken({
      userId: created.user.id,
      tenantId: created.tenant.id,
      tenantSlug: created.tenant.slug,
      email: created.user.email,
    });

    const verifyUrl = `${env.CLIENT_URL}/verify-email?token=${rawVerifyToken}`;
    await sendEmail({
      to: created.user.email,
      subject: `Verify your ${created.tenant.name} workspace email`,
      text: `Welcome ${created.user.name}!\nVerify your email: ${verifyUrl}`,
    }).catch((err) => console.warn('[Email warning]', err));

    res.status(201).json({
      accessToken,
      user: {
        id: created.user.id,
        tenantId: created.user.tenant_id,
        name: created.user.name,
        email: created.user.email,
      },
      tenant: created.tenant,
    });
  } catch (err) {
    next(err);
  }
}

interface LoginRow {
  id: string;
  tenant_id: string;
  name: string;
  email: string;
  password_hash: string;
  tenant_name: string;
  tenant_slug: string;
}

export async function login(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { companySlug, email, password } = req.body as {
      companySlug?: string;
      email: string;
      password: string;
    };

    const sql = companySlug
      ? `SELECT u.id, u.tenant_id, u.name, u.email, u.password_hash,
                t.name AS tenant_name, t.slug AS tenant_slug
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
         WHERE u.email = $1 AND t.slug = $2`
      : `SELECT u.id, u.tenant_id, u.name, u.email, u.password_hash,
                t.name AS tenant_name, t.slug AS tenant_slug
         FROM users u
         JOIN tenants t ON t.id = u.tenant_id
         WHERE u.email = $1`;

    const params = companySlug ? [email, companySlug] : [email];
    const { rows } = await query<LoginRow>(sql, params);

    if (rows.length === 0) {
      throw new AppError('Invalid email or password.', 401);
    }

    if (rows.length > 1) {
      throw new AppError(
        'Multiple company workspaces match this email. Enter your Tenant Slug.',
        400
      );
    }

    const found = rows[0];
    const validPassword = await bcrypt.compare(password, found.password_hash);
    if (!validPassword) {
      throw new AppError('Invalid email or password.', 401);
    }

    const { rawToken } = await createRefreshSession(found.id, found.tenant_id);
    setRefreshCookie(res, rawToken);

    const accessToken = signAccessToken({
      userId: found.id,
      tenantId: found.tenant_id,
      tenantSlug: found.tenant_slug,
      email: found.email,
    });

    res.json({
      accessToken,
      user: {
        id: found.id,
        tenantId: found.tenant_id,
        name: found.name,
        email: found.email,
      },
      tenant: {
        id: found.tenant_id,
        name: found.tenant_name,
        slug: found.tenant_slug,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function refresh(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (!rawCookie) {
      throw new AppError('Refresh token missing.', 401);
    }

    const rotated = await rotateRefreshSession(rawCookie);
    if (!rotated) {
      clearRefreshCookie(res);
      throw new AppError('Session expired or revoked. Please log in again.', 401);
    }

    setRefreshCookie(res, rotated.rawRefreshToken);
    res.json({
      accessToken: rotated.accessToken,
      user: rotated.user,
      tenant: rotated.tenant,
    });
  } catch (err) {
    next(err);
  }
}

export async function logout(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    if (rawCookie) {
      await revokeRefreshToken(rawCookie).catch(() => {});
    }
    clearRefreshCookie(res);
    res.json({ message: 'Logged out successfully.' });
  } catch (err) {
    next(err);
  }
}

export async function revokeAll(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) throw new AppError('Authentication required', 401);
    await revokeAllUserSessions(req.auth.userId);
    clearRefreshCookie(res);
    res.json({ message: 'All sessions revoked.' });
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { email, companySlug } = req.body as { email: string; companySlug?: string };

    const sql = companySlug
      ? `SELECT u.id, u.email, u.name
         FROM users u JOIN tenants t ON t.id = u.tenant_id
         WHERE u.email = $1 AND t.slug = $2`
      : `SELECT id, email, name FROM users WHERE email = $1 LIMIT 1`;

    const { rows } = await query<{ id: string; email: string; name: string }>(
      sql,
      companySlug ? [email, companySlug] : [email]
    );

    if (rows[0]) {
      const rawToken = generateRandomToken(24);
      const tokenHash = hashToken(rawToken);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

      await query(
        `UPDATE users SET reset_token_hash = $1, reset_token_expires_at = $2 WHERE id = $3`,
        [tokenHash, expiresAt, rows[0].id]
      );

      const resetUrl = `${env.CLIENT_URL}/reset-password?token=${rawToken}`;
      await sendEmail({
        to: rows[0].email,
        subject: 'Reset your AI Forms password',
        text: `Hi ${rows[0].name},\nReset your password here (valid for 1 hour): ${resetUrl}`,
      }).catch((err) => console.warn('[Email warning]', err));
    }

    // Always return generic 200 to prevent email enumeration
    res.json({ message: 'If that account exists, a reset link has been sent.' });
  } catch (err) {
    next(err);
  }
}

export async function resetPassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token, password } = req.body as { token: string; password: string };
    const tokenHash = hashToken(token);

    const { rows } = await query<{ id: string; reset_token_expires_at: Date }>(
      `SELECT id, reset_token_expires_at FROM users WHERE reset_token_hash = $1`,
      [tokenHash]
    );

    const user = rows[0];
    if (!user || new Date(user.reset_token_expires_at).getTime() <= Date.now()) {
      throw new AppError('Reset token is invalid or expired.', 400);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await query(
      `UPDATE users
       SET password_hash = $1, reset_token_hash = NULL, reset_token_expires_at = NULL
       WHERE id = $2`,
      [passwordHash, user.id]
    );

    await revokeAllUserSessions(user.id);
    res.json({ message: 'Password updated. Please log in again.' });
  } catch (err) {
    next(err);
  }
}

export async function verifyEmail(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token } = req.body as { token: string };
    const tokenHash = hashToken(token);

    const result = await query(
      `UPDATE users
       SET email_verified_at = NOW(), verification_token_hash = NULL
       WHERE verification_token_hash = $1
       RETURNING id`,
      [tokenHash]
    );

    if (result.rows.length === 0) {
      throw new AppError('Verification token is invalid or already used.', 400);
    }

    res.json({ message: 'Email verified successfully.' });
  } catch (err) {
    next(err);
  }
}

export async function getMe(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) throw new AppError('Authentication required', 401);

    const { rows } = await query<{
      id: string;
      tenant_id: string;
      name: string;
      email: string;
      email_verified_at: Date | null;
      tenant_name: string;
      tenant_slug: string;
    }>(
      `SELECT u.id, u.tenant_id, u.name, u.email, u.email_verified_at,
              t.name AS tenant_name, t.slug AS tenant_slug
       FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       WHERE u.id = $1 AND u.tenant_id = $2`,
      [req.auth.userId, req.auth.tenantId]
    );

    if (!rows[0]) {
      throw new AppError('Account not found.', 404);
    }

    const row = rows[0];
    res.json({
      user: {
        id: row.id,
        tenantId: row.tenant_id,
        name: row.name,
        email: row.email,
        emailVerified: Boolean(row.email_verified_at),
      },
      tenant: {
        id: row.tenant_id,
        name: row.tenant_name,
        slug: row.tenant_slug,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function resendVerification(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) throw new AppError('Authentication required', 401);

    const { rows } = await query<{
      id: string;
      email: string;
      name: string;
      email_verified_at: Date | null;
      tenant_name: string;
    }>(
      `SELECT u.id, u.email, u.name, u.email_verified_at, t.name AS tenant_name
       FROM users u
       JOIN tenants t ON t.id = u.tenant_id
       WHERE u.id = $1 AND u.tenant_id = $2`,
      [req.auth.userId, req.auth.tenantId]
    );

    const user = rows[0];
    if (!user) throw new AppError('Account not found.', 404);
    if (user.email_verified_at) {
      res.json({ message: 'Email is already verified.' });
      return;
    }

    const rawToken = generateRandomToken(24);
    const tokenHash = hashToken(rawToken);
    await query(
      `UPDATE users SET verification_token_hash = $1 WHERE id = $2 AND tenant_id = $3`,
      [tokenHash, user.id, req.auth.tenantId]
    );

    const verifyUrl = `${env.CLIENT_URL}/verify-email?token=${rawToken}`;
    await sendEmail({
      to: user.email,
      subject: `Verify your ${user.tenant_name} workspace email`,
      text: `Hi ${user.name},\nVerify your email address: ${verifyUrl}`,
    });

    res.json({ message: 'Verification email sent.' });
  } catch (err) {
    next(err);
  }
}

export async function changePassword(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    if (!req.auth) throw new AppError('Authentication required', 401);
    const { currentPassword, newPassword } = req.body as {
      currentPassword: string;
      newPassword: string;
    };

    const { rows } = await query<{ id: string; password_hash: string }>(
      `SELECT id, password_hash FROM users WHERE id = $1 AND tenant_id = $2`,
      [req.auth.userId, req.auth.tenantId]
    );

    const user = rows[0];
    if (!user) throw new AppError('Account not found.', 404);

    const valid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!valid) throw new AppError('Current password is incorrect.', 400);

    const nextHash = await bcrypt.hash(newPassword, 10);
    await query(`UPDATE users SET password_hash = $1 WHERE id = $2`, [nextHash, user.id]);

    res.json({ message: 'Password changed successfully.' });
  } catch (err) {
    next(err);
  }
}

export async function getInviteInfo(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
    if (!rawToken) throw new AppError('Invite token is required.', 400);

    const tokenHash = hashToken(rawToken);
    const { rows } = await query<{
      email: string;
      expires_at: Date;
      accepted_at: Date | null;
      tenant_name: string;
      tenant_slug: string;
    }>(
      `SELECT i.email, i.expires_at, i.accepted_at, t.name AS tenant_name, t.slug AS tenant_slug
       FROM invites i
       JOIN tenants t ON t.id = i.tenant_id
       WHERE i.token_hash = $1`,
      [tokenHash]
    );

    const inv = rows[0];
    if (!inv || inv.accepted_at || new Date(inv.expires_at).getTime() <= Date.now()) {
      throw new AppError('Invite link is invalid or expired.', 400);
    }

    res.json({
      email: inv.email,
      tenantName: inv.tenant_name,
      tenantSlug: inv.tenant_slug,
    });
  } catch (err) {
    next(err);
  }
}

export async function acceptInvite(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { token, name, password } = req.body as {
      token: string;
      name: string;
      password: string;
    };
    const tokenHash = hashToken(token);
    const passwordHash = await bcrypt.hash(password, 10);

    const joined = await withTransaction(async (client) => {
      const invRes = await client.query<{
        id: string;
        tenant_id: string;
        email: string;
        expires_at: Date;
        accepted_at: Date | null;
        tenant_name: string;
        tenant_slug: string;
      }>(
        `SELECT i.id, i.tenant_id, i.email, i.expires_at, i.accepted_at,
                t.name AS tenant_name, t.slug AS tenant_slug
         FROM invites i
         JOIN tenants t ON t.id = i.tenant_id
         WHERE i.token_hash = $1`,
        [tokenHash]
      );

      const inv = invRes.rows[0];
      if (!inv || inv.accepted_at || new Date(inv.expires_at).getTime() <= Date.now()) {
        throw new AppError('Invite link is invalid or expired.', 400);
      }

      const existing = await client.query(
        `SELECT id FROM users WHERE tenant_id = $1 AND email = $2`,
        [inv.tenant_id, inv.email]
      );
      if (existing.rows.length > 0) {
        throw new AppError('You are already a member of this workspace.', 409);
      }

      const userRes = await client.query<{
        id: string;
        tenant_id: string;
        name: string;
        email: string;
      }>(
        `INSERT INTO users (tenant_id, email, password_hash, name, email_verified_at)
         VALUES ($1, $2, $3, $4, NOW())
         RETURNING id, tenant_id, name, email`,
        [inv.tenant_id, inv.email, passwordHash, name]
      );
      const user = userRes.rows[0];

      await client.query(`UPDATE invites SET accepted_at = NOW() WHERE id = $1`, [inv.id]);
      await client.query(
        `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id)
         VALUES ($1, $2, 'team.invite_accepted', 'user', $2)`,
        [inv.tenant_id, user.id]
      );

      return {
        user,
        tenant: { id: inv.tenant_id, name: inv.tenant_name, slug: inv.tenant_slug },
      };
    });

    const { rawToken } = await createRefreshSession(joined.user.id, joined.tenant.id);
    setRefreshCookie(res, rawToken);
    const accessToken = signAccessToken({
      userId: joined.user.id,
      tenantId: joined.tenant.id,
      tenantSlug: joined.tenant.slug,
      email: joined.user.email,
    });

    res.status(201).json({
      accessToken,
      user: { ...joined.user, emailVerified: true },
      tenant: joined.tenant,
    });
  } catch (err) {
    next(err);
  }
}
