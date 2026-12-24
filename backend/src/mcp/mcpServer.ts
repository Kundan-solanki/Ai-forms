import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { ALLOWED_FIELD_TYPES } from '../services/ai/formCompiler.js';
import { generateFormFromPrompt } from '../services/ai/formGeneratorService.js';
import {
  logMcpActivity,
  mcpCreateFormFromSpec,
  mcpGetContact,
  mcpGetEntry,
  mcpGetForm,
  mcpGetFormAnalytics,
  mcpListContacts,
  mcpListEntries,
  mcpListForms,
  mcpPublishForm,
  mcpSummarizeEntries,
  mcpUpdateEntry,
  mcpUpdateFormWithPatch,
  type McpAuthContext,
} from '../services/platformService.js';

function assertScope(ctx: McpAuthContext, requiredScope: string): void {
  if (!ctx.scopes.includes(requiredScope)) {
    throw new Error(`API key lacks required scope: ${requiredScope}`);
  }
}

function okResult(payload: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  };
}

function errResult(err: unknown) {
  const message = err instanceof Error ? err.message : 'Operation failed.';
  return {
    isError: true,
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }) }],
  };
}

export function createTenantMcpServer(ctx: McpAuthContext): McpServer {
  const server = new McpServer({
    name: 'ai-forms-mcp',
    version: '1.0.0',
  });

  // 1. list_forms
  server.registerTool(
    'list_forms',
    {
      description: 'List tenant forms with status, visibility, and entry count. Supports search and filters.',
      inputSchema: {
        search: z.string().optional(),
        status: z.enum(['draft', 'published', 'closed', 'archived']).optional(),
        visibility: z.enum(['public', 'private']).optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async (args) => {
      try {
        assertScope(ctx, 'forms:read');
        await logMcpActivity(ctx, 'list_forms', args);
        return okResult(await mcpListForms(ctx.tenantId, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 2. get_form
  server.registerTool(
    'get_form',
    {
      description: 'Get a single form schema, settings, and public path.',
      inputSchema: { formId: z.string().uuid() },
    },
    async ({ formId }) => {
      try {
        assertScope(ctx, 'forms:read');
        await logMcpActivity(ctx, 'get_form', { formId });
        return okResult(await mcpGetForm(ctx.tenantId, formId));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 3. create_form_from_prompt
  server.registerTool(
    'create_form_from_prompt',
    {
      description: 'Generate and save a complete draft form from a plain-English description using Phase 2 AI pipeline.',
      inputSchema: {
        prompt: z.string().min(8).max(1500),
        formName: z.string().min(2).max(160).optional(),
        formTitle: z.string().min(2).max(200).optional(),
      },
    },
    async ({ prompt, formName, formTitle }) => {
      try {
        assertScope(ctx, 'forms:write');
        await logMcpActivity(ctx, 'create_form_from_prompt');
        const created = await generateFormFromPrompt({
          tenantId: ctx.tenantId,
          prompt,
          formName,
          formTitle,
        });
        return okResult({
          formId: created.formId,
          slug: created.slug,
          builderPath: `/form-builder?id=${created.formId}`,
          fieldCount: created.schema.nodes.filter(
            (n) => n.type !== 'heroNode' && n.type !== 'endNode'
          ).length,
        });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 4. create_form
  server.registerTool(
    'create_form',
    {
      description: 'Create a draft form directly from an explicit flat field specification.',
      inputSchema: {
        title: z.string().min(2).max(200),
        formName: z.string().min(2).max(160).optional(),
        description: z.string().max(800).optional(),
        submitLabel: z.string().max(60).optional(),
        fields: z
          .array(
            z.object({
              key: z.string().optional(),
              type: z.string(),
              label: z.string(),
              required: z.boolean().optional(),
              options: z.array(z.string()).optional(),
              validation: z.record(z.unknown()).optional(),
            })
          )
          .min(1)
          .max(40),
      },
    },
    async (args) => {
      try {
        assertScope(ctx, 'forms:write');
        await logMcpActivity(ctx, 'create_form', { title: args.title });
        return okResult(await mcpCreateFormFromSpec(ctx.tenantId, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 5. update_form
  server.registerTool(
    'update_form',
    {
      description: 'Apply structured add/update/remove/settings operations to an existing form schema.',
      inputSchema: {
        formId: z.string().uuid(),
        summary: z.string().optional(),
        operations: z.array(z.record(z.unknown())).min(1).max(20),
      },
    },
    async ({ formId, summary, operations }) => {
      try {
        assertScope(ctx, 'forms:write');
        await logMcpActivity(ctx, 'update_form', { formId });
        return okResult(
          await mcpUpdateFormWithPatch(ctx.tenantId, formId, { summary, operations })
        );
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 6. publish_form
  server.registerTool(
    'publish_form',
    {
      description: 'Publish a draft form and set visibility/slug. Requires confirm: true.',
      inputSchema: {
        formId: z.string().uuid(),
        visibility: z.enum(['public', 'private']).optional(),
        slug: z.string().min(3).max(120).optional(),
        confirm: z.boolean(),
      },
    },
    async (args) => {
      try {
        assertScope(ctx, 'forms:write');
        await logMcpActivity(ctx, 'publish_form', { formId: args.formId });
        return okResult(await mcpPublishForm(ctx.tenantId, args.formId, args));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 7. list_entries
  server.registerTool(
    'list_entries',
    {
      description: 'List submitted entries for a form (or across tenant) with status filter and pagination.',
      inputSchema: {
        formId: z.string().uuid().optional(),
        status: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
        offset: z.number().int().min(0).optional(),
      },
    },
    async (args) => {
      try {
        assertScope(ctx, 'entries:read');
        await logMcpActivity(ctx, 'list_entries', args);
        return okResult(await mcpListEntries(ctx.tenantId, args, ctx.maskMcpPii));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 8. get_entry
  server.registerTool(
    'get_entry',
    {
      description: 'Get a single submission entry with all answers and metadata.',
      inputSchema: { entryId: z.string().uuid() },
    },
    async ({ entryId }) => {
      try {
        assertScope(ctx, 'entries:read');
        await logMcpActivity(ctx, 'get_entry', { entryId });
        return okResult(await mcpGetEntry(ctx.tenantId, entryId, ctx.maskMcpPii));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 9. update_entry
  server.registerTool(
    'update_entry',
    {
      description: 'Update CRM status, tags, or internal notes on a submission entry.',
      inputSchema: {
        entryId: z.string().uuid(),
        status: z.string().optional(),
        tags: z.array(z.string()).optional(),
        notes: z.string().optional(),
      },
    },
    async ({ entryId, status, tags, notes }) => {
      try {
        assertScope(ctx, 'entries:write');
        await logMcpActivity(ctx, 'update_entry', { entryId });
        return okResult(await mcpUpdateEntry(ctx.tenantId, entryId, { status, tags, notes }));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 10. summarize_entries
  server.registerTool(
    'summarize_entries',
    {
      description: 'Return aggregated entry counts, status breakdown, choice distribution, and rating averages for a form.',
      inputSchema: { formId: z.string().uuid() },
    },
    async ({ formId }) => {
      try {
        assertScope(ctx, 'entries:read');
        await logMcpActivity(ctx, 'summarize_entries', { formId });
        return okResult(await mcpSummarizeEntries(ctx.tenantId, formId));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 11. export_entries
  server.registerTool(
    'export_entries',
    {
      description: 'Get the authenticated CSV export path for a form.',
      inputSchema: { formId: z.string().uuid() },
    },
    async ({ formId }) => {
      try {
        assertScope(ctx, 'entries:read');
        await logMcpActivity(ctx, 'export_entries', { formId });
        await mcpGetForm(ctx.tenantId, formId);
        return okResult({
          formId,
          exportEndpoint: `/api/entries/forms/${formId}/export`,
        });
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 12. list_contacts
  server.registerTool(
    'list_contacts',
    {
      description: 'Search deduplicated tenant contacts collected from form submissions.',
      inputSchema: {
        search: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async (args) => {
      try {
        assertScope(ctx, 'contacts:read');
        await logMcpActivity(ctx, 'list_contacts', args);
        return okResult(await mcpListContacts(ctx.tenantId, args, ctx.maskMcpPii));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 13. get_contact
  server.registerTool(
    'get_contact',
    {
      description: 'Get a single contact profile and their submission timeline across forms.',
      inputSchema: { contactId: z.string().uuid() },
    },
    async ({ contactId }) => {
      try {
        assertScope(ctx, 'contacts:read');
        await logMcpActivity(ctx, 'get_contact', { contactId });
        return okResult(await mcpGetContact(ctx.tenantId, contactId, ctx.maskMcpPii));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // 14. get_form_analytics
  server.registerTool(
    'get_form_analytics',
    {
      description: 'Get form views, starts, completions, completion rate, and node completion funnel.',
      inputSchema: { formId: z.string().uuid() },
    },
    async ({ formId }) => {
      try {
        assertScope(ctx, 'forms:read');
        await logMcpActivity(ctx, 'get_form_analytics', { formId });
        return okResult(await mcpGetFormAnalytics(ctx.tenantId, formId));
      } catch (err) {
        return errResult(err);
      }
    }
  );

  // Resources (Section 5.2)
  server.registerResource(
    'field-types',
    'docs://field-types',
    {
      title: 'AI Forms Field Types',
      description: 'Allowed field types and validation keys in the shared Form JSON schema.',
      mimeType: 'application/json',
    },
    async () => ({
      contents: [
        {
          uri: 'docs://field-types',
          mimeType: 'application/json',
          text: JSON.stringify(
            {
              fieldTypes: ALLOWED_FIELD_TYPES,
              validationKeys: [
                'minLength',
                'maxLength',
                'min',
                'max',
                'integerOnly',
                'pattern',
                'minDate',
                'maxDate',
                'relativeDate',
                'minTime',
                'maxTime',
                'allowedTypes',
                'maxSizeMb',
                'message',
              ],
            },
            null,
            2
          ),
        },
      ],
    })
  );

  server.registerResource(
    'form-schema',
    new ResourceTemplate('forms://{id}/schema', { list: undefined }),
    {
      title: 'Form Schema JSON',
      description: 'Read a tenant form schema JSON document by form ID.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      assertScope(ctx, 'forms:read');
      const formId = String(variables.id || '');
      const form = await mcpGetForm(ctx.tenantId, formId);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(form.schema, null, 2),
          },
        ],
      };
    }
  );

  server.registerResource(
    'form-recent-entries',
    new ResourceTemplate('forms://{id}/entries/recent', { list: undefined }),
    {
      title: 'Recent Form Entries',
      description: 'Latest 10 submissions for a form.',
      mimeType: 'application/json',
    },
    async (uri, variables) => {
      assertScope(ctx, 'entries:read');
      const formId = String(variables.id || '');
      const result = await mcpListEntries(
        ctx.tenantId,
        { formId, limit: 10, offset: 0 },
        ctx.maskMcpPii
      );
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: 'application/json',
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  return server;
}
