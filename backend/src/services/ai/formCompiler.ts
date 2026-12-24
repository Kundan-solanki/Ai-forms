import { z } from 'zod';
import { validatePublishGraph } from '../../lib/formValidation.js';
import type {
  FieldType,
  FieldValidation,
  FormSchemaDocument,
  SchemaEdge,
  SchemaNode,
  SchemaPage,
} from '../../types/forms.js';

export const ALLOWED_FIELD_TYPES: readonly FieldType[] = [
  'short_text',
  'long_text',
  'email',
  'phone',
  'url',
  'number',
  'date',
  'time',
  'radio',
  'checkbox',
  'dropdown',
  'rating',
  'nps',
  'yes_no',
  'file_upload',
  'signature',
] as const;

const CHOICE_TYPES = new Set<FieldType>(['radio', 'checkbox', 'dropdown']);

const TYPE_ALIASES: Record<string, FieldType> = {
  text: 'short_text',
  string: 'short_text',
  textarea: 'long_text',
  paragraph: 'long_text',
  tel: 'phone',
  telephone: 'phone',
  mobile: 'phone',
  link: 'url',
  website: 'url',
  int: 'number',
  integer: 'number',
  float: 'number',
  select: 'dropdown',
  single_choice: 'radio',
  multiple_choice: 'checkbox',
  multi_select: 'checkbox',
  boolean: 'yes_no',
  file: 'file_upload',
  upload: 'file_upload',
  scale: 'nps',
};

export function normalizeFieldType(rawType: string): FieldType {
  const cleaned = rawType.trim().toLowerCase();
  if ((ALLOWED_FIELD_TYPES as readonly string[]).includes(cleaned)) {
    return cleaned as FieldType;
  }
  return TYPE_ALIASES[cleaned] || 'short_text';
}

const aiValidationSchema = z
  .object({
    minLength: z.number().int().min(0).max(5000).nullable().optional(),
    maxLength: z.number().int().min(1).max(10000).nullable().optional(),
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
    maxSizeMb: z.number().positive().max(25).nullable().optional(),
    message: z.string().max(240).nullable().optional(),
  })
  .optional();

export const aiFlatFieldSchema = z.object({
  key: z.string().trim().min(1).max(60).optional(),
  type: z.string().trim().min(1),
  label: z.string().trim().min(1).max(160),
  helpText: z.string().max(300).optional(),
  placeholder: z.string().max(160).optional(),
  required: z.boolean().default(false),
  step: z.number().int().min(1).max(10).optional(),
  options: z.array(z.string().trim().min(1).max(120)).max(50).optional(),
  validation: aiValidationSchema,
});

export type AiFlatField = z.infer<typeof aiFlatFieldSchema>;

export const aiFlatFormSpecSchema = z.object({
  formName: z.string().trim().min(2).max(120).optional(),
  title: z.string().trim().min(2).max(200),
  description: z.string().max(800).default(''),
  submitLabel: z.string().trim().min(1).max(60).default('Submit'),
  fields: z.array(aiFlatFieldSchema).min(1, 'Form must include at least 1 field').max(40),
});

export type AiFlatFormSpec = z.infer<typeof aiFlatFormSpecSchema>;

export const aiPatchOperationSchema = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('add'),
    afterKey: z.string().optional(),
    field: aiFlatFieldSchema,
  }),
  z.object({
    op: z.literal('update'),
    key: z.string().trim().min(1),
    patch: aiFlatFieldSchema.partial(),
  }),
  z.object({
    op: z.literal('remove'),
    key: z.string().trim().min(1),
  }),
  z.object({
    op: z.literal('update_settings'),
    title: z.string().trim().min(2).max(200).optional(),
    description: z.string().max(800).optional(),
    submitLabel: z.string().trim().min(1).max(60).optional(),
  }),
]);

export const aiPatchResponseSchema = z.object({
  summary: z.string().max(300).optional(),
  operations: z.array(aiPatchOperationSchema).min(1).max(20),
});

export type AiPatchResponse = z.infer<typeof aiPatchResponseSchema>;

