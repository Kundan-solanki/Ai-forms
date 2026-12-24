# AI Forms: Product and Build Spec

A multi-tenant form-builder platform. Companies register, build forms on a visual node editor, collect submissions, and manage them like a lightweight CRM. A second phase adds AI form generation and an MCP server.

This document is written for the team and for AI coding agents. It defines scope, features, data model and acceptance criteria. It contains no timelines.

---

## 1. Overview

### 1.1 Goals
- Let any company sign up and manage its own forms, entries, contacts and team in an isolated workspace (tenant).
- Make form building fast and visual using a node-based editor (React Flow) with per-node validation and a live preview.
- Support public and private forms, with autosave for respondents.
- Phase 2: generate a complete form from a plain-English description, and expose the platform to external AI assistants (Claude, ChatGPT) through an MCP server.

### 1.2 Users
| User type | Description |
|---|---|
| Tenant member | A logged-in user of a company workspace. There are no roles: every member of a tenant has the same full access to that tenant's data. The first user who registers the company creates the tenant. |
| Respondent | External person filling a public or private form. No account. |

### 1.3 Glossary
- **Tenant**: one company workspace. All data belongs to exactly one tenant.
- **Form**: a versioned definition (nodes, edges, validations, settings).
- **Node**: one element in the builder (a question, a section, a logic branch, an end screen).
- **Entry / Submission**: one completed response to a form.
- **Contact**: a respondent record, deduplicated by email, aggregated across forms.

---

## 2. Architecture Principles

1. **Tenant isolation everywhere.** Every table carries `tenant_id`. Enforce it in one place (Postgres row-level security or a mandatory query scope). No query may run without a tenant context, except public form rendering and submission, which resolve the tenant from the form.
2. **Form schema is one versioned JSON document.** The builder, live preview, public renderer, validation engine, and (in phase 2) the AI generator and MCP tools all read and write the same schema. See section 4.2.
3. **Answers are keyed by field ID, never by label.** Renaming a question must not break old entries.
4. **Published versions are immutable.** Editing a live form creates a new draft version. Each entry stores the `form_version_id` it was submitted against.
5. **Validation is shared.** The same Zod schema, generated from the form JSON, runs in the browser (live preview, public form) and on the server (authoritative).
6. **Public endpoints are hardened.** Rate limiting, honeypot, CAPTCHA, and payload size limits on all respondent-facing routes.

### 2.1 Suggested stack (changeable)
| Layer | Choice |
|---|---|
| Frontend | Next.js (React), TypeScript, React Flow, Zod |
| Backend | Node.js with Express, TypeScript (a separate API service; Next.js is the UI only) |
| Database | PostgreSQL (JSONB for schema and answers). It also stores OTPs, rate-limit counters and background-job state; there is no Redis. |
| Email | SMTP (via Nodemailer) for OTP, invites, notifications and confirmations |
| File storage | Cloudinary for all uploads (form background images, respondent file uploads, logos) |
| Auth | Email + password with JWT or session cookies; refresh tokens |

No other infrastructure is assumed. Rate limiting uses a Postgres-backed counter table (or in-memory limiter per instance). Background work (webhooks, emails, exports) uses a simple Postgres jobs table polled by a worker in the Express service.

---

## 3. Phase 1: Full-Stack Application

Build order: first the **loop modules** (Contacts, Templates, Team, Integrations, Analytics) are designed and stubbed as sidebar entries, then the **core four** (Dashboard, Forms, Entries, Settings) are finalized and shipped. Both groups are specified below. The core four are the v1 release; the loop modules are filled in iteratively afterwards.

### 3.0 Application shell
- Header: logo, tenant name, global search placeholder, user menu (profile, logout).
- Collapsible sidebar with: Dashboard, Forms, Entries, Contacts, Templates, Integrations, Team, Analytics, Settings. Help link and user menu at the bottom.
- Modules not yet implemented render an empty state ("Coming soon") and remain visible.
- Responsive layout; sidebar collapses to icons on small screens.

