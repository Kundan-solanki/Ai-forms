'use client';

import { useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Monitor, Tablet, Smartphone, Star, Code2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { HERO_PRESETS } from '@/lib/formSchema';
import {
  getCheckboxHint,
  getTodayIsoDate,
  resolveActiveFields,
  validateFormAnswers,
  validateSingleField,
} from '@/lib/formValidation';
import type { AnswerValue, EdgeCondition, FormConfig, FormField, UploadedFileValue } from '@/types/forms';

type DeviceSize = 'desktop' | 'tablet' | 'mobile';

interface FormLivePreviewProps {
  config: FormConfig;
  fields: FormField[];
  edges?: Array<{
    source: string;
    target: string;
    data?: { condition?: EdgeCondition | null };
    condition?: EdgeCondition | null;
  }>;
  onValidSubmit?: (
    answers: Record<string, AnswerValue>,
    captchaToken?: string
  ) => Promise<void> | void;
  onUploadFile?: (file: File, field: FormField) => Promise<UploadedFileValue>;
  onFirstStart?: () => void;
  onFieldComplete?: (field: FormField) => void;
  submitMode?: 'preview' | 'live';
  initialAnswers?: Record<string, AnswerValue>;
  onAnswersChange?: (answers: Record<string, AnswerValue>) => void;
}

export default function FormLivePreview({
  config,
  fields,
  edges = [],
  onValidSubmit,
  onUploadFile,
  onFirstStart,
  onFieldComplete,
  submitMode = 'preview',
  initialAnswers = {},
  onAnswersChange,
}: FormLivePreviewProps) {
  const [device, setDevice] = useState<DeviceSize>('desktop');
  const [showSubmissionPayload, setShowSubmissionPayload] = useState(false);
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>(initialAnswers);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [startedOnce, setStartedOnce] = useState(false);
  const [captchaToken, setCaptchaToken] = useState('');

  const activePreset =
    HERO_PRESETS.find((item) => item.id === config.heroPreset) || HERO_PRESETS[0];

  const activeFields = useMemo(
    () => resolveActiveFields(fields, edges, answers),
    [fields, edges, answers]
  );

  const stepsList = useMemo(() => {
    const unique = Array.from(new Set(activeFields.map((f) => f.step ?? 1))).sort((a, b) => a - b);
    return unique.length > 0 ? unique : [1];
  }, [activeFields]);

  const safeStepIdx = Math.min(currentStepIdx, stepsList.length - 1);
  const currentStep = stepsList[safeStepIdx];
  const visibleStepFields = useMemo(
    () => activeFields.filter((f) => (f.step ?? 1) === currentStep),
    [activeFields, currentStep]
  );
  const isMultiStep = stepsList.length > 1;

  function updateAnswers(next: Record<string, AnswerValue>) {
    setAnswers(next);
    onAnswersChange?.(next);
  }

  function revalidateIfNeeded(field: FormField, nextVal: AnswerValue) {
    if (!submittedOnce && !errors[field.key]) return;
    const err = validateSingleField(field, nextVal);
    setErrors((prev) => {
      const copy = { ...prev };
      if (err) copy[field.key] = err;
      else delete copy[field.key];
      return copy;
    });
  }

  function handleAnswerChange(field: FormField, value: AnswerValue) {
    if (!startedOnce) {
      setStartedOnce(true);
      onFirstStart?.();
    }
    const next = { ...answers, [field.key]: value };
    updateAnswers(next);
    revalidateIfNeeded(field, value);
  }

  function handleBlur(field: FormField) {
    const err = validateSingleField(field, answers[field.key]);
    setErrors((prev) => {
      const copy = { ...prev };
      if (err) copy[field.key] = err;
      else delete copy[field.key];
      return copy;
    });
    if (!err && field.type !== 'section') {
      const val = answers[field.key];
      const hasValue = Array.isArray(val) ? val.length > 0 : val != null && String(val).trim() !== '';
      if (hasValue) onFieldComplete?.(field);
    }
  }

  function handleCheckboxToggle(field: FormField, option: string) {
    const current = Array.isArray(answers[field.key])
      ? (answers[field.key] as string[])
      : [];
    const exists = current.includes(option);
    const nextVal = exists
      ? current.filter((item) => item !== option)
      : [...current, option];

    const next = { ...answers, [field.key]: nextVal };
    updateAnswers(next);
    revalidateIfNeeded(field, nextVal);
  }

  function handleNextStep() {
    const stepValidation = validateFormAnswers(visibleStepFields, answers);
    setErrors((prev) => ({ ...prev, ...stepValidation.errors }));
    if (!stepValidation.valid) {
      toast.error('Please fix the errors on this step before continuing.');
      return;
    }
    setCurrentStepIdx((i) => Math.min(stepsList.length - 1, i + 1));
  }

  async function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmittedOnce(true);

    const result = validateFormAnswers(activeFields, answers);
    setErrors(result.errors);

    if (!result.valid) {
      const errorCount = Object.keys(result.errors).length;
      toast.error(`Please fix ${errorCount} validation error${errorCount > 1 ? 's' : ''}.`);
      return;
    }

    if (config.captchaEnabled && !captchaToken) {
      toast.error('Please complete the CAPTCHA verification check.');
      return;
    }

    if (onValidSubmit) {
      await onValidSubmit(answers, captchaToken || undefined);
      return;
    }

    toast.success('All active fields passed Zod validation! (Test mode — no entry saved)');
  }

  const widthClass =
    submitMode === 'live'
      ? 'max-w-2xl'
      : device === 'mobile'
      ? 'max-w-sm'
      : device === 'tablet'
      ? 'max-w-lg'
      : 'max-w-2xl';

  const progressPct = Math.round(((safeStepIdx + 1) / stepsList.length) * 100);

  return (
    <div
      className={cn(
        'bg-cover bg-center',
        submitMode === 'preview' ? 'rounded-lg border bg-muted/50 p-4 sm:p-6' : 'min-h-screen bg-muted/40 px-4 py-8 sm:py-12'
      )}
      style={config.pageBgUrl ? { backgroundImage: `url(${config.pageBgUrl})` } : undefined}
    >
      {submitMode === 'preview' && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background px-3 py-2">
          <span className="text-xs font-medium text-muted-foreground">Live Preview (Test Mode)</span>

          <div className="flex items-center gap-2">
            <Tabs value={device} onValueChange={(v) => setDevice(v as DeviceSize)}>
              <TabsList>
                <TabsTrigger value="desktop">
                  <Monitor className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Desktop</span>
                </TabsTrigger>
                <TabsTrigger value="tablet">
                  <Tablet className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Tablet</span>
                </TabsTrigger>
                <TabsTrigger value="mobile">
                  <Smartphone className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Mobile</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>

            <Button
              type="button"
              variant={showSubmissionPayload ? 'secondary' : 'outline'}
              size="sm"
              onClick={() => setShowSubmissionPayload((prev) => !prev)}
              className="h-8"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>JSON</span>
            </Button>
          </div>
        </div>
      )}

      <Card className={cn('mx-auto overflow-hidden transition-all', widthClass)}>
        <div className="h-32 sm:h-40 w-full overflow-hidden border-b bg-zinc-900">
          {config.heroBgUrl ? (
            <img src={config.heroBgUrl} alt={config.title} className="h-full w-full object-cover" />
          ) : (
            <div className={cn('h-full w-full bg-gradient-to-r', activePreset.gradient)} />
          )}
        </div>

        <form onSubmit={handleFormSubmit} className="p-5 sm:p-7 space-y-5" noValidate>
          <div className="border-b pb-4">
            <h2 className="text-xl font-semibold tracking-tight">
              {config.title || 'Untitled Form'}
            </h2>
            {config.description && (
              <p className="mt-1 text-sm text-muted-foreground">{config.description}</p>
            )}

            {isMultiStep && (
              <div className="mt-4 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    Step {safeStepIdx + 1} of {stepsList.length}
                  </span>
                  <span>{progressPct}%</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {visibleStepFields.length === 0 ? (
            <p className="rounded-md border border-dashed p-6 text-center text-xs text-muted-foreground">
              Add or drag fields onto the canvas to see them here.
            </p>
          ) : (
            <div className="space-y-4">
              {visibleStepFields.map((field) => (
                <PreviewFieldInput
                  key={field.id}
                  field={field}
                  value={answers[field.key]}
                  error={errors[field.key]}
                  onChange={(val) => handleAnswerChange(field, val)}
                  onBlur={() => handleBlur(field)}
                  onToggleCheckbox={(opt) => handleCheckboxToggle(field, opt)}
                  onUploadFile={onUploadFile}
                />
              ))}
            </div>
          )}

          {/* Honeypot anti-spam trap (hidden from real users) */}
          <input type="text" name="_hp" tabIndex={-1} autoComplete="off" className="hidden" />

          {config.captchaEnabled && (
            <div className="rounded-md border bg-muted/30 p-3 flex items-center justify-between gap-3">
              <label className="flex items-center gap-2.5 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(captchaToken)}
                  onChange={(e) =>
                    setCaptchaToken(e.target.checked ? `verified_${config.captchaProvider || 'turnstile'}_${Date.now()}` : '')
                  }
                />
                <span>
                  Verify you are human ({config.captchaProvider === 'recaptcha' ? 'reCAPTCHA' : 'Cloudflare Turnstile'})
                </span>
              </label>
              <span className="text-[10px] text-muted-foreground font-mono">Anti-bot</span>
            </div>
          )}

          <div className="flex items-center justify-between gap-3 pt-1">
            {isMultiStep && safeStepIdx > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setCurrentStepIdx((i) => Math.max(0, i - 1))}
              >
                Back
              </Button>
            )}

            {isMultiStep && safeStepIdx < stepsList.length - 1 ? (
              <Button type="button" onClick={handleNextStep} className="ml-auto">
                Next Step
              </Button>
            ) : (
              <Button type="submit" className={isMultiStep ? 'ml-auto' : 'w-full'}>
                {config.submitLabel || 'Submit'}
              </Button>
            )}
          </div>
        </form>
      </Card>

      {submitMode === 'preview' && showSubmissionPayload && (
        <div className="mx-auto mt-4 max-w-2xl rounded-lg border bg-zinc-950 p-4 text-zinc-100 space-y-2">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Submission Payload (Keyed by Field ID)</span>
            <span>Schema v1</span>
          </div>
          <pre className="overflow-x-auto rounded bg-zinc-900 p-3 text-xs text-zinc-200">
            {JSON.stringify({ answers }, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

interface PreviewFieldInputProps {
  field: FormField;
  value: AnswerValue;
  error?: string;
  onChange: (val: AnswerValue) => void;
  onBlur: () => void;
  onToggleCheckbox: (opt: string) => void;
  onUploadFile?: (file: File, field: FormField) => Promise<UploadedFileValue>;
}

function PreviewFieldInput({
  field,
  value,
  error,
  onChange,
  onBlur,
  onToggleCheckbox,
  onUploadFile,
}: PreviewFieldInputProps) {
  const [uploading, setUploading] = useState(false);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) {
      onChange(null);
      return;
    }

    if (onUploadFile) {
      setUploading(true);
      try {
        const uploaded = await onUploadFile(file, field);
        onChange(uploaded);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'File upload failed.');
      } finally {
        setUploading(false);
      }
      return;
    }

    const meta: UploadedFileValue = {
      name: file.name,
      size: file.size,
      type: file.type,
    };
    onChange(meta);
  }

  const invalidRing = error ? 'border-destructive focus-visible:ring-destructive' : '';
  const checkboxHint = field.type === 'checkbox' ? getCheckboxHint(field) : null;
  const maxCheckboxes = field.type === 'checkbox' ? field.validation?.max ?? null : null;
  const selectedArray = Array.isArray(value) ? value : [];
  const maxLength = field.validation?.maxLength ?? null;
  const textLen = typeof value === 'string' ? value.length : 0;
  const todayIso = field.type === 'date' ? getTodayIsoDate() : undefined;

  if (field.type === 'section') {
    return (
      <div className="border-t pt-4 first:border-t-0 first:pt-0 space-y-1">
        <h3 className="text-base font-semibold tracking-tight">{field.label || 'Section'}</h3>
        {(field.helpText || field.placeholder) && (
          <p className="text-xs text-muted-foreground">{field.helpText || field.placeholder}</p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <Label className={cn(error && 'text-destructive')}>
          {field.label || 'Untitled Question'}
          {field.required && <span className="ml-1 text-destructive">*</span>}
        </Label>
        {(field.type === 'short_text' || field.type === 'long_text') && maxLength != null && (
          <span
            className={cn(
              'text-[11px] text-muted-foreground',
              textLen > maxLength && 'text-destructive font-medium'
            )}
          >
            {textLen}/{maxLength}
          </span>
        )}
      </div>

      {field.helpText && <p className="text-xs text-muted-foreground">{field.helpText}</p>}
      {checkboxHint && <p className="text-xs text-muted-foreground">{checkboxHint}</p>}

      {field.type === 'long_text' && (
        <Textarea
          rows={3}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={field.placeholder}
          className={invalidRing}
        />
      )}

      {(field.type === 'short_text' ||
        field.type === 'email' ||
        field.type === 'phone' ||
        field.type === 'url' ||
        field.type === 'number' ||
        field.type === 'date' ||
        field.type === 'time') && (
        <Input
          type={
            field.type === 'short_text'
              ? 'text'
              : field.type === 'phone'
              ? 'tel'
              : field.type
          }
          min={
            field.type === 'number' && field.validation?.min != null
              ? field.validation.min
              : field.type === 'date'
              ? field.validation?.relativeDate === 'future'
                ? todayIso
                : field.validation?.minDate || undefined
              : field.type === 'time' && field.validation?.minTime
              ? field.validation.minTime
              : undefined
          }
          max={
            field.type === 'number' && field.validation?.max != null
              ? field.validation.max
              : field.type === 'date'
              ? field.validation?.relativeDate === 'past'
                ? todayIso
                : field.validation?.maxDate || undefined
              : field.type === 'time' && field.validation?.maxTime
              ? field.validation.maxTime
              : undefined
          }
          step={field.type === 'number' && field.validation?.integerOnly ? 1 : undefined}
          value={typeof value === 'string' || typeof value === 'number' ? String(value) : ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={field.placeholder}
          className={invalidRing}
        />
      )}

      {field.type === 'signature' && (
        <Input
          type="text"
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={field.placeholder || 'Type your full name'}
          className={cn('font-serif italic text-base', invalidRing)}
        />
      )}

      {field.type === 'file_upload' && (
        <div className="space-y-1">
          <label
            className={cn(
              'flex cursor-pointer items-center justify-between rounded-md border border-dashed bg-muted/30 px-3 py-2.5 text-xs hover:bg-muted/60',
              error && 'border-destructive'
            )}
          >
            <span className="flex items-center gap-2 text-muted-foreground truncate">
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {uploading
                  ? 'Uploading file...'
                  : value && typeof value === 'object' && 'name' in value
                  ? `${value.name} (${(value.size / 1024).toFixed(1)} KB)`
                  : 'Choose file to upload'}
              </span>
            </span>
            <input
              type="file"
              accept={field.validation?.allowedTypes || undefined}
              onChange={handleFileChange}
              className="hidden"
            />
          </label>
          <p className="text-[11px] text-muted-foreground">
            {field.validation?.allowedTypes
              ? `Allowed: ${field.validation.allowedTypes}`
              : 'Any file type'}
            {` · Max ${field.validation?.maxSizeMb ?? 5} MB`}
          </p>
        </div>
      )}

      {field.type === 'dropdown' && (
        <select
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          className={cn(
            'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            invalidRing
          )}
        >
          <option value="">Select an option</option>
          {field.options.map((opt, idx) => (
            <option key={idx} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      )}

      {(field.type === 'radio' || field.type === 'yes_no') && (
        <div className="space-y-1.5 pt-1">
          {field.options.map((opt, idx) => (
            <label key={idx} className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="radio"
                name={`preview_${field.id}`}
                checked={value === opt}
                onChange={() => onChange(opt)}
                className="h-4 w-4 accent-zinc-900"
              />
              <span>{opt}</span>
            </label>
          ))}
        </div>
      )}

      {field.type === 'checkbox' && (
        <div className="space-y-1.5 pt-1">
          {field.options.map((opt, idx) => {
            const checked = selectedArray.includes(opt);
            const atLimit = maxCheckboxes != null && !checked && selectedArray.length >= maxCheckboxes;
            return (
              <label
                key={idx}
                className={cn(
                  'flex items-center gap-2 text-sm',
                  atLimit ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={atLimit}
                  onChange={() => onToggleCheckbox(opt)}
                  className="h-4 w-4 rounded accent-zinc-900"
                />
                <span>{opt}</span>
              </label>
            );
          })}
        </div>
      )}

      {field.type === 'rating' && (
        <div className="flex items-center gap-1 pt-1">
          {[1, 2, 3, 4, 5].map((star) => {
            const active = Number(value || 0) >= star;
            return (
              <button
                key={star}
                type="button"
                onClick={() => onChange(star)}
                className={cn(
                  'rounded p-1 transition-colors cursor-pointer',
                  active ? 'text-amber-500' : 'text-muted-foreground/30 hover:text-amber-400'
                )}
              >
                <Star className="h-5 w-5 fill-current" />
              </button>
            );
          })}
        </div>
      )}

      {field.type === 'nps' && (
        <div className="grid grid-cols-11 gap-1 pt-1">
          {Array.from({ length: 11 }, (_, n) => (
            <button
              key={n}
              type="button"
              onClick={() => onChange(n)}
              className={cn(
                'h-8 rounded-md border text-xs font-medium transition-colors cursor-pointer',
                value === n
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-background hover:bg-accent'
              )}
            >
              {n}
            </button>
          ))}
        </div>
      )}

      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
    </div>
  );
}
