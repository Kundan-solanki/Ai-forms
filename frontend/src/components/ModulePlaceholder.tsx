'use client';

import type { LucideIcon } from 'lucide-react';
import { Clock } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

interface ModulePlaceholderProps {
  title: string;
  description: string;
  icon: LucideIcon;
  highlights: string[];
}

export default function ModulePlaceholder({
  title,
  description,
  icon: Icon,
  highlights,
}: ModulePlaceholderProps) {
  return (
    <AppShell title={title}>
      <div className="mx-auto flex min-h-[calc(100vh-10rem)] max-w-2xl items-center justify-center">
        <Card className="w-full border-dashed">
          <CardHeader className="items-center text-center">
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-md border bg-muted">
              <Icon className="h-5 w-5 text-muted-foreground" />
            </div>
            <Badge variant="secondary" className="gap-1">
              <Clock className="h-3 w-3" />
              <span>Coming soon</span>
            </Badge>
            <CardTitle className="pt-2 text-lg">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {highlights.map((item) => (
                <li
                  key={item}
                  className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
                >
                  {item}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
