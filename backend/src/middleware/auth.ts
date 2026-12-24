import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

export interface AuthContext {
  userId: string;
  tenantId: string;
  tenantSlug: string;
  email: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

/**
 * Verifies short-lived Bearer Access JWT and binds strict tenant context to req.auth.
 */
export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(new AppError('Authentication required', 401));
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AuthContext;

    if (!payload.userId || !payload.tenantId) {
      next(new AppError('Invalid token payload', 401));
      return;
    }

    // Optional header cross-check to prevent cross-tenant confusion on multi-tab clients
    const requestedSlug = req.headers['x-tenant-slug'];
    if (
      typeof requestedSlug === 'string' &&
      requestedSlug.trim() &&
      requestedSlug.trim() !== payload.tenantSlug
    ) {
      next(new AppError('Tenant context mismatch', 403));
      return;
    }

    req.auth = {
      userId: payload.userId,
      tenantId: payload.tenantId,
      tenantSlug: payload.tenantSlug,
      email: payload.email,
    };
    next();
  } catch {
    next(new AppError('Access token expired or invalid', 401));
  }
}
