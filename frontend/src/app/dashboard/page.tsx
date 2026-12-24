'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, FileText, Inbox, TrendingUp, BarChart2 } from 'lucide-react';
import AppShell from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useAuth } from '@/context/AuthContext';
import { fetchDashboardSummary } from '@/lib/api';

interface DashboardData {
  stats: {
    total_forms: number;
    total_entries: number;
    entries_7d: number;
    entries_30d: number;
    completion_rate: number;
  };
  series: Array<{ day: string; count: number }>;
  recentEntries: Array<{
    id: string;
    form_id: string;
    form_name: string;
    respondent_email: string | null;
    status: string;
    submitted_at: string;
  }>;
  topForms: Array<{
    id: string;
    name: string;
    status: string;
    entry_count: number;
  }>;
}

export default function DashboardPage() {
  const { tenant, user } = useAuth();
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    let active = true;
    fetchDashboardSummary(Number(days), tenant, user).then((res) => {
      if (active) setData(res as DashboardData);
    });
    return () => {
      active = false;
    };
  }, [days, tenant, user]);

  const stats = data?.stats || {
    total_forms: 0,
    total_entries: 0,
    entries_7d: 0,
    entries_30d: 0,
    completion_rate: 0,
  };
  const series = data?.series || [];
  const maxBar = Math.max(1, ...series.map((s) => s.count));

  return (
    <AppShell title="Dashboard">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Stat Cards */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <StatCard label="Total Forms" value={stats.total_forms} icon={FileText} />
          <StatCard label="Total Entries" value={stats.total_entries} icon={Inbox} />
          <StatCard label="Last 7 Days" value={stats.entries_7d} icon={TrendingUp} />
          <StatCard label="Last 30 Days" value={stats.entries_30d} icon={BarChart2} />
          <StatCard
            label="Completion Rate"
            value={`${stats.completion_rate}%`}
            icon={TrendingUp}
          />
        </div>

        {stats.total_forms === 0 ? (
          <Card className="border-dashed">
            <CardHeader className="items-center text-center">
              <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-md border bg-muted">
                <FileText className="h-5 w-5 text-muted-foreground" />
              </div>
              <CardTitle className="text-base">Create your first form</CardTitle>
              <CardDescription>
                Build a visual node form, publish a public or private link, and start collecting entries.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex justify-center">
              <Button asChild>
                <Link href="/form-builder">
                  <Plus className="h-4 w-4" />
                  <span>Create form</span>
                </Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
            {/* Entries Over Time Chart */}
            <Card>
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-base">Entries over time</CardTitle>
                  <CardDescription>Submissions across all tenant forms</CardDescription>
                </div>
                <Tabs value={days} onValueChange={(v) => setDays(v as '7' | '30' | '90')}>
                  <TabsList>
                    <TabsTrigger value="7">7d</TabsTrigger>
                    <TabsTrigger value="30">30d</TabsTrigger>
                    <TabsTrigger value="90">90d</TabsTrigger>
                  </TabsList>
                </Tabs>
              </CardHeader>
              <CardContent>
                <div className="flex h-40 items-end gap-1 pt-4">
                  {series.map((pt) => {
                    const heightPct = Math.max(4, Math.round((pt.count / maxBar) * 100));
                    return (
                      <div
                        key={pt.day}
                        title={`${pt.day}: ${pt.count} entries`}
                        className="group flex-1 flex flex-col items-center justify-end h-full"
                      >
                        <div
                          className="w-full rounded-t-sm bg-zinc-900/80 transition-colors group-hover:bg-zinc-900"
                          style={{ height: `${pt.count === 0 ? 4 : heightPct}%`, opacity: pt.count === 0 ? 0.15 : 1 }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div className="mt-2 flex justify-between text-[11px] text-muted-foreground">
                  <span>{series[0]?.day || ''}</span>
                  <span>{series[series.length - 1]?.day || ''}</span>
                </div>
              </CardContent>
            </Card>

            {/* Recent Entries + Top Forms */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle className="text-base">Recent entries</CardTitle>
                    <CardDescription>Latest submissions</CardDescription>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/entries">View all</Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  {data?.recentEntries.length ? (
                    <div className="divide-y">
                      {data.recentEntries.map((entry) => (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {entry.respondent_email || 'Anonymous respondent'}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">
                              {entry.form_name} · {new Date(entry.submitted_at).toLocaleDateString()}
                            </p>
                          </div>
                          <Badge variant="secondary">{entry.status}</Badge>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No submissions yet.
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between space-y-0">
                  <div>
                    <CardTitle className="text-base">Top forms</CardTitle>
                    <CardDescription>Sorted by entry count</CardDescription>
                  </div>
                  <Button asChild variant="outline" size="sm">
                    <Link href="/forms">Manage forms</Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  {data?.topForms.length ? (
                    <div className="divide-y">
                      {data.topForms.map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <Link
                              href={`/form-builder?id=${f.id}`}
                              className="truncate font-medium hover:underline"
                            >
                              {f.name}
                            </Link>
                            <p className="text-xs text-muted-foreground capitalize">{f.status}</p>
                          </div>
                          <Badge variant="outline">{f.entry_count} entries</Badge>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No forms created yet.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: number | string;
  icon: typeof FileText;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
        <CardDescription className="text-xs font-medium">{label}</CardDescription>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tracking-tight">{value}</p>
      </CardContent>
    </Card>
  );
}
