# FlowOps AI — Architecture

## 1. System overview

```
                 ┌──────────────────────────── Docker network: flowops_net ────────────────────────────┐
                 │                                                                                     │
 Browser ──────▶ │  flowops-web  (Next.js 16, host 127.0.0.1:3010 → 3000)                              │
 (staff UI)      │    ├─ Pages: Dashboard · Complaints · Submit · Reports · Automation · Settings       │
                 │    ├─ /api/*  validation · rate limit · idempotency · safe errors                    │
                 │    └─ /api/internal/ai/analyze ◀──────────────┐  (x-flowops-secret)                  │
                 │          │  POST /webhook/flowops/…            │                                      │
                 │          ▼                                     │                                      │
                 │  flowops-n8n  (n8n 3.4.4, host 127.0.0.1:5680 → 5678)                                │
                 │    ├─ complaint_intake_and_ai_analysis ───────┘                                      │
                 │    ├─ complaint_status_notification                                                  │
                 │    └─ daily_operations_summary  ──▶ SMTP (only when configured)                      │
                 │          │                                                                          │
                 │          ▼                                                                          │
                 │  flowops-postgres  (PostgreSQL 17, host 127.0.0.1:5440 → 5432)  ◀── source of truth  │
                 └─────────────────────────────────────────────────────────────────────────────────────┘
       AI providers (HTTPS, called by the app server only): OpenAI · Google Gemini · Groq — or demo mode
```

| Component | Responsibility |
|---|---|
| **flowops-web** | UI, REST API, validation, rate limiting, duplicate protection, AI provider calls (keys live only here), reporting, CSV export, migrations + seed on start. |
| **flowops-n8n** | Orchestration: intake pipeline, notifications, daily summary. Writes to PostgreSQL directly. Holds no AI keys. |
| **flowops-postgres** | Single source of truth for complaints, analyses, notes, audit events, notifications and automation events. |

## 2. Request flows

### 2.1 Complaint submission (normal path)

