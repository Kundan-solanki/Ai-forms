import { z } from 'zod';

const fieldValidationSchema = z
  .object({
    minLength: z.number().int().min(0).nullable().optional(),
    maxLength: z.number().int().min(1).nullable().optional(),
    min: z.number().nullable().optional(),
    max: z.number().nullable().optional(),
    integerOnly: z.boolean().optional(),
    pattern: z.string().max(300).nullable().optional(),
    minDate: z.string().nullable().optional(),
    maxDate: z.string().nullable().optional(),
    relativeDate: z.enum(['any', 'past', 'future']).optional(),
    minTime: z.string().nullable().optional(),
    maxTime: z.string().nullable().optional(),
    allowedTypes: z.string().max(300).nullable().optional(),
    maxSizeMb: z.number().positive().max(50).nullable().optional(),
    message: z.string().max(240).nullable().optional(),
  })
  .optional();

const schemaNodeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  position: z.object({ x: z.number(), y: z.number() }),
  data: z
    .object({
      key: z.string().optional(),
      label: z.string().optional(),
      helpText: z.string().optional(),
      placeholder: z.string().optional(),
      required: z.boolean().optional(),
      options: z.array(z.string()).optional(),
      validation: fieldValidationSchema,
    })
    .passthrough(),
});

const edgeConditionSchema = z
  .object({
    field: z.string().min(1),
    op: z.enum(['equals', 'not_equals', 'contains', 'gt', 'lt', 'is_empty']),
    value: z.string().optional(),
  })
  .nullable()
  .optional();

const schemaEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  condition: edgeConditionSchema,
});

export const formSchemaDocumentValidator = z.object({
  schemaVersion: z.number().int().positive().default(1),
  nodes: z.array(schemaNodeSchema).max(150),
  edges: z.array(schemaEdgeSchema).max(300),
  pages: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        nodeIds: z.array(z.string()),
      })
    )
    .default([]),
  settings: z
    .object({
      submitLabel: z.string().max(80).optional(),
      showProgress: z.boolean().optional(),
    })
    .default({}),
});

export const createFormSchema = z.object({
  name: z.string().trim().min(2).max(160),
  title: z.string().trim().min(2).max(200),
  description: z.string().max(2000).default(''),
  heroBgUrl: z.string().max(2000).default(''),
  pageBgUrl: z.string().max(2000).default(''),
  visibility: z.enum(['public', 'private']).default('public'),
  schema: formSchemaDocumentValidator.optional(),
});

export const updateFormSchema = z.object({
  name: z.string().trim().min(2).max(160).optional(),
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().max(2000).optional(),
  heroBgUrl: z.string().max(2000).optional(),
  pageBgUrl: z.string().max(2000).optional(),
  status: z.enum(['draft', 'published', 'closed', 'archived']).optional(),
  visibility: z.enum(['public', 'private']).optional(),
  accessConfig: z
    .object({
      mode: z.enum(['key', 'respondent_id', 'email_otp']).optional(),
      accessKey: z.string().max(120).optional(),
      allowedIds: z.array(z.string()).optional(),
      allowedEmails: z.array(z.string().email()).optional(),
    })
    .optional(),
  settings: z
    .object({
      openAt: z.string().nullable().optional(),
      closeAt: z.string().nullable().optional(),
      responseLimit: z.number().int().positive().nullable().optional(),
      onePerEmail: z.boolean().optional(),
      closedMessage: z.string().max(400).optional(),
      successMessage: z.string().max(500).optional(),
      redirectUrl: z.string().url().or(z.literal('')).optional(),
      honeypotEnabled: z.boolean().optional(),
    })
    .passthrough()
    .optional(),
  schema: formSchemaDocumentValidator.optional(),
});

export const publishFormSchema = z.object({
  slug: z
    .string()
    .trim()
    .min(3)
    .max(120)
    .regex(/^[a-z0-9-]+$/, 'Slug can only contain lowercase letters, numbers, and hyphens')
    .optional(),
  visibility: z.enum(['public', 'private']).optional(),
});

export const uuidParamSchema = z.object({
  id: z.string().uuid('Invalid resource ID'),
});

export const updateEntrySchema = z.object({
  status: z.string().trim().min(1).max(40).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  notes: z.string().max(5000).optional(),
});

export const bulkEntrySchema = z.object({
  entryIds: z.array(z.string().uuid()).min(1).max(200),
  action: z.enum(['status', 'add_tag', 'delete']),
  value: z.string().trim().max(40).optional(),
});

export const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  defaultSenderName: z.string().trim().min(2).max(120).optional(),
  logoUrl: z.string().max(2000).nullable().optional(),
  timezone: z.string().max(64).optional(),
  dateFormat: z.string().max(32).optional(),
  maskMcpPii: z.boolean().optional(),
});

export const testEmailSchema = z.object({
  to: z.string().trim().email().toLowerCase().optional(),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

export const createApiKeySchema = z.object({
  name: z.string().trim().min(2).max(120),
  scopes: z
    .array(
      z.enum([
        'forms:read',
        'forms:write',
        'entries:read',
        'entries:write',
        'contacts:read',
      ])
    )
    .min(1)
    .default(['forms:read', 'entries:read']),
});

export const otpRequestSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
});

export const otpVerifySchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  code: z.string().trim().regex(/^\d{6}$/, 'OTP must be a 6-digit code'),
});

export const privateAccessVerifySchema = z.object({
  accessKey: z.string().trim().optional(),
  respondentId: z.string().trim().optional(),
});

export const saveDraftSchema = z.object({
  answers: z.record(z.unknown()),
});

export const submitPublicFormSchema = z.object({
  answers: z.record(z.unknown()),
  respondentEmail: z.string().trim().email().toLowerCase().optional(),
  captchaToken: z.string().optional(),
  _hp: z.string().optional(), // Honeypot spam trap
});

export const publicEventSchema = z.object({
  formId: z.string().uuid(),
  sessionId: z.string().trim().min(4).max(120),
  type: z.enum(['view', 'start', 'field_complete', 'submit']),
  nodeId: z.string().max(120).optional(),
  meta: z
    .object({
      referrer: z.string().max(300).optional(),
      utmSource: z.string().max(120).optional(),
      device: z.string().max(40).optional(),
      country: z.string().max(60).optional(),
      elapsedSec: z.number().min(0).max(86400).optional(),
    })
    .optional(),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1, 'Password confirmation is required'),
});