### 3.1 Authentication and tenancy
- Company registration: company name, admin name, email, password. Creates the tenant and its first user.
- Login, logout, forgot/reset password, email verification.
- Invite flow: team members join an existing tenant through an emailed link.
- Tenant isolation enforced on the API: every request is scoped to the authenticated user's tenant. There are no roles or per-user permission levels.
- Session management with token refresh and revoke-all-sessions.

### 3.2 Core modules (v1)

#### 3.2.1 Dashboard
- Stat cards: total forms, total entries, entries in the last 7 and 30 days, overall completion rate.
- Chart: entries over time (7 / 30 / 90 day toggle).
- Recent entries list and top forms by entry count.
- Empty state with a "Create your first form" call to action.

#### 3.2.2 Forms
**Forms list**
- Table or grid with name, status (Draft / Published / Closed), visibility (Public / Private), entry count, last updated, owner.
- Search, filter by status and visibility, sort.
- Row actions: edit, duplicate, preview, copy public link, open entries, archive, delete.
- "Create form" button.

**Create-form onboarding (wizard)**
Fields collected before entering the builder:
| Field | Notes |
|---|---|
| Form name | Internal name, shown in the dashboard. Required. |
| Form title | Shown in the hero section of the public form. Required. |
| Form description | Shown in the hero section. Optional, rich text or plain text. |
| Form background image | Behind the hero section. Optional upload. |
| Form page background image | Behind the whole page. Optional upload. |

Design customization (themes, fonts, colors) is **out of scope for v1**.

**Form builder (React Flow)**
- Canvas with pan, zoom, minimap, snap-to-grid, undo/redo, auto-layout.
- Node palette (drag onto canvas or click to add). Field types:
  - Short text, long text, email, phone, URL, number
  - Date, time
  - Single choice (radio), multiple choice (checkbox), dropdown
  - Rating, NPS / scale, yes/no
  - File upload, signature
  - Section / heading / description (non-input nodes)
  - Start node, End / thank-you node
- Edges define the order of questions. Branching edges carry conditions (see logic).
- Node settings panel per node:
  - Label, help text, placeholder, required toggle
  - Type-specific options (choices, min/max, allowed file types and size)
  - **Validation rules** per node: required, min/max length, min/max value, regex pattern, email/phone/URL format, date range, allowed file types and max size, custom error message
- **Conditional logic**: show, skip or jump to a node based on a previous answer (equals, not equals, contains, greater than, less than, is empty).
- Multi-step support: group nodes into pages with a progress bar.
- Autosave of the builder (draft saved to server on change) and an explicit Publish action.
- Validation of the graph before publish: no orphan nodes, no cycles, every path reaches an end, no duplicate field keys.
- Version history: list of published versions, view and restore a past version as a new draft.

**Live preview**
- Side-by-side panel that renders the form exactly as respondents see it, driven by the same JSON and validation.
- Device toggle (desktop / tablet / mobile).
- Test-fill mode that does not create a real entry.
- **Submission preview**: shows the JSON body that a filled form would produce, and how it would appear as a row in the entries table (columns derived from fields).

**Publishing and access**
- Visibility: **Public** (default) or **Private**.
- Private access modes (choose one or more):
  1. **Access key**: respondent enters a key.
  2. **Respondent ID**: respondent enters an ID from an allow-list.
  3. **Email allow-list with OTP**: respondent enters their email, a one-time code is emailed, entering it opens the form.
- OTP rules: 6 digits, stored hashed, 10 minute expiry, 60 second resend cooldown, max 5 attempts, then lockout. On success issue a short-lived respondent session token so refresh does not re-trigger OTP.
- Form controls: open and close dates, response limit, one response per email, custom "form closed" message, redirect URL or message after submit.
- Share: public URL with custom slug, QR code, embed snippet (iframe and script).
- Spam protection: honeypot field, rate limiting, CAPTCHA (Cloudflare Turnstile or reCAPTCHA) toggle.

