'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { Activity, MailPlus, RefreshCw, Trash2, Users } from 'lucide-react';
import { z } from 'zod';
import { toast } from 'sonner';
import AppShell from '@/components/AppShell';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  fetchTeamActivityLog,
  fetchTeamMembersAndInvites,
  removeTeamMemberRecord,
  resendTeamInviteRecord,
  revokeTeamInviteRecord,
  sendTeamInviteRecord,
} from '@/lib/api';
import type { ActivityLogRecord, TeamInviteRecord, TeamMemberRecord } from '@/types/forms';

const inviteSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.'),
});

export default function TeamPage() {
  const { tenant, user } = useAuth();
  const [members, setMembers] = useState<TeamMemberRecord[]>([]);
  const [invites, setInvites] = useState<TeamInviteRecord[]>([]);
  const [activity, setActivity] = useState<ActivityLogRecord[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [lastInviteUrl, setLastInviteUrl] = useState<string | null>(null);

  async function reload() {
    const [teamData, activityData] = await Promise.all([
      fetchTeamMembersAndInvites(tenant?.slug, user),
      fetchTeamActivityLog(tenant?.slug, user),
    ]);
    setMembers(teamData.members);
    setInvites(teamData.invites);
    setActivity(activityData);
  }

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenant?.slug]);

  async function handleInvite(e: FormEvent) {
    e.preventDefault();
    const parsed = inviteSchema.safeParse({ email: inviteEmail });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid email.');
      return;
    }

    try {
      const res = await sendTeamInviteRecord(parsed.data.email, tenant?.slug);
      setInviteEmail('');
      if (res.inviteUrl) setLastInviteUrl(res.inviteUrl);
      await reload();
      toast.success(`Invitation sent to ${parsed.data.email}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invite failed.');
    }
  }

  async function handleResend(id: string) {
    await resendTeamInviteRecord(id, tenant?.slug);
    toast.success('Invite email resent.');
  }

  async function handleRevoke(id: string) {
    await revokeTeamInviteRecord(id, tenant?.slug);
    setInvites((prev) => prev.filter((i) => i.id !== id));
    toast.success('Invite revoked.');
  }

  async function handleRemoveMember(id: string) {
    try {
      await removeTeamMemberRecord(id, tenant?.slug);
      setMembers((prev) => prev.filter((m) => m.id !== id));
      toast.success('Member removed from workspace.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove member.');
    }
  }

  return (
    <AppShell title="Team">
      <div className="mx-auto max-w-5xl space-y-6">
        <div>
          <h2 className="text-lg font-semibold tracking-tight flex items-center gap-2">
            <Users className="h-4 w-4" />
            <span>Team &amp; Activity</span>
          </h2>
          <p className="text-sm text-muted-foreground">
            All members share equal full access inside the {tenant?.name} workspace (no role tiers).
          </p>
        </div>

        {/* Invite Form */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <MailPlus className="h-4 w-4" />
              <span>Invite Team Member</span>
            </CardTitle>
            <CardDescription>
              Sends an email link to join this isolated company tenant.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <form onSubmit={handleInvite} className="flex flex-wrap gap-2">
              <Input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="colleague@company.com"
                className="flex-1 min-w-[220px]"
              />
              <Button type="submit" size="sm">
                Send Invite
              </Button>
            </form>
            {lastInviteUrl && (
              <p className="rounded border bg-muted/40 p-2 text-xs font-mono break-all">
                Invite link: {lastInviteUrl}
              </p>
            )}
          </CardContent>
        </Card>

        {/* Active Members + Pending Invites */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Active Members ({members.length})</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {members.map((m) => (
                <div key={m.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0 text-xs">
                  <div>
                    <div className="flex items-center gap-1.5 font-medium">
                      <span>{m.name}</span>
                      {m.id === user?.id && <Badge variant="secondary" className="text-[10px]">You</Badge>}
                    </div>
                    <p className="text-muted-foreground">{m.email}</p>
                  </div>
                  {m.id !== user?.id && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="text-destructive hover:text-destructive"
                      onClick={() => handleRemoveMember(m.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Pending Invites ({invites.length})</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {invites.length === 0 ? (
                <p className="text-xs text-muted-foreground">No pending invitations.</p>
              ) : (
                invites.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{inv.email}</p>
                      <p className="text-muted-foreground">
                        Expires {new Date(inv.expires_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button type="button" size="sm" variant="outline" onClick={() => handleResend(inv.id)}>
                        <RefreshCw className="h-3 w-3" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        onClick={() => handleRevoke(inv.id)}
                      >
                        Revoke
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        {/* Activity Log */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4" />
              <span>Workspace Activity Log</span>
            </CardTitle>
            <CardDescription>Audit trail of form, team, and MCP actions.</CardDescription>
          </CardHeader>
          <CardContent className="divide-y">
            {activity.length === 0 ? (
              <p className="text-xs text-muted-foreground">No activity recorded yet.</p>
            ) : (
              activity.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                  <div>
                    <span className="font-medium">{a.actor_name}</span>{' '}
                    <Badge variant="outline" className="mx-1 font-mono text-[10px]">
                      {a.action}
                    </Badge>
                    <span className="text-muted-foreground">{a.entity}</span>
                  </div>
                  <span className="text-muted-foreground">
                    {new Date(a.ts).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  );
}
