import Link from 'next/link';
import type { ReactNode } from 'react';
import { Layers } from 'lucide-react';

interface AuthSplitLayoutProps {
  title: string;
  subtitle: string;
  footerText: string;
  footerLinkText: string;
  footerHref: string;
  children: ReactNode;
}

/**
 * Clean shadcn/ui 50/50 split authentication layout (Zinc monochrome, zero gradients).
 */
export default function AuthSplitLayout({
  title,
  subtitle,
  footerText,
  footerLinkText,
  footerHref,
  children,
}: AuthSplitLayoutProps) {
  return (
    <div className="container relative min-h-screen flex-col items-center justify-center grid lg:max-w-none lg:grid-cols-2 lg:px-0">
      {/* Left 50% — Crisp Zinc-900 Panel */}
      <div className="relative hidden h-full flex-col bg-zinc-900 p-10 text-white lg:flex border-r border-zinc-800">
        <Link href="/" className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-white text-zinc-900">
            <Layers className="h-4 w-4" />
          </span>
          <span>AI Forms</span>
        </Link>

        <div className="mt-auto space-y-4 max-w-md">
          <blockquote className="space-y-2">
            <p className="text-lg font-medium leading-relaxed text-zinc-100">
              &ldquo;Build visual node-based forms, enforce shared Zod validation, and manage every submission in an isolated company workspace.&rdquo;
            </p>
            <footer className="text-xs text-zinc-400">
              Multi-Tenant Form Builder &amp; Lightweight CRM
            </footer>
          </blockquote>
        </div>
      </div>

      {/* Right 50% — Centered shadcn Form */}
      <div className="flex items-center justify-center p-6 sm:p-8 lg:p-12">
        <div className="mx-auto flex w-full flex-col justify-center space-y-6 sm:w-[380px]">
          <div className="flex items-center gap-2 lg:hidden">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <Layers className="h-4 w-4" />
            </span>
            <span className="text-base font-semibold tracking-tight">AI Forms</span>
          </div>

          <div className="flex flex-col space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-muted-foreground">{subtitle}</p>
          </div>

          {children}

          <p className="text-center text-sm text-muted-foreground">
            {footerText}{' '}
            <Link
              href={footerHref}
              className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
            >
              {footerLinkText}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
