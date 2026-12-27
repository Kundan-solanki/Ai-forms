import { z } from 'zod';

export const registerSchema = z.object({
  companyName: z.string().trim().min(2, 'Company name must be at least 2 characters').max(120),
  companySlug: z
    .string()
    .trim()
    .min(2, 'Slug must be at least 2 characters')
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug may only contain lowercase letters, numbers, and hyphens')
    .optional(),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

export const loginSchema = z.object({
  companySlug: z
    .string()
    .trim()
    .regex(/^[a-z0-9-]*$/, 'Invalid workspace slug')
    .optional(),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  companySlug: z.string().trim().optional(),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Invalid reset token'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(20, 'Invalid verification token'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
});

export const acceptInviteSchema = z.object({
  token: z.string().trim().min(20, 'Invalid invite token'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});