**Public form renderer**
- Served from `/f/{slug}`. Renders hero (title, description, hero background) over the page background.
- Client-side validation using the shared schema; server revalidates on submit.
- **Autosave**:
  - Public forms: draft saved to the browser's localStorage, keyed by form ID and version. Restored on return. Cleared on successful submit.
  - Private forms: draft saved server-side, keyed to the verified email or key, so it follows the respondent across devices.
  - "Draft restored" notice with a "Start over" option.
- Progress indicator, keyboard navigation, accessible markup (WCAG 2.1 AA target).
- Success screen with optional confirmation email to the respondent.

#### 3.2.3 Entries
- **Global entries view**: all entries across forms, filter by form.
- **Per-form entries tab** inside each form.
- Table: columns generated from form fields plus metadata (submitted at, status, respondent email, version). Column show/hide, resize, pin.
- Search, filters (date range, status, field values), sort, pagination.
- Entry detail drawer: all answers, files, timestamps, IP / user agent (configurable), form version used.
- CRM fields on every entry: **status** (New, In review, Contacted, Closed, custom), **tags**, **assignee**, **internal notes**.
- Bulk actions: change status, add tag, assign, export, delete.
- Export: CSV and Excel (respecting current filters).
- Partial / abandoned responses visible in a separate tab (from server-side drafts), where available.
- Email notification to chosen members on new entry.

#### 3.2.4 Settings
- Organization profile: name, logo, default sender name.
- Personal profile: name, avatar, password, notification preferences.
- API keys: create, name, revoke (used by integrations and, in phase 2, MCP).
- Defaults: timezone, date format.
- Data: tenant data export and delete-account flow.
- Billing and plan: placeholder page showing current plan and usage (no payment processing in v1).

### 3.3 Loop modules

These share the sidebar from day one and are built out iteratively.

#### 3.3.1 Contacts
- Contact record created or updated automatically from submissions that include an email (deduplicated by email per tenant).
- Fields: name, email, phone, tags, notes, first seen, last seen, source form.
- Contact detail: timeline of every form they submitted and every entry status.
- Search, filter by tag, export, merge duplicates, manual add and import from CSV.

#### 3.3.2 Templates
- Built-in gallery by category: feedback, lead capture, event registration, job application, admission form, contact us, survey, quiz.
- Preview a template, then "Use template" creates a draft form pre-filled in the builder.
- "Save as template" from any form (tenant-private templates).
- Templates are stored as form JSON, same schema as forms.

#### 3.3.3 Team
- List members with status (Active, Invited).
- Invite by email, resend or revoke invite, remove member. All members have the same access.
- Activity log: who created, edited, published, deleted what, and when.

#### 3.3.4 Integrations
- **Webhooks**: per form, POST on new entry, with signing secret, retry with backoff, delivery log.
- **Email notifications**: recipients per form.
- Google Sheets (append row per entry), Slack (message per entry), Zapier / Make via webhooks.
- Public REST API with API-key auth for forms and entries (read) and entry submission.

#### 3.3.5 Analytics
- Per form: views, starts, completions, completion rate, average completion time.
- Drop-off per question (funnel across nodes).
- Traffic source (referrer, UTM), device type, country (coarse).
- Date-range selector and CSV export.
- Event capture: `view`, `start`, `field_complete`, `submit`.

