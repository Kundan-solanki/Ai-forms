'use client';

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { toast } from 'sonner';
import AuthSplitLayout from '@/components/AuthSplitLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/AuthContext';

const loginSchema = z.object({
  companySlug: z.string().trim().optional(),
  email: z.string().trim().email('Please enter a valid work email address.'),
  password: z.string().min(1, 'Please enter your password.'),
});

export default function LoginPage() {
  const router = useRouter();
  const { loginUser, isAuthenticated, isLoading } = useAuth();

  const [formData, setFormData] = useState({
    companySlug: '',
    email: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    if (!isLoading && isAuthenticated) {
      router.replace('/dashboard');
    }
  }, [isLoading, isAuthenticated, router]);

  if (isLoading || isAuthenticated) {
    return (
      <main className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">
        Loading workspace...
      </main>
    );
  }

  function handleChange(e: ChangeEvent<HTMLInputElement>) {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const parsed = loginSchema.safeParse(formData);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Please check your login details.');
      return;
    }

    const companySlug = (parsed.data.companySlug || '')
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '');

    try {
      const session = await loginUser({
        companySlug,
        email: parsed.data.email,
        password: parsed.data.password,
      });
      toast.success(`Signed in to "${session.tenant.name}"`);
      router.push('/dashboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid credentials.');
    }
  }

  return (
    <AuthSplitLayout
      title="Welcome back"
      subtitle="Enter your credentials to access your workspace."
      footerText="New company?"
      footerLinkText="Register tenant"
      footerHref="/signup"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="companySlug">
            Tenant Slug <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Input
            id="companySlug"
            name="companySlug"
            type="text"
            value={formData.companySlug}
            onChange={handleChange}
            placeholder="acme-studio"
            className="font-mono text-xs"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="email">Work Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            value={formData.email}
            onChange={handleChange}
            placeholder="name@company.com"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="password">Password</Label>
            <Link
              href="/forgot-password"
              className="text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              value={formData.password}
              onChange={handleChange}
              placeholder="Enter your password"
              className="pr-14"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute right-1 top-0.5 h-8 px-2 text-xs text-muted-foreground"
            >
              {showPassword ? 'Hide' : 'Show'}
            </Button>
          </div>
        </div>

        <Button type="submit" className="w-full">
          Log In
        </Button>
      </form>
    </AuthSplitLayout>
  );
}
