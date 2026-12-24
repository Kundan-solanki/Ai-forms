import type { IncomingMessage } from 'node:http';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { createTenantMcpServer } from '../mcp/mcpServer.js';
import { AppError } from '../middleware/errorHandler.js';
import { authenticateApiKey } from '../services/platformService.js';

const router = Router();

function extractApiKey(req: Request): string {
  const headerKey = req.headers['x-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return '';
}

router.all('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawKey = extractApiKey(req);
    if (!rawKey) {
      throw new AppError(
        'Missing API key. Pass Authorization: Bearer <api_key> or x-api-key header.',
        401
      );
    }

    const authContext = await authenticateApiKey(rawKey);
    const server = createTenantMcpServer(authContext);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });

    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    await server.connect(transport);
    await transport.handleRequest(req as unknown as IncomingMessage, res, req.body);
  } catch (err) {
    next(err);
  }
});

export default router;
