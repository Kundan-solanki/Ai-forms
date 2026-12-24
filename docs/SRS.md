# AI Form Builder: Software Requirements Specification

Version 1.0 · 12 December 2026

## 1. Introduction
- **Purpose:** Defines what the AI Form Builder will do and how it will be built.
- **Scope:** A web app, similar to Google Forms, where a user describes a form in plain words and AI creates it. The user edits it, shares a public link, and collects responses.
- **Timeline:** 7 days.

## 2. Users
| User | Login needed | Can do |
| --- | --- | --- |
| Form owner | Yes | Create, edit, publish and delete forms; view and export responses |
| Respondent | No | Open a public link and submit the form |

## 3. Functional Requirements
- **FR-1:** A user can sign up with name, email and password
- **FR-2:** A user can log in and log out
- **FR-3:** A user can generate a form from a text prompt
- **FR-4:** A user can add, edit, remove and reorder questions
- **FR-5:** A user can preview and publish a form
- **FR-6:** Each published form has a unique public link
- **FR-7:** Anyone with the link can submit responses without login
- **FR-8:** The owner can view responses on a dashboard
- **FR-9:** The owner can download responses as CSV
- **FR-10:** The owner can unpublish or delete a form

Question types: `text`, `textarea`, `email`, `number`, `date`, `select`, `radio`, `checkbox`.

## 4. Non-Functional Requirements
- Passwords are hashed with bcrypt and routes are protected with JWT.
- API keys and database URLs stay in `.env` on the server, never in frontend code or GitHub.
- All input and all AI output is validated with Zod.
- SQL queries are parameterized.
- AI, login and public submission routes are rate limited.
- Only the owner can access a form's settings and responses.
- The app works on mobile and desktop.
- Errors are shown in clear, simple messages.

## 5. Tech Stack
- **Frontend:** Next.js (App Router), JavaScript, Tailwind CSS *(updated per owner request from React Vite)*
- **Backend:** Node.js, Express
- **Database:** PostgreSQL on Supabase, using `pg`
- **Authentication:** JWT and `bcryptjs`
- **AI:** Groq API, called from the backend only
- **Validation:** Zod
- **Hosting:** Vercel (frontend), Render (backend)