### 3.4 Phase 1 API surface (representative)
All routes are tenant-scoped through the authenticated user, except the public routes.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/refresh`, `/auth/forgot`, `/auth/reset`, `/auth/verify` |
| Team | `GET/POST /team/members`, `POST /team/invites`, `DELETE /team/members/:id` |
| Forms | `GET/POST /forms`, `GET/PATCH/DELETE /forms/:id`, `POST /forms/:id/duplicate`, `POST /forms/:id/publish`, `GET /forms/:id/versions` |
| Entries | `GET /entries`, `GET /forms/:id/entries`, `GET/PATCH/DELETE /entries/:id`, `POST /entries/bulk`, `GET /forms/:id/entries/export` |
| Contacts | `GET/POST /contacts`, `GET/PATCH/DELETE /contacts/:id` |
| Templates | `GET /templates`, `POST /templates`, `POST /templates/:id/use` |
| Integrations | `GET/POST /forms/:id/webhooks`, `GET /webhooks/:id/deliveries`, `GET/POST /api-keys` |
| Analytics | `GET /forms/:id/analytics`, `POST /public/events` |
| Dashboard | `GET /dashboard/summary` |
| Public | `GET /public/forms/:slug`, `POST /public/forms/:slug/otp/request`, `POST /public/forms/:slug/otp/verify`, `PUT /public/forms/:slug/draft`, `POST /public/forms/:slug/submit` |

### 3.5 Phase 1 acceptance criteria (summary)
- A new company can register, log in, and only ever see its own data.
- A user can create a form through the wizard, build it with at least 12 field types, set per-node validation and conditional logic, preview it live, and publish it.
- A public form works end-to-end, including autosave in localStorage and validation matching the preview.
- A private form can be accessed by key, by ID, or by email OTP, and drafts persist server-side.
- Entries appear in the global and per-form tables with filters, status, tags, notes, bulk actions, and CSV/Excel export.
- Tenant isolation is enforced by the API (verified with tests that one tenant cannot read or change another's data).
- Sidebar shows all modules; the core four are fully functional; the loop modules at least have their first working slice.

---

## 4. Data Model

### 4.1 Core tables
| Table | Key columns |
|---|---|
| `tenants` | id, name, slug, logo_url, plan, created_at |
| `users` | id, tenant_id, email, password_hash, name, status, email_verified_at |
| `invites` | id, tenant_id, email, token_hash, expires_at, accepted_at |
| `forms` | id, tenant_id, name, title, description, hero_bg_url, page_bg_url, slug, status, visibility, access_config (jsonb), settings (jsonb), current_version_id, created_by |
| `form_versions` | id, form_id, tenant_id, version_no, schema (jsonb), is_published, published_at |
| `entries` | id, tenant_id, form_id, form_version_id, answers (jsonb, keyed by field id), respondent_email, contact_id, status, tags (text[]), assignee_id, notes, meta (jsonb), submitted_at |
| `drafts` | id, tenant_id, form_id, respondent_key, answers (jsonb), updated_at |
| `contacts` | id, tenant_id, email, name, phone, tags, notes, first_seen_at, last_seen_at |
| `templates` | id, tenant_id (null = global), name, category, schema (jsonb) |
| `webhooks` | id, tenant_id, form_id, url, secret, enabled |
| `webhook_deliveries` | id, webhook_id, entry_id, status_code, attempts, last_attempt_at |
| `api_keys` | id, tenant_id, name, key_hash, last_used_at, revoked_at |
| `otp_challenges` | id, form_id, email, code_hash, expires_at, attempts |
| `form_events` | id, tenant_id, form_id, session_id, type, node_id, ts, meta (jsonb) |
| `activity_log` | id, tenant_id, user_id, action, entity, entity_id, ts |

### 4.2 Form schema JSON (shared contract)
This is the most important contract in the system. Phase 2 depends on it.

```json
{
  "schemaVersion": 1,
  "nodes": [
    {
      "id": "n_first_name",
      "type": "short_text",
      "position": { "x": 120, "y": 80 },
      "data": {
        "key": "first_name",
        "label": "First name",
        "helpText": "As on the birth certificate",
        "placeholder": "Aarav",
        "required": true,
        "validation": { "minLength": 2, "maxLength": 50, "pattern": null, "message": "Enter 2 to 50 characters" },
        "options": []
      }
    }
  ],
  "edges": [
    { "id": "e1", "source": "n_start", "target": "n_first_name", "condition": null }
  ],
  "pages": [ { "id": "p1", "title": "Student details", "nodeIds": ["n_first_name"] } ],
  "settings": { "submitLabel": "Submit", "showProgress": true }
}
```

Rules:
- `key` is unique per form and is the answers key. `id` is internal to the graph.
- Supported `type` values are an enum maintained in one shared package used by frontend, backend and (phase 2) the AI generator.
- `condition` on an edge: `{ "field": "key", "op": "equals", "value": "..." }`, combinable with `and` / `or`.
- Any change to the schema shape increments `schemaVersion` and requires a migration function.

---

## 5. Phase 2: AI Integration

Prerequisite: phase 1 core four are complete and the form schema in section 4.2 is stable and published as a shared, validated package.

### 5.1 AI form generation

**User flow**
1. On the Forms page, the user chooses **Create with AI** (next to the normal Create form button).
2. They type a description, for example: "Admission form for my school. Need student first and last name, date of birth, class applying for, parent name, phone, email, address, previous school, and a document upload for the birth certificate."
3. The system generates a complete form: fields, types, labels, required flags, and validations.
4. The user is taken straight into the form builder with the generated form pre-loaded on the canvas. They can edit, preview and publish as normal.

**Model provider**
- Grok API (free tier) through its OpenAI-compatible chat completions endpoint. The provider is hidden behind an `AiProvider` interface so it can be swapped later.
- API key stored server-side only. The browser never calls the model directly.

**Generation pipeline**
1. Client sends `POST /ai/forms/generate` with `{ prompt, optional: formName, formTitle }`.
2. Server builds the request: a system prompt that describes the allowed field types, the validation vocabulary, and the output contract, plus the user prompt.
3. Request structured JSON output matching a restricted version of the schema (a "form spec": a flat list of fields, not canvas positions).
4. Server validates the result with Zod. On failure, retry once with the validation errors appended. If it still fails, return a clear error.
5. A deterministic **compiler** (no AI) converts the flat form spec into the full schema of section 4.2: assigns node IDs, unique keys, canvas positions, linear edges, and groups fields into pages.
6. Server creates a **draft** form (status Draft, source `ai`) and returns its ID. Client redirects to `/forms/:id/builder`.

**Rules for the generator**
- Only use field types from the shared enum. Unknown types are rejected or mapped to the closest valid type.
- Always add sensible validations: email format for emails, phone pattern for phones, min/max for numbers and ages, date constraints for dates of birth, required for essentials.
- Choice fields must include options. Use no more than a reasonable number of fields (configurable cap, default 40).
- Use plain, professional labels in the language of the prompt.
- Never invent data collection that the user did not imply (for example, do not add ID numbers or payment fields unprompted).
- Generated titles and descriptions fill the form title and description when the user left them blank.

**Refine with AI (follow-up)**
- Inside the builder, an "Ask AI" box accepts changes such as "add a field for blood group" or "make the phone number optional".
- Server sends the current schema plus the instruction and returns a **patch** (list of add / update / remove operations on nodes), validated and applied to the draft. The user sees a diff and can accept or discard.

**Safeguards**
- Per-tenant rate limit and daily generation quota.
- Prompt length limit and basic prompt-injection hygiene: user text is passed as data, and output is always schema-validated before use.
- Log prompt, response, latency and validation failures per request (without storing secrets).
- Clear UI states: generating, failed (with retry), success.

**Acceptance criteria**
- A prompt for a common form (admission, event registration, job application, feedback) produces a valid draft that opens in the builder with no manual fixes needed to publish.
- Output always passes schema validation, or the user sees an actionable error.
- Generated validations are visible in each node's settings and enforced in preview.
- The provider can be swapped by changing one adapter.

### 5.2 MCP server

Goal: let external AI assistants (Claude, ChatGPT, and others that support MCP) work with a tenant's data through the platform, so users can say "show me the entries for my admission form" or "create a feedback form" from their assistant.

**Design**
- A separate service (or module) implementing the Model Context Protocol, using the official TypeScript SDK.
- Transport: Streamable HTTP for remote clients (the primary mode); optionally stdio for local use.
- It calls the same internal service layer as the REST API, so permissions and tenant isolation are identical. It never touches the database directly.

**Authentication and authorization**
- Each connection is authenticated with a tenant API key (created in Settings) or OAuth, resolving to a tenant.
- Keys can be scoped: `forms:read`, `forms:write`, `entries:read`, `entries:write`, `contacts:read`.
- Every tool checks the key's scope before running. Revoked keys stop working immediately.
- Destructive tools (delete, publish, bulk changes) require an explicit `confirm: true` argument and are off by default for read-only keys.

**Tools (initial set)**
| Tool | Purpose | Scope |
|---|---|---|
| `list_forms` | List forms with status, visibility, entry count. Filter and search. | forms:read |
| `get_form` | Get a form's schema, settings and public link. | forms:read |
| `create_form_from_prompt` | Generate and save a draft form from a description (uses the 5.1 pipeline). Returns the form ID and builder link. | forms:write |
| `create_form` | Create a draft from an explicit form spec. | forms:write |
| `update_form` | Apply a patch (add, change or remove fields, change settings). | forms:write |
| `publish_form` | Publish a draft, set visibility and slug. Requires confirm. | forms:write |
| `list_entries` | List entries for a form with filters (date range, status, field values) and pagination. | entries:read |
| `get_entry` | Get one entry with all answers. | entries:read |
| `update_entry` | Change status, tags, assignee or notes. | entries:write |
| `summarize_entries` | Aggregate stats for a form: counts, breakdown by choice fields, averages for ratings. | entries:read |
| `export_entries` | Return a download link for a CSV export. | entries:read |
| `list_contacts` / `get_contact` | Search contacts and view their submission history. | contacts:read |
| `get_form_analytics` | Views, completions, drop-off. | forms:read |

**Resources (read-only context)**
- `forms://{id}/schema`: the form schema JSON.
- `forms://{id}/entries/recent`: latest entries.
- `docs://field-types`: allowed field types and validation vocabulary, so assistants build valid forms.

