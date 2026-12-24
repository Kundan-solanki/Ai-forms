import type { FieldType, FormField } from '@/types/forms';

export interface FieldTypeMeta {
  type: FieldType;
  label: string;
  description: string;
  defaultLabel: string;
  defaultPlaceholder: string;
  hasOptions: boolean;
  defaultOptions?: string[];
}

export const FIELD_TYPES: FieldTypeMeta[] = [
  {
    type: 'short_text',
    label: 'Short Text',
    description: 'Single-line text answer',
    defaultLabel: 'Full Name',
    defaultPlaceholder: 'Enter your answer',
    hasOptions: false,
  },
  {
    type: 'long_text',
    label: 'Long Text',
    description: 'Multi-line paragraph',
    defaultLabel: 'Additional Details',
    defaultPlaceholder: 'Write your response...',
    hasOptions: false,
  },
  {
    type: 'email',
    label: 'Email',
    description: 'Email format check',
    defaultLabel: 'Email Address',
    defaultPlaceholder: 'name@company.com',
    hasOptions: false,
  },
  {
    type: 'phone',
    label: 'Phone',
    description: 'Phone number field',
    defaultLabel: 'Phone Number',
    defaultPlaceholder: '+91 98765 43210',
    hasOptions: false,
  },
  {
    type: 'url',
    label: 'URL',
    description: 'Website or portfolio link',
    defaultLabel: 'Website URL',
    defaultPlaceholder: 'https://example.com',
    hasOptions: false,
  },
  {
    type: 'number',
    label: 'Number',
    description: 'Numeric value',
    defaultLabel: 'Team Size',
    defaultPlaceholder: '0',
    hasOptions: false,
  },
  {
    type: 'date',
    label: 'Date',
    description: 'Calendar date picker',
    defaultLabel: 'Preferred Date',
    defaultPlaceholder: '',
    hasOptions: false,
  },
  {
    type: 'time',
    label: 'Time',
    description: 'Time selector',
    defaultLabel: 'Preferred Time',
    defaultPlaceholder: '',
    hasOptions: false,
  },
  {
    type: 'dropdown',
    label: 'Dropdown',
    description: 'Select one from menu',
    defaultLabel: 'Select Track',
    defaultPlaceholder: 'Choose an option',
    hasOptions: true,
    defaultOptions: ['Option 1', 'Option 2', 'Option 3'],
  },
  {
    type: 'radio',
    label: 'Single Choice',
    description: 'Radio button choices',
    defaultLabel: 'Choose One',
    defaultPlaceholder: '',
    hasOptions: true,
    defaultOptions: ['Yes', 'No', 'Maybe'],
  },
  {
    type: 'checkbox',
    label: 'Multiple Choice',
    description: 'Checkbox options',
    defaultLabel: 'Select All That Apply',
    defaultPlaceholder: '',
    hasOptions: true,
    defaultOptions: ['Design', 'Engineering', 'Marketing'],
  },
  {
    type: 'rating',
    label: 'Rating',
    description: '1 to 5 star rating',
    defaultLabel: 'Rate your experience',
    defaultPlaceholder: '',
    hasOptions: false,
  },
  {
    type: 'nps',
    label: 'NPS Scale',
    description: '0 to 10 score scale',
    defaultLabel: 'How likely are you to recommend us?',
    defaultPlaceholder: '',
    hasOptions: false,
  },
  {
    type: 'yes_no',
    label: 'Yes / No',
    description: 'Quick binary choice',
    defaultLabel: 'Do you agree?',
    defaultPlaceholder: '',
    hasOptions: true,
    defaultOptions: ['Yes', 'No'],
  },
  {
    type: 'file_upload',
    label: 'File Upload',
    description: 'Document or image upload',
    defaultLabel: 'Upload Document',
    defaultPlaceholder: '',
    hasOptions: false,
  },
  {
    type: 'signature',
    label: 'Signature',
    description: 'Typed full-name signature',
    defaultLabel: 'Authorized Signature',
    defaultPlaceholder: 'Type your full name to sign',
    hasOptions: false,
  },
  {
    type: 'section',
    label: 'Section / Heading',
    description: 'Non-input heading & description',
    defaultLabel: 'Section Title',
    defaultPlaceholder: 'Add instructions or context for this section',
    hasOptions: false,
  },
];

