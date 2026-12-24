import { z } from 'zod';
import type {
  EdgeCondition,
  FieldType,
  FieldValidation,
  FormSchemaDocument,
  SchemaNode,
} from '../types/forms.js';

const INPUT_TYPES = new Set<FieldType>([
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
]);

function safeRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function evaluateCondition(
  cond: EdgeCondition,
  answers: Record<string, unknown>
): boolean {
  const raw = answers[cond.field];
  const strVal = Array.isArray(raw)
    ? raw.join(',')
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
      return Number(strVal) > Number(target);
    case 'lt':
      return Number(strVal) < Number(target);
    case 'is_empty':
      return Array.isArray(raw) ? raw.length === 0 : strVal === '';
    default:
      return true;
  }
}

/**
 * Traverses the form graph using edge conditions to determine which field nodes are active.
 */
export function getActiveFieldNodes(
  schema: FormSchemaDocument,
  answers: Record<string, unknown>
): SchemaNode[] {
  const nodeMap = new Map<string, SchemaNode>();
  for (const n of schema.nodes) nodeMap.set(n.id, n);

  const startNode =
    schema.nodes.find((n) => n.type === 'heroNode') || schema.nodes[0];
  if (!startNode) return [];

  const visited = new Set<string>([startNode.id]);
  const queue = [startNode.id];
  const activeQuestions: SchemaNode[] = [];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const node = nodeMap.get(curr);
    if (node && INPUT_TYPES.has(node.type as FieldType)) {
      activeQuestions.push(node);
    }

    const outgoing = schema.edges.filter((e) => e.source === curr);
    for (const edge of outgoing) {
      if (edge.condition && !evaluateCondition(edge.condition, answers)) {
        continue;
      }
      if (!visited.has(edge.target)) {
        visited.add(edge.target);
        queue.push(edge.target);
      }
    }
  }

  return activeQuestions;
}

/**
 * Validates graph integrity & per-node rule consistency before publishing.
 */
