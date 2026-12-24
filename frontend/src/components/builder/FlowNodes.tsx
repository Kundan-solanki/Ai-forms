'use client';

import { Handle, Position, type NodeProps, type Node } from '@xyflow/react';
import {
  Type,
  AlignLeft,
  Mail,
  Phone,
  Link2,
  Hash,
  Calendar,
  Clock,
  ChevronDownSquare,
  CircleDot,
  CheckSquare,
  Star,
  Gauge,
  ToggleLeft,
  Upload,
  PenLine,
  Heading2,
  CheckCircle2,
  LayoutTemplate,
  type LucideIcon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { FIELD_TYPES, HERO_PRESETS } from '@/lib/formSchema';
import type { EndNodeData, HeroNodeData, QuestionNodeData } from '@/lib/flowLayout';
import type { FieldType } from '@/types/forms';

export const ICONS_BY_TYPE: Record<FieldType, LucideIcon> = {
  short_text: Type,
  long_text: AlignLeft,
  email: Mail,
  phone: Phone,
  url: Link2,
  number: Hash,
  date: Calendar,
  time: Clock,
  dropdown: ChevronDownSquare,
  radio: CircleDot,
  checkbox: CheckSquare,
  rating: Star,
  nps: Gauge,
  yes_no: ToggleLeft,
  file_upload: Upload,
  signature: PenLine,
  section: Heading2,
};

const HANDLE_CLASS = '!h-2.5 !w-2.5 !border-2 !border-background !bg-primary';

export function HeroNode({ data, selected }: NodeProps<Node<HeroNodeData>>) {
  const preset =
    HERO_PRESETS.find((item) => item.id === data.heroPreset) || HERO_PRESETS[0];

  return (
    <div
      className={cn(
        'w-80 overflow-hidden rounded-lg border bg-card text-card-foreground shadow-xs transition-shadow',
        selected ? 'border-primary ring-1 ring-primary shadow-sm' : 'hover:border-zinc-300'
      )}
    >
      <div className="relative h-20 w-full overflow-hidden border-b bg-zinc-900">
        {data.heroBgUrl ? (
          <img src={data.heroBgUrl} alt="Form hero" className="h-full w-full object-cover" />
        ) : (
          <div className={cn('h-full w-full bg-gradient-to-r', preset.gradient)} />
        )}
        <div className="absolute left-3 top-2.5">
          <Badge variant="secondary" className="gap-1 bg-background/90 text-[10px]">
            <LayoutTemplate className="h-3 w-3" />
            Hero Start
          </Badge>
        </div>
      </div>

      <div className="p-3.5">
        <p className="truncate text-sm font-semibold">{data.title || 'Untitled Form'}</p>
        <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
          {data.description || 'Click to configure hero title, description, and background.'}
        </p>
      </div>

      <Handle type="source" position={Position.Bottom} className={HANDLE_CLASS} />
    </div>
  );
}

export function QuestionNode({ data, selected }: NodeProps<Node<QuestionNodeData>>) {
  const { field, stepNumber } = data;
  const Icon = ICONS_BY_TYPE[field.type] || Type;
  const typeMeta = FIELD_TYPES.find((item) => item.type === field.type) || FIELD_TYPES[0];

  return (
    <div
      className={cn(
        'w-80 rounded-lg border bg-card p-3.5 text-card-foreground shadow-xs transition-shadow',
        selected ? 'border-primary ring-1 ring-primary shadow-sm' : 'hover:border-zinc-300'
      )}
    >
      <Handle type="target" position={Position.Top} className={HANDLE_CLASS} />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded border bg-muted text-muted-foreground">
            <Icon className="h-3.5 w-3.5" />
          </span>
          <span className="text-[11px] font-medium text-muted-foreground">
            Q{stepNumber || 1} · {typeMeta.label}
          </span>
        </div>

        {field.type === 'section' ? (
          <Badge variant="outline" className="text-[10px]">
            Heading
          </Badge>
        ) : (
          field.required && (
            <Badge variant="destructive" className="text-[10px]">
              Required
            </Badge>
          )
        )}
      </div>

      <p className="mt-2 truncate text-sm font-medium">
        {field.label || 'Untitled Question'}
      </p>

      {field.options?.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {field.options.slice(0, 3).map((opt, idx) => (
            <Badge key={idx} variant="secondary" className="max-w-[100px] truncate font-normal">
              {opt}
            </Badge>
          ))}
          {field.options.length > 3 && (
            <Badge variant="outline" className="font-normal">
              +{field.options.length - 3}
            </Badge>
          )}
        </div>
      ) : (
        <div className="mt-2 rounded border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground truncate font-mono">
          {field.placeholder || field.key}
        </div>
      )}

      <Handle type="source" position={Position.Bottom} className={HANDLE_CLASS} />
    </div>
  );
}

export function EndNode({ data, selected }: NodeProps<Node<EndNodeData>>) {
  return (
    <div
      className={cn(
        'w-80 rounded-lg border bg-card p-3.5 text-card-foreground shadow-xs transition-shadow',
        selected ? 'border-primary ring-1 ring-primary shadow-sm' : 'hover:border-zinc-300'
      )}
    >
      <Handle type="target" position={Position.Top} className={HANDLE_CLASS} />

      <div className="flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-muted text-foreground">
          <CheckCircle2 className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-muted-foreground">End Screen</p>
          <p className="truncate text-sm font-medium">
            Button: {data.submitLabel || 'Submit'}
          </p>
        </div>
      </div>
    </div>
  );
}

export const FLOW_NODE_TYPES = {
  heroNode: HeroNode,
  questionNode: QuestionNode,
  endNode: EndNode,
};
