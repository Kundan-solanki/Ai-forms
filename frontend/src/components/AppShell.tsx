'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutDashboard,
  FileText,
  Inbox,
  Contact,
  LayoutTemplate,
  Plug,
  Users,
  BarChart3,
  Settings,
  HelpCircle,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  LogOut,
  ChevronDown,
  Layers,
  RefreshCw,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';

interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  matchPrefixes?: string[];
}

const CORE_NAV: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Forms', href: '/forms', icon: FileText, matchPrefixes: ['/forms', '/form-builder'] },
  { label: 'Entries', href: '/entries', icon: Inbox },
];

const LOOP_NAV: NavItem[] = [
  { label: 'Contacts', href: '/contacts', icon: Contact },
  { label: 'Templates', href: '/templates', icon: LayoutTemplate },
  { label: 'Integrations', href: '/integrations', icon: Plug },
  { label: 'Team', href: '/team', icon: Users },
  { label: 'Analytics', href: '/analytics', icon: BarChart3 },
];

const BOTTOM_NAV: NavItem[] = [
  { label: 'Settings', href: '/settings', icon: Settings },
];

interface AppShellProps {
  title?: string;
  fullBleed?: boolean;
  children?: ReactNode;
}

export default function AppShell({ title = 'Dashboard', fullBleed = false, children }: AppShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, tenant, isAuthenticated, isLoading, rotateAccessToken, logout } = useAuth();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.replace('/login');
    }
  }, [isLoading, isAuthenticated, router]);

  async function handleRefreshToken() {
    try {
      await rotateAccessToken();
      toast.success('Access token refreshed.');
    } catch {
      toast.error('Session expired. Please log in again.');
      router.replace('/login');
    }
  }

  function handleLogout() {
    logout();
    toast.success('Signed out of workspace.');
    router.push('/login');
  }

  if (isLoading || !isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Verifying workspace session...
      </div>
    );
  }

  function isItemActive(item: NavItem): boolean {
    if (item.matchPrefixes) {
      return item.matchPrefixes.some((prefix) => pathname.startsWith(prefix));
    }
    return pathname === item.href;
  }

  function renderNavGroup(items: NavItem[]) {
    return (
      <nav className="space-y-0.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = isItemActive(item);

          return (
            <Link
              key={item.href}
              href={item.href}
              title={item.label}
              className={cn(
                'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors',
                collapsed ? 'justify-center' : 'justify-center md:justify-start',
                active
                  ? 'bg-secondary text-foreground'
                  : 'text-muted-foreground hover:bg-secondary/60 hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="hidden md:inline truncate">{item.label}</span>}
            </Link>
          );
        })}
      </nav>
    );
  }

  const initials = (user?.name || 'U').slice(0, 2).toUpperCase();

  return (
    <div className="min-h-screen flex bg-muted/40 text-foreground">
      {/* Collapsible Sidebar */}
      <aside
        className={cn(
          'sticky top-0 h-screen shrink-0 flex flex-col border-r bg-background transition-all duration-200',
          collapsed ? 'w-14' : 'w-14 md:w-60'
        )}
      >
        <div className="flex h-14 items-center justify-between border-b px-3 md:px-4">
          <Link
            href="/dashboard"
            className={cn(
              'inline-flex items-center gap-2 font-semibold tracking-tight',
              collapsed ? 'mx-auto' : 'mx-auto md:mx-0'
            )}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Layers className="h-4 w-4" />
            </span>
            {!collapsed && <span className="hidden md:inline text-sm">AI Forms</span>}
          </Link>

          {!collapsed && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(true)}
              className="hidden md:inline-flex h-7 w-7 text-muted-foreground"
              title="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
        </div>

        {collapsed && (
          <div className="hidden md:flex justify-center border-b py-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(false)}
              className="h-7 w-7 text-muted-foreground"
              title="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2 md:p-3 space-y-3">
          {renderNavGroup(CORE_NAV)}
          <Separator />
          <div>
            {!collapsed && (
              <p className="hidden md:block px-2.5 pb-1.5 text-[11px] font-medium text-muted-foreground">
                Workspace
              </p>
            )}
            {renderNavGroup(LOOP_NAV)}
          </div>
          <Separator />
          {renderNavGroup(BOTTOM_NAV)}
        </div>

        <div className="border-t p-2 md:p-3 space-y-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => toast.info('Help & Documentation coming soon.')}
            title="Help & Support"
            className={cn(
              'w-full text-xs text-muted-foreground',
              collapsed ? 'justify-center px-0' : 'justify-center md:justify-start'
            )}
          >
            <HelpCircle className="h-4 w-4 shrink-0" />
            {!collapsed && <span className="hidden md:inline">Help &amp; Support</span>}
          </Button>

          <div
            className={cn(
              'flex items-center gap-2 rounded-md border bg-muted/40 p-1.5',
              collapsed ? 'justify-center' : 'justify-center md:justify-start'
            )}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
              {initials}
            </span>
            {!collapsed && (
              <div className="hidden md:block min-w-0 flex-1">
                <p className="truncate text-xs font-medium">{user?.name}</p>
                <p className="truncate text-[11px] text-muted-foreground">{user?.email}</p>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b bg-background px-4 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0">
            <h1 className="truncate text-sm sm:text-base font-semibold tracking-tight">
              {title}
            </h1>
            <Badge variant="secondary" className="hidden sm:inline-flex font-normal">
              {tenant?.name || 'Workspace'}
            </Badge>
          </div>

          <div className="flex items-center gap-2.5">
            <div className="relative hidden md:block w-60">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                type="search"
                readOnly
                onClick={() => toast.info('Global search coming soon.')}
                placeholder="Search..."
                className="h-8 pl-8 text-xs bg-muted/40 cursor-pointer"
              />
            </div>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 gap-2 px-2.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
                    {initials}
                  </span>
                  <span className="hidden sm:inline max-w-[110px] truncate text-xs">
                    {user?.name}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel className="font-normal">
                  <div className="flex flex-col space-y-0.5">
                    <p className="text-xs font-medium">{user?.name}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{user?.email}</p>
                  </div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild>
                  <Link href="/settings">Profile &amp; Settings</Link>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleRefreshToken}>
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Refresh Session Token</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Log out</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className={fullBleed ? 'flex-1 overflow-hidden' : 'flex-1 p-4 sm:p-6'}>
          {children}
        </main>
      </div>
    </div>
  );
}
