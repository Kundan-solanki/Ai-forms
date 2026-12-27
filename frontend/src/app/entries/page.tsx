'use client';

import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Download, Inbox, Search, Trash2, X } from 'lucide-react';
import { z } from 'zod';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/context/AuthContext';
import {
  fetchAbandonedDrafts,
  fetchEntriesList,
  fetchFormsList,
  fetchTeamMembersAndInvites,
  patchEntryRecord,
  runBulkEntryAction,
} from '@/lib/api';
import type { DraftRecord, EntryRecord, SavedFormRecord, TeamMemberRecord } from '@/types/forms';

const crmUpdateSchema = z.object({
  status: z.string().trim().min(1, 'Status is required').max(40),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  assigneeId: z.string().nullable().optional(),
  notes: z.string().max(5000),
});

function escapeCsvCell(value: unknown): string {
  const str = Array.isArray(value)
    ? value.join('; ')
    : value && typeof value === 'object'
    ? JSON.stringify(value)
    : String(value ?? '');
  const safe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadSpreadsheet(entries: EntryRecord[], format: 'csv' | 'xls') {
  if (entries.length === 0) {
    toast.error('No entries to export.');
    return;
  }

  const keySet = new Set<string>();
  for (const e of entries) {
    for (const k of Object.keys(e.answers || {})) keySet.add(k);
  }
  const answerKeys = Array.from(keySet);
  const headers = ['entry_id', 'form_name', 'submitted_at', 'status', 'email', 'tags', ...answerKeys];

  const rows = entries.map((e) => [
    e.id,
    e.form_name,
    new Date(e.submitted_at).toISOString(),
    e.status,
    e.respondent_email || '',
    e.tags.join(', '),
    ...answerKeys.map((k) => e.answers?.[k] ?? ''),
  ]);

  const separator = format === 'xls' ? '\t' : ',';
  const content = [headers, ...rows]
    .map((line) => line.map(escapeCsvCell).join(separator))
    .join('\n');

  const blob = new Blob([content], {
    type:
      format === 'xls'
        ? 'application/vnd.ms-excel;charset=utf-8'
        : 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `ai-forms-entries.${format}`;
  link.click();
  URL.revokeObjectURL(url);
  toast.success(`Exported ${entries.length} entries as ${format.toUpperCase()}.`);
}

function EntriesInner() {
  const searchParams = useSearchParams();
  const initialFormId = searchParams.get('formId') || 'all';
  const { tenant, user } = useAuth();

  const [forms, setForms] = useState<SavedFormRecord[]>([]);
  const [members, setMembers] = useState<TeamMemberRecord[]>([]);
  const [entries, setEntries] = useState<EntryRecord[]>([]);
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [activeTab, setActiveTab] = useState<'submissions' | 'drafts'>('submissions');
  const [selectedFormId, setSelectedFormId] = useState(initialFormId);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeEntry, setActiveEntry] = useState<EntryRecord | null>(null);
  const [bulkTagInput, setBulkTagInput] = useState('');

  useEffect(() => {
    fetchFormsList(tenant?.slug).then(setForms);
    fetchTeamMembersAndInvites(tenant?.slug, user).then((res) => setMembers(res.members));
    fetchEntriesList(initialFormId === 'all' ? undefined : initialFormId, tenant?.slug).then(
      setEntries
    );
    fetchAbandonedDrafts(initialFormId === 'all' ? undefined : initialFormId, tenant?.slug).then(
      setDrafts
    );
  }, [initialFormId, tenant?.slug, user]);

  useEffect(() => {
    fetchAbandonedDrafts(selectedFormId === 'all' ? undefined : selectedFormId, tenant?.slug).then(
      setDrafts
    );
  }, [selectedFormId, tenant?.slug]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (selectedFormId !== 'all' && e.form_id !== selectedFormId) return false;
      if (statusFilter !== 'all' && e.status !== statusFilter) return false;
      if (q) {
        const hay = `${e.respondent_email || ''} ${e.form_name} ${JSON.stringify(e.answers)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [entries, selectedFormId, statusFilter, search]);

  function toggleRow(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  async function handleSaveCrm(
    entry: EntryRecord,
    status: string,
    tagsText: string,
    assigneeId: string | null,
    notes: string
  ) {
    const tags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const parsed = crmUpdateSchema.safeParse({ status, tags, assigneeId, notes });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid entry update.');
      return;
    }

    await patchEntryRecord(
      entry.id,
      {
        status: parsed.data.status,
        tags: parsed.data.tags,
        assignee_id: parsed.data.assigneeId ?? null,
        notes: parsed.data.notes,
      },
      tenant?.slug
    );
    setEntries((prev) =>
      prev.map((item) =>
        item.id === entry.id
          ? {
              ...item,
              status: parsed.data.status,
              tags: parsed.data.tags,
              assignee_id: parsed.data.assigneeId ?? null,
              notes: parsed.data.notes,
            }
          : item
      )
    );
    setActiveEntry({
      ...entry,
      status: parsed.data.status,
      tags: parsed.data.tags,
      assignee_id: parsed.data.assigneeId ?? null,
      notes: parsed.data.notes,
    });
    toast.success('Entry CRM details updated.');
  }

  async function handleBulk(action: 'status' | 'add_tag' | 'delete', value?: string) {
    if (selectedIds.length === 0) return;
    await runBulkEntryAction(selectedIds, action, value, tenant?.slug);
    if (action === 'delete') {
      const delSet = new Set(selectedIds);
      setEntries((prev) => prev.filter((e) => !delSet.has(e.id)));
      setSelectedIds([]);
      toast.success('Selected entries deleted.');
    } else if (action === 'status' && value) {
      const set = new Set(selectedIds);
      setEntries((prev) => prev.map((e) => (set.has(e.id) ? { ...e, status: value } : e)));
      toast.success(`Updated status to "${value}".`);
    } else if (action === 'add_tag' && value) {
      const set = new Set(selectedIds);
      setEntries((prev) =>
        prev.map((e) =>
          set.has(e.id) && !e.tags.includes(value) ? { ...e, tags: [...e.tags, value] } : e
        )
      );
      setBulkTagInput('');
      toast.success(`Added tag "${value}".`);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Entries</h2>
          <p className="text-sm text-muted-foreground">
            Filter submissions, manage CRM status &amp; tags, and export CSV/Excel.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => downloadSpreadsheet(filteredEntries, 'csv')}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => downloadSpreadsheet(filteredEntries, 'xls')}
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export Excel</span>
          </Button>
        </div>
      </div>

      {/* Tabs + Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as 'submissions' | 'drafts')}>
          <TabsList>
            <TabsTrigger value="submissions">Submissions ({filteredEntries.length})</TabsTrigger>
            <TabsTrigger value="drafts">Abandoned Drafts ({drafts.length})</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email or answers..."
              className="pl-8"
            />
          </div>

          <select
            value={selectedFormId}
            onChange={(e) => setSelectedFormId(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
          >
            <option value="all">All forms</option>
            {forms.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          {activeTab === 'submissions' && (
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
            >
              <option value="all">All statuses</option>
              <option value="New">New</option>
              <option value="In review">In review</option>
              <option value="Contacted">Contacted</option>
              <option value="Closed">Closed</option>
            </select>
          )}
        </div>
      </div>

      {activeTab === 'drafts' ? (
        drafts.length === 0 ? (
          <Card className="border-dashed">
            <CardHeader className="items-center text-center">
              <CardTitle className="text-base">No partial / abandoned drafts</CardTitle>
              <CardDescription>
                Server-side private drafts and unfinished responses appear here.
              </CardDescription>
            </CardHeader>
          </Card>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Respondent Key</th>
                    <th className="px-4 py-3 text-left font-medium">Form</th>
                    <th className="px-4 py-3 text-left font-medium">Partial Answers</th>
                    <th className="px-4 py-3 text-left font-medium">Last Saved</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {drafts.map((d) => (
                    <tr key={d.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3 font-mono text-xs">{d.respondent_key}</td>
                      <td className="px-4 py-3 text-muted-foreground">{d.form_name || d.form_id}</td>
                      <td className="px-4 py-3 font-mono text-xs text-muted-foreground max-w-md truncate">
                        {JSON.stringify(d.answers)}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(d.updated_at).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : (
        <>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-background px-3 py-2 text-xs">
          <span className="font-medium">{selectedIds.length} selected</span>
          <select
            onChange={(e) => {
              if (e.target.value) handleBulk('status', e.target.value);
              e.target.value = '';
            }}
            className="h-8 rounded border px-2 text-xs"
          >
            <option value="">Set status...</option>
            <option value="New">New</option>
            <option value="In review">In review</option>
            <option value="Contacted">Contacted</option>
            <option value="Closed">Closed</option>
          </select>

          <div className="flex items-center gap-1">
            <Input
              value={bulkTagInput}
              onChange={(e) => setBulkTagInput(e.target.value)}
              placeholder="Add tag..."
              className="h-8 w-28 text-xs"
            />
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => bulkTagInput.trim() && handleBulk('add_tag', bulkTagInput.trim())}
            >
              Tag
            </Button>
          </div>

          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="ml-auto h-8"
            onClick={() => handleBulk('delete')}
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Delete</span>
          </Button>
        </div>
      )}

      {/* Entries Table */}
      {filteredEntries.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="items-center text-center">
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-md border bg-muted">
              <Inbox className="h-5 w-5 text-muted-foreground" />
            </div>
            <CardTitle className="text-base">No entries found</CardTitle>
            <CardDescription>
              Published form submissions will appear here automatically.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-3 text-left">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === filteredEntries.length && filteredEntries.length > 0}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? filteredEntries.map((x) => x.id) : [])
                      }
                    />
                  </th>
                  <th className="px-4 py-3 text-left font-medium">Respondent</th>
                  <th className="px-4 py-3 text-left font-medium">Form</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-left font-medium">Tags</th>
                  <th className="px-4 py-3 text-left font-medium">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredEntries.map((entry) => (
                  <tr
                    key={entry.id}
                    onClick={() => setActiveEntry(entry)}
                    className="cursor-pointer hover:bg-muted/20"
                  >
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(entry.id)}
                        onChange={() => toggleRow(entry.id)}
                      />
                    </td>
                    <td className="px-4 py-3 font-medium">
                      {entry.respondent_email || 'Anonymous'}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{entry.form_name}</td>
                    <td className="px-4 py-3">
                      <Badge variant="secondary">{entry.status}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {entry.tags.map((t) => (
                          <Badge key={t} variant="outline" className="text-[10px]">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {new Date(entry.submitted_at).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Entry Detail & CRM Drawer */}
      {activeEntry && (
        <EntryDetailDrawer
          entry={activeEntry}
          members={members}
          onClose={() => setActiveEntry(null)}
          onSave={(status, tags, assigneeId, notes) =>
            handleSaveCrm(activeEntry, status, tags, assigneeId, notes)
          }
        />
      )}
        </>
      )}
    </div>
  );
}

function EntryDetailDrawer({
  entry,
  members,
  onClose,
  onSave,
}: {
  entry: EntryRecord;
  members: TeamMemberRecord[];
  onClose: () => void;
  onSave: (status: string, tagsText: string, assigneeId: string | null, notes: string) => void;
}) {
  const [status, setStatus] = useState(entry.status);
  const [tagsText, setTagsText] = useState(entry.tags.join(', '));
  const [assigneeId, setAssigneeId] = useState<string>(entry.assignee_id || '');
  const [notes, setNotes] = useState(entry.notes || '');

  return (
    <div className="fixed inset-y-0 right-0 z-40 w-96 max-w-full border-l bg-background shadow-xl flex flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div>
          <p className="text-sm font-semibold">Entry Details</p>
          <p className="text-xs text-muted-foreground">{entry.form_name}</p>
        </div>
        <Button type="button" variant="ghost" size="icon" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-semibold text-muted-foreground">Submitted Answers</p>
          <div className="divide-y rounded-md border">
            {Object.entries(entry.answers || {}).map(([key, val]) => (
              <div key={key} className="p-2.5 text-xs">
                <p className="font-mono text-[11px] text-muted-foreground">{key}</p>
                <p className="mt-0.5 font-medium break-words">
                  {Array.isArray(val)
                    ? val.join(', ')
                    : val && typeof val === 'object' && 'name' in val
                    ? `${val.name}`
                    : String(val ?? '-')}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 border-t pt-4">
          <p className="text-xs font-semibold">CRM Tracking</p>

          <div className="space-y-1">
            <Label className="text-xs">Status</Label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
            >
              <option value="New">New</option>
              <option value="In review">In review</option>
              <option value="Contacted">Contacted</option>
              <option value="Closed">Closed</option>
            </select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Tags (comma-separated)</Label>
            <Input
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              placeholder="vip, shortlisted"
              className="text-xs"
            />
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Assignee</Label>
            <select
              value={assigneeId}
              onChange={(e) => setAssigneeId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
            >
              <option value="">Unassigned</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.email})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label className="text-xs">Internal Notes</Label>
            <Textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add team notes..."
              className="text-xs"
            />
          </div>

          <Button
            type="button"
            className="w-full"
            onClick={() => onSave(status, tagsText, assigneeId || null, notes)}
          >
            Save CRM Changes
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function EntriesPage() {
  return (
    <AppShell title="Entries">
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading entries...</div>}>
        <EntriesInner />
      </Suspense>
    </AppShell>
  );
}