export const HERO_PRESETS = [
  {
    id: 'indigo-glow',
    label: 'Indigo Wave',
    gradient: 'from-indigo-600 via-violet-600 to-purple-700',
  },
  {
    id: 'midnight-slate',
    label: 'Midnight Slate',
    gradient: 'from-slate-900 via-slate-800 to-indigo-950',
  },
  {
    id: 'emerald-teal',
    label: 'Emerald Mint',
    gradient: 'from-emerald-600 via-teal-600 to-cyan-700',
  },
  {
    id: 'sunset-amber',
    label: 'Warm Sunset',
    gradient: 'from-rose-500 via-orange-500 to-amber-500',
  },
];

export function slugifyFieldKey(label: string): string {
  return (
    label
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'field'
  );
}

export function createField(type: FieldType, overrides: Partial<FormField> = {}): FormField {
  const meta = FIELD_TYPES.find((item) => item.type === type) || FIELD_TYPES[0];
  const uid = `n_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const label = overrides.label || meta.defaultLabel;

  return {
    id: uid,
    key: overrides.key || `${slugifyFieldKey(label)}_${uid.slice(-4)}`,
    type: meta.type,
    label,
    helpText: overrides.helpText || '',
    placeholder: overrides.placeholder ?? meta.defaultPlaceholder,
    required: overrides.required ?? false,
    options: meta.hasOptions
      ? [...(overrides.options || meta.defaultOptions || [])]
      : [],
    validation: overrides.validation || {},
  };
}

export function getStarterFieldsByPurpose(purposeId: string): FormField[] {
  switch (purposeId) {
    case 'event':
      return [
        createField('short_text', { label: 'Full Name', key: 'full_name', placeholder: 'Aarav Sharma', required: true }),
        createField('email', { label: 'Email Address', key: 'email', placeholder: 'you@college.edu', required: true }),
        createField('dropdown', {
          label: 'Event Track',
          key: 'event_track',
          required: true,
          options: ['AI & ML Hackathon', 'UI/UX Design Sprint', 'Web3 Workshop'],
        }),
        createField('radio', {
          label: 'Attendance Mode',
          key: 'attendance_mode',
          required: true,
          options: ['In-Person', 'Virtual'],
        }),
      ];
    case 'lead':
      return [
        createField('short_text', { label: 'Your Name', key: 'name', placeholder: 'Priya Verma', required: true }),
        createField('email', { label: 'Work Email', key: 'work_email', placeholder: 'priya@company.com', required: true }),
        createField('dropdown', {
          label: 'Company Size',
          key: 'company_size',
          options: ['1-10', '11-50', '51-200', '200+'],
        }),
        createField('long_text', {
          label: 'What problem are you solving?',
          key: 'project_goals',
          placeholder: 'Tell us about your project goals...',
        }),
      ];
    case 'hiring':
      return [
        createField('short_text', { label: 'Candidate Full Name', key: 'candidate_name', required: true }),
        createField('email', { label: 'Email Address', key: 'email', required: true }),
        createField('number', { label: 'Years of Experience', key: 'experience_years', placeholder: '2', required: true }),
        createField('checkbox', {
          label: 'Primary Skills',
          key: 'primary_skills',
          options: ['Next.js / React', 'Node.js / Express', 'PostgreSQL', 'TypeScript'],
        }),
      ];
    case 'feedback':
      return [
        createField('rating', { label: 'Overall Rating', key: 'overall_rating', required: true }),
        createField('checkbox', {
          label: 'Which features do you use most?',
          key: 'top_features',
          options: ['Flow Builder', 'Live Preview', 'Entries CRM'],
        }),
        createField('long_text', {
          label: 'What should we improve next?',
          key: 'suggestions',
          placeholder: 'Share honest feedback...',
        }),
      ];
    default:
      return [];
  }
}
