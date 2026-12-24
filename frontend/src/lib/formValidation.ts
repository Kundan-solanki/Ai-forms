import { z } from 'zod';
import type { AnswerValue, EdgeCondition, FormField, UploadedFileValue } from '@/types/forms';

export function evaluateEdgeCondition(
  cond: EdgeCondition | null | undefined,
  answers: Record<string, AnswerValue>
): boolean {
  if (!cond || !cond.field) return true;
  const raw = answers[cond.field];
  const strVal = Array.isArray(raw)
    ? raw.join(',')
    : raw && typeof raw === 'object' && 'name' in raw
    ? raw.name
    : raw == null
    ? ''
    : String(raw).trim();
  const target = cond.value ?? '';

  switch (cond.op) {
    case 'equals':
      return Array.isArray(raw) ? raw.includes(target) : strVal === target;
    case 'not_equals':
      return Array.isArray(raw) ? !raw.includes(target) : strVal !== target;
    case 'contains':
      return strVal.toLowerCase().includes(target.toLowerCase());
    case 'gt':
      return strVal !== '' && Number(strVal) > Number(target);
    case 'lt':
      return strVal !== '' && Number(strVal) < Number(target);
    case 'is_empty':
      return Array.isArray(raw) ? raw.length === 0 : strVal === '';
    default:
      return true;
  }
}

/**
 * Traverses React Flow edges using current answers to return only active/visible fields.
 */
export function resolveActiveFields(
  fields: FormField[],
  edges: Array<{ source: string; target: string; data?: { condition?: EdgeCondition | null }; condition?: EdgeCondition | null }>,
  answers: Record<string, AnswerValue>,
  heroNodeId = 'hero-node'
): FormField[] {
  if (edges.length === 0) return fields;

  const fieldById = new Map(fields.map((f) => [f.id, f]));
  const visible = new Set<string>();
  const visited = new Set<string>([heroNodeId]);
  const queue: string[] = [heroNodeId];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (fieldById.has(curr)) visible.add(curr);

    const outgoing = edges.filter((e) => e.source === curr);
    for (const edge of outgoing) {
      const cond = edge.data?.condition ?? edge.condition;
      if (!evaluateEdgeCondition(cond, answers)) continue;
      if (!visited.has(edge.target)) {
        visited.add(edge.target);
        queue.push(edge.target);
      }
    }
  }

  return fields.filter((f) => visible.has(f.id));
}

function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

