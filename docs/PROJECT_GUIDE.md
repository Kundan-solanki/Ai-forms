# AI Forms — Complete Project & Setup Guide

This document explains **everything built in AI Forms**, **where to get every external API key / official website**, **what each UI page and button does**, and **how to run, migrate, and test the project**.

---

## 1. What We Built (Feature Inventory)

### A. Multi-Tenant Auth & Security
- **Company Signup & Login:** Registers an isolated company tenant and its first member (`/signup`, `/login`). Equal access for all members inside a tenant (no role tiers).
- **JWT + Refresh Token Rotation:** Short-lived in-memory access tokens + HTTP-only refresh token cookies (`refresh_tokens` table) with reuse detection and **Revoke All Sessions**.
- **Password & Email Flows:** `/forgot-password`, `/reset-password`, `/verify-email`, password change, and **Delete Account / Workspace** confirmation in Settings.
- **Team Invite Flow:** Members invite teammates by email (`/team`), and invitees join via `/accept-invite?token=...`.

### B. Core Four Modules (v1)
1. **Dashboard (`/dashboard`):**
   - Stat cards: total forms, total entries, entries in last 7d & 30d, overall completion rate.
   - Entries over time chart (`7d` / `30d` / `90d` toggle), recent entries list, and top forms.
2. **Forms & Visual Node Editor (`/forms`, `/form-builder`):**
   - **Forms List:** Search, filter by status (`draft`, `published`, `closed`, `archived`) & visibility (`public`, `private`), sort, duplicate, archive/close/publish, delete, **Save as Template**, **Share (QR + Embed)**, and **Create with AI**.
   - **Visual Flow Builder (React Flow):** Pan/zoom/minimap, Auto Layout, **Undo / Redo** (`Ctrl/Cmd+Z` / `Ctrl/Cmd+Shift+Z`), **1.8s server autosave**, **Version History & Restore**, and **Ask AI** patch refiner.
   - **17 Node Types:** `short_text`, `long_text`, `email`, `phone`, `url`, `number`, `date`, `time`, `radio`, `checkbox`, `dropdown`, `rating`, `nps`, `yes_no`, `file_upload`, `signature`, plus non-input `section` headings.
   - **Per-Node & Edge Logic:** Conditional edges (`equals`, `not_equals`, `contains`, `gt`, `lt`, `is_empty`), multi-step pages (`step`), per-node Zod rules (min/max length, integer-only, checkbox min/max/exact, relative dates, time ranges, file type/size, custom error message).
   - **Hero Form Controls:** Hero & page backgrounds (Cloudinary), visibility (`public` / `private` with Access Key, Respondent ID allow-list, or 6-digit Email OTP), **CAPTCHA toggle** (Turnstile/reCAPTCHA), open/close dates, response limit, one response per email, closed/success messages, and redirect URL.
   - **Live Preview:** Desktop / Tablet / Mobile switcher, interactive Zod validation, and **Submission JSON Payload** inspector.
3. **Public / Private Form Renderer (`/f/[slug]`):**
   - Shared Zod validation in browser + authoritative revalidation on Express server.
   - **Autosave:** `localStorage` draft restore (`"Draft restored"` + `"Start over"`) on public forms; server-side `drafts` table on private forms.
   - **Security & Uploads:** Honeypot (`_hp`), rate limiting, optional CAPTCHA, Cloudinary file uploads (`POST /api/public/forms/:slug/upload`), confirmation email, and team notifications.
4. **Entries CRM (`/entries`):**
   - **Submissions Tab:** Search, form/status filters, detail drawer with CRM **Status**, **Tags**, **Assignee** dropdown, and **Internal Notes**, bulk actions, and formula-safe **CSV / Excel** export.
   - **Abandoned Drafts Tab:** Lists partial/unfinished server drafts.
5. **Settings (`/settings`):**
   - Organization defaults (company name, Cloudinary logo, sender name, timezone, date format, **Mask PII in MCP responses** toggle).
   - Personal profile, Change Password, Verify Email, Revoke All Sessions, Danger Zone (Delete Account), Scoped API Keys, JSON Tenant Export, and **Infrastructure Status (Check Connections + Send Test Email)**.

### C. Loop Modules (All 5 Complete)
1. **Contacts (`/contacts`):** Email-deduplicated contact directory auto-populated from submissions, tag filter, contact detail + submission timeline drawer, manual add/edit, merge duplicates, CSV import & export.
2. **Templates (`/templates`):** Built-in category gallery (`feedback`, `lead_capture`, `event`, `job_application`, `admission`, `contact_us`) + organization templates, live preview modal, **Use Template**, and **Save as Template**.
3. **Integrations (`/integrations`):** Per-form signed webhooks (`X-AIForms-Signature` HMAC-SHA256), `background_jobs` worker with exponential backoff retry (up to 5 attempts), delivery logs, Slack webhook, Google Sheets webhook, email alerts, and `/api/v1` API-key REST endpoints.
4. **Team (`/team`):** Active members, pending invites (Send / Resend / Revoke), remove member, and tenant Activity Log.
5. **Analytics (`/analytics`):** Captures `view`, `start`, `field_complete`, and `submit` events on `/f/[slug]`; displays KPI cards, question-by-question drop-off funnel, traffic/UTM sources, device breakdown, and CSV export.

