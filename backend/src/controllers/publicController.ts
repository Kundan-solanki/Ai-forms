import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { query, withTransaction } from '../config/db.js';
import { validateSubmissionAnswers } from '../lib/formValidation.js';
import { AppError } from '../middleware/errorHandler.js';
import { uploadRespondentFileBuffer } from '../services/cloudinaryService.js';
import {
  sendOtpEmail,
  sendSubmissionConfirmationEmail,
  sendTeamNotificationEmail,
} from '../services/emailService.js';
import { hashToken } from '../services/tokenService.js';
import { enqueueSubmissionJobs } from '../services/webhookWorker.js';
import type { FormSchemaDocument } from '../types/forms.js';

interface PublicFormRow {
  id: string;
  tenant_id: string;
  name: string;
  title: string;
  description: string;
  hero_bg_url: string;
  page_bg_url: string;
  slug: string;
  status: string;
  visibility: 'public' | 'private';
  access_config: {
    mode?: 'key' | 'respondent_id' | 'email_otp';
    accessKey?: string;
    allowedIds?: string[];
    allowedEmails?: string[];
  };
  settings: {
    openAt?: string | null;
    closeAt?: string | null;
    responseLimit?: number | null;
    onePerEmail?: boolean;
    closedMessage?: string;
    successMessage?: string;
    redirectUrl?: string;
    sendConfirmationEmail?: boolean;
    notifyEmails?: string[];
    captchaEnabled?: boolean;
    captchaProvider?: 'turnstile' | 'recaptcha';
    captchaSiteKey?: string;
    slackWebhookUrl?: string;
    googleSheetWebhookUrl?: string;
  };
  current_version_id: string;
  schema: FormSchemaDocument;
}

interface RespondentSessionPayload {
  formId: string;
  respondentKey: string;
  email?: string;
}

async function findPublishedFormBySlug(slug: string): Promise<PublicFormRow> {
  const { rows } = await query<PublicFormRow>(
    `SELECT f.id, f.tenant_id, f.name, f.title, f.description, f.hero_bg_url, f.page_bg_url,
            f.slug, f.status, f.visibility, f.access_config, f.settings,
            f.current_version_id, fv.schema
     FROM forms f
     JOIN form_versions fv ON fv.id = f.current_version_id
     WHERE f.slug = $1 AND f.status = 'published' AND fv.is_published = TRUE`,
    [slug]
  );

  const form = rows[0];
  if (!form) throw new AppError('Form not found or not published.', 404);

  const now = Date.now();
  if (form.settings?.openAt && new Date(form.settings.openAt).getTime() > now) {
    throw new AppError(
      form.settings.closedMessage || 'This form is not open yet.',
      403
    );
  }
  if (form.settings?.closeAt && new Date(form.settings.closeAt).getTime() < now) {
    throw new AppError(
      form.settings.closedMessage || 'This form is now closed.',
      403
    );
  }

  return form;
}

function readRespondentToken(req: Request, formId: string): RespondentSessionPayload | null {
  const token = req.headers['x-respondent-token'];
  if (typeof token !== 'string' || !token.trim()) return null;

  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as RespondentSessionPayload;
    if (decoded.formId !== formId) return null;
    return decoded;
  } catch {
    return null;
  }
}

function signRespondentToken(payload: RespondentSessionPayload): string {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, { expiresIn: '2h' });
}

