'use client';

import { Users } from 'lucide-react';
import ModulePlaceholder from '@/components/ModulePlaceholder';

export default function TeamPage() {
  return (
    <ModulePlaceholder
      title="Team"
      description="Collaborate with colleagues inside your isolated company tenant."
      icon={Users}
      highlights={[
        'Invite members by email link',
        'Equal full access for all tenant members',
        'Active & invited member status tracking',
        'Tenant-wide audit & activity log',
      ]}
    />
  );
}
