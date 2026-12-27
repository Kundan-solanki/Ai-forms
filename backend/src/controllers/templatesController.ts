import type { NextFunction, Request, Response } from 'express';
import { query, tenantQuery, withTransaction } from '../config/db.js';
import { AppError } from '../middleware/errorHandler.js';
import { compileFlatSpecToSchema, type AiFlatFormSpec } from '../services/ai/formCompiler.js';
import type { FormSchemaDocument } from '../types/forms.js';

interface BuiltinTemplateDef {
  id: string;
  name: string;
  category: string;
  spec: AiFlatFormSpec;
}

const BUILTIN_TEMPLATE_DEFS: BuiltinTemplateDef[] = [
  {
    id: 'tpl_builtin_feedback',
    name: 'Customer Feedback',
    category: 'feedback',
    spec: {
      title: 'Customer Feedback',
      description: 'Tell us how we did so we can improve your experience.',
      submitLabel: 'Send Feedback',
      fields: [
        { key: 'name', type: 'short_text', label: 'Your Name', required: false, options: [] },
        { key: 'email', type: 'email', label: 'Email Address', required: false, options: [] },
        { key: 'satisfaction', type: 'rating', label: 'Overall Rating', required: true, options: [], validation: { min: 1, max: 5 } },
        { key: 'nps', type: 'nps', label: 'How likely are you to recommend us?', required: true, options: [], validation: { min: 0, max: 10 } },
        { key: 'comments', type: 'long_text', label: 'What could we do better?', required: false, options: [] },
      ],
    },
  },
  {
    id: 'tpl_builtin_lead',
    name: 'B2B Lead Capture',
    category: 'lead_capture',
    spec: {
      title: 'Request a Demo',
      description: 'Share your details and our team will reach out within 24 hours.',
      submitLabel: 'Book Demo',
      fields: [
        { key: 'full_name', type: 'short_text', label: 'Full Name', required: true, options: [] },
        { key: 'work_email', type: 'email', label: 'Work Email', required: true, options: [] },
        { key: 'company_size', type: 'dropdown', label: 'Team Size', required: true, options: ['1-10', '11-50', '51-200', '200+'] },
        { key: 'use_case', type: 'long_text', label: 'What are you looking to build?', required: false, options: [] },
      ],
    },
  },
  {
    id: 'tpl_builtin_event',
    name: 'Event Registration',
    category: 'event',
    spec: {
      title: 'Event Registration',
      description: 'Reserve your seat and choose your session preferences.',
      submitLabel: 'Complete Registration',
      fields: [
        { key: 'attendee_name', type: 'short_text', label: 'Attendee Name', required: true, options: [] },
        { key: 'email', type: 'email', label: 'Email Address', required: true, options: [] },
        { key: 'phone', type: 'phone', label: 'Phone Number', required: true, options: [] },
        { key: 'ticket_tier', type: 'radio', label: 'Pass Type', required: true, options: ['General', 'VIP', 'Student'] },
        { key: 'dietary', type: 'checkbox', label: 'Dietary Preferences', required: false, options: ['Vegetarian', 'Vegan', 'Gluten-Free', 'None'] },
      ],
    },
  },
  {
    id: 'tpl_builtin_job',
    name: 'Job Application',
    category: 'job_application',
    spec: {
      title: 'Apply for This Role',
      description: 'Submit your background, portfolio, and resume.',
      submitLabel: 'Submit Application',
      fields: [
        { key: 'full_name', type: 'short_text', label: 'Full Name', required: true, options: [] },
        { key: 'email', type: 'email', label: 'Email Address', required: true, options: [] },
        { key: 'portfolio_url', type: 'url', label: 'LinkedIn or Portfolio URL', required: false, options: [] },
        { key: 'experience_years', type: 'number', label: 'Years of Experience', required: true, options: [], validation: { min: 0, max: 50, integerOnly: true } },
        { key: 'resume', type: 'file_upload', label: 'Resume (PDF/DOCX)', required: true, options: [], validation: { allowedTypes: '.pdf,.doc,.docx', maxSizeMb: 5 } },
      ],
    },
  },
  {
    id: 'tpl_builtin_admission',
    name: 'School / Course Admission',
    category: 'admission',
    spec: {
      title: 'Student Admission Form',
      description: 'Complete student and guardian information for enrollment.',
      submitLabel: 'Submit Application',
      fields: [
        { key: 'student_name', type: 'short_text', label: 'Student Full Name', required: true, options: [] },
        { key: 'dob', type: 'date', label: 'Date of Birth', required: true, options: [], validation: { relativeDate: 'past' } },
        { key: 'program', type: 'dropdown', label: 'Program / Grade', required: true, options: ['Grade 1-5', 'Grade 6-8', 'Grade 9-12', 'Undergraduate'] },
        { key: 'guardian_email', type: 'email', label: 'Parent / Guardian Email', required: true, options: [] },
        { key: 'guardian_phone', type: 'phone', label: 'Parent Phone Number', required: true, options: [] },
      ],
    },
  },
  {
    id: 'tpl_builtin_contact',
    name: 'Contact Us',
    category: 'contact_us',
    spec: {
      title: 'Contact Us',
      description: 'Have a question? Send us a message directly.',
      submitLabel: 'Send Message',
      fields: [
        { key: 'name', type: 'short_text', label: 'Name', required: true, options: [] },
        { key: 'email', type: 'email', label: 'Email', required: true, options: [] },
        { key: 'topic', type: 'dropdown', label: 'Topic', required: true, options: ['Support', 'Sales', 'Billing', 'Other'] },
        { key: 'message', type: 'long_text', label: 'Message', required: true, options: [] },
      ],
    },
  },
];

