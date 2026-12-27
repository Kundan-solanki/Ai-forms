'use client';

import type { ChangeEvent } from 'react';
import {
  ImagePlus,
  Trash2,
  Copy,
  Plus,
  X,
  ArrowUp,
  ArrowDown,
  SlidersHorizontal,
  GitBranch,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { uploadWorkspaceImage } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { FIELD_TYPES, HERO_PRESETS } from '@/lib/formSchema';
import { validateFieldConfigConsistency } from '@/lib/formValidation';
import {
  END_NODE_ID,
  HERO_NODE_ID,
  type BuilderEdge,
  type BuilderNode,
  type QuestionNodeData,
} from '@/lib/flowLayout';
import type {
  ConditionOp,
  EdgeCondition,
  FieldType,
  FieldValidation,
  FormAccessConfig,
  FormConfig,
  FormField,
  RelativeDateRule,
} from '@/types/forms';

interface NodeInspectorProps {
  selectedNode: BuilderNode | null;
  selectedEdge: BuilderEdge | null;
  allFields: FormField[];
  formConfig: FormConfig;
  visibility: 'public' | 'private';
  accessConfig: FormAccessConfig;
  onUpdateVisibility: (vis: 'public' | 'private', access: FormAccessConfig) => void;
  onUpdateConfig: (patch: Partial<FormConfig>) => void;
  onUpdateField: (nodeId: string, patch: Partial<FormField>) => void;
  onUpdateEdgeCondition: (edgeId: string, condition: EdgeCondition | null) => void;
  onDeleteEdge: (edgeId: string) => void;
  onMoveField: (nodeId: string, direction: -1 | 1) => void;
  onDuplicateField: (nodeId: string) => void;
  onDeleteField: (nodeId: string) => void;
  onCloseMobile: () => void;
}

const NO_PLACEHOLDER_TYPES: FieldType[] = [
  'date',
  'time',
  'rating',
  'nps',
  'file_upload',
  'dropdown',
  'radio',
  'checkbox',
  'yes_no',
];

const TEXT_LENGTH_TYPES: FieldType[] = [
  'short_text',
  'long_text',
  'email',
  'phone',
  'url',
  'signature',
];

function isValidRegexPattern(pattern: string): boolean {
  if (!pattern.trim()) return true;
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

export default function NodeInspector({
  selectedNode,
  selectedEdge,
  allFields,
  formConfig,
  visibility,
  accessConfig,
  onUpdateVisibility,
  onUpdateConfig,
  onUpdateField,
  onUpdateEdgeCondition,
  onDeleteEdge,
  onMoveField,
  onDuplicateField,
  onDeleteField,
  onCloseMobile,
}: NodeInspectorProps) {
  const { tenant } = useAuth();
  if (selectedEdge) {
    const cond = selectedEdge.data?.condition || null;
    const defaultField = cond?.field || allFields[0]?.key || '';

    function setCond(patch: Partial<EdgeCondition>) {
      if (!selectedEdge) return;
      onUpdateEdgeCondition(selectedEdge.id, {
        field: patch.field ?? cond?.field ?? defaultField,
        op: patch.op ?? cond?.op ?? 'equals',
        value: patch.value ?? cond?.value ?? '',
      });
    }

    return (
      <aside className="fixed inset-y-0 right-0 z-30 w-80 max-w-full border-l bg-background shadow-lg lg:static lg:shadow-none flex flex-col">
        <div className="flex items-center justify-between border-b px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
            <GitBranch className="h-3.5 w-3.5" />
            Edge Condition
          </span>
          <Button type="button" variant="ghost" size="icon" onClick={onCloseMobile} className="h-7 w-7 lg:hidden">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <p className="text-xs text-muted-foreground">
            Route respondents down this edge only when the condition matches. Leave empty to always follow.
          </p>

          <div className="space-y-1.5">
            <Label className="text-xs">Source Field</Label>
            <select
              value={cond?.field || ''}
              onChange={(e) => {
                if (!e.target.value) {
                  onUpdateEdgeCondition(selectedEdge.id, null);
                } else {
                  setCond({ field: e.target.value });
                }
              }}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs"
            >
              <option value="">Always follow (no condition)</option>
              {allFields.map((f) => (
                <option key={f.id} value={f.key}>
                  {f.label} ({f.key})
                </option>
              ))}
            </select>
          </div>

          {cond?.field && (
            <>
              <div className="space-y-1.5">
                <Label className="text-xs">Operator</Label>
                <select
                  value={cond.op}
                  onChange={(e) => setCond({ op: e.target.value as ConditionOp })}
                  className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-xs"
                >
                  <option value="equals">Equals</option>
                  <option value="not_equals">Not equals</option>
                  <option value="contains">Contains</option>
                  <option value="gt">Greater than</option>
                  <option value="lt">Less than</option>
                  <option value="is_empty">Is empty</option>
                </select>
              </div>

              {cond.op !== 'is_empty' && (
                <div className="space-y-1.5">
                  <Label className="text-xs">Match Value</Label>
                  <Input
                    value={cond.value || ''}
                    onChange={(e) => setCond({ value: e.target.value })}
                    placeholder="e.g. Yes"
                    className="h-8 text-xs"
                  />
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="w-full"
                onClick={() => onUpdateEdgeCondition(selectedEdge.id, null)}
              >
                Clear Condition
              </Button>
            </>
          )}

          <Separator />

          <Button
            type="button"
            variant="destructive"
            size="sm"
            className="w-full"
            onClick={() => onDeleteEdge(selectedEdge.id)}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Remove Edge</span>
          </Button>
        </div>
      </aside>
    );
  }

  if (!selectedNode) {
    return (
      <aside className="hidden lg:flex w-80 shrink-0 flex-col items-center justify-center border-l bg-background p-6 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-md border bg-muted">
          <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
        </div>
        <p className="mt-3 text-sm font-medium">Node &amp; Edge Inspector</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Select any node to edit fields and validation, or click an arrow edge to add conditional logic.
        </p>
      </aside>
    );
  }

  const isHero = selectedNode.id === HERO_NODE_ID;
  const isEnd = selectedNode.id === END_NODE_ID;
  const field =
    selectedNode.type === 'questionNode'
      ? (selectedNode.data as QuestionNodeData).field
      : undefined;
  const typeMeta = FIELD_TYPES.find((item) => item.type === field?.type);

  function updateValidation(patch: Partial<FieldValidation>) {
    if (!field || !selectedNode) return;
    onUpdateField(selectedNode.id, {
      validation: { ...field.validation, ...patch },
    });
  }

  async function handleImageUpload(
    e: ChangeEvent<HTMLInputElement>,
    targetKey: 'heroBgUrl' | 'pageBgUrl'
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please upload a valid image file.');
      return;
    }

    try {
      const folder = targetKey === 'heroBgUrl' ? 'hero-backgrounds' : 'page-backgrounds';
      const uploaded = await uploadWorkspaceImage(file, folder, tenant?.slug);
      onUpdateConfig({ [targetKey]: uploaded.url });
      toast.success(
        uploaded.viaCloudinary
          ? `${targetKey === 'heroBgUrl' ? 'Hero' : 'Page'} image uploaded to Cloudinary.`
          : `${targetKey === 'heroBgUrl' ? 'Hero' : 'Page'} background updated locally.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Image upload failed.');
    }
  }

  function handleTypeChange(nextType: FieldType) {
    if (!field || !selectedNode) return;
    const nextMeta = FIELD_TYPES.find((item) => item.type === nextType);
    onUpdateField(selectedNode.id, {
      type: nextType,
      options: nextMeta?.hasOptions
        ? field.options?.length
          ? field.options
          : [...(nextMeta.defaultOptions || [])]
        : [],
      validation: {},
    });
  }

  function handleOptionChange(optIdx: number, value: string) {
    if (!field || !selectedNode) return;
    onUpdateField(selectedNode.id, {
      options: field.options.map((opt, idx) => (idx === optIdx ? value : opt)),
    });
  }

  function handleAddOption() {
    if (!field || !selectedNode) return;
    const nextNum = (field.options?.length || 0) + 1;
    onUpdateField(selectedNode.id, {
      options: [...(field.options || []), `Option ${nextNum}`],
    });
  }

  function handleRemoveOption(optIdx: number) {
    if (!field || !selectedNode || (field.options?.length || 0) <= 1) return;
    onUpdateField(selectedNode.id, {
      options: field.options.filter((_, idx) => idx !== optIdx),
    });
  }

  const regexIsValid = isValidRegexPattern(field?.validation?.pattern || '');
  const consistencyError = field ? validateFieldConfigConsistency(field) : null;

  return (
    <aside className="fixed inset-y-0 right-0 z-30 w-80 max-w-full border-l bg-background shadow-lg lg:static lg:shadow-none flex flex-col">
      <div className="flex items-center justify-between border-b px-4 py-2.5">
        <span className="text-xs font-semibold">
          {isHero ? 'Hero, Page & Access' : isEnd ? 'End Node Settings' : 'Field Properties'}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onCloseMobile}
          className="h-7 w-7 lg:hidden"
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {isHero && (
          <>
            <div className="space-y-1.5">
              <Label className="text-xs">Internal Form Name</Label>
              <Input
                value={formConfig.name}
                onChange={(e) => onUpdateConfig({ name: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Public Hero Title</Label>
              <Input
                value={formConfig.title}
                onChange={(e) => onUpdateConfig({ title: e.target.value })}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Description</Label>
              <Textarea
                rows={3}
                value={formConfig.description}
                onChange={(e) => onUpdateConfig({ description: e.target.value })}
              />
            </div>

            <Separator />

            {/* Visibility & Private Access */}
            <div className="space-y-2.5 rounded-md border bg-muted/30 p-3">
              <p className="text-xs font-semibold">Visibility &amp; Access</p>
              <select
                value={visibility}
                onChange={(e) =>
                  onUpdateVisibility(e.target.value as 'public' | 'private', accessConfig)
                }
                className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="public">Public (anyone with link)</option>
                <option value="private">Private (gated access)</option>
              </select>

              {visibility === 'private' && (
                <div className="space-y-2">
                  <select
                    value={accessConfig.mode}
                    onChange={(e) =>
                      onUpdateVisibility('private', {
                        ...accessConfig,
                        mode: e.target.value as FormAccessConfig['mode'],
                      })
                    }
                    className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  >
                    <option value="key">Access Key</option>
                    <option value="respondent_id">Respondent ID Allow-list</option>
                    <option value="email_otp">Email Allow-list + 6-digit OTP</option>
                  </select>

                  {accessConfig.mode === 'key' && (
                    <Input
                      value={accessConfig.accessKey || ''}
                      onChange={(e) =>
                        onUpdateVisibility('private', {
                          ...accessConfig,
                          accessKey: e.target.value,
                        })
                      }
                      placeholder="Secret access key"
                      className="h-8 text-xs"
                    />
                  )}

                  {accessConfig.mode === 'respondent_id' && (
                    <Input
                      value={(accessConfig.allowedIds || []).join(', ')}
                      onChange={(e) =>
                        onUpdateVisibility('private', {
                          ...accessConfig,
                          allowedIds: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Comma-separated IDs (e.g. EMP01, EMP02)"
                      className="h-8 text-xs"
                    />
                  )}

                  {accessConfig.mode === 'email_otp' && (
                    <Input
                      value={(accessConfig.allowedEmails || []).join(', ')}
                      onChange={(e) =>
                        onUpdateVisibility('private', {
                          ...accessConfig,
                          allowedEmails: e.target.value
                            .split(',')
                            .map((s) => s.trim().toLowerCase())
                            .filter(Boolean),
                        })
                      }
                      placeholder="Allowed emails (leave blank for any)"
                      className="h-8 text-xs"
                    />
                  )}
                </div>
              )}
            </div>

            <Separator />

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Hero Background Image</Label>
                {formConfig.heroBgUrl && (
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ heroBgUrl: '' })}
                    className="text-xs text-destructive hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-xs font-medium hover:bg-muted">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Upload Hero Image</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleImageUpload(e, 'heroBgUrl')}
                  className="hidden"
                />
              </label>
              <Input
                type="url"
                value={formConfig.heroBgUrl}
                onChange={(e) => onUpdateConfig({ heroBgUrl: e.target.value })}
                placeholder="Or paste image URL"
                className="text-xs"
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs">Page Background Image</Label>
                {formConfig.pageBgUrl && (
                  <button
                    type="button"
                    onClick={() => onUpdateConfig({ pageBgUrl: '' })}
                    className="text-xs text-destructive hover:underline"
                  >
                    Remove
                  </button>
                )}
              </div>
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-xs font-medium hover:bg-muted">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Upload Page Background</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleImageUpload(e, 'pageBgUrl')}
                  className="hidden"
                />
              </label>
              <Input
                type="url"
                value={formConfig.pageBgUrl}
                onChange={(e) => onUpdateConfig({ pageBgUrl: e.target.value })}
                placeholder="Or paste background URL"
                className="text-xs"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs">Default Cover</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {HERO_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => onUpdateConfig({ heroPreset: preset.id, heroBgUrl: '' })}
                    className={cn(
                      'flex items-center gap-2 rounded-md border p-1.5 text-xs transition-colors cursor-pointer',
                      !formConfig.heroBgUrl && formConfig.heroPreset === preset.id
                        ? 'border-primary bg-secondary'
                        : 'hover:bg-accent/50'
                    )}
                  >
                    <span className={cn('h-3.5 w-3.5 rounded-sm bg-gradient-to-r', preset.gradient)} />
                    <span className="truncate">{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 rounded-md border bg-muted/30 p-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold">CAPTCHA Protection</p>
                  <p className="text-[11px] text-muted-foreground">
                    Require anti-bot check before submit
                  </p>
                </div>
                <Switch
                  checked={Boolean(formConfig.captchaEnabled)}
                  onCheckedChange={(checked) => onUpdateConfig({ captchaEnabled: checked })}
                />
              </div>

              {formConfig.captchaEnabled && (
                <div className="space-y-2 border-t pt-2">
                  <div className="space-y-1">
                    <Label className="text-xs">Provider</Label>
                    <select
                      value={formConfig.captchaProvider || 'turnstile'}
                      onChange={(e) =>
                        onUpdateConfig({
                          captchaProvider: e.target.value as 'turnstile' | 'recaptcha',
                        })
                      }
                      className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="turnstile">Cloudflare Turnstile</option>
                      <option value="recaptcha">Google reCAPTCHA v2</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Site Key (optional in preview)</Label>
                    <Input
                      value={formConfig.captchaSiteKey || ''}
                      onChange={(e) => onUpdateConfig({ captchaSiteKey: e.target.value })}
                      placeholder="0x4AAAAAA..."
                      className="h-8 text-xs font-mono"
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-3 rounded-md border bg-muted/30 p-3">
              <p className="text-xs font-semibold">Schedule, Limits &amp; Post-Submit</p>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Open Date</Label>
                  <Input
                    type="date"
                    value={formConfig.openAt ? String(formConfig.openAt).slice(0, 10) : ''}
                    onChange={(e) =>
                      onUpdateConfig({ openAt: e.target.value ? `${e.target.value}T00:00:00Z` : null })
                    }
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground">Close Date</Label>
                  <Input
                    type="date"
                    value={formConfig.closeAt ? String(formConfig.closeAt).slice(0, 10) : ''}
                    onChange={(e) =>
                      onUpdateConfig({ closeAt: e.target.value ? `${e.target.value}T23:59:59Z` : null })
                    }
                    className="h-8 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Response Limit (optional)</Label>
                <Input
                  type="number"
                  min={1}
                  value={formConfig.responseLimit ?? ''}
                  onChange={(e) =>
                    onUpdateConfig({
                      responseLimit: e.target.value ? Number(e.target.value) : null,
                    })
                  }
                  placeholder="Unlimited"
                  className="h-8 text-xs"
                />
              </div>

              <div className="flex items-center justify-between">
                <Label htmlFor="onePerEmailSwitch" className="text-xs font-normal">
                  One response per email
                </Label>
                <Switch
                  id="onePerEmailSwitch"
                  checked={Boolean(formConfig.onePerEmail)}
                  onCheckedChange={(checked) => onUpdateConfig({ onePerEmail: checked })}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Closed Form Message</Label>
                <Input
                  value={formConfig.closedMessage || ''}
                  onChange={(e) => onUpdateConfig({ closedMessage: e.target.value })}
                  placeholder="This form is currently closed."
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Success Message</Label>
                <Input
                  value={formConfig.successMessage || ''}
                  onChange={(e) => onUpdateConfig({ successMessage: e.target.value })}
                  placeholder="Thank you! Your response has been recorded."
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Redirect URL after submit</Label>
                <Input
                  type="url"
                  value={formConfig.redirectUrl || ''}
                  onChange={(e) => onUpdateConfig({ redirectUrl: e.target.value })}
                  placeholder="https://yoursite.com/thank-you"
                  className="h-8 text-xs"
                />
              </div>
            </div>
          </>
        )}

        {isEnd && (
          <div className="space-y-1.5">
            <Label className="text-xs">Submit Button Label</Label>
            <Input
              value={formConfig.submitLabel}
              onChange={(e) => onUpdateConfig({ submitLabel: e.target.value })}
            />
          </div>
        )}

        {field && (
          <>
            <div className="space-y-1.5">
              <Label className="text-xs">Question Label</Label>
              <Input
                value={field.label}
                onChange={(e) => onUpdateField(selectedNode.id, { label: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label className="text-xs">Field Key</Label>
                <Input
                  value={field.key}
                  onChange={(e) =>
                    onUpdateField(selectedNode.id, {
                      key: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
                    })
                  }
                  className="font-mono text-xs bg-muted/40"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs">Step / Page #</Label>
                <Input
                  type="number"
                  min={1}
                  max={20}
                  value={field.step ?? 1}
                  onChange={(e) =>
                    onUpdateField(selectedNode.id, {
                      step: Math.max(1, Number(e.target.value || 1)),
                    })
                  }
                  className="text-xs"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs">Field Type</Label>
              <select
                value={field.type}
                onChange={(e) => handleTypeChange(e.target.value as FieldType)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              >
                {FIELD_TYPES.map((opt) => (
                  <option key={opt.type} value={opt.type}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {!NO_PLACEHOLDER_TYPES.includes(field.type) && (
              <div className="space-y-1.5">
                <Label className="text-xs">Placeholder</Label>
                <Input
                  value={field.placeholder || ''}
                  onChange={(e) =>
                    onUpdateField(selectedNode.id, { placeholder: e.target.value })
                  }
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label className="text-xs">Help Text</Label>
              <Input
                value={field.helpText || ''}
                onChange={(e) => onUpdateField(selectedNode.id, { helpText: e.target.value })}
                placeholder="Optional helper text"
              />
            </div>

            {typeMeta?.hasOptions && (
              <div className="space-y-2">
                <Label className="text-xs">Options</Label>
                {field.options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <Input
                      value={opt}
                      onChange={(e) => handleOptionChange(idx, e.target.value)}
                      className="h-8 text-xs"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      onClick={() => handleRemoveOption(idx)}
                      disabled={field.options.length <= 1}
                      className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAddOption}
                  className="w-full"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Option</span>
                </Button>
              </div>
            )}

            {field.type !== 'section' && (
              <div className="space-y-3 rounded-md border bg-muted/30 p-3">
                <p className="text-xs font-semibold">Validation Rules</p>

              {consistencyError && (
                <p className="rounded border border-destructive/40 bg-destructive/10 px-2.5 py-1.5 text-[11px] font-medium text-destructive">
                  {consistencyError}
                </p>
              )}

              <div className="flex items-center justify-between">
                <Label htmlFor="requiredSwitch" className="text-xs font-normal">
                  Required field
                </Label>
                <Switch
                  id="requiredSwitch"
                  checked={field.required}
                  onCheckedChange={(checked) =>
                    onUpdateField(selectedNode.id, { required: checked })
                  }
                />
              </div>

              {TEXT_LENGTH_TYPES.includes(field.type) && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Min Length</Label>
                      <Input
                        type="number"
                        min={0}
                        value={field.validation?.minLength ?? ''}
                        onChange={(e) =>
                          updateValidation({
                            minLength: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Max Length</Label>
                      <Input
                        type="number"
                        min={1}
                        value={field.validation?.maxLength ?? ''}
                        onChange={(e) =>
                          updateValidation({
                            maxLength: e.target.value ? Number(e.target.value) : null,
                          })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Regex Pattern</Label>
                    <Input
                      value={field.validation?.pattern || ''}
                      onChange={(e) => updateValidation({ pattern: e.target.value })}
                      placeholder="e.g. ^[A-Z0-9]+$"
                      className={cn(
                        'h-8 font-mono text-xs',
                        !regexIsValid && 'border-destructive focus-visible:ring-destructive'
                      )}
                    />
                    {!regexIsValid && (
                      <p className="text-[11px] text-destructive">Invalid regular expression</p>
                    )}
                  </div>
                </>
              )}

              {field.type === 'number' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Min Value</Label>
                      <Input
                        type="number"
                        value={field.validation?.min ?? ''}
                        onChange={(e) =>
                          updateValidation({
                            min: e.target.value !== '' ? Number(e.target.value) : null,
                          })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Max Value</Label>
                      <Input
                        type="number"
                        value={field.validation?.max ?? ''}
                        onChange={(e) =>
                          updateValidation({
                            max: e.target.value !== '' ? Number(e.target.value) : null,
                          })
                        }
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <Label htmlFor="integerOnlySwitch" className="text-xs font-normal">
                      Whole numbers only
                    </Label>
                    <Switch
                      id="integerOnlySwitch"
                      checked={Boolean(field.validation?.integerOnly)}
                      onCheckedChange={(checked) => updateValidation({ integerOnly: checked })}
                    />
                  </div>
                </div>
              )}

              {field.type === 'date' && (
                <div className="space-y-2">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Relative Date Rule</Label>
                    <select
                      value={field.validation?.relativeDate || 'any'}
                      onChange={(e) =>
                        updateValidation({ relativeDate: e.target.value as RelativeDateRule })
                      }
                      className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                    >
                      <option value="any">Any date</option>
                      <option value="past">Past dates only (e.g. DOB)</option>
                      <option value="future">Today or future only</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Min Date</Label>
                      <Input
                        type="date"
                        value={field.validation?.minDate || ''}
                        onChange={(e) => updateValidation({ minDate: e.target.value || null })}
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[11px] text-muted-foreground">Max Date</Label>
                      <Input
                        type="date"
                        value={field.validation?.maxDate || ''}
                        onChange={(e) => updateValidation({ maxDate: e.target.value || null })}
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                </div>
              )}

              {field.type === 'time' && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Min Time</Label>
                    <Input
                      type="time"
                      value={field.validation?.minTime || ''}
                      onChange={(e) => updateValidation({ minTime: e.target.value || null })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Max Time</Label>
                    <Input
                      type="time"
                      value={field.validation?.maxTime || ''}
                      onChange={(e) => updateValidation({ maxTime: e.target.value || null })}
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              )}

              {field.type === 'checkbox' && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Min Selected</Label>
                    <Input
                      type="number"
                      min={0}
                      value={field.validation?.min ?? ''}
                      onChange={(e) =>
                        updateValidation({
                          min: e.target.value !== '' ? Number(e.target.value) : null,
                        })
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Max Selected</Label>
                    <Input
                      type="number"
                      min={1}
                      value={field.validation?.max ?? ''}
                      onChange={(e) =>
                        updateValidation({
                          max: e.target.value !== '' ? Number(e.target.value) : null,
                        })
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              )}

              {field.type === 'file_upload' && (
                <div className="space-y-2">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">
                      Allowed Types (comma-separated)
                    </Label>
                    <Input
                      value={field.validation?.allowedTypes || ''}
                      onChange={(e) => updateValidation({ allowedTypes: e.target.value })}
                      placeholder=".pdf,.png,.jpg"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-muted-foreground">Max File Size (MB)</Label>
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      value={field.validation?.maxSizeMb ?? 5}
                      onChange={(e) =>
                        updateValidation({
                          maxSizeMb: e.target.value ? Number(e.target.value) : 5,
                        })
                      }
                      className="h-8 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-[11px] text-muted-foreground">Custom Error Message</Label>
                <Input
                  value={field.validation?.message || ''}
                  onChange={(e) => updateValidation({ message: e.target.value })}
                  placeholder="Optional custom message"
                  className="h-8 text-xs"
                />
              </div>
            </div>
            )}

            <Separator />

            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onMoveField(selectedNode.id, -1)}
              >
                <ArrowUp className="h-3.5 w-3.5" />
                <span>Move Up</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onMoveField(selectedNode.id, 1)}
              >
                <ArrowDown className="h-3.5 w-3.5" />
                <span>Move Down</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onDuplicateField(selectedNode.id)}
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Duplicate</span>
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => onDeleteField(selectedNode.id)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </Button>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
