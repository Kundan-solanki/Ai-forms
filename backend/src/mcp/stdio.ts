import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { isDbConfigured } from '../config/db.js';
import { authenticateApiKey } from '../services/platformService.js';
import { createTenantMcpServer } from './mcpServer.js';

async function main() {
  const argKey = process.argv.find((a) => a.startsWith('--api-key='))?.split('=')[1];
  const rawKey = argKey || process.env.MCP_API_KEY || '';

  if (!isDbConfigured()) {
    console.error('[MCP stdio] DATABASE_URL is not configured in backend/.env');
    process.exit(1);
  }
  if (!rawKey) {
    console.error('[MCP stdio] Set MCP_API_KEY or pass --api-key=<tenant_api_key>');
    process.exit(1);
  }

  const ctx = await authenticateApiKey(rawKey);
  const server = createTenantMcpServer(ctx);
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`[MCP stdio] Connected for tenant "${ctx.tenantSlug}" (${ctx.apiKeyName})`);
}

main().catch((err) => {
  console.error('[MCP stdio error]', err instanceof Error ? err.message : err);
  process.exit(1);
});
