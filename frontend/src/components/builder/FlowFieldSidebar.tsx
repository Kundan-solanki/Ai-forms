'use client';

import type { DragEvent } from 'react';
import { Plus, Type } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FIELD_TYPES } from '@/lib/formSchema';
import { ICONS_BY_TYPE } from '@/components/builder/FlowNodes';
import type { FieldType } from '@/types/forms';

interface FlowFieldSidebarProps {
  onAddField: (type: FieldType) => void;
}

export default function FlowFieldSidebar({ onAddField }: FlowFieldSidebarProps) {
  function handleDragStart(event: DragEvent<HTMLDivElement>, fieldType: FieldType) {
    event.dataTransfer.setData('application/reactflow', fieldType);
    event.dataTransfer.effectAllowed = 'move';
  }

  return (
    <aside className="w-full lg:w-60 shrink-0 border-b lg:border-b-0 lg:border-r bg-background flex flex-col">
      <div className="border-b px-3.5 py-2.5">
        <h3 className="text-xs font-semibold">Field Palette</h3>
        <p className="text-[11px] text-muted-foreground">Drag to canvas or click +</p>
      </div>

      <div className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-y-auto p-2.5">
        {FIELD_TYPES.map((item) => {
          const Icon = ICONS_BY_TYPE[item.type] || Type;
          return (
            <div
              key={item.type}
              draggable
              onDragStart={(e) => handleDragStart(e, item.type)}
              className="flex shrink-0 lg:shrink items-center justify-between gap-2 rounded-md border bg-card px-2.5 py-2 transition-colors cursor-grab active:cursor-grabbing hover:bg-accent/50"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium">{item.label}</p>
                  <p className="hidden lg:block truncate text-[11px] text-muted-foreground">
                    {item.description}
                  </p>
                </div>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => onAddField(item.type)}
                title={`Add ${item.label}`}
                className="h-6 w-6 shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