export function validatePublishGraph(
  schema: FormSchemaDocument
): { valid: boolean; error?: string } {
  const inputNodes = schema.nodes.filter((n) =>
    INPUT_TYPES.has(n.type as FieldType)
  );
  if (inputNodes.length === 0) {
    return { valid: false, error: 'Add at least 1 question node before publishing.' };
  }

  const seenKeys = new Set<string>();
  for (const node of inputNodes) {
    const key = (node.data.key || '').trim();
    const label = (node.data.label || '').trim();
    const v: FieldValidation = node.data.validation || {};
    const options = Array.isArray(node.data.options) ? node.data.options : [];

    if (!label) return { valid: false, error: 'Every question node must have a label.' };
    if (!key) return { valid: false, error: `Question "${label}" needs a field key.` };
    if (seenKeys.has(key)) {
      return { valid: false, error: `Duplicate field key "${key}". Keys must be unique.` };
    }
    seenKeys.add(key);

    if (
      node.type === 'dropdown' ||
      node.type === 'radio' ||
      node.type === 'checkbox' ||
      node.type === 'yes_no'
    ) {
      const cleaned = options.map((o) => o.trim());
      if (cleaned.length === 0 || cleaned.some((o) => !o)) {
        return { valid: false, error: `"${label}" cannot have blank options.` };
      }
      if (new Set(cleaned.map((o) => o.toLowerCase())).size !== cleaned.length) {
        return { valid: false, error: `"${label}" has duplicate options.` };
      }
      if (node.type === 'checkbox' && v.min != null && v.min > cleaned.length) {
        return {
          valid: false,
          error: `"${label}" min selections (${v.min}) exceeds available options.`,
        };
      }
    }

    if (v.minLength != null && v.maxLength != null && v.minLength > v.maxLength) {
      return { valid: false, error: `"${label}": Min length exceeds Max length.` };
    }
    if (v.min != null && v.max != null && v.min > v.max) {
      return { valid: false, error: `"${label}": Min value exceeds Max value.` };
    }
    if (v.minDate && v.maxDate && v.minDate > v.maxDate) {
      return { valid: false, error: `"${label}": Min date is after Max date.` };
    }
    if (v.minTime && v.maxTime && v.minTime > v.maxTime) {
      return { valid: false, error: `"${label}": Min time is after Max time.` };
    }
    if (v.pattern?.trim() && !safeRegex(v.pattern.trim())) {
      return { valid: false, error: `"${label}": Invalid regex pattern.` };
    }
    if (node.type === 'file_upload' && v.maxSizeMb != null && v.maxSizeMb <= 0) {
      return { valid: false, error: `"${label}": Max size must be > 0 MB.` };
    }
  }

  const adj = new Map<string, string[]>();
  for (const n of schema.nodes) adj.set(n.id, []);
  for (const e of schema.edges) adj.get(e.source)?.push(e.target);

  const hero = schema.nodes.find((n) => n.type === 'heroNode');
  const end = schema.nodes.find((n) => n.type === 'endNode');
  if (!hero || !end) {
    return { valid: false, error: 'Form must include Hero Start and End nodes.' };
  }

  const reachable = new Set<string>([hero.id]);
  const queue = [hero.id];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const nxt of adj.get(curr) || []) {
      if (!reachable.has(nxt)) {
        reachable.add(nxt);
        queue.push(nxt);
      }
    }
  }

  const orphan = inputNodes.find((n) => !reachable.has(n.id));
  if (orphan) {
    return {
      valid: false,
      error: `Node "${orphan.data.label || orphan.id}" is disconnected from the flow.`,
    };
  }
  if (!reachable.has(end.id)) {
    return { valid: false, error: 'Flow must reach the End node.' };
  }

  const visiting = new Set<string>();
  const visited = new Set<string>();
  function hasCycle(id: string): boolean {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    for (const nxt of adj.get(id) || []) {
      if (hasCycle(nxt)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  }

  if (hasCycle(hero.id)) {
    return { valid: false, error: 'Flow contains a cycle. Remove circular edges.' };
  }

  return { valid: true };
}

/**
 * Authoritative server-side Zod validation for respondent submissions.
 */
export function validateSubmissionAnswers(
  schema: FormSchemaDocument,
  answers: Record<string, unknown>
): { valid: boolean; errors: Record<string, string>; sanitized: Record<string, unknown> } {
  const activeNodes = getActiveFieldNodes(schema, answers);
  const errors: Record<string, string> = {};
  const sanitized: Record<string, unknown> = {};

  for (const node of activeNodes) {
    const type = node.type as FieldType;
    const key = node.data.key || node.id;
    const label = node.data.label || 'Field';
    const required = Boolean(node.data.required);
    const options = Array.isArray(node.data.options) ? node.data.options : [];
    const v: FieldValidation = node.data.validation || {};
    const custom = v.message?.trim() || undefined;
    const val = answers[key];

    if (type === 'checkbox') {
      const arr = Array.isArray(val)
        ? val.filter((x): x is string => typeof x === 'string')
        : [];
      if (arr.length === 0) {
        if (required) {
          errors[key] = custom || `Select at least one option for "${label}".`;
        }
      } else {
        if (v.min != null && v.max != null && v.min === v.max && arr.length !== v.min) {
          errors[key] = custom || `Select exactly ${v.min} options for "${label}".`;
        } else {
          if (v.min != null && arr.length < v.min) {
            errors[key] = custom || `Select at least ${v.min} options for "${label}".`;
          }
          if (v.max != null && arr.length > v.max) {
            errors[key] = custom || `Select at most ${v.max} options for "${label}".`;
          }
        }
        if (options.length > 0 && arr.some((item) => !options.includes(item))) {
          errors[key] = custom || `Invalid option selected for "${label}".`;
        }
      }
      if (!errors[key]) sanitized[key] = arr;
      continue;
    }

    if (type === 'number' || type === 'rating' || type === 'nps') {
      const empty = val === undefined || val === null || String(val).trim() === '';
      if (empty) {
        if (required) errors[key] = custom || `"${label}" is required.`;
        continue;
      }
      const num = typeof val === 'number' ? val : Number(String(val).trim());
      if (!Number.isFinite(num)) {
        errors[key] = custom || `"${label}" must be a valid number.`;
        continue;
      }
      if (type === 'number' && v.integerOnly && !Number.isInteger(num)) {
        errors[key] = custom || `"${label}" must be a whole number.`;
        continue;
      }
      const minVal = type === 'rating' ? v.min ?? 1 : type === 'nps' ? v.min ?? 0 : v.min;
      const maxVal = type === 'rating' ? v.max ?? 5 : type === 'nps' ? v.max ?? 10 : v.max;
      if (minVal != null && num < minVal) {
        errors[key] = custom || `"${label}" must be at least ${minVal}.`;
      } else if (maxVal != null && num > maxVal) {
        errors[key] = custom || `"${label}" must be at most ${maxVal}.`;
      } else {
        sanitized[key] = num;
      }
      continue;
    }

    if (type === 'file_upload') {
      const isObj =
        typeof val === 'object' &&
        val !== null &&
        'name' in val &&
        'size' in val;
      if (!isObj) {
        if (required) errors[key] = custom || `File upload required for "${label}".`;
        continue;
      }
      const f = val as { name: string; size: number; type?: string };
      const maxMb = v.maxSizeMb ?? 5;
      if (f.size > maxMb * 1024 * 1024) {
        errors[key] = custom || `"${label}" exceeds ${maxMb} MB limit.`;
      } else {
        sanitized[key] = f;
      }
      continue;
    }

    const str = typeof val === 'string' ? val.trim() : '';
    if (!str) {
      if (required) errors[key] = custom || `"${label}" is required.`;
      continue;
    }

    if (type === 'email' && !z.string().email().safeParse(str).success) {
      errors[key] = custom || `Enter a valid email for "${label}".`;
    } else if (
      type === 'url' &&
      (!z.string().url().safeParse(str).success || !/^https?:\/\//i.test(str))
    ) {
      errors[key] = custom || `Enter a valid http(s) URL for "${label}".`;
    } else if (type === 'phone') {
      const digits = str.replace(/\D/g, '');
      if (!/^[+\d\s()-]{7,20}$/.test(str) || digits.length < 7 || digits.length > 15) {
        errors[key] = custom || `Enter a valid phone number for "${label}".`;
      }
    } else if (type === 'date') {
      const today = getTodayIsoDate();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(str) || Number.isNaN(Date.parse(str))) {
        errors[key] = custom || `Enter a valid date for "${label}".`;
      } else if (v.relativeDate === 'past' && str >= today) {
        errors[key] = custom || `"${label}" must be a past date.`;
      } else if (v.relativeDate === 'future' && str < today) {
        errors[key] = custom || `"${label}" cannot be in the past.`;
      } else if (v.minDate && str < v.minDate) {
        errors[key] = custom || `"${label}" cannot be earlier than ${v.minDate}.`;
      } else if (v.maxDate && str > v.maxDate) {
        errors[key] = custom || `"${label}" cannot be later than ${v.maxDate}.`;
      }
    } else if (type === 'time') {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(str)) {
        errors[key] = custom || `Enter a valid time (HH:MM) for "${label}".`;
      } else if (v.minTime && str < v.minTime) {
        errors[key] = custom || `"${label}" must be at or after ${v.minTime}.`;
      } else if (v.maxTime && str > v.maxTime) {
        errors[key] = custom || `"${label}" must be at or before ${v.maxTime}.`;
      }
    } else if (
      (type === 'dropdown' || type === 'radio' || type === 'yes_no') &&
      options.length > 0 &&
      !options.includes(str)
    ) {
      errors[key] = custom || `Invalid option selected for "${label}".`;
    } else if (v.minLength != null && str.length < v.minLength) {
      errors[key] = custom || `"${label}" must be at least ${v.minLength} characters.`;
    } else if (v.maxLength != null && str.length > v.maxLength) {
      errors[key] = custom || `"${label}" must be at most ${v.maxLength} characters.`;
    } else if (v.pattern?.trim()) {
      const rx = safeRegex(v.pattern.trim());
      if (rx && !rx.test(str)) {
        errors[key] = custom || `"${label}" does not match required format.`;
      }
    }

    if (!errors[key]) sanitized[key] = str;
  }

  return { valid: Object.keys(errors).length === 0, errors, sanitized };
}
