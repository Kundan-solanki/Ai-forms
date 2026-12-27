import type { NextFunction, Request, Response } from 'express';
import { query, tenantQuery } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';
import { sendEmail } from '../services/emailService.js';
import { generateRandomToken, hashToken, revokeAllUserSessions } from '../services/tokenService.js';

export async function listTeamMembers(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;

    const [membersRes, invitesRes] = await Promise.all([
      tenantQuery(
        tenantId,
        `SELECT id, name, email, status, email_verified_at, created_at
         FROM users
         WHERE tenant_id = $1
         ORDER BY created_at ASC`,
        []
      ),
      tenantQuery(
        tenantId,
        `SELECT id, email, expires_at, accepted_at, created_at
         FROM invites
         WHERE tenant_id = $1 AND accepted_at IS NULL
         ORDER BY created_at DESC`,
        []
      ),
    ]);

    res.json({
      members: membersRes.rows,
      invites: invitesRes.rows,
    });
  } catch (err) {
    next(err);
  }
}

export async function sendTeamInvite(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const { email } = req.body as { email: string };

    const existingUser = await tenantQuery(
      tenantId,
      `SELECT id FROM users WHERE tenant_id = $1 AND email = $2`,
      [email]
    );
    if (existingUser.rows.length > 0) {
      throw new AppError('A member with this email is already in your workspace.', 409);
    }

    const rawToken = generateRandomToken(24);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const { rows } = await tenantQuery(
      tenantId,
      `INSERT INTO invites (tenant_id, email, token_hash, expires_at, accepted_at)
       VALUES ($1, $2, $3, $4, NULL)
       ON CONFLICT (tenant_id, email)
       DO UPDATE SET token_hash = $3, expires_at = $4, accepted_at = NULL, created_at = NOW()
       RETURNING id, email, expires_at, created_at`,
      [email, tokenHash, expiresAt]
    );

    const tenantRes = await query<{ name: string }>(
      `SELECT name FROM tenants WHERE id = $1`,
      [tenantId]
    );
    const workspaceName = tenantRes.rows[0]?.name || 'AI Forms';
    const inviteUrl = `${env.CLIENT_URL}/accept-invite?token=${rawToken}`;

    await sendEmail({
      to: email,
      subject: `You're invited to join ${workspaceName} on AI Forms`,
      text: `You have been invited to collaborate in the "${workspaceName}" workspace.\nAccept your invitation here (valid 7 days): ${inviteUrl}`,
    }).catch((err) => console.warn('[Invite email warning]', err));

    await tenantQuery(
      tenantId,
      `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id, meta)
       VALUES ($1, $2, 'team.invited', 'invite', $3, $4::jsonb)`,
      [userId, rows[0].id, JSON.stringify({ email })]
    ).catch(() => {});

    res.status(201).json({
      invite: rows[0],
      inviteUrl,
    });
  } catch (err) {
    next(err);
  }
}

export async function revokeTeamInvite(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const inviteId = String(req.params.id);

    const { rows } = await tenantQuery<{ email: string }>(
      tenantId,
      `DELETE FROM invites WHERE tenant_id = $1 AND id = $2 RETURNING email`,
      [inviteId]
    );
    if (!rows[0]) throw new AppError('Invite not found.', 404);

    await tenantQuery(
      tenantId,
      `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id, meta)
       VALUES ($1, $2, 'team.invite_revoked', 'invite', $3, $4::jsonb)`,
      [userId, inviteId, JSON.stringify({ email: rows[0].email })]
    ).catch(() => {});

    res.json({ message: 'Invite revoked.' });
  } catch (err) {
    next(err);
  }
}

export async function resendTeamInvite(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId } = req.auth!;
    const inviteId = String(req.params.id);
    const rawToken = generateRandomToken(24);
    const tokenHash = hashToken(rawToken);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const { rows } = await tenantQuery<{ id: string; email: string }>(
      tenantId,
      `UPDATE invites SET token_hash = $2, expires_at = $3
       WHERE tenant_id = $1 AND id = $4 AND accepted_at IS NULL
       RETURNING id, email`,
      [tokenHash, expiresAt, inviteId]
    );
    if (!rows[0]) throw new AppError('Pending invite not found.', 404);

    const inviteUrl = `${env.CLIENT_URL}/accept-invite?token=${rawToken}`;
    await sendEmail({
      to: rows[0].email,
      subject: 'Reminder: Your AI Forms workspace invite',
      text: `Accept your workspace invitation here (valid 7 days): ${inviteUrl}`,
    }).catch(() => {});

    res.json({ message: 'Invite resent.', inviteUrl });
  } catch (err) {
    next(err);
  }
}

export async function removeTeamMember(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const targetId = String(req.params.id);

    if (targetId === userId) {
      throw new AppError('You cannot remove yourself. Use Settings → Delete Account instead.', 400);
    }

    const countRes = await tenantQuery<{ total: number }>(
      tenantId,
      `SELECT COUNT(*)::int AS total FROM users WHERE tenant_id = $1`,
      []
    );
    if ((countRes.rows[0]?.total || 0) <= 1) {
      throw new AppError('Workspace must keep at least one active member.', 400);
    }

    await revokeAllUserSessions(targetId).catch(() => {});
    const { rows } = await tenantQuery<{ email: string }>(
      tenantId,
      `DELETE FROM users WHERE tenant_id = $1 AND id = $2 RETURNING email`,
      [targetId]
    );
    if (!rows[0]) throw new AppError('Member not found.', 404);

    await tenantQuery(
      tenantId,
      `INSERT INTO activity_log (tenant_id, user_id, action, entity, entity_id, meta)
       VALUES ($1, $2, 'team.member_removed', 'user', $3, $4::jsonb)`,
      [userId, targetId, JSON.stringify({ email: rows[0].email })]
    ).catch(() => {});

    res.json({ message: 'Member removed.' });
  } catch (err) {
    next(err);
  }
}

export async function listActivityLog(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const { rows } = await tenantQuery(
      tenantId,
      `SELECT a.id, a.action, a.entity, a.entity_id, a.meta, a.ts,
              COALESCE(u.name, 'System / API') AS actor_name
       FROM activity_log a
       LEFT JOIN users u ON u.id = a.user_id
       WHERE a.tenant_id = $1
       ORDER BY a.ts DESC
       LIMIT 60`,
      []
    );
    res.json({ activity: rows });
  } catch (err) {
    next(err);
  }
}
