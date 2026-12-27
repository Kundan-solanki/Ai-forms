import type { NextFunction, Request, Response } from 'express';
import { tenantQuery, withTransaction } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';

export async function listContacts(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const tag = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';

    const conditions = ['c.tenant_id = $1'];
    const params: unknown[] = [];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(
        `(c.email ILIKE $${params.length + 1} OR COALESCE(c.name, '') ILIKE $${params.length + 1} OR COALESCE(c.phone, '') ILIKE $${params.length + 1})`
      );
    }
    if (tag && tag !== 'all') {
      params.push(tag);
      conditions.push(`$${params.length + 1} = ANY(c.tags)`);
    }

    const { rows } = await tenantQuery(
      tenantId,
      `SELECT c.id, c.email, c.name, c.phone, c.tags, c.notes,
              c.source_form_id, f.name AS source_form_name,
              c.first_seen_at, c.last_seen_at,
              COUNT(e.id)::int AS entry_count
       FROM contacts c
       LEFT JOIN forms f ON f.id = c.source_form_id
       LEFT JOIN entries e ON e.contact_id = c.id
       WHERE ${conditions.join(' AND ')}
       GROUP BY c.id, f.name
       ORDER BY c.last_seen_at DESC`,
      params
    );

    res.json({ contacts: rows });
  } catch (err) {
    next(err);
  }
}

