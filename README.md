# FlowOps AI — Intelligent Business Operations Automation

FlowOps AI turns customer complaints into triaged, routed and tracked work. A staff member logs a complaint and an **n8n** workflow handles the rest. It asks an **AI model** (OpenAI, Google Gemini or Groq) for a structured analysis, validates the result, stores everything in **PostgreSQL**, notifies the operations team and reports back to the app. Staff then manage each case in a **Next.js** dashboard with analytics, reporting and CSV export.

It runs **without paid API keys**. A clearly labelled, deterministic demo mode stands in for the AI, and an email is never reported as sent unless an SMTP server actually accepted it.

> All data is synthetic. Demo customers use the reserved `example.com` domain.

![Operations dashboard](screenshots/01-dashboard.png)

| | |
|---|---|
| ![Complaint detail with AI analysis](screenshots/03-complaint-detail.png) | ![Reports](screenshots/05-reports.png) |
| ![Complaints list](screenshots/02-complaints.png) | ![Automation status](screenshots/06-automation-status.png) |

The n8n intake workflow, with separate error paths for invalid input, duplicates, AI failure, database failure and email failure:

![n8n complaint intake and AI analysis workflow](screenshots/10-n8n-complaint-intake-and-ai-analysis-workflow.png)

More in [screenshots/](screenshots/), including the status-notification and daily-summary workflows.

---

## Features

| Area | What it does |
|---|---|
| **Dashboard** | Total, open, in-progress, resolved and high-priority counts. Average resolution time, labelled with the number of sample records it is calculated from. 30-day volume, category and priority charts. Recent complaints. Banners for demo mode and the manual-review queue. |
| **Submit Complaint** | Validated form (name, email, subject, description, product, date) with field errors, success panel, toasts, sample-data button and duplicate protection via an idempotency key. |
| **AI analysis** | Category, priority, sentiment, summary, suggested department, next action and escalation flag as strict JSON, validated in the app **and** in n8n. A failed or invalid call stores safe defaults and flags the record **manual review required**. The AI only *recommends*. |
| **Complaints** | Search, status/category/priority filters, sorting, pagination. Detail view: change status, priority, category and department, add internal notes, view the AI analysis, notification log and full audit trail. |
| **Automation** | Three importable n8n workflows (intake + AI, status notification, daily summary), each with separate error paths for AI, database and email failures. |
| **Reports** | Volume by date, category, priority and status. Resolution rate, average, median and 90th percentile; resolution time by category. CSV export with spreadsheet-injection protection. |
| **Automation Status** | Live health of PostgreSQL, n8n, AI provider and SMTP. Per-workflow event counts, execution log, notification delivery log, "run daily summary now". |
| **Settings** | Effective configuration (secrets shown only as set/not set) and a "Test AI analysis" sandbox. |

## Architecture

```
Browser ─▶ Next.js app :3010 ─▶ n8n webhook :5680 ─▶ app /api/internal/ai/analyze ─▶ OpenAI | Gemini | Groq | demo
                 │                    │
                 └─────────┬──────────┘
                           ▼
                PostgreSQL 17 :5440 — single source of truth
```

- AI keys live **only** in the app server. n8n calls a secret-protected internal endpoint, so keys never reach n8n or the browser.
- n8n stores the complaint, its analysis and an audit event in **one idempotent SQL statement**. The app's fallback path uses the identical statement.
- If n8n is down, the app processes the complaint itself (`processed_via = direct`) and logs why. Nothing is hidden.

Details: **[ARCHITECTURE.md](ARCHITECTURE.md)** · Setup: **[SETUP.md](SETUP.md)** · Tests and results: **[TESTING.md](TESTING.md)** · Demo script: **[DEMO.md](DEMO.md)**

## Quick start

```powershell
Copy-Item .env.example .env
```

Set `POSTGRES_PASSWORD`, `FLOWOPS_INTERNAL_SECRET` and `N8N_ENCRYPTION_KEY` in `.env`, then:

```powershell
docker compose up -d --build
```

| Service | URL |
|---|---|
| Application | <http://localhost:3010> |
| n8n editor | <http://localhost:5680> (create the local owner account on first visit) |
| PostgreSQL | `localhost:5440` (user/db `flowops`) |

## Tech stack

Next.js 16.5 (App Router, TypeScript, Cache Components) · React 19.3 · Tailwind CSS 4.3 · Recharts 3.11 · Zod 4.6 · node-postgres 8 · n8n 3.4.4 · PostgreSQL 17 · Vitest 5 · Docker Compose.

## Project structure

```
.
├── docker-compose.yml              # app + PostgreSQL + n8n (project-scoped names, ports, volumes)
├── .env.example                    # every setting, documented
├── db/migrations/                  # SQL schema
├── n8n/
│   ├── workflows/                  # importable workflow JSON (3 files)
│   ├── tools/build-workflows.mjs   # generator / source of the workflow JSON
│   ├── provision-credentials.mjs   # builds n8n credentials from env
│   └── docker-entrypoint.sh        # imports + publishes workflows, starts n8n
├── scripts/acceptance-test.mjs     # end-to-end checks against the running stack
├── web/                            # Next.js application
│   ├── src/app/                    # pages + /api route handlers
│   ├── src/components/             # UI kit, charts, table, toasts, app shell
│   ├── src/lib/                    # domain, AI providers, repositories, intake pipeline, health
│   ├── scripts/                    # migrate + synthetic seed
│   ├── tests/                      # Vitest unit tests
│   └── Dockerfile
├── screenshots/                    # app screenshots (1440 px, synthetic data)
└── ARCHITECTURE.md · SETUP.md · TESTING.md · DEMO.md
```

## Useful commands (from `web/`)

| Command | Purpose |
|---|---|
| `npm run dev` | Dev server on <http://localhost:3010> |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | Route types + `tsc --noEmit` |
| `npm test` | Unit tests |
| `npm run db:migrate` | Apply SQL migrations |
| `npm run db:seed` | Seed synthetic data (only into an empty database) |
| `npm run db:reset-demo` | Replace demo rows with a fresh synthetic set (keeps real submissions) |

End-to-end check from the project root (stack running): `node scripts/acceptance-test.mjs`

## Responsible AI

- AI output is a **recommendation**. Staff own every status, priority and routing decision, and the original recommendation is kept for audit.
- Suggested actions never promise refunds or compensation; financial steps are rewritten as "requires manager approval".
- Complaint text is delimited and declared untrusted in the prompt to reduce prompt injection.
- Every analysis is labelled **Live AI**, **Demo analysis** or **Fallback · manual review**.

## Limitations

- No staff login: this is a portfolio demo. Put it behind SSO or an authenticating reverse proxy before real use.
- The rate limiter is in-memory (single instance).

## License

MIT. Portfolio/demo project.