export async function getPublicForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const form = await findPublishedFormBySlug(String(req.params.slug));

    if (form.visibility === 'private') {
      const session = readRespondentToken(req, form.id);
      if (!session) {
        res.json({
          id: form.id,
          title: form.title,
          description: form.description,
          heroBgUrl: form.hero_bg_url,
          pageBgUrl: form.page_bg_url,
          visibility: 'private',
          accessMode: form.access_config?.mode || 'key',
          locked: true,
        });
        return;
      }

      const draftRes = await query<{ answers: Record<string, unknown> }>(
        `SELECT answers FROM drafts WHERE form_id = $1 AND respondent_key = $2`,
        [form.id, session.respondentKey]
      );

      res.json({
        id: form.id,
        versionId: form.current_version_id,
        title: form.title,
        description: form.description,
        heroBgUrl: form.hero_bg_url,
        pageBgUrl: form.page_bg_url,
        visibility: 'private',
        locked: false,
        respondentEmail: session.email || null,
        captcha: {
          enabled: Boolean(form.settings?.captchaEnabled),
          provider: form.settings?.captchaProvider || 'turnstile',
          siteKey: form.settings?.captchaSiteKey || '',
        },
        schema: form.schema,
        draftAnswers: draftRes.rows[0]?.answers || null,
      });
      return;
    }

    res.json({
      id: form.id,
      versionId: form.current_version_id,
      title: form.title,
      description: form.description,
      heroBgUrl: form.hero_bg_url,
      pageBgUrl: form.page_bg_url,
      visibility: 'public',
      locked: false,
      captcha: {
        enabled: Boolean(form.settings?.captchaEnabled),
        provider: form.settings?.captchaProvider || 'turnstile',
        siteKey: form.settings?.captchaSiteKey || '',
      },
      schema: form.schema,
    });
  } catch (err) {
    next(err);
  }
}

export async function verifyPrivateAccess(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const form = await findPublishedFormBySlug(String(req.params.slug));
    if (form.visibility !== 'private') {
      throw new AppError('Form is public.', 400);
    }

    const mode = form.access_config?.mode || 'key';
    const { accessKey, respondentId } = req.body as {
      accessKey?: string;
      respondentId?: string;
    };

    if (mode === 'key') {
      const expected = form.access_config?.accessKey || '';
      if (!accessKey || accessKey !== expected) {
        throw new AppError('Invalid access key.', 403);
      }
      const token = signRespondentToken({
        formId: form.id,
        respondentKey: `key:${hashToken(accessKey).slice(0, 16)}`,
      });
      res.json({ respondentToken: token });
      return;
    }

    if (mode === 'respondent_id') {
      const allowed = form.access_config?.allowedIds || [];
      if (!respondentId || !allowed.includes(respondentId)) {
        throw new AppError('Respondent ID is not authorized.', 403);
      }
      const token = signRespondentToken({
        formId: form.id,
        respondentKey: `id:${respondentId}`,
      });
      res.json({ respondentToken: token });
      return;
    }

    throw new AppError('This form requires email OTP verification.', 400);
  } catch (err) {
    next(err);
  }
}

export async function requestOtp(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const form = await findPublishedFormBySlug(String(req.params.slug));
    const { email } = req.body as { email: string };

    const allowedEmails = form.access_config?.allowedEmails || [];
    if (allowedEmails.length > 0 && !allowedEmails.map((e) => e.toLowerCase()).includes(email)) {
      throw new AppError('This email is not on the allow-list for this form.', 403);
    }

    const existing = await query<{
      last_sent_at: Date;
      locked_until: Date | null;
    }>(
      `SELECT last_sent_at, locked_until FROM otp_challenges WHERE form_id = $1 AND email = $2`,
      [form.id, email]
    );

    const prev = existing.rows[0];
    if (prev?.locked_until && new Date(prev.locked_until).getTime() > Date.now()) {
      throw new AppError('Too many failed OTP attempts. Try again later.', 429);
    }
    if (prev && Date.now() - new Date(prev.last_sent_at).getTime() < 60 * 1000) {
      throw new AppError('Please wait 60 seconds before requesting another code.', 429);
    }

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = hashToken(code);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await query(
      `INSERT INTO otp_challenges (form_id, email, code_hash, expires_at, attempts, locked_until, last_sent_at)
       VALUES ($1, $2, $3, $4, 0, NULL, NOW())
       ON CONFLICT (form_id, email)
       DO UPDATE SET code_hash = $3, expires_at = $4, attempts = 0, locked_until = NULL, last_sent_at = NOW()`,
      [form.id, email, codeHash, expiresAt]
    );

    await sendOtpEmail(email, form.title, code);
    res.json({ message: 'Verification code sent to your email.' });
  } catch (err) {
    next(err);
  }
}

