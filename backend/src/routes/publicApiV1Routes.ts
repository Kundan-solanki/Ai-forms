import { Router, type NextFunction, type Request, type Response } from 'express';
import { AppError } from '../middleware/errorHandler.js';
import {
  authenticateApiKey,
  mcpGetForm,
  mcpListEntries,
  mcpListForms,
  type McpAuthContext,
} from '../services/platformService.js';
import { submitPublicForm } from '../controllers/publicController.js';

declare module 'express-serve-static-core' {
  interface Request {
    apiKeyContext?: McpAuthContext;
  }
}

const router = Router();

async function requireApiKey(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const header = req.headers['x-api-key'];
    const bearer = req.headers.authorization;
    const rawKey =
      typeof header === 'string' && header.trim()
        ? header.trim()
        : typeof bearer === 'string' && bearer.startsWith('Bearer ')
        ? bearer.slice(7).trim()
        : '';

    if (!rawKey) {
      throw new AppError('API key required via x-api-key or Authorization: Bearer.', 401);
    }

    req.apiKeyContext = await authenticateApiKey(rawKey);
    next();
  } catch (err) {
    next(err);
  }
}

router.use(requireApiKey);

router.get('/forms', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ctx = req.apiKeyContext!;
    if (!ctx.scopes.includes('forms:read')) {
      throw new AppError('API key missing scope: forms:read', 403);
    }
    const result = await mcpListForms(ctx.tenantId, {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      limit: Number(req.query.limit || 25),
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.get('/forms/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ctx = req.apiKeyContext!;
    if (!ctx.scopes.includes('forms:read')) {
      throw new AppError('API key missing scope: forms:read', 403);
    }
    res.json(await mcpGetForm(ctx.tenantId, String(req.params.id)));
  } catch (err) {
    next(err);
  }
});

router.get('/forms/:id/entries', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const ctx = req.apiKeyContext!;
    if (!ctx.scopes.includes('entries:read')) {
      throw new AppError('API key missing scope: entries:read', 403);
    }
    const result = await mcpListEntries(
      ctx.tenantId,
      {
        formId: String(req.params.id),
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        limit: Number(req.query.limit || 25),
        offset: Number(req.query.offset || 0),
      },
      ctx.maskMcpPii
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/forms/:slug/submit', async (req: Request, res: Response, next: NextFunction) => {
  const ctx = req.apiKeyContext!;
  if (!ctx.scopes.includes('entries:write') && !ctx.scopes.includes('forms:write')) {
    next(new AppError('API key missing scope: entries:write', 403));
    return;
  }
  await submitPublicForm(req, res, next);
});

export default router;