export async function upsertContact(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const { email, name, phone, tags, notes } = req.body as {
      email: string;
      name?: string;
      phone?: string;
      tags?: string[];
      notes?: string;
    };

    const { rows } = await tenantQuery(
      tenantId,
      `INSERT INTO contacts (tenant_id, email, name, phone, tags, notes, last_seen_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW())
       ON CONFLICT (tenant_id, email)
       DO UPDATE SET
         name = COALESCE(NULLIF($3, ''), contacts.name),
         phone = COALESCE(NULLIF($4, ''), contacts.phone),
         tags = CASE WHEN array_length($5::text[], 1) > 0 THEN $5 ELSE contacts.tags END,
         notes = COALESCE(NULLIF($6, ''), contacts.notes),
         last_seen_at = NOW()
       RETURNING id, email, name, phone, tags, notes, first_seen_at, last_seen_at`,
      [email, name || null, phone || null, tags || [], notes || '']
    );

    res.status(201).json({ contact: rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function getContactDetail(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const contactId = String(req.params.id);

    const contactRes = await tenantQuery(
      tenantId,
      `SELECT c.id, c.email, c.name, c.phone, c.tags, c.notes,
              c.source_form_id, f.name AS source_form_name,
              c.first_seen_at, c.last_seen_at
       FROM contacts c
       LEFT JOIN forms f ON f.id = c.source_form_id
       WHERE c.tenant_id = $1 AND c.id = $2`,
      [contactId]
    );

    const contact = contactRes.rows[0];
    if (!contact) throw new AppError('Contact not found.', 404);

    const timelineRes = await tenantQuery(
      tenantId,
      `SELECT e.id, e.form_id, f.name AS form_name, e.status, e.tags, e.submitted_at, e.answers
       FROM entries e
       JOIN forms f ON f.id = e.form_id
       WHERE e.tenant_id = $1 AND e.contact_id = $2
       ORDER BY e.submitted_at DESC`,
      [contactId]
    );

    res.json({ contact, timeline: timelineRes.rows });
  } catch (err) {
    next(err);
  }
}

export async function updateContact(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const contactId = String(req.params.id);
    const { name, phone, tags, notes } = req.body as {
      name?: string | null;
      phone?: string | null;
      tags?: string[];
      notes?: string;
    };

    const sets: string[] = [];
    const params: unknown[] = [];

    if (name !== undefined) {
      params.push(name);
      sets.push(`name = $${params.length + 1}`);
    }
    if (phone !== undefined) {
      params.push(phone);
      sets.push(`phone = $${params.length + 1}`);
    }
    if (tags !== undefined) {
      params.push(tags);
      sets.push(`tags = $${params.length + 1}`);
    }
    if (notes !== undefined) {
      params.push(notes);
      sets.push(`notes = $${params.length + 1}`);
    }

    if (sets.length === 0) throw new AppError('No contact fields to update.', 400);

    params.push(contactId);
    const { rows } = await tenantQuery(
      tenantId,
      `UPDATE contacts SET ${sets.join(', ')}
       WHERE tenant_id = $1 AND id = $${params.length + 1}
       RETURNING id, email, name, phone, tags, notes, first_seen_at, last_seen_at`,
      params
    );
    if (!rows[0]) throw new AppError('Contact not found.', 404);
    res.json({ contact: rows[0] });
  } catch (err) {
    next(err);
  }
}

export async function deleteContact(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const contactId = String(req.params.id);
    const { rows } = await tenantQuery(
      tenantId,
      `DELETE FROM contacts WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [contactId]
    );
    if (!rows[0]) throw new AppError('Contact not found.', 404);
    res.json({ message: 'Contact deleted.' });
  } catch (err) {
    next(err);
  }
}

export async function mergeContacts(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const { primaryId, duplicateIds } = req.body as {
      primaryId: string;
      duplicateIds: string[];
    };

    const filteredDupIds = duplicateIds.filter((id) => id !== primaryId);
    if (filteredDupIds.length === 0) {
      throw new AppError('Select at least one duplicate contact to merge.', 400);
    }

    const merged = await withTransaction(async (client) => {
      const primaryRes = await client.query<{
        id: string;
        name: string | null;
        phone: string | null;
        tags: string[];
        notes: string;
      }>(
        `SELECT id, name, phone, tags, notes FROM contacts WHERE tenant_id = $1 AND id = $2`,
        [tenantId, primaryId]
      );
      const primary = primaryRes.rows[0];
      if (!primary) throw new AppError('Primary contact not found.', 404);

      const dupRes = await client.query<{
        id: string;
        name: string | null;
        phone: string | null;
        tags: string[];
        notes: string;
      }>(
        `SELECT id, name, phone, tags, notes FROM contacts
         WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, filteredDupIds]
      );
      if (dupRes.rows.length === 0) throw new AppError('Duplicate contacts not found.', 404);

      const mergedTags = new Set<string>(primary.tags || []);
      let nextName = primary.name;
      let nextPhone = primary.phone;
      const notesList = primary.notes ? [primary.notes] : [];

      for (const d of dupRes.rows) {
        if (!nextName && d.name) nextName = d.name;
        if (!nextPhone && d.phone) nextPhone = d.phone;
        for (const t of d.tags || []) mergedTags.add(t);
        if (d.notes) notesList.push(d.notes);
      }

      await client.query(
        `UPDATE entries SET contact_id = $1 WHERE tenant_id = $2 AND contact_id = ANY($3::uuid[])`,
        [primaryId, tenantId, filteredDupIds]
      );

      const updated = await client.query(
        `UPDATE contacts
         SET name = $1, phone = $2, tags = $3, notes = $4, last_seen_at = NOW()
         WHERE tenant_id = $5 AND id = $6
         RETURNING id, email, name, phone, tags, notes, first_seen_at, last_seen_at`,
        [
          nextName,
          nextPhone,
          Array.from(mergedTags),
          notesList.join('\n---\n'),
          tenantId,
          primaryId,
        ]
      );

      await client.query(
        `DELETE FROM contacts WHERE tenant_id = $1 AND id = ANY($2::uuid[])`,
        [tenantId, filteredDupIds]
      );

      return updated.rows[0];
    });

    res.json({ contact: merged, mergedCount: filteredDupIds.length });
  } catch (err) {
    next(err);
  }
}

export async function importContacts(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const { contacts } = req.body as {
      contacts: Array<{
        email: string;
        name?: string;
        phone?: string;
        tags?: string[];
        notes?: string;
      }>;
    };

    let importedCount = 0;
    await withTransaction(async (client) => {
      for (const c of contacts) {
        await client.query(
          `INSERT INTO contacts (tenant_id, email, name, phone, tags, notes, last_seen_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (tenant_id, email)
           DO UPDATE SET
             name = COALESCE(NULLIF($3, ''), contacts.name),
             phone = COALESCE(NULLIF($4, ''), contacts.phone),
             last_seen_at = NOW()`,
          [tenantId, c.email, c.name || null, c.phone || null, c.tags || [], c.notes || '']
        );
        importedCount++;
      }
    });

    res.status(201).json({ importedCount });
  } catch (err) {
    next(err);
  }
}