### D. Phase 2: AI Form Generation & MCP Server
- **AI Form Generator:** `AiProvider` adapter (`GrokAiProvider` supporting both `GROK_API_KEY` and free `GROQ_API_KEY`), flat spec Zod validation + 1 automatic retry, deterministic compiler into Section 4.2 JSON (`POST /api/ai/forms/generate`), **"Ask AI"** patch diff (`POST /api/ai/forms/:id/refine`), daily quota, and `ai_generation_logs`.
- **MCP Server:** Built with `@modelcontextprotocol/sdk`, available via Streamable HTTP (`/mcp`) and stdio (`npm run mcp:stdio`), authenticated by scoped tenant API keys (`forms:read`, `forms:write`, `entries:read`, `entries:write`, `contacts:read`), `confirm: true` safety gate on `publish_form`, `activity_log` tracking, 14 tools, and 3 resources (`docs://field-types`, `forms://{id}/schema`, `forms://{id}/entries/recent`).

### E. Automated Tests
- Located in `backend/src/__tests__/platform.test.ts` (`npm test`):
  - Enforces `tenantQuery` tenant-isolation guard.
  - Verifies deterministic AI form compilation (`compileFlatSpecToSchema`) & patching (`applySchemaPatch`).
  - Tests Zod submission validation (checkbox min/max/exact counts + conditional edge branching).
  - Tests HMAC webhook signing and MCP PII masking (`maskEmail`, `maskPhone`).

---

## 2. Official Websites & Keys Setup (`backend/.env`)

> **Never commit `backend/.env` or `frontend/.env` to GitHub.** Both are already ignored in `.gitignore`. Keep all secrets inside `backend/.env` on your machine only.

| Variable(s) | Service | Purpose | Official Website / Console | Free Option |
|---|---|---|---|---|
| `DATABASE_URL` | **Neon** (or Supabase) | PostgreSQL database (all 19 tables, no Redis) | https://console.neon.tech/ | Yes (Free tier, no card) |
| `GROQ_API_KEY` | **Groq** | Phase 2 AI form generation & Ask AI (free tier) | https://console.groq.com/keys | Yes (Free tier, no card) |
| `GROK_API_KEY` | **xAI Grok** | Phase 2 AI using official xAI Grok endpoint (`https://api.x.ai/v1`) | https://console.x.ai/ | Requires \$5 credits on xAI |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | **Gmail SMTP** (Nodemailer) | OTP codes, team invites, password reset, entry alerts | https://myaccount.google.com/apppasswords | Yes (Gmail App Password) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | **Cloudinary** | Form hero/page covers, tenant logos, respondent file uploads | https://console.cloudinary.com/ | Yes (Free tier) |
| `TURNSTILE_SECRET_KEY` | **Cloudflare Turnstile** *(optional)* | Server CAPTCHA verification when enabled on a form | https://dash.cloudflare.com/ | Yes (Free tier) |
| `RECAPTCHA_SECRET_KEY` | **Google reCAPTCHA** *(optional)* | Alternative CAPTCHA provider | https://www.google.com/recaptcha/admin | Yes (Free tier) |

### Current Environment Status on This Machine
- **PostgreSQL (`DATABASE_URL`):** Configured with **Neon** (`AWS Asia Pacific 1 - Singapore`) and migrated (`19` tables active in `neondb`).
- **AI Provider (`GROQ_API_KEY`):** Configured with free **Groq** API key (`gsk_...`). *(If switching to paid xAI Grok later, clear `GROQ_API_KEY` and set `GROK_API_KEY=xai-...`.)*
- **SMTP & Cloudinary & CAPTCHA:** Optional until needed; leave blank to use console email previews and local image/file metadata fallback, or add credentials anytime and verify via **Settings → Infrastructure Status → Check Connections**.

### Step-by-Step Key Checklist
1. **Neon PostgreSQL (`DATABASE_URL`):**
   - Sign in at https://console.neon.tech/ → Create project (`ai-forms`, Singapore region) → **Connect** → copy `postgresql://...` URI → paste in `backend/.env` → run `cd backend && npm run db:migrate`.
   - View live rows in Neon Console: **Project → Postgres database → Tables** (`tenants`, `users`, `forms`, `entries`, `contacts`, etc.).
