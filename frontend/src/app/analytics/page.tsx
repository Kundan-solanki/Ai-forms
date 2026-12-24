'use client';

import { useEffect, useState } from 'react';
import { BarChart3, Download, Eye, Play, CheckCircle2, Clock, Percent } from 'lucide-react';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { fetchFormAnalyticsReport, fetchFormsList } from '@/lib/api';
import type { FormAnalyticsReport, SavedFormRecord } from '@/types/forms';

export default function AnalyticsPage() {
  const { tenant } = useAuth();
  const [forms, setForms] = useState<SavedFormRecord[]>([]);
  const [selectedFormId, setSelectedFormId] = useState('');
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [report, setReport] = useState<FormAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchFormsList(tenant?.slug).then((list) => {
      setForms(list);
      if (list[0]?.id) setSelectedFormId(list[0].id);
    });
  }, [tenant?.slug]);

  useEffect(() => {
    if (!selectedFormId) return;
    let active = true;
    setLoading(true);
    fetchFormAnalyticsReport(selectedFormId, days, tenant?.slug).then((data) => {
      if (!active) return;
      setReport(data);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [selectedFormId, days, tenant?.slug]);

  function handleExportCsv() {
    if (!report) return;
    const lines = [
      'metric,value',
      `"views",${report.summary.views}`,
      `"starts",${report.summary.starts}`,
      `"completions",${report.summary.completions}`,
      `"completion_rate_pct",${report.summary.completionRate}`,
      `"avg_completion_sec",${report.summary.avgCompletionSec}`,
      '',
      'node_id,question_label,completions,reach_rate_pct',
      ...report.funnel.map(
        (f) => `"${f.nodeId}","${f.label.replace(/"/g, '""')}",${f.completions},${f.rate}`
      ),
    ];

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `analytics-${report.form.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Analytics CSV exported.');
  }

  return (
    <AppShell title="Analytics">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
              <BarChart3 className="h-4 w-4" />
              <span>Form Analytics &amp; Drop-Off Funnel</span>
            </h2>
            <p className="text-sm text-muted-foreground">
              Track views, starts, completions, per-question drop-off, and traffic breakdown.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedFormId}
              onChange={(e) => setSelectedFormId(e.target.value)}
              className="h-9 rounded-md border border-input bg-background px-3 text-xs font-medium min-w-[200px]"
            >
              {forms.length === 0 ? (
                <option value="">No forms available</option>
              ) : (
                forms.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))
              )}
            </select>

            <div className="flex rounded-md border bg-background p-0.5">
              {([7, 30, 90] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDays(d)}
                  className={`rounded px-2.5 py-1 text-xs font-medium cursor-pointer ${
                    days === d ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {d}d
                </button>
              ))}
            </div>

            <Button type="button" variant="outline" size="sm" onClick={handleExportCsv} disabled={!report}>
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </Button>
          </div>
        </div>

        {loading || !report ? (
          <Card>
            <CardContent className="py-12 text-center text-sm text-muted-foreground">
              {forms.length === 0 ? 'Create and publish a form to see analytics.' : 'Loading analytics...'}
            </CardContent>
          </Card>
        ) : (
          <>
            {/* KPI Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                { label: 'Views', value: report.summary.views, icon: Eye },
                { label: 'Starts', value: report.summary.starts, icon: Play },
                { label: 'Completions', value: report.summary.completions, icon: CheckCircle2 },
                { label: 'Completion Rate', value: `${report.summary.completionRate}%`, icon: Percent },
                { label: 'Avg Time', value: `${report.summary.avgCompletionSec}s`, icon: Clock },
              ].map((kpi) => {
                const Icon = kpi.icon;
                return (
                  <Card key={kpi.label}>
                    <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
                      <CardDescription className="text-xs">{kpi.label}</CardDescription>
                      <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                    </CardHeader>
                    <CardContent>
                      <p className="text-2xl font-semibold tracking-tight">{kpi.value}</p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {/* Per-Node Drop-Off Funnel */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Question-by-Question Funnel</CardTitle>
                <CardDescription>
                  Respondents completing each node (`field_complete` events) over the last {days} days.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {report.funnel.length === 0 ? (
                  <p className="text-xs text-muted-foreground">No question nodes found in this form.</p>
                ) : (
                  report.funnel.map((step, idx) => (
                    <div key={step.nodeId} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">
                          {idx + 1}. {step.label}
                        </span>
                        <span className="text-muted-foreground">
                          {step.completions} completions ({step.rate}%)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-zinc-900 dark:bg-zinc-200 transition-all"
                          style={{ width: `${step.rate}%` }}
                        />
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            {/* Sources & Devices & Countries */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                { title: 'Traffic Sources (Referrer / UTM)', rows: report.sources },
                { title: 'Devices', rows: report.devices },
                { title: 'Countries', rows: report.countries },
              ].map((panel) => (
                <Card key={panel.title}>
                  <CardHeader>
                    <CardTitle className="text-sm">{panel.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {panel.rows.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No events recorded yet.</p>
                    ) : (
                      <div className="space-y-2 text-xs">
                        {panel.rows.map((row) => (
                          <div key={row.name} className="flex items-center justify-between">
                            <span className="truncate">{row.name}</span>
                            <Badge variant="secondary">{row.count}</Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
