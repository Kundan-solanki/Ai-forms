'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, LayoutTemplate, Rocket, X } from 'lucide-react';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import FormLivePreview from '@/components/builder/FormLivePreview';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { fetchTemplatesList, useTemplateRecord } from '@/lib/api';
import { HERO_PRESETS } from '@/lib/formSchema';
import type { FormField, TemplateRecord } from '@/types/forms';

const CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'lead_capture', label: 'Lead Capture' },
  { id: 'event', label: 'Event' },
  { id: 'job_application', label: 'Job Application' },
  { id: 'admission', label: 'Admission' },
  { id: 'contact_us', label: 'Contact Us' },
  { id: 'custom', label: 'Organization' },
];

export default function TemplatesPage() {
  const router = useRouter();
  const { tenant, user } = useAuth();
  const [category, setCategory] = useState('all');
  const [templates, setTemplates] = useState<TemplateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewTemplate, setPreviewTemplate] = useState<TemplateRecord | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchTemplatesList(category, tenant?.slug).then((list) => {
      if (!active) return;
      setTemplates(list);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [category, tenant?.slug]);

  async function handleUseTemplate(tpl: TemplateRecord) {
    try {
      const created = await useTemplateRecord(tpl, tenant?.slug, user?.name || 'Owner');
      toast.success(`Created draft from "${tpl.name}".`);
      router.push(`/form-builder?id=${created.formId}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not use template.');
    }
  }

  function extractFields(tpl: TemplateRecord): FormField[] {
    return (tpl.schema?.nodes || [])
      .filter((n) => n.type !== 'heroNode' && n.type !== 'endNode')
      .map((n) => {
        const d = n.data as { field?: FormField } & Partial<FormField>;
        return (
          d.field || {
            id: n.id,
            key: d.key || n.id,
            type: n.type as FormField['type'],
            label: d.label || 'Question',
            helpText: d.helpText || '',
            placeholder: d.placeholder || '',
            required: Boolean(d.required),
            options: Array.isArray(d.options) ? d.options : [],
            validation: d.validation || {},
          }
        );
      });
  }

  return (
    <AppShell title="Templates">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <LayoutTemplate className="h-4 w-4" />
            <span>Templates Gallery</span>
          </h2>
          <p className="text-sm text-muted-foreground">
            Start from pre-built forms or reusable templates saved by your organization.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`rounded-md border px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors ${
                category === cat.id
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {loading ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Loading templates...
            </CardContent>
          </Card>
        ) : templates.length === 0 ? (
          <Card className="border-dashed">
            <CardHeader className="items-center text-center">
              <CardTitle className="text-base">No templates in this category</CardTitle>
              <CardDescription>
                Save any existing form as a template from the Forms page.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {templates.map((tpl) => {
              const fields = extractFields(tpl);
              return (
                <Card key={tpl.id} className="flex flex-col justify-between">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline" className="capitalize text-[10px]">
                        {tpl.category.replace('_', ' ')}
                      </Badge>
                      <Badge variant="secondary" className="text-[10px]">
                        {tpl.is_builtin ? 'Built-in' : 'Workspace'}
                      </Badge>
                    </div>
                    <CardTitle className="text-base pt-1">{tpl.name}</CardTitle>
                    <CardDescription>{fields.length} pre-configured fields</CardDescription>
                  </CardHeader>
                  <CardFooter className="flex items-center justify-between gap-2 border-t pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setPreviewTemplate(tpl)}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Preview</span>
                    </Button>
                    <Button type="button" size="sm" onClick={() => handleUseTemplate(tpl)}>
                      <Rocket className="h-3.5 w-3.5" />
                      <span>Use Template</span>
                    </Button>
                  </CardFooter>
                </Card>
              );
            })}
          </div>
        )}

        {previewTemplate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-lg border bg-background p-5 shadow-xl space-y-4">
              <div className="flex items-center justify-between border-b pb-3">
                <div>
                  <p className="text-sm font-semibold">{previewTemplate.name}</p>
                  <p className="text-xs text-muted-foreground">Live schema preview</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" onClick={() => handleUseTemplate(previewTemplate)}>
                    Use Template
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setPreviewTemplate(null)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              <FormLivePreview
                config={{
                  name: previewTemplate.name,
                  title: previewTemplate.name,
                  description: '',
                  heroBgUrl: '',
                  pageBgUrl: '',
                  heroPreset: HERO_PRESETS[0].id,
                  purpose: previewTemplate.category,
                  submitLabel: previewTemplate.schema?.settings?.submitLabel || 'Submit',
                }}
                fields={extractFields(previewTemplate)}
                edges={previewTemplate.schema?.edges || []}
              />
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