export async function verifyOtp(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const form = await findPublishedFormBySlug(String(req.params.slug));
    const { email, code } = req.body as { email: string; code: string };

    const { rows } = await query<{
      id: string;
      code_hash: string;
      expires_at: Date;
      attempts: number;
      locked_until: Date | null;
    }>(
      `SELECT id, code_hash, expires_at, attempts, locked_until
       FROM otp_challenges WHERE form_id = $1 AND email = $2`,
      [form.id, email]
    );

    const challenge = rows[0];
    if (!challenge) throw new AppError('No active verification code found.', 400);

    if (challenge.locked_until && new Date(challenge.locked_until).getTime() > Date.now()) {
      throw new AppError('Too many invalid attempts. Please wait 15 minutes.', 429);
    }
    if (new Date(challenge.expires_at).getTime() <= Date.now()) {
      throw new AppError('Verification code expired. Request a new one.', 400);
    }

    if (hashToken(code) !== challenge.code_hash) {
      const nextAttempts = challenge.attempts + 1;
      const lockUntil =
        nextAttempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : null;
      await query(
        `UPDATE otp_challenges SET attempts = $1, locked_until = $2 WHERE id = $3`,
        [nextAttempts, lockUntil, challenge.id]
      );
      throw new AppError(
        lockUntil
          ? 'Max attempts reached. Locked for 15 minutes.'
          : `Invalid code (${5 - nextAttempts} attempts left).`,
        401
      );
    }

    await query(`DELETE FROM otp_challenges WHERE id = $1`, [challenge.id]);

    const respondentToken = signRespondentToken({
      formId: form.id,
      respondentKey: `email:${email}`,
      email,
    });
    res.json({ respondentToken });
  } catch (err) {
    next(err);
  }
}

export async function savePrivateDraft(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const form = await findPublishedFormBySlug(String(req.params.slug));
    const session = readRespondentToken(req, form.id);
    if (!session) throw new AppError('Valid respondent access token required.', 401);

    const { answers } = req.body as { answers: Record<string, unknown> };

    await query(
      `INSERT INTO drafts (tenant_id, form_id, respondent_key, answers, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       ON CONFLICT (form_id, respondent_key)
       DO UPDATE SET answers = $4::jsonb, updated_at = NOW()`,
      [form.tenant_id, form.id, session.respondentKey, JSON.stringify(answers)]
    );

    res.json({ saved: true });
  } catch (err) {
    next(err);
  }
}

