'use client';

import { LayoutTemplate } from 'lucide-react';
import ModulePlaceholder from '@/components/ModulePlaceholder';

export default function TemplatesPage() {
  return (
    <ModulePlaceholder
      title="Templates"
      description="Pre-built industry templates and private organization blueprints."
      icon={LayoutTemplate}
      highlights={[
        'Categories: Feedback, Leads, Events, Hiring',
        'Live template preview before use',
        '1-click "Use template" into Flow Builder',
        'Save any form as a tenant template',
      ]}
    />
  );
}