export interface SchemaDiffItem {
  op: 'add' | 'update' | 'remove' | 'settings';
  key: string;
  label: string;
  detail: string;
}

function slugKey(label: string): string {
  return (
    label
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'field'
  );
}

function ensureUniqueKey(candidate: string | undefined, label: string, used: Set<string>): string {
  let base = candidate ? slugKey(candidate) : slugKey(label);
  if (!base) base = 'field';
  let finalKey = base;
  let idx = 2;
  while (used.has(finalKey)) {
    finalKey = `${base}_${idx++}`;
  }
  used.add(finalKey);
  return finalKey;
}

function buildSensibleValidation(
  type: FieldType,
  raw?: FieldValidation
): FieldValidation {
  const next: FieldValidation = { ...(raw || {}) };
  if (type === 'file_upload') {
    if (!next.maxSizeMb) next.maxSizeMb = 5;
    if (!next.allowedTypes) next.allowedTypes = '.pdf,.png,.jpg,.jpeg';
  }
  if (type === 'phone' && !next.minLength) {
    next.minLength = 7;
  }
  if (type === 'rating') {
    if (next.min == null) next.min = 1;
    if (next.max == null) next.max = 5;
  }
  if (type === 'nps') {
    if (next.min == null) next.min = 0;
    if (next.max == null) next.max = 10;
  }
  return next;
}

/**
 * Deterministic compiler (Section 5.1): converts flat AI spec -> Section 4.2 FormSchemaDocument.
 */
export function compileFlatSpecToSchema(spec: AiFlatFormSpec): FormSchemaDocument {
  const usedKeys = new Set<string>();
  const questionNodes: SchemaNode[] = [];
  const stepGroups = new Map<number, string[]>();

  const START_Y = 40;
  const STEP_Y = 140;

  spec.fields.forEach((rawField, index) => {
    const type = normalizeFieldType(rawField.type);
    const key = ensureUniqueKey(rawField.key, rawField.label, usedKeys);
    const nodeId = `n_${key}`;
    const step = rawField.step && rawField.step > 0 ? rawField.step : 1;

    const options = CHOICE_TYPES.has(type)
      ? rawField.options && rawField.options.length > 0
        ? rawField.options
        : ['Option 1', 'Option 2']
      : [];

    const validation = buildSensibleValidation(type, rawField.validation);

    questionNodes.push({
      id: nodeId,
      type,
      position: { x: 240, y: START_Y + (index + 1) * STEP_Y },
      data: {
        key,
        label: rawField.label,
        helpText: rawField.helpText || '',
        placeholder: rawField.placeholder || '',
        required: Boolean(rawField.required),
        step,
        options,
        validation,
      },
    });

    const list = stepGroups.get(step) || [];
    list.push(nodeId);
    stepGroups.set(step, list);
  });

  const nodes: SchemaNode[] = [
    {
      id: 'hero-node',
      type: 'heroNode',
      position: { x: 240, y: START_Y },
      data: {
        title: spec.title,
        description: spec.description || '',
      },
    },
    ...questionNodes,
    {
      id: 'end-node',
      type: 'endNode',
      position: { x: 240, y: START_Y + (questionNodes.length + 1) * STEP_Y },
      data: {
        submitLabel: spec.submitLabel || 'Submit',
      },
    },
  ];

  const edges: SchemaEdge[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    edges.push({
      id: `e_ai_${i + 1}`,
      source: nodes[i].id,
      target: nodes[i + 1].id,
      condition: null,
    });
  }

  const pages: SchemaPage[] = Array.from(stepGroups.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([stepNo, nodeIds]) => ({
      id: `p_${stepNo}`,
      title: `Step ${stepNo}`,
      nodeIds,
    }));

  const schema: FormSchemaDocument = {
    schemaVersion: 1,
    nodes,
    edges,
    pages,
    settings: {
      submitLabel: spec.submitLabel || 'Submit',
      showProgress: pages.length > 1,
    },
  };

  const graphCheck = validatePublishGraph(schema);
  if (!graphCheck.valid) {
    throw new Error(`Compiled graph failed verification: ${graphCheck.error || 'Invalid graph'}`);
  }

  return schema;
}