export async function submitPublicForm(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const form = await findPublishedFormBySlug(String(req.params.slug));
    const { answers, respondentEmail, captchaToken, _hp } = req.body as {
      answers: Record<string, unknown>;
      respondentEmail?: string;
      captchaToken?: string;
      _hp?: string;
    };

    // Honeypot trap
    if (_hp && _hp.trim().length > 0) {
      res.status(200).json({ submitted: true });
      return;
    }

    // Optional CAPTCHA verification when enabled on form settings
    if (form.settings?.captchaEnabled) {
      if (!captchaToken || !captchaToken.trim()) {
        throw new AppError('Please complete the CAPTCHA verification check.', 400);
      }
      const provider = form.settings.captchaProvider || 'turnstile';
      const secret =
        provider === 'recaptcha' ? env.RECAPTCHA_SECRET_KEY : env.TURNSTILE_SECRET_KEY;

      if (secret) {
        const verifyUrl =
          provider === 'recaptcha'
            ? 'https://www.google.com/recaptcha/api/siteverify'
            : 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
        const bodyParams = new URLSearchParams({ secret, response: captchaToken });
        const captchaRes = await fetch(verifyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: bodyParams.toString(),
        });
        const captchaJson = (await captchaRes.json().catch(() => ({}))) as { success?: boolean };
        if (!captchaJson.success) {
          throw new AppError('CAPTCHA verification failed. Please retry.', 403);
        }
      }
    }

    let respondentKey: string | null = null;
    let verifiedEmail = respondentEmail;

    if (form.visibility === 'private') {
      const session = readRespondentToken(req, form.id);
      if (!session) {
        throw new AppError('Access verification required before submitting.', 401);
      }
      respondentKey = session.respondentKey;
      if (session.email) verifiedEmail = session.email;
    }

    // Authoritative server-side Zod validation
    const validation = validateSubmissionAnswers(form.schema, answers);
    if (!validation.valid) {
      const firstErr = Object.values(validation.errors)[0] || 'Validation failed.';
      throw new AppError(firstErr, 400, validation.errors);
    }

    // Extract email from answers if respondentEmail wasn't sent explicitly
    if (!verifiedEmail) {
      const emailNode = form.schema.nodes.find((n) => n.type === 'email');
      const emailKey = emailNode?.data.key;
      if (emailKey && typeof validation.sanitized[emailKey] === 'string') {
        verifiedEmail = String(validation.sanitized[emailKey]).toLowerCase();
      }
    }

    const entryId = await withTransaction(async (client) => {
      if (form.settings?.responseLimit) {
        const countRes = await client.query<{ total: number }>(
          `SELECT COUNT(*)::int AS total FROM entries WHERE form_id = $1`,
          [form.id]
        );
        if ((countRes.rows[0]?.total || 0) >= form.settings.responseLimit) {
          throw new AppError(
            form.settings.closedMessage || 'This form has reached its response limit.',
            403
          );
        }
      }

      if (form.settings?.onePerEmail && verifiedEmail) {
        const dupRes = await client.query(
          `SELECT id FROM entries WHERE form_id = $1 AND respondent_email = $2 LIMIT 1`,
          [form.id, verifiedEmail]
        );
        if (dupRes.rows.length > 0) {
          throw new AppError('A response from this email has already been submitted.', 409);
        }
      }

      let contactId: string | null = null;
      if (verifiedEmail) {
        const phoneNode = form.schema.nodes.find((n) => n.type === 'phone');
        const phoneKey = phoneNode?.data?.key;
        const phoneVal =
          phoneKey && typeof validation.sanitized[phoneKey] === 'string'
            ? String(validation.sanitized[phoneKey]).trim()
            : null;

        const nameNode = form.schema.nodes.find(
          (n) =>
            n.type === 'short_text' &&
            String(n.data?.key || n.data?.label || '')
              .toLowerCase()
              .includes('name')
        );
        const nameKey = nameNode?.data?.key;
        const nameVal =
          nameKey && typeof validation.sanitized[nameKey] === 'string'
            ? String(validation.sanitized[nameKey]).trim()
            : null;

        const contactRes = await client.query<{ id: string }>(
          `INSERT INTO contacts (tenant_id, email, name, phone, source_form_id, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           ON CONFLICT (tenant_id, email)
           DO UPDATE SET
             name = COALESCE(NULLIF($3, ''), contacts.name),
             phone = COALESCE(NULLIF($4, ''), contacts.phone),
             last_seen_at = NOW()
           RETURNING id`,
          [form.tenant_id, verifiedEmail, nameVal, phoneVal, form.id]
        );
        contactId = contactRes.rows[0].id;
      }

      const inserted = await client.query<{ id: string }>(
        `INSERT INTO entries
           (tenant_id, form_id, form_version_id, answers, respondent_email, contact_id, meta)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb)
         RETURNING id`,
        [
          form.tenant_id,
          form.id,
          form.current_version_id,
          JSON.stringify(validation.sanitized),
          verifiedEmail || null,
          contactId,
          JSON.stringify({ userAgent: req.headers['user-agent'] || '' }),
        ]
      );

      if (respondentKey) {
        await client.query(
          `DELETE FROM drafts WHERE form_id = $1 AND respondent_key = $2`,
          [form.id, respondentKey]
        );
      }

      return inserted.rows[0].id;
    });

    res.status(201).json({
      submitted: true,
      entryId,
      successMessage: form.settings?.successMessage || 'Thank you! Your response has been recorded.',
      redirectUrl: form.settings?.redirectUrl || null,
    });

    // Fire confirmation & team notification emails asynchronously
    const tenantMetaRes = await query<{ default_sender_name: string | null }>(
      `SELECT default_sender_name FROM tenants WHERE id = $1`,
      [form.tenant_id]
    ).catch(() => ({ rows: [] as Array<{ default_sender_name: string | null }> }));
    const senderName = tenantMetaRes.rows[0]?.default_sender_name || 'AI Forms';

    if (verifiedEmail && form.settings?.sendConfirmationEmail !== false) {
      sendSubmissionConfirmationEmail({
        to: verifiedEmail,
        formTitle: form.title,
        successMessage: form.settings?.successMessage,
        senderName,
      }).catch((err) => console.warn('[Confirmation email warning]', err));
    }

    const notifyList = Array.isArray(form.settings?.notifyEmails)
      ? form.settings.notifyEmails.filter(Boolean)
      : [];
    if (notifyList.length > 0) {
      sendTeamNotificationEmail({
        recipients: notifyList,
        formTitle: form.title,
        entryId,
        respondentEmail: verifiedEmail,
        senderName,
      }).catch((err) => console.warn('[Team notify email warning]', err));
    }

    enqueueSubmissionJobs({
      tenantId: form.tenant_id,
      formId: form.id,
      formName: form.name,
      entryId,
      answers: validation.sanitized,
      respondentEmail: verifiedEmail || null,
      settings: form.settings as Record<string, unknown>,
    }).catch((err) => console.warn('[Webhook queue warning]', err));
  } catch (err) {
    next(err);
  }
}