**Prompts (optional)**
- "Build a form from this description", "Summarize this week's responses for form X".

**Behavior rules**
- Tool results are compact and paginated; large datasets return a count plus a cursor.
- Errors are descriptive and safe: they never leak other tenants' data or internal stack traces.
- All tool calls are written to the activity log with the key used.
- Respondent PII returned by tools respects the key's scope; a setting allows masking emails and phones for MCP responses.

**Acceptance criteria**
- Claude (and any MCP-compatible client) can connect with an API key, list forms, read entries, and create a form from a description.
- A key from tenant A can never read or change tenant B's data (covered by automated tests).
- Scopes and confirm-gates are enforced for every tool.
- Every tool has a typed input schema and a short description written for an LLM to choose it correctly.

---

## 6. Non-Functional Requirements
- **Security**: password hashing (argon2 or bcrypt), hashed OTPs and API keys, HTTPS only, CSRF protection for cookies, input sanitization, file upload type and size checks with malware scanning where possible, secrets in environment variables only.
- **Privacy / GDPR**: consent checkbox option, per-form retention period, respondent data deletion, tenant data export.
- **Performance**: entries tables paginate server-side; the builder stays responsive with 100+ nodes; public form first load is lightweight and independent of the dashboard bundle.
- **Reliability**: webhooks and emails run in background jobs with retry; submissions are never lost if an integration fails.
- **Accessibility**: public forms meet WCAG 2.1 AA; the dashboard is keyboard navigable.
- **Observability**: structured logs, error tracking, request IDs, basic metrics.
- **Testing**: unit tests for validation and the schema compiler; integration tests for tenant isolation; end-to-end tests for register → build → publish → submit → view entry.
- **Internationalization**: UI strings externalized from the start; multi-language forms are a later enhancement.

---

## 7. Open Decisions
1. Hosting target for the Next.js app, the Express API and the MCP service.
2. Auth approach: self-built JWT/session vs. a provider.
3. Whether Entries is both a sidebar item and a per-form tab (recommended: both).
4. Cloudinary upload limits, allowed file types and retention policy.
5. MCP authentication: API keys only at first, or OAuth from the start.
6. Grok model name and rate limits to confirm against the current free tier before building the quota logic.

## 8. Out of Scope for Now
- Form design customization (themes, fonts, colors).
- Payments and paid forms.
- Quiz scoring, multi-language forms, custom domains and white-label.
- Billing processing (only a placeholder page in phase 1).
