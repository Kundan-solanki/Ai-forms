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
  | 'signature'
  | 'section';

export type RelativeDateRule = 'any' | 'past' | 'future';
export type ConditionOp =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'gt'
  | 'lt'
  | 'is_empty';

export interface EdgeCondition {
  field: string;
  op: ConditionOp;
  value?: string;
}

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

export interface UploadedFileValue {
  name: string;
  size: number;
  type: string;
  url?: string;
}

export type AnswerValue = string | number | string[] | UploadedFileValue | null | undefined;

export interface FormField {
  id: string;
  key: string;
  type: FieldType;
  label: string;
  helpText?: string;
  placeholder?: string;
  required: boolean;
  step?: number;
  options: string[];
  validation?: FieldValidation;
}

export interface FormConfig {
  name: string;
  title: string;
  description: string;
  heroBgUrl: string;
  pageBgUrl: string;
  heroPreset: string;
  purpose: string;
  submitLabel: string;
  showProgress?: boolean;
  captchaEnabled?: boolean;
  captchaProvider?: 'turnstile' | 'recaptcha';
  captchaSiteKey?: string;
  openAt?: string | null;
  closeAt?: string | null;
  responseLimit?: number | null;
  onePerEmail?: boolean;
  closedMessage?: string;
  successMessage?: string;
  redirectUrl?: string;
}

export interface FormAccessConfig {
  mode: 'key' | 'respondent_id' | 'email_otp';
  accessKey?: string;
  allowedIds?: string[];
  allowedEmails?: string[];
}

export interface SavedFormRecord {
  id: string;
  name: string;
  title: string;
  description: string;
  hero_bg_url: string;
  page_bg_url: string;
  slug: string;
  status: 'draft' | 'published' | 'closed' | 'archived';
  visibility: 'public' | 'private';
  access_config: FormAccessConfig;
  current_version_id: string;
  version_no: number;
  entry_count: number;
  owner_name: string;
  updated_at: string;
  schema: {
    schemaVersion: number;
    nodes: Array<{
      id: string;
      type: string;
      position: { x: number; y: number };
      data: Record<string, unknown>;
    }>;
    edges: Array<{
      id: string;
      source: string;
      target: string;
      condition?: EdgeCondition | null;
    }>;
    pages: Array<{ id: string; title: string; nodeIds: string[] }>;
    settings: {
      submitLabel?: string;
      showProgress?: boolean;
      heroPreset?: string;
      captchaEnabled?: boolean;
      captchaProvider?: 'turnstile' | 'recaptcha';
      captchaSiteKey?: string;
      openAt?: string | null;
      closeAt?: string | null;
      responseLimit?: number | null;
      onePerEmail?: boolean;
      closedMessage?: string;
      successMessage?: string;
      redirectUrl?: string;
    };
  };
}

export interface ContactRecord {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  tags: string[];
  notes: string;
  source_form_id?: string | null;
  source_form_name?: string | null;
  first_seen_at: string;
  last_seen_at: string;
  entry_count?: number;
}

export interface TemplateRecord {
  id: string;
  tenant_id: string | null;
  name: string;
  category: string;
  is_builtin?: boolean;
  schema: SavedFormRecord['schema'];
  created_at: string;
}

export interface TeamMemberRecord {
  id: string;
  name: string;
  email: string;
  status: string;
  email_verified_at: string | null;
  created_at: string;
}

export interface TeamInviteRecord {
  id: string;
  email: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface ActivityLogRecord {
  id: string;
  action: string;
  entity: string;
  entity_id: string | null;
  meta: Record<string, unknown>;
  ts: string;
  actor_name: string;
}

export interface WebhookRecord {
  id: string;
  form_id: string;
  url: string;
  enabled: boolean;
  created_at: string;
}

export interface WebhookDeliveryRecord {
  id: string;
  webhook_id: string;
  entry_id: string;
  status_code: number | null;
  attempts: number;
  last_attempt_at: string | null;
}

export interface FormConnectorsConfig {
  slackWebhookUrl: string;
  googleSheetWebhookUrl: string;
  notifyEmails: string[];
  sendConfirmationEmail: boolean;
}

export interface FormVersionRecord {
  id: string;
  version_no: number;
  is_published: boolean;
  published_at: string | null;
  created_at: string;
  node_count?: number;
  schema?: SavedFormRecord['schema'];
}

export interface DraftRecord {
  id: string;
  form_id: string;
  form_name?: string;
  respondent_key: string;
  answers: Record<string, AnswerValue>;
  updated_at: string;
}

export interface FormAnalyticsReport {
  form: { id: string; name: string; title: string };
  days: number;
  summary: {
    views: number;
    starts: number;
    completions: number;
    completionRate: number;
    avgCompletionSec: number;
  };
  funnel: Array<{ nodeId: string; label: string; completions: number; rate: number }>;
  sources: Array<{ name: string; count: number }>;
  devices: Array<{ name: string; count: number }>;
  countries: Array<{ name: string; count: number }>;
  daily: Array<{ date: string; views: number; completions: number }>;
}

export interface EntryRecord {
  id: string;
  form_id: string;
  form_name: string;
  form_version_id: string;
  answers: Record<string, AnswerValue>;
  respondent_email: string | null;
  status: string;
  tags: string[];
  assignee_id: string | null;
  notes: string;
  submitted_at: string;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  key_prefix: string;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  logo_url?: string;
  default_sender_name?: string;
  timezone?: string;
  date_format?: string;
  mask_mcp_pii?: boolean;
  plan?: string;
}

export interface TenantUser {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  emailVerified?: boolean;
}

export interface AuthSession {
  user: TenantUser;
  tenant: Tenant;
  accessToken: string;
  accessTokenExpiresAt: number;
  refreshTokenExpiresAt: number;
}