export async function uploadPublicFormFile(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const form = await findPublishedFormBySlug(String(req.params.slug));
    if (form.visibility === 'private') {
      const session = readRespondentToken(req, form.id);
      if (!session) {
        throw new AppError('Access verification required before uploading files.', 401);
      }
    }

    if (!req.file) {
      throw new AppError('File is required.', 400);
    }

    const fieldKey = typeof req.body?.fieldKey === 'string' ? req.body.fieldKey : '';
    const fieldNode = fieldKey
      ? form.schema.nodes.find((n) => n.data?.key === fieldKey && n.type === 'file_upload')
      : undefined;

    const uploaded = await uploadRespondentFileBuffer({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      originalName: req.file.originalname,
      folder: `${form.tenant_id}/submissions/${form.id}`,
      allowedTypes: fieldNode?.data?.validation?.allowedTypes,
      maxSizeMb: fieldNode?.data?.validation?.maxSizeMb,
    });

    res.status(201).json(uploaded);
  } catch (err) {
    next(err);
  }
}

export async function recordPublicEvent(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { formId, sessionId, type, nodeId, meta } = req.body as {
      formId: string;
      sessionId: string;
      type: string;
      nodeId?: string;
      meta?: Record<string, unknown>;
    };

    const formRes = await query<{ tenant_id: string }>(
      `SELECT tenant_id FROM forms WHERE id = $1 AND status = 'published'`,
      [formId]
    );
    if (!formRes.rows[0]) {
      res.status(202).json({ recorded: false });
      return;
    }

    await query(
      `INSERT INTO form_events (tenant_id, form_id, session_id, type, node_id, meta)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        formRes.rows[0].tenant_id,
        formId,
        sessionId,
        type,
        nodeId || null,
        JSON.stringify(meta || {}),
      ]
    );

    res.status(202).json({ recorded: true });
  } catch (err) {
    next(err);
  }
}
