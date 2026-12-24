'use client';

import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { toast } from 'sonner';
import AuthSplitLayout from '@/components/AuthSplitLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/context/AuthContext';

const registerSchema = z.object({
  companyName: z.string().trim().min(2, 'Company name must be at least 2 characters.'),
  companySlug: z
    .string()
    .trim()
    .min(2, 'Tenant slug must be at least 2 characters.')
    .regex(/^[a-z0-9-]+$/, 'Slug can only contain lowercase letters, numbers, and hyphens.'),
  name: z.string().trim().min(2, 'Please enter your full name.'),
  email: z.string().trim().email('Please enter a valid work email address.'),
  password: z.string().min(6, 'Password must be at least 6 characters.'),
});

function slugifyCompanyName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export default function SignupPage() {
  const router = useRouter();
  const { registerCompany, isAuthenticated, isLoading } = useAuth();

  const [formData, setFormData] = useState({
    companyName: '',
    companySlug: '',
    name: '',
    email: '',
    password: '',
  });
  const [slugTouched, setSlugTouched] = useState(false);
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

    if (name === 'companyName') {
      setFormData((prev) => ({
        ...prev,
        companyName: value,
        companySlug: slugTouched ? prev.companySlug : slugifyCompanyName(value),
      }));
      return;
    }

    if (name === 'companySlug') {
      setSlugTouched(true);
      setFormData((prev) => ({ ...prev, companySlug: slugifyCompanyName(value) }));
      return;
    }

    setFormData((prev) => ({ ...prev, [name]: value }));
  }

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();

    const parsed = registerSchema.safeParse(formData);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Please check your registration details.');
      return;
    }

    try {
      const { companyName, companySlug, name, email, password } = parsed.data;
      await registerCompany({ companyName, companySlug, name, email, password });
      toast.success(`Company workspace "${companyName}" created.`);
      router.push('/dashboard');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Registration failed.');
    }
  }

  return (
    <AuthSplitLayout
      title="Create an account"
      subtitle="Register your company workspace to get started."
      footerText="Already have a workspace?"
      footerLinkText="Log in"
      footerHref="/login"
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="companyName">Company Name</Label>
            <Input
              id="companyName"
              name="companyName"
              type="text"
              value={formData.companyName}
              onChange={handleChange}
              placeholder="Acme Studio"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="companySlug">Tenant Slug</Label>
            <Input
              id="companySlug"
              name="companySlug"
              type="text"
              value={formData.companySlug}
              onChange={handleChange}
              placeholder="acme-studio"
              className="bg-muted/50 font-mono text-xs"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="name">Your Name</Label>
          <Input
            id="name"
            name="name"
            type="text"
            value={formData.name}
            onChange={handleChange}
            placeholder="Kundan Kumar"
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
          <Label htmlFor="password">Password</Label>
          <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              value={formData.password}
              onChange={handleChange}
              placeholder="At least 6 characters"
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
          Create Workspace
        </Button>
      </form>
    </AuthSplitLayout>
  );
}
