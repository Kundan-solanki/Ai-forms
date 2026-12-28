# AI Forms

A multi-tenant visual form-builder SaaS platform and lightweight CRM built with **Next.js (TypeScript)**, **React Flow**, **Zod**, and a separate **Express + PostgreSQL** backend — including Phase 2 **AI Form Generation** and an **MCP Server**.

## Documentation
- **[Project & Setup Guide](docs/PROJECT_GUIDE.md)** — Full feature inventory, official API consoles/links, UI & button reference, local run commands, and troubleshooting.
- **[Product & Build Spec](docs/AI_FORMS_SPEC.md)** — Canonical architecture, data model, and acceptance criteria.

## Tech Stack
- **Frontend (`frontend/`):** Next.js 16 (App Router), TypeScript, Tailwind CSS v4, shadcn/ui, React Flow (`@xyflow/react`), Zod, Sonner
- **Backend (`backend/`):** Node.js, Express, TypeScript, PostgreSQL (`pg`, no Redis), Nodemailer (SMTP), Cloudinary, `@modelcontextprotocol/sdk`

## Quick Start
1. Copy `backend/.env.example` to `backend/.env` and add your `DATABASE_URL` (Neon/Supabase) and `GROQ_API_KEY` or `GROK_API_KEY` (plus optional `SMTP_*` and `CLOUDINARY_*`).
2. Migrate the 19 PostgreSQL tables:
   ```bash
   cd backend && npm install && npm run db:migrate
   ```
3. Run backend & frontend in separate terminals:
   ```bash
   cd backend && npm run dev
   ```
   ```bash
   cd frontend && npm install && npm run dev
   ```
4. Run automated tests:
   ```bash
   cd backend && npm test
   ```
