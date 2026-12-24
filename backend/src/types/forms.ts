export type FieldType =
  | 'short_text'
  | 'long_text'
  | 'email'
  | 'phone'
  | 'url'
  | 'number'
  | 'date'
  | 'time'
  | 'radio'
  | 'checkbox'
  | 'dropdown'
  | 'rating'
  | 'nps'
  | 'yes_no'
  | 'file_upload'
  | 'signature';

export type RelativeDateRule = 'any' | 'past' | 'future';

export interface FieldValidation {
  minLength?: number | null;
  maxLength?: number | null;
  min?: number | null;
  max?: number | null;
  integerOnly?: boolean;
  pattern?: string | null;
  minDate?: string | null;
  maxDate?: string | null;
  relativeDate?: RelativeDateRule;
  minTime?: string | null;
  maxTime?: string | null;
  allowedTypes?: string | null;
  maxSizeMb?: number | null;
  message?: string | null;
}

export interface EdgeCondition {
  field: string;
  op: 'equals' | 'not_equals' | 'contains' | 'gt' | 'lt' | 'is_empty';
  value?: string;
}

export interface SchemaNode {
  id: string;
  type: FieldType | 'heroNode' | 'endNode' | 'section';
  position: { x: number; y: number };
  data: {
    key?: string;
    label?: string;
    helpText?: string;
    placeholder?: string;
    required?: boolean;
    options?: string[];
    validation?: FieldValidation;
    [k: string]: unknown;
  };
}

export interface SchemaEdge {
  id: string;
  source: string;
  target: string;
  condition?: EdgeCondition | null;
}

export interface SchemaPage {
  id: string;
  title: string;
  nodeIds: string[];
}

export interface FormSchemaDocument {
  schemaVersion: number;
  nodes: SchemaNode[];
  edges: SchemaEdge[];
  pages: SchemaPage[];
  settings: {
    submitLabel?: string;
    showProgress?: boolean;
  };
}