2. **Groq Free AI (`GROQ_API_KEY`):**
   - Sign in at https://console.groq.com/keys → **Create API Key** → choose **No expiration** → copy `gsk_...` → paste into `GROQ_API_KEY=` in `backend/.env`.
3. **Gmail SMTP (`SMTP_*`):**
   - Enable 2-Step Verification at https://myaccount.google.com/security → create an App Password at https://myaccount.google.com/apppasswords → paste the 16-character password (no spaces) into `SMTP_PASS=`.
4. **Cloudinary (`CLOUDINARY_*`):**
   - Sign up at https://cloudinary.com/users/register_free → copy **Cloud Name**, **API Key**, and **API Secret** from https://console.cloudinary.com/ → paste into `backend/.env`.

---

## 3. UI Pages & Buttons Reference

| Page URL | Key Buttons / Controls | What It Does |
|---|---|---|
| `/signup` | **Register Company** | Creates tenant + first user in PostgreSQL and opens `/dashboard` |
| `/login` | **Log In**, **Forgot password?** | Authenticates user and issues access + refresh tokens |
| `/forms` | **Create with AI**, **Create form**, Row icons (**Edit**, **Entries**, **Copy Link**, **QR & Embed**, **Save as Template**, **Archive**, **Publish/Close**, **Delete**) | Manages all tenant forms, AI draft generation, QR PNG download, and `<iframe>` / `<script>` embeds |
| `/form-builder` | **Undo / Redo**, **Versions**, **Share**, **Ask AI**, **Auto Layout**, **Live Preview**, **Save Draft**, **Publish**, **Hero Node Inspector** | Visual React Flow editor, conditional edge rules, multi-step pages, per-node Zod rules, schedule/limits/CAPTCHA, and version restore |
| `/f/[slug]` | Private unlock (**Key / ID / 6-digit OTP**), **Start over**, **Submit** | Public/private respondent view with autosave, file uploads, and analytics event tracking |
| `/entries` | **Submissions / Abandoned Drafts** tabs, **Export CSV / Excel**, Bulk actions, **Detail Drawer** (**Status**, **Tags**, **Assignee**, **Notes**) | Full CRM triage for completed entries and partial drafts |
| `/contacts` | **Add Contact**, **Import CSV**, **Export CSV**, **Merge** | Email-deduplicated respondent CRM with submission timeline drawer |
| `/templates` | Category filter pills, **Preview**, **Use Template** | Creates a ready-to-edit draft form from built-in or workspace templates |
| `/integrations` | **Add Webhook**, **Ping**, **Logs**, **Save Connectors** | Signed webhooks, delivery logs, Slack & Google Sheets URLs, email alerts, REST API cheatsheet |
| `/team` | **Send Invite**, **Resend / Revoke**, **Remove Member**, **Activity Log** | Team collaboration and workspace audit trail |
| `/analytics` | Form selector, **7d / 30d / 90d**, **Export CSV** | Views, starts, completions, average time, per-question drop-off funnel, UTM/devices |
| `/settings` | **Save Organization**, **Mask MCP PII**, **Change Password**, **Revoke All Sessions**, **Check Connections**, **Send Test Email**, **Create Key**, **Delete Account** | Workspace config, security, infra diagnostics, MCP/REST API keys, and account deletion |

---

## 4. Running Locally & Common Fixes

### Start Servers (2 Terminals)
- **Terminal 1 (Backend API — port `5000`):**
  ```bash
  cd backend
  npm run dev
  ```
- **Terminal 2 (Frontend UI — port `3000`):**
  ```bash
  cd frontend
  npx next dev --webpack
  ```
  *(Note: `npm run dev` also works in normal macOS terminals; use `npx next dev --webpack` if a sandbox blocks Turbopack child-process IPC.)*

### Verify Build, Migration & Tests
```bash
# Apply SQL schema to PostgreSQL (19 tables)
cd backend && npm run db:migrate

# Check DB table health
cd backend && npm run db:check

# Run automated unit & isolation tests
cd backend && npm test

# Typecheck & production build checks
cd backend && npm run typecheck && npm run build
cd frontend && npx tsc --noEmit && npx next build --webpack
```

### Troubleshooting Note: Mobile Hotspot DNS (`ENOTFOUND *.neon.tech`)
If your local mobile hotspot (e.g., Jio IPv6 DNS) refuses `.neon.tech` domains with `getaddrinfo ENOTFOUND`:
1. Open **System Settings → Wi-Fi → Details... → DNS** on macOS.
2. Add `8.8.8.8` and `1.1.1.1` under **DNS Servers**, then click **OK**.
*(Per-network macOS setting — does not affect other Wi-Fi networks or deployed cloud users.)*