function isFileValue(val: unknown): val is UploadedFileValue {
  return (
    typeof val === 'object' &&
    val !== null &&
    'name' in val &&
    'size' in val &&
    typeof (val as UploadedFileValue).name === 'string' &&
    typeof (val as UploadedFileValue).size === 'number'
  );
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCheckboxHint(field: FormField): string | null {
  const min = field.validation?.min ?? null;
  const max = field.validation?.max ?? null;

  if (min != null && max != null) {
    return min === max
      ? `Select exactly ${min} option${min === 1 ? '' : 's'}`
      : `Select ${min} to ${max} options`;
  }
  if (min != null) return `Select at least ${min} option${min === 1 ? '' : 's'}`;
  if (max != null) return `Select up to ${max} option${max === 1 ? '' : 's'}`;
  return null;
}

/**
 * Checks whether a node's own validation configuration is internally consistent.
 */
export function validateFieldConfigConsistency(field: FormField): string | null {
  const label = field.label.trim() || 'Untitled Question';
  const v = field.validation || {};

  if (
    field.type === 'dropdown' ||
    field.type === 'radio' ||
    field.type === 'checkbox' ||
    field.type === 'yes_no'
  ) {
    const cleaned = field.options.map((o) => o.trim());
    if (cleaned.length === 0 || cleaned.some((o) => !o)) {
      return `"${label}" cannot have blank options.`;
    }
    if (new Set(cleaned.map((o) => o.toLowerCase())).size !== cleaned.length) {
      return `"${label}" contains duplicate options.`;
    }
  }

  if (v.minLength != null && v.maxLength != null && v.minLength > v.maxLength) {
    return `"${label}": Min length (${v.minLength}) cannot exceed Max length (${v.maxLength}).`;
  }

  if (v.min != null && v.max != null && v.min > v.max) {
    return `"${label}": Min (${v.min}) cannot exceed Max (${v.max}).`;
  }

  if (field.type === 'checkbox') {
    if (v.min != null && v.min > field.options.length) {
      return `"${label}": Min selected (${v.min}) exceeds available options (${field.options.length}).`;
    }
  }

  if (v.minDate && v.maxDate && v.minDate > v.maxDate) {
    return `"${label}": Min date cannot be after Max date.`;
  }

  if (v.minTime && v.maxTime && v.minTime > v.maxTime) {
    return `"${label}": Min time cannot be after Max time.`;
  }

  if (v.pattern?.trim() && !safeRegex(v.pattern.trim())) {
    return `"${label}": Invalid regular expression pattern.`;
  }

  if (field.type === 'file_upload' && v.maxSizeMb != null && v.maxSizeMb <= 0) {
    return `"${label}": Max file size must be greater than 0 MB.`;
  }

  return null;
}

/**
 * Builds a Zod schema for a single form field from its JSON definition.
 * Designed to be shared across Live Preview, Public Renderer, and Backend API.
 */
export function buildFieldZodSchema(field: FormField): z.ZodType<AnswerValue> {
  if (field.type === 'section') {
    return z.unknown() as z.ZodType<AnswerValue>;
  }
  const label = field.label?.trim() || 'This field';
  const v = field.validation || {};
  const custom = v.message?.trim() || undefined;

  if (field.type === 'checkbox') {
    return z.unknown().superRefine((val, ctx) => {
      const arr = Array.isArray(val) ? val.filter((x): x is string => typeof x === 'string') : [];
      const minCount = v.min ?? (field.required ? 1 : null);

      if (arr.length === 0) {
        if (field.required) {
          const msg =
            minCount && minCount > 1
              ? minCount === v.max
                ? `Select exactly ${minCount} options for "${label}".`
                : `Select at least ${minCount} options for "${label}".`
              : `Select at least one option for "${label}".`;
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: custom || msg });
        }
        return;
      }

      if (v.min != null && v.max != null && v.min === v.max && arr.length !== v.min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Select exactly ${v.min} option${v.min === 1 ? '' : 's'} for "${label}".`,
        });
        return;
      }

      if (v.min != null && arr.length < v.min) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Select at least ${v.min} option${v.min === 1 ? '' : 's'} for "${label}".`,
        });
      }
      if (v.max != null && arr.length > v.max) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Select at most ${v.max} option${v.max === 1 ? '' : 's'} for "${label}".`,
        });
      }
      if (field.options.length > 0 && arr.some((item) => !field.options.includes(item))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Invalid selection in "${label}".`,
        });
      }
    }) as z.ZodType<AnswerValue>;
  }

  if (field.type === 'file_upload') {
    return z.unknown().superRefine((val, ctx) => {
      if (!isFileValue(val)) {
        if (field.required) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: custom || `Please upload a file for "${label}".`,
          });
        }
        return;
      }

      const maxMb = v.maxSizeMb ?? 5;
      if (val.size > maxMb * 1024 * 1024) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" file must be smaller than ${maxMb} MB.`,
        });
      }

      if (v.allowedTypes?.trim()) {
        const allowed = v.allowedTypes
          .split(',')
          .map((item) => item.trim().toLowerCase())
          .filter(Boolean);
        const lowerName = val.name.toLowerCase();
        const matches = allowed.some(
          (rule) => lowerName.endsWith(rule) || val.type.toLowerCase().includes(rule)
        );
        if (allowed.length > 0 && !matches) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: custom || `Allowed file types for "${label}": ${v.allowedTypes}.`,
          });
        }
      }
    }) as z.ZodType<AnswerValue>;
  }

  if (field.type === 'number' || field.type === 'rating' || field.type === 'nps') {
    return z.unknown().superRefine((val, ctx) => {
      const empty = val === undefined || val === null || String(val).trim() === '';
      if (empty) {
        if (field.required) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: custom || `"${label}" is required.`,
          });
        }
        return;
      }

      const num = typeof val === 'number' ? val : Number(String(val).trim());
      if (!Number.isFinite(num)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" must be a valid number.`,
        });
        return;
      }

      if (field.type === 'number' && v.integerOnly && !Number.isInteger(num)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" must be a whole number.`,
        });
        return;
      }

      const minVal =
        field.type === 'rating' ? v.min ?? 1 : field.type === 'nps' ? v.min ?? 0 : v.min;
      const maxVal =
        field.type === 'rating' ? v.max ?? 5 : field.type === 'nps' ? v.max ?? 10 : v.max;

      if (minVal != null && num < minVal) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" must be at least ${minVal}.`,
        });
      }
      if (maxVal != null && num > maxVal) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" must be at most ${maxVal}.`,
        });
      }
    }) as z.ZodType<AnswerValue>;
  }

  return z.unknown().superRefine((val, ctx) => {
    const str = typeof val === 'string' ? val.trim() : '';

    if (!str) {
      if (field.required) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" is required.`,
        });
      }
      return;
    }

    if (field.type === 'email' && !z.string().email().safeParse(str).success) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: custom || `Enter a valid email address for "${label}".`,
      });
      return;
    }

    if (field.type === 'url') {
      const urlOk = z.string().url().safeParse(str).success && /^https?:\/\//i.test(str);
      if (!urlOk) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Enter a valid URL starting with http:// or https:// for "${label}".`,
        });
        return;
      }
    }

    if (field.type === 'phone') {
      const digits = str.replace(/\D/g, '');
      if (!/^[+\d\s()-]{7,20}$/.test(str) || digits.length < 7 || digits.length > 15) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Enter a valid phone number (7–15 digits) for "${label}".`,
        });
        return;
      }
    }

    if (field.type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str) || Number.isNaN(Date.parse(str))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Select a valid date for "${label}".`,
        });
        return;
      }
      const today = getTodayIsoDate();
      if (v.relativeDate === 'past' && str >= today) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" must be a past date.`,
        });
      }
      if (v.relativeDate === 'future' && str < today) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" cannot be in the past.`,
        });
      }
      if (v.minDate && str < v.minDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" cannot be earlier than ${v.minDate}.`,
        });
      }
      if (v.maxDate && str > v.maxDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" cannot be later than ${v.maxDate}.`,
        });
      }
    }

    if (field.type === 'time') {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(str)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `Enter a valid time (HH:MM) for "${label}".`,
        });
        return;
      }
      if (v.minTime && str < v.minTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" must be at or after ${v.minTime}.`,
        });
      }
      if (v.maxTime && str > v.maxTime) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" must be at or before ${v.maxTime}.`,
        });
      }
    }

    if (
      (field.type === 'dropdown' || field.type === 'radio' || field.type === 'yes_no') &&
      field.options.length > 0 &&
      !field.options.includes(str)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: custom || `Please select a valid option for "${label}".`,
      });
      return;
    }

    if (v.minLength != null && str.length < v.minLength) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: custom || `"${label}" must be at least ${v.minLength} characters.`,
      });
    }
    if (v.maxLength != null && str.length > v.maxLength) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: custom || `"${label}" must be at most ${v.maxLength} characters.`,
      });
    }

    if (v.pattern?.trim()) {
      const regex = safeRegex(v.pattern.trim());
      if (regex && !regex.test(str)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: custom || `"${label}" does not match the required format.`,
        });
      }
    }
  }) as z.ZodType<AnswerValue>;
}

export function buildFormZodSchema(fields: FormField[]) {
  const shape: Record<string, z.ZodType<AnswerValue>> = {};
  for (const field of fields) {
    shape[field.key] = buildFieldZodSchema(field);
  }
  return z.object(shape);
}

export function validateSingleField(
  field: FormField,
  value: AnswerValue
): string | null {
  const result = buildFieldZodSchema(field).safeParse(value);
  if (result.success) return null;
  return result.error.issues[0]?.message || 'Invalid value.';
}

export function validateFormAnswers(
  fields: FormField[],
  answers: Record<string, AnswerValue>
): { valid: boolean; errors: Record<string, string> } {
  const schema = buildFormZodSchema(fields);
  const result = schema.safeParse(answers);

  if (result.success) {
    return { valid: true, errors: {} };
  }

  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? '');
    if (key && !errors[key]) {
      errors[key] = issue.message;
    }
  }

  return { valid: false, errors };
}
