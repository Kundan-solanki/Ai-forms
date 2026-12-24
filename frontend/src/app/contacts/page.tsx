'use client';

import { Contact } from 'lucide-react';
import ModulePlaceholder from '@/components/ModulePlaceholder';

export default function ContactsPage() {
  return (
    <ModulePlaceholder
      title="Contacts"
      description="Automatic respondent directory deduplicated by email per tenant."
      icon={Contact}
      highlights={[
        'Auto-created from form entries with email',
        'Submission timeline & entry status per contact',
        'Tags, notes, and duplicate merging',
        'CSV import & export',
      ]}
    />
  );
}