function getBuiltinTemplates() {
  return BUILTIN_TEMPLATE_DEFS.map((t) => ({
    id: t.id,
    tenant_id: null as string | null,
    name: t.name,
    category: t.category,
    is_builtin: true,
    schema: compileFlatSpecToSchema(t.spec),
    created_at: '2026-01-01T00:00:00.000Z',
  }));
}

export async function listTemplates(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const category = typeof req.query.category === 'string' ? req.query.category : 'all';

    const { rows } = await query<{
      id: string;
      tenant_id: string | null;
      name: string;
      category: string;
      schema: FormSchemaDocument;
      created_at: string;
    }>(
      `SELECT id, tenant_id, name, category, schema, created_at
       FROM templates
       WHERE tenant_id IS NULL OR tenant_id = $1
       ORDER BY created_at DESC`,
      [tenantId]
    );

    const custom = rows.map((r) => ({ ...r, is_builtin: false }));
    const combined = [...custom, ...getBuiltinTemplates()].filter(
      (t) => category === 'all' || t.category === category
    );

    res.json({ templates: combined });
  } catch (err) {
    next(err);
  }
}

export async function createTemplate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const { name, category, schema, formId } = req.body as {
      name: string;
      category: string;
      schema?: FormSchemaDocument;
      formId?: string;
    };

    let finalSchema = schema;
    if (!finalSchema && formId) {
      const formRes = await tenantQuery<{ schema: FormSchemaDocument }>(
        tenantId,
        `SELECT fv.schema
         FROM forms f
         JOIN form_versions fv ON fv.id = f.current_version_id
         WHERE f.tenant_id = $1 AND f.id = $2`,
        [formId]
      );
      if (!formRes.rows[0]) throw new AppError('Source form not found.', 404);
      finalSchema = formRes.rows[0].schema;
    }

    if (!finalSchema) {
      throw new AppError('Provide either a template schema or a formId.', 400);
    }

    const { rows } = await tenantQuery(
      tenantId,
      `INSERT INTO templates (tenant_id, name, category, schema)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING id, tenant_id, name, category, schema, created_at`,
      [name.trim(), category, JSON.stringify(finalSchema)]
    );

    res.status(201).json({ template: { ...rows[0], is_builtin: false } });
  } catch (err) {
    next(err);
  }
}

export async function useTemplate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const { tenantId, userId } = req.auth!;
    const templateId = String(req.params.id);

    let tplName = 'Template Form';
    let tplSchema: FormSchemaDocument | null = null;

    const builtin = getBuiltinTemplates().find((b) => b.id === templateId);
    if (builtin) {
      tplName = builtin.name;
      tplSchema = builtin.schema;
    } else {
      const dbRes = await query<{ name: string; schema: FormSchemaDocument }>(
        `SELECT name, schema FROM templates
         WHERE id::text = $1 AND (tenant_id IS NULL OR tenant_id = $2)`,
        [templateId, tenantId]
      );
      if (!dbRes.rows[0]) throw new AppError('Template not found.', 404);
      tplName = dbRes.rows[0].name;
      tplSchema = dbRes.rows[0].schema;
    }

    const baseSlug =
      tplName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'form';
    const slug = `${baseSlug}-${Math.random().toString(36).slice(2, 7)}`;

    const heroNode = tplSchema.nodes.find((n) => n.type === 'heroNode');
    const title = String(heroNode?.data?.title || tplName);
    const description = String(heroNode?.data?.description || '');

    const created = await withTransaction(async (client) => {
      const formRes = await client.query<{ id: string }>(
        `INSERT INTO forms
           (tenant_id, name, title, description, slug, status, visibility, created_by)
         VALUES ($1, $2, $3, $4, $5, 'draft', 'public', $6)
         RETURNING id`,
        [tenantId, tplName, title, description, slug, userId]
      );
      const formId = formRes.rows[0].id;

      const verRes = await client.query<{ id: string }>(
        `INSERT INTO form_versions (form_id, tenant_id, version_no, schema, is_published)
         VALUES ($1, $2, 1, $3::jsonb, FALSE)
         RETURNING id`,
        [formId, tenantId, JSON.stringify(tplSchema)]
      );

      await client.query(`UPDATE forms SET current_version_id = $1 WHERE id = $2`, [
        verRes.rows[0].id,
        formId,
      ]);

      return { formId, slug };
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

export async function deleteTemplate(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const tenantId = req.auth!.tenantId;
    const templateId = String(req.params.id);

    const { rows } = await tenantQuery(
      tenantId,
      `DELETE FROM templates WHERE tenant_id = $1 AND id = $2 RETURNING id`,
      [templateId]
    );
    if (!rows[0]) throw new AppError('Template not found or built-in.', 404);
    res.json({ message: 'Template deleted.' });
  } catch (err) {
    next(err);
  }
}
