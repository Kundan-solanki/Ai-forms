'use client';

import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Target,
  Briefcase,
  MessageSquareHeart,
  FilePlus2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { HERO_PRESETS } from '@/lib/formSchema';
import type { FormConfig } from '@/types/forms';

export interface SetupWizardResult extends FormConfig {
  autoFillStarter: boolean;
}

const PURPOSE_OPTIONS = [
  { id: 'event', label: 'Event Registration', meta: '4 fields', icon: CalendarDays },
  { id: 'lead', label: 'Lead Capture', meta: '4 fields', icon: Target },
  { id: 'hiring', label: 'Job Application', meta: '4 fields', icon: Briefcase },
  { id: 'feedback', label: 'Customer Feedback', meta: '3 fields', icon: MessageSquareHeart },
  { id: 'custom', label: 'Blank Canvas', meta: 'Empty', icon: FilePlus2 },
];

interface FormSetupStepProps {
  initialConfig: Partial<FormConfig>;
  onComplete: (config: SetupWizardResult) => void;
}

export default function FormSetupStep({ initialConfig, onComplete }: FormSetupStepProps) {
  const [name, setName] = useState(initialConfig?.name || '');
  const [title, setTitle] = useState(initialConfig?.title || '');
  const [purpose, setPurpose] = useState(initialConfig?.purpose || 'event');

  function launchStudio(nextName: string, nextTitle: string, nextPurpose: string) {
    onComplete({
      name: nextName,
      title: nextTitle || nextName,
      description:
        initialConfig?.description ||
        'Please complete the details below. Takes less than a minute.',
      heroBgUrl: initialConfig?.heroBgUrl || '',
      pageBgUrl: initialConfig?.pageBgUrl || '',
      heroPreset: initialConfig?.heroPreset || HERO_PRESETS[0].id,
      purpose: nextPurpose,
      submitLabel: initialConfig?.submitLabel || 'Submit',
      autoFillStarter: nextPurpose !== 'custom',
    });
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const cleanedName = name.trim();
    const cleanedTitle = title.trim();

    if (cleanedName.length < 3) {
      toast.error('Form name must be at least 3 characters.');
      return;
    }

    launchStudio(cleanedName, cleanedTitle || cleanedName, purpose);
  }

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] items-center justify-center p-4 sm:p-8">
      <Card className="w-full max-w-xl">
        <form onSubmit={handleSubmit}>
          <CardHeader>
            <CardTitle className="text-xl">Create a new form</CardTitle>
            <CardDescription>
              Set the internal name and choose a starting template. You can edit hero covers and fields in the flow editor.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="formName">Form Name (Internal)</Label>
                <Input
                  id="formName"
                  type="text"
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="TechFest 2026"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="formTitle">
                  Hero Title <span className="font-normal text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id="formTitle"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="TechFest 2026 Registration"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Starting Blueprint</Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {PURPOSE_OPTIONS.map((item) => {
                  const Icon = item.icon;
                  const active = purpose === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPurpose(item.id)}
                      className={cn(
                        'flex items-center justify-between rounded-md border px-3 py-2.5 text-left transition-colors cursor-pointer',
                        active
                          ? 'border-primary bg-secondary text-foreground'
                          : 'bg-background hover:bg-accent/50'
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <span className="truncate text-xs font-medium">{item.label}</span>
                      </div>
                      <span className="text-[11px] text-muted-foreground shrink-0">
                        {item.meta}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </CardContent>

          <CardFooter className="flex items-center justify-between border-t pt-4">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => launchStudio('Untitled Form', 'Untitled Form', 'custom')}
              className="text-muted-foreground"
            >
              Skip &amp; start blank
            </Button>

            <Button type="submit">
              <span>Open Flow Builder</span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
