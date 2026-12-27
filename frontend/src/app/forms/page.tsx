'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Plus,
  FileText,
  Copy,
  Trash2,
  ExternalLink,
  Inbox,
  Pencil,
  Files,
  Search,
  Sparkles,
  QrCode,
  Archive,
  BookmarkPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import ShareEmbedModal from '@/components/builder/ShareEmbedModal';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import {
  duplicateFormRecord,
  fetchFormsList,
  generateFormWithAi,
  publishFormRecord,
  removeFormRecord,
  saveFormAsTemplateRecord,
  saveOrUpdateForm,
} from '@/lib/api';
import type { SavedFormRecord } from '@/types/forms';

export default function FormsPage() {
  const router = useRouter();
  const { tenant } = useAuth();
  const [forms, setForms] = useState<SavedFormRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [visibilityFilter, setVisibilityFilter] = useState('all');
  const [sortBy, setSortBy] = useState<'updated' | 'name' | 'entries'>('updated');

  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiFormName, setAiFormName] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [shareForm, setShareForm] = useState<SavedFormRecord | null>(null);

  useEffect(() => {
    let active = true;
    fetchFormsList(tenant?.slug).then((list) => {
      if (!active) return;
      setForms(list);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [tenant?.slug]);

  const filteredForms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return forms
      .filter((f) => {
        if (statusFilter !== 'all' && f.status !== statusFilter) return false;
        if (visibilityFilter !== 'all' && f.visibility !== visibilityFilter) return false;
        if (q && !f.name.toLowerCase().includes(q) && !f.title.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'name') return a.name.localeCompare(b.name);
        if (sortBy === 'entries') return (b.entry_count || 0) - (a.entry_count || 0);
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });
  }, [forms, search, statusFilter, visibilityFilter, sortBy]);

  async function handleDuplicate(form: SavedFormRecord) {
    const copy = await duplicateFormRecord(form, tenant?.slug);
    setForms((prev) => [copy, ...prev]);
    toast.success(`Duplicated "${form.name}".`);
  }

  async function handleToggleStatus(form: SavedFormRecord) {
    if (form.status === 'published') {
      const closed: SavedFormRecord = {
        ...form,
        status: 'closed',
        updated_at: new Date().toISOString(),
      };
      await saveOrUpdateForm(closed, true, tenant?.slug);
      setForms((prev) => prev.map((item) => (item.id === form.id ? closed : item)));
      toast.success(`Closed "${form.name}".`);
    } else {
      const pub = await publishFormRecord(form, tenant?.slug);
      setForms((prev) => prev.map((item) => (item.id === form.id ? pub : item)));
      toast.success(`Published "${form.name}".`);
    }
  }

  async function handleArchive(form: SavedFormRecord) {
    const nextStatus: SavedFormRecord['status'] =
      form.status === 'archived' ? 'draft' : 'archived';
    const updated: SavedFormRecord = {
      ...form,
      status: nextStatus,
      updated_at: new Date().toISOString(),
    };
    await saveOrUpdateForm(updated, true, tenant?.slug);
    setForms((prev) => prev.map((item) => (item.id === form.id ? updated : item)));
    toast.success(
      nextStatus === 'archived' ? `Archived "${form.name}".` : `Restored "${form.name}" to draft.`
    );
  }

  async function handleSaveAsTemplate(form: SavedFormRecord) {
    await saveFormAsTemplateRecord(
      { name: form.name, category: 'custom', formId: form.id, schema: form.schema },
      tenant?.slug
    );
    toast.success(`Saved "${form.name}" as a workspace template.`);
  }

  async function handleDelete(form: SavedFormRecord) {
    await removeFormRecord(form.id, tenant?.slug);
    setForms((prev) => prev.filter((item) => item.id !== form.id));
    toast.success(`Deleted "${form.name}".`);
  }

  function handleCopyLink(slug: string) {
    const url = `${window.location.origin}/f/${slug}`;
    navigator.clipboard?.writeText(url);
    toast.success(`Copied link: /f/${slug}`);
  }

  async function handleGenerateAi(e?: FormEvent) {
    e?.preventDefault();
    if (aiPrompt.trim().length < 8) {
      toast.error('Describe your form in at least 8 characters.');
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const result = await generateFormWithAi(
        aiPrompt.trim(),
        aiFormName.trim() || undefined,
        undefined,
        tenant?.slug
      );
      toast.success(`Generated "${result.title}" (${result.model})`);
      router.push(`/form-builder?id=${result.formId}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI form generation failed.';
      setAiError(msg);
      toast.error(msg);
    } finally {
      setAiLoading(false);
    }
  }

  return (
    <AppShell title="Forms">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Forms</h2>
            <p className="text-sm text-muted-foreground">
              Manage drafts, published links, visibility, and submissions.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={() => setAiOpen((o) => !o)}>
              <Sparkles className="h-4 w-4" />
              <span>Create with AI</span>
            </Button>
            <Button asChild>
              <Link href="/form-builder">
                <Plus className="h-4 w-4" />
                <span>Create form</span>
              </Link>
            </Button>
          </div>
        </div>

        {aiOpen && (
          <Card className="border-primary/40 bg-muted/20">
            <CardHeader className="flex flex-row items-start justify-between space-y-0 pb-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Sparkles className="h-4 w-4" />
                  <span>Generate Form with AI (Phase 2)</span>
                </CardTitle>
                <CardDescription>
                  Describe your form in plain English. Server generates validated nodes and opens the visual builder.
                </CardDescription>
              </div>
              <Button type="button" variant="ghost" size="icon" onClick={() => setAiOpen(false)}>
                <X className="h-4 w-4" />
              </Button>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleGenerateAi} className="space-y-3">
                <div className="space-y-1">
                  <Label className="text-xs">Internal Name (optional)</Label>
                  <Input
                    value={aiFormName}
                    onChange={(e) => setAiFormName(e.target.value)}
                    placeholder="School Admission 2026"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Prompt</Label>
                  <Textarea
                    rows={3}
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="Admission form for my school. Need student first and last name, date of birth, class applying for, parent name, phone, email, address, previous school, and birth certificate upload."
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Job application form with resume upload, portfolio URL, experience years, and skills',
                    'Event registration form with full name, email, ticket tier, dietary notes, and consent',
                    'Customer NPS feedback survey with 0-10 score, star rating, and improvement comments',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => setAiPrompt(sample)}
                      className="rounded border bg-background px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {sample.slice(0, 48)}...
                    </button>
                  ))}
                </div>
                {aiError && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                    <span>{aiError}</span>
                    <Button type="button" variant="outline" size="sm" onClick={() => handleGenerateAi()}>
                      Retry
                    </Button>
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setAiOpen(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" size="sm" disabled={aiLoading}>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>{aiLoading ? 'Generating form...' : 'Generate Draft'}</span>
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Search & Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search forms..."
              className="pl-8"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
          >
            <option value="all">All statuses</option>
            <option value="draft">Draft</option>
            <option value="published">Published</option>
            <option value="closed">Closed</option>
            <option value="archived">Archived</option>
          </select>

          <select
            value={visibilityFilter}
            onChange={(e) => setVisibilityFilter(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
          >
            <option value="all">All visibility</option>
            <option value="public">Public</option>
            <option value="private">Private</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'updated' | 'name' | 'entries')}
            className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium"
          >
            <option value="updated">Sort: Recently updated</option>
            <option value="name">Sort: Name</option>
            <option value="entries">Sort: Entries</option>
          </select>
        </div>

        {loading ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              Loading forms...
            </CardContent>
          </Card>
        ) : filteredForms.length === 0 ? (
          <Card className="border-dashed">
            <CardHeader className="items-center text-center pb-3">
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-md border bg-muted">
                <FileText className="h-5 w-5 text-muted-foreground" />
              </div>
              <CardTitle className="text-base">
                {forms.length === 0 ? 'No forms created yet' : 'No forms match your filters'}
              </CardTitle>
              <CardDescription>
                {forms.length === 0
                  ? 'Open the visual node editor to build your first form.'
                  : 'Try clearing your search or filter selections.'}
              </CardDescription>
            </CardHeader>
            {forms.length === 0 && (
              <CardContent className="flex justify-center">
                <Button asChild variant="outline" size="sm">
                  <Link href="/form-builder">
                    <Plus className="h-3.5 w-3.5" />
                    <span>Open Form Builder</span>
                  </Link>
                </Button>
              </CardContent>
            )}
          </Card>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium">Name</th>
                    <th className="px-4 py-3 text-left font-medium">Status</th>
                    <th className="px-4 py-3 text-left font-medium">Visibility</th>
                    <th className="px-4 py-3 text-left font-medium">Entries</th>
                    <th className="px-4 py-3 text-left font-medium">Updated</th>
                    <th className="px-4 py-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredForms.map((form) => (
                    <tr key={form.id} className="hover:bg-muted/20">
                      <td className="px-4 py-3">
                        <Link
                          href={`/form-builder?id=${form.id}`}
                          className="font-medium hover:underline"
                        >
                          {form.name}
                        </Link>
                        <p className="text-xs text-muted-foreground truncate max-w-[220px]">
                          /f/{form.slug}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={form.status === 'published' ? 'default' : 'secondary'}
                          className="capitalize"
                        >
                          {form.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant="outline" className="capitalize">
                          {form.visibility}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 font-medium">{form.entry_count || 0}</td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {new Date(form.updated_at).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <Button asChild variant="ghost" size="icon" title="Edit in Builder">
                            <Link href={`/form-builder?id=${form.id}`}>
                              <Pencil className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                          <Button asChild variant="ghost" size="icon" title="Entries">
                            <Link href={`/entries?formId=${form.id}`}>
                              <Inbox className="h-3.5 w-3.5" />
                            </Link>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Copy public link"
                            onClick={() => handleCopyLink(form.slug)}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="QR Code & Embed"
                            onClick={() => setShareForm(form)}
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </Button>
                          {form.status === 'published' && (
                            <Button asChild variant="ghost" size="icon" title="Open form">
                              <a href={`/f/${form.slug}`} target="_blank" rel="noreferrer">
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Duplicate"
                            onClick={() => handleDuplicate(form)}
                          >
                            <Files className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Save as template"
                            onClick={() => handleSaveAsTemplate(form)}
                          >
                            <BookmarkPlus className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title={form.status === 'archived' ? 'Unarchive' : 'Archive'}
                            onClick={() => handleArchive(form)}
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 px-2 text-[11px]"
                            onClick={() => handleToggleStatus(form)}
                          >
                            {form.status === 'published' ? 'Close' : 'Publish'}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            title="Delete"
                            className="text-destructive hover:text-destructive"
                            onClick={() => handleDelete(form)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <ShareEmbedModal
          open={Boolean(shareForm)}
          slug={shareForm?.slug || ''}
          formName={shareForm?.name || ''}
          onClose={() => setShareForm(null)}
        />
      </div>
    </AppShell>
  );
}
