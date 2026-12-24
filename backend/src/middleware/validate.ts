import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { AppError } from './errorHandler.js';

interface ValidationSchemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

/**
 * Validates incoming request body, query, and params against Zod schemas.
 */
export function validateRequest(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.params) {
        const parsed = schemas.params.safeParse(req.params);
        if (!parsed.success) {
          throw new AppError(
            parsed.error.issues[0]?.message || 'Invalid URL parameters',
            400,
            parsed.error.flatten().fieldErrors
          );
        }
        req.params = parsed.data as Record<string, string>;
      }

      if (schemas.query) {
        const parsed = schemas.query.safeParse(req.query);
        if (!parsed.success) {
          throw new AppError(
            parsed.error.issues[0]?.message || 'Invalid query parameters',
            400,
            parsed.error.flatten().fieldErrors
          );
        }
        Object.assign(req.query, parsed.data);
      }

      if (schemas.body) {
        const parsed = schemas.body.safeParse(req.body);
        if (!parsed.success) {
          throw new AppError(
            parsed.error.issues[0]?.message || 'Invalid request body',
            400,
            parsed.error.flatten().fieldErrors
          );
        }
        req.body = parsed.data;
      }

      next();
    } catch (err) {
      next(err);
    }
  };
}
