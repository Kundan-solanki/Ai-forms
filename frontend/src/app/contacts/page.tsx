'use client';

import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Contact,
  Download,
  GitMerge,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { z } from 'zod';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import {
  createOrUpdateContactRecord,
  fetchContactDetail,
  fetchContactsList,
  importContactRecords,
  mergeContactRecords,
} from '@/lib/api';
import type { ContactRecord, EntryRecord } from '@/types/forms';

const addContactSchema = z.object({
  email: z.string().trim().email('Valid email is required.'),
  name: z.string().trim().optional(),
  phone: z.string().trim().optional(),
});

export default function ContactsPage() {
  const { tenant } = useAuth();
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [addOpen, setAddOpen] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');

  const [activeDetail, setActiveDetail] = useState<{
    contact: ContactRecord;
    timeline: EntryRecord[];
  } | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editNotes, setEditNotes] = useState('');

  async function reload() {
    const list = await fetchContactsList(undefined, undefined, tenant?.slug);
    setContacts(list);
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant?.slug]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    for (const c of contacts) {
      for (const t of c.tags || []) set.add(t);
    }
    return Array.from(set).sort();
  }, [contacts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (tagFilter !== 'all' && !(c.tags || []).includes(tagFilter)) return false;
      if (q) {
        const hay = `${c.email} ${c.name || ''} ${c.phone || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [contacts, search, tagFilter]);

  async function handleOpenDetail(c: ContactRecord) {
    const detail = await fetchContactDetail(c.id, tenant?.slug);
    const target = detail || { contact: c, timeline: [] };
    setActiveDetail(target);
    setEditName(target.contact.name || '');
    setEditPhone(target.contact.phone || '');
    setEditTags((target.contact.tags || []).join(', '));
    setEditNotes(target.contact.notes || '');
  }

  async function handleSaveDetail(e: FormEvent) {
    e.preventDefault();
    if (!activeDetail) return;
    const tags = editTags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const updated = await createOrUpdateContactRecord(
      {
        email: activeDetail.contact.email,
        name: editName.trim() || undefined,
        phone: editPhone.trim() || undefined,
        tags,
        notes: editNotes,
      },
      activeDetail.contact.id,
      tenant?.slug
    );
    setActiveDetail({ ...activeDetail, contact: updated });
    setContacts((prev) => prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)));
    toast.success('Contact updated.');
  }

  async function handleAddContact(e: FormEvent) {
    e.preventDefault();
    const parsed = addContactSchema.safeParse({
      email: newEmail,
      name: newName,
      phone: newPhone,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid contact details.');
      return;
    }

    await createOrUpdateContactRecord(parsed.data, undefined, tenant?.slug);
    setNewEmail('');
    setNewName('');
    setNewPhone('');
    setAddOpen(false);
    await reload();
    toast.success('Contact saved.');
  }

  async function handleMergeSelected() {
    if (selectedIds.length < 2) {
      toast.error('Select at least 2 contacts to merge.');
      return;
    }
    const [primaryId, ...duplicateIds] = selectedIds;
    await mergeContactRecords(primaryId, duplicateIds, tenant?.slug);
    setSelectedIds([]);
    await reload();
    toast.success(`Merged ${duplicateIds.length} duplicate contact(s).`);
  }

  async function handleImportCsv(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      toast.error('CSV must include a header row and at least one data row.');
      return;
    }

    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/"/g, ''));
    const emailIdx = headers.findIndex((h) => h.includes('email'));
    const nameIdx = headers.findIndex((h) => h.includes('name'));
    const phoneIdx = headers.findIndex((h) => h.includes('phone'));

    if (emailIdx === -1) {
      toast.error('CSV must contain an "email" column.');
      return;
    }

    const records: Array<{ email: string; name?: string; phone?: string }> = [];
    for (const row of lines.slice(1)) {
      const cols = row.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const email = cols[emailIdx];
      if (!email || !email.includes('@')) continue;
      records.push({
        email,
        name: nameIdx >= 0 ? cols[nameIdx] : undefined,
        phone: phoneIdx >= 0 ? cols[phoneIdx] : undefined,
      });
    }

    if (records.length === 0) {
      toast.error('No valid email rows found in CSV.');
      return;
    }

    const count = await importContactRecords(records, tenant?.slug);
    await reload();
    toast.success(`Imported ${count} contact(s).`);
    e.target.value = '';
  }

  function handleExportCsv() {
    if (filtered.length === 0) {
      toast.error('No contacts to export.');
      return;
    }
    const headers = ['email', 'name', 'phone', 'tags', 'entries', 'last_seen_at'];
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const csv = [
      headers.join(','),
      ...filtered.map((c) =>
        [
          c.email,
          c.name || '',
          c.phone || '',
          (c.tags || []).join('; '),
          c.entry_count ?? 0,
          c.last_seen_at,
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ai-forms-contacts.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Contacts CSV exported.');
  }

  return (
    <AppShell title="Contacts">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <Contact className="h-4 w-4" />
              <span>Contacts</span>
            </h2>
            <p className="text-sm text-muted-foreground">
              Respondent directory deduplicated by email across all tenant forms.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedIds.length >= 2 && (
              <Button type="button" size="sm" variant="secondary" onClick={handleMergeSelected}>
                <GitMerge className="h-3.5 w-3.5" />
                <span>Merge ({selectedIds.length})</span>
              </Button>
            )}
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent">
              <Upload className="h-3.5 w-3.5" />
              <span>Import CSV</span>
              <input type="file" accept=".csv" onChange={handleImportCsv} className="hidden" />
            </label>
            <Button type="button" variant="outline" size="sm" onClick={handleExportCsv}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
            <Button type="button" size="sm" onClick={() => setAddOpen((o) => !o)}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add Contact</span>
            </Button>
          </div>
        </div>

        {addOpen && (
          <Card>
            <form onSubmit={handleAddContact} className="p-4 flex flex-wrap items-end gap-3">
              <div className="space-y-1 flex-1 min-w-[180px]">
                <Label className="text-xs">Email</Label>
                <Input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="person@company.com"
                />
              </div>
              <div className="space-y-1 flex-1 min-w-[160px]">
                <Label className="text-xs">Name</Label>
                <Input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Aarav Sharma"
                />
              </div>
              <div className="space-y-1 flex-1 min-w-[150px]">
                <Label className="text-xs">Phone</Label>
                <Input
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                />
              </div>
              <Button type="submit" size="sm">
                Save Contact
              </Button>
            </form>
          </Card>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, phone..."
              className="pl-8"
            />
          </div>
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
          >
            <option value="all">All tags</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <Card className="border-dashed">
            <CardHeader className="items-center text-center">
              <CardTitle className="text-base">No contacts yet</CardTitle>
              <CardDescription>
                Contacts are automatically created when respondents submit forms with an email address.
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
                        checked={selectedIds.length === filtered.length && filtered.length > 0}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? filtered.map((x) => x.id) : [])
                        }
                      />
                    </th>
                    <th className="px-4 py-3 text-left font-medium">Email / Name</th>
                    <th className="px-4 py-3 text-left font-medium">Phone</th>
                    <th className="px-4 py-3 text-left font-medium">Tags</th>
                    <th className="px-4 py-3 text-left font-medium">Entries</th>
                    <th className="px-4 py-3 text-left font-medium">Last Seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filtered.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => handleOpenDetail(c)}
                      className="cursor-pointer hover:bg-muted/20"
                    >
                      <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={() =>
                            setSelectedIds((prev) =>
                              prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                            )
                          }
                        />
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{c.name || c.email}</p>
                        {c.name && <p className="text-xs text-muted-foreground">{c.email}</p>}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">{c.phone || '-'}</td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {(c.tags || []).map((t) => (
                            <Badge key={t} variant="outline" className="text-[10px]">
                              {t}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-medium">{c.entry_count ?? 0}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(c.last_seen_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {activeDetail && (
          <div className="fixed inset-y-0 right-0 z-40 w-96 max-w-full border-l bg-background shadow-xl flex flex-col">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{activeDetail.contact.email}</p>
                <p className="text-xs text-muted-foreground">
                  First seen {new Date(activeDetail.contact.first_seen_at).toLocaleDateString()}
                </p>
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setActiveDetail(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              <form onSubmit={handleSaveDetail} className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">Name</Label>
                  <Input value={editName} onChange={(e) => setEditName(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Phone</Label>
                  <Input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Tags (comma-separated)</Label>
                  <Input value={editTags} onChange={(e) => setEditTags(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Notes</Label>
                  <Textarea rows={3} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
                </div>
                <Button type="submit" size="sm" className="w-full">
                  Save Contact
                </Button>
              </form>

              <div className="space-y-2 border-t pt-4">
                <p className="text-xs font-semibold">
                  Submission Timeline ({activeDetail.timeline.length})
                </p>
                {activeDetail.timeline.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No linked submissions yet.</p>
                ) : (
                  <div className="space-y-2">
                    {activeDetail.timeline.map((item) => (
                      <div key={item.id} className="rounded-md border p-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-medium">{item.form_name}</span>
                          <Badge variant="secondary" className="text-[10px]">
                            {item.status}
                          </Badge>
                        </div>
                        <p className="text-muted-foreground">
                          {new Date(item.submitted_at).toLocaleString()}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