1. **Browser → `POST /api/complaints`** with an `Idempotency-Key` header. The form creates one key per logical submission and reuses it on retries and double clicks.
2. **App guards:** per-IP sliding-window rate limit (`RATE_LIMIT_PER_MINUTE`, default 10) → Zod validation → duplicate check (same key, or the same email + subject + description in the last 10 minutes).
3. **App → n8n `POST /webhook/flowops/complaint-intake`** with header `x-flowops-secret`. The Webhook node's Header Auth rejects wrong secrets with 403.
4. **n8n intake workflow:**
   1. *Validate Request*: checks every field again (mirrors the app's schema).
   2. *Check Existing Submission*: short-circuits if the idempotency key is already stored.
   3. *Call AI Analysis Service*: `POST http://flowops-web:3000/api/internal/ai/analyze` (3 tries, 30 s timeout).
   4. *Validate AI Result*: re-checks enums and types (defence in depth). *AI Failure Fallback* handles the HTTP error output.
   5. *Build Database Record*: valid result, or safe defaults + `requires_manual_review = true`.
   6. *Save Complaint + Analysis*: **one SQL statement** (data-modifying CTEs) inserts the complaint, the analysis and the `created` audit event; `ON CONFLICT (idempotency_key) DO NOTHING` returns the existing row instead.
   7. *Compose Ops Email* → *SMTP Configured?* → *Send Ops Email* → log the notification `sent` or `failed`; without SMTP, log `pending`.
   8. *Log Automation Event* → *Respond: Success* (201 with id, reference, AI mode, notification status).
5. **App** returns `{ id, reference, processed_via, duplicate }`; the UI loads the stored record and shows the analysis.

### 2.2 Error paths

| Failure | Handled in | Outcome |
|---|---|---|
| Wrong/missing shared secret | n8n Webhook Header Auth | 403, nothing stored. The app logs an automation error and (if enabled) processes directly. |
| Invalid fields | App (422) and n8n *Validate Request* (422) | Nothing stored; field errors shown in the form. |
| AI provider error, timeout, non-JSON, schema mismatch | App analyzer → `mode = "fallback"` | Stored with category Other, priority Medium, **manual review required**, error text kept in `ai_analyses.error`. |
| AI service unreachable from n8n | *AI Failure Fallback* node | Same safe fallback, stored by n8n. |
| Database error in n8n | Error output of the Postgres nodes → *Respond: Database Error* (500) | App logs it and falls back to direct processing; if PostgreSQL itself is down the user gets a clear 503. |
| n8n down / timeout / 404 (workflow not active) | App `submitComplaint()` | Logged to `automation_events`, complaint processed by the app (`processed_via = direct`), ops notification logged **pending** with the reason. Set `N8N_FALLBACK_TO_DIRECT=false` to refuse instead. |
| SMTP not configured | *SMTP Configured?* false branch | Notification logged **pending** ("SMTP not configured; email was not sent."). |
| SMTP send fails | Send Email error output | Notification logged **failed** with the SMTP error. |

**A notification is only ever marked `sent` on the success output of an n8n Send Email node**, meaning the SMTP server accepted it. The app has no code path that writes `sent`, and a unit test checks that every workflow connects `Log Notification: Sent` only to a Send Email success output.

### 2.3 Status change

`PATCH /api/complaints/:id` → transaction with `SELECT … FOR UPDATE` → update → one `complaint_events` row per changed field → `resolved_at` set/cleared automatically. After commit the app calls `POST /webhook/flowops/status-changed` (8 s timeout). The status workflow re-reads the complaint from PostgreSQL, skips stale events, and emails the customer only for **Waiting for Customer**, **Resolved** and **Closed**. If n8n is unreachable the status change is still saved and an `error` automation event is recorded. No notification is invented.

### 2.4 Daily summary

A Schedule Trigger at 08:00 (`TZ`), or the **Run daily summary now** button through `POST /webhook/flowops/daily-summary`. It collects 24-hour statistics in one query, composes a plain-text summary, and emails `OPS_NOTIFICATION_EMAIL` or logs it as pending.

## 3. Data model (PostgreSQL)

| Table | Purpose |
|---|---|
| `complaints` | One row per complaint. Current status, category, priority, department, `requires_manual_review`, `idempotency_key` (unique), `processed_via` (n8n / direct / seed), `is_demo`, timestamps incl. `resolved_at`. Reference `FO-01001…` from a sequence. |
| `ai_analyses` | One per complaint (unique FK): mode (live / demo / fallback), provider, model, the full recommendation, error, latency, raw model JSON. **Never overwritten**, so the original recommendation stays auditable after staff change fields. |
| `complaint_notes` | Internal staff notes. |
| `complaint_events` | Audit trail: created, status_changed, field_changed, note_added (actor, old → new). |
| `notifications` | Every email attempt: kind, recipient, subject, status (pending / sent / failed / skipped), reason, workflow. |
| `automation_events` | Execution log written by the workflows and by the app's fallback path. Drives the Automation Status page. |
| `schema_migrations` | Applied migration files. |

Check constraints enforce every enum (status, category, priority, sentiment, mode, notification status) at the database level as well.

## 4. Key design decisions

1. **AI keys stay in the app.** n8n calls a secret-protected internal endpoint instead of the providers. Keys never reach n8n's credential store, its execution logs, or the browser. Provider logic (prompting, parsing, validation, fallback) lives in one tested TypeScript module that both paths use.
2. **One SQL statement for storage, shared by both paths.** `SAVE_COMPLAINT_SQL` (`web/src/lib/save-complaint-sql.ts`) is embedded in the intake workflow by `n8n/tools/build-workflows.mjs`, and a unit test asserts the two copies are identical. Atomic, idempotent, and no duplicate rows.
3. **Every SQL parameter is one JSON document** (`$1::jsonb`). Customer text never becomes part of the SQL text, and commas in values can't break n8n's parameter list. Postgres node 2.9 binds each expression as a single value.
4. **The AI recommends; staff decide.** The prompt forbids commitments. `enforceRecommendationOnly()` rewrites any refund or compensation suggestion as "requires manager approval". The UI labels every analysis Live AI / Demo analysis / Fallback · manual review, and shows when staff changed the AI's suggestion.
5. **Defence against prompt injection.** Complaint text is wrapped in `<complaint>` delimiters, which are stripped from the input, and declared as untrusted data. Output must pass a strict enum schema anyway.
6. **Graceful degradation.** Without AI keys → demo mode. Without n8n → direct processing (logged). Without SMTP → pending notifications. Without PostgreSQL → clear 503 errors, and the health check fails.
7. **Workflows are generated, not hand-edited.** Stable node IDs and positions, and consistent error wiring. The JSON in `n8n/workflows/` is what you import.
8. **Project isolation on the host.** Compose project `flowops-ai`, `flowops-*` container names, `flowops_*` volumes and network, ports 3010/5440/5680 bound to 127.0.0.1.

## 5. Security

- Secrets only in `.env` (gitignored) / environment variables; `.env.example` has empty values.
- Shared secret checked with `timingSafeEqual` in the app, and with Header Auth credentials in n8n.
- Input validation (Zod) on every write endpoint; request size limits; JSON-only bodies.
- Rate limiting on submission (10/min/IP), AI test (6/min) and summary trigger (3/min). It is in-memory, so it suits a single instance; scale-out would use Redis.
- Parameterised SQL everywhere; list filters are allow-listed; sort clauses come from a fixed map.
- CSV export prefixes cells starting with `= + - @ tab CR` to prevent formula injection.
- Security headers: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`; `X-Powered-By` disabled.
- Error responses are generic; details go to server logs only.
- **Not included (out of scope for a demo): staff authentication/authorisation.** Put the app behind your SSO or a reverse proxy with auth before any real use.

## 6. Technology choices (verified December 2026)

| Package | Version | Why |
|---|---|---|
| Next.js | 16.5 (App Router, Cache Components, Turbopack) | Current stable; route handlers + React 19 UI in one deployable. |
| React | 19.3 | Bundled with Next 16. |
| Tailwind CSS | 4.3 | CSS-first tokens via `@theme`. |
| Recharts | 3.11 | Mature React charting; accessible tooltips, custom content. |
| Zod | 4.6 | Shared validation for API, forms and AI output. |
| node-postgres (`pg`) | 8.23 | Plain SQL; no ORM needed for six tables. |
| Vitest | 5.1 | Fast unit tests. |
| PostgreSQL | 17.12-alpine | Current major with long support window. |
| n8n | 3.4.4 (`stable` tag) | Current stable; `publish:workflow` CLI for activation. |
| Node.js (image) | 24 LTS | LTS runtime for the app container. |