/**
 * Applies structured AI patch operations to an existing Section 4.2 FormSchemaDocument.
 */
export function applySchemaPatch(
  current: FormSchemaDocument,
  patch: AiPatchResponse
): {
  nextSchema: FormSchemaDocument;
  changes: SchemaDiffItem[];
  titlePatch?: string;
  descriptionPatch?: string;
} {
  const heroNode = current.nodes.find((n) => n.id === 'hero-node' || n.type === 'heroNode');
  const endNode = current.nodes.find((n) => n.id === 'end-node' || n.type === 'endNode');

  let questionFields: AiFlatField[] = current.nodes
    .filter((n) => n.type !== 'heroNode' && n.type !== 'endNode' && n.type !== 'section')
    .sort((a, b) => a.position.y - b.position.y)
    .map((n) => {
      const nested = (n.data as { field?: Record<string, unknown> }).field;
      const src = nested || n.data;
      return {
        key: String(src.key || n.id),
        type: String(nested ? src.type || n.type : n.type),
        label: String(src.label || 'Question'),
        helpText: typeof src.helpText === 'string' ? src.helpText : '',
        placeholder: typeof src.placeholder === 'string' ? src.placeholder : '',
        required: Boolean(src.required),
        step: typeof src.step === 'number' ? src.step : 1,
        options: Array.isArray(src.options) ? (src.options as string[]) : [],
        validation: (src.validation as FieldValidation) || {},
      };
    });

  let nextTitle = String(heroNode?.data?.title || 'Untitled Form');
  let nextDescription = String(heroNode?.data?.description || '');
  let nextSubmitLabel = String(
    current.settings?.submitLabel || endNode?.data?.submitLabel || 'Submit'
  );
  let titlePatch: string | undefined;
  let descriptionPatch: string | undefined;

  const changes: SchemaDiffItem[] = [];

  for (const op of patch.operations) {
    if (op.op === 'add') {
      const insertField = op.field;
      if (op.afterKey) {
        const idx = questionFields.findIndex((f) => f.key === op.afterKey);
        if (idx >= 0) {
          questionFields.splice(idx + 1, 0, insertField);
        } else {
          questionFields.push(insertField);
        }
      } else {
        questionFields.push(insertField);
      }
      changes.push({
        op: 'add',
        key: insertField.key || slugKey(insertField.label),
        label: insertField.label,
        detail: `Add ${normalizeFieldType(insertField.type)} field`,
      });
    } else if (op.op === 'update') {
      const idx = questionFields.findIndex((f) => f.key === op.key);
      if (idx >= 0) {
        const existing = questionFields[idx];
        questionFields[idx] = {
          ...existing,
          ...op.patch,
          key: existing.key,
          validation: op.patch.validation
            ? { ...(existing.validation || {}), ...op.patch.validation }
            : existing.validation,
        };
        changes.push({
          op: 'update',
          key: op.key,
          label: questionFields[idx].label,
          detail: 'Updated field configuration',
        });
      }
    } else if (op.op === 'remove') {
      const target = questionFields.find((f) => f.key === op.key);
      if (target && questionFields.length > 1) {
        questionFields = questionFields.filter((f) => f.key !== op.key);
        changes.push({
          op: 'remove',
          key: op.key,
          label: target.label,
          detail: 'Removed field',
        });
      }
    } else if (op.op === 'update_settings') {
      if (op.title) {
        nextTitle = op.title;
        titlePatch = op.title;
      }
      if (op.description !== undefined) {
        nextDescription = op.description;
        descriptionPatch = op.description;
      }
      if (op.submitLabel) {
        nextSubmitLabel = op.submitLabel;
      }
      changes.push({
        op: 'settings',
        key: 'settings',
        label: nextTitle,
        detail: 'Updated form title/description/submit label',
      });
    }
  }

  const nextSchema = compileFlatSpecToSchema({
    title: nextTitle,
    description: nextDescription,
    submitLabel: nextSubmitLabel,
    fields: questionFields,
  });

  return { nextSchema, changes, titlePatch, descriptionPatch };
}
