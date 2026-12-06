# FlowOps AI — Setup

## 1. Requirements

| Tool | Version | Notes |
|---|---|---|
| Docker Desktop / Docker Engine | 24+ with Compose v2 | Tested with Docker 29.2, Compose 5.0 |
| Node.js | 20.9+ (only for local development, tests and the acceptance script) | Tested with Node 26 |
| Free host ports | 3010, 5440, 5680 | Change them in `.env` if needed |

The stack is isolated from other Docker projects: compose project `flowops-ai`, containers `flowops-web`, `flowops-postgres`, `flowops-n8n`, volumes `flowops_postgres_data` and `flowops_n8n_data`, network `flowops_net`. All ports are bound to `127.0.0.1`.

## 2. Start with Docker (recommended)

Run these from the project folder (PowerShell):

```powershell
Copy-Item .env.example .env
```

Open `.env` and set the three required values. Use letters and digits only for `POSTGRES_PASSWORD`. One way to generate a value:

```powershell
-join ((48..57)+(65..90)+(97..122) | Get-Random -Count 40 | ForEach-Object {[char]$_})
```

| Variable | Purpose |
|---|---|
| `POSTGRES_PASSWORD` | Database password |
| `FLOWOPS_INTERNAL_SECRET` | Shared secret between app and n8n (≥ 16 chars) |
| `N8N_ENCRYPTION_KEY` | Encrypts n8n's stored credentials. **Keep it stable.** |

Then build and start:

```powershell
docker compose up -d --build
```

First start takes a few minutes (image build). On start:

- **flowops-web** applies SQL migrations, seeds ~140 synthetic complaints into an empty database, and starts on <http://localhost:3010>.
- **flowops-n8n** creates its three credentials from `.env`, imports the three workflows, publishes (activates) them, and starts on <http://localhost:5680>.

Check status:

```powershell
docker compose ps
```

All three services should be `healthy`. Logs:

```powershell
docker compose logs -f flowops-web flowops-n8n
```

### First visit to n8n

Open <http://localhost:5680> and create the n8n owner account (local only). The FlowOps workflows are already imported and active: **Overview → Workflows**. Each workflow has sticky notes explaining its nodes.

### Stop / restart / reset

| Action | Command |
|---|---|
| Stop (keeps data) | `docker compose stop` |
| Start again | `docker compose up -d` |
| Rebuild the app after code changes | `docker compose up -d --build flowops-web` |
| Replace demo rows with a fresh synthetic set (keeps real submissions) | `docker compose exec flowops-web node scripts/seed.mjs --reset` |
| **Delete all FlowOps data** (only this project's volumes) | `docker compose down -v` |

## 3. Configure AI

Set the provider and key in `.env`, then recreate the app container:

```env
AI_PROVIDER=openai          # openai | gemini | groq | demo
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-5-mini     # optional; defaults shown in .env.example
```

```powershell
docker compose up -d flowops-web
```

| Provider | Key variable | Model variable | Endpoint used |
|---|---|---|---|
| OpenAI | `OPENAI_API_KEY` | `OPENAI_MODEL` | `api.openai.com/v1/chat/completions` (JSON mode) |
| Google Gemini | `GEMINI_API_KEY` | `GEMINI_MODEL` | `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent` (JSON MIME type) |
| Groq | `GROQ_API_KEY` | `GROQ_MODEL` | `api.groq.com/openai/v1/chat/completions` (JSON mode) |

Verify on **Settings → Test AI analysis**. The badge shows **Live AI** when the provider answered with valid JSON, and **Fallback · manual review** with the provider's error message otherwise. Model names change over time, so if you get a 404 or "model not found", set the model variable to one listed in your provider's console.

Keys are read only by the app server. n8n never sees them.

## 4. Configure email

Email is sent by n8n through the **FlowOps SMTP** credential, which is created from `.env`:

```env
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=            # "true" for port 465 (implicit TLS)
SMTP_USER=...
SMTP_PASSWORD=...
SMTP_FROM=flowops@yourdomain.com
OPS_NOTIFICATION_EMAIL=ops@yourdomain.com
```

```powershell
docker compose up -d
```

- New complaint → ops alert to `OPS_NOTIFICATION_EMAIL`.
- Status → Waiting for Customer / Resolved / Closed → email to the customer address.
- Daily 08:00 → summary to `OPS_NOTIFICATION_EMAIL`.

Without `SMTP_HOST` every notification is logged **pending**. A notification is only logged **sent** after the SMTP server accepted it; send errors are logged **failed** with the reason. For safe local testing, use a catch-all SMTP sandbox (for example Mailpit or Mailtrap) rather than a real mailbox, because demo customers use `example.com` addresses.

## 5. Import the n8n workflows manually (optional)

Automatic import runs on every n8n start. To manage workflows by hand instead, set `FLOWOPS_N8N_AUTO_IMPORT=false` and then:

1. In n8n, create three credentials with exactly these names:
   - **FlowOps PostgreSQL** (Postgres): host `flowops-postgres`, port `5432`, database/user/password from `.env`, SSL disabled.
   - **FlowOps Shared Secret** (Header Auth): name `x-flowops-secret`, value = `FLOWOPS_INTERNAL_SECRET`.
   - **FlowOps SMTP** (SMTP): your SMTP settings.
2. **Workflows → Import from file**, and import each file from `n8n/workflows/`.
3. Open each workflow, select the credentials in any node that shows a warning, and **Publish** it.

Or from the CLI inside the container:

```powershell
docker compose exec flowops-n8n n8n import:workflow --separate --input=/flowops/workflows
```

```powershell
docker compose exec flowops-n8n n8n publish:workflow --id=flowopsIntake001
```

(Repeat for `flowopsStatus001` and `flowopsSummary01`, then `docker compose restart flowops-n8n`.)

The workflow JSON is generated by `node n8n/tools/build-workflows.mjs`. Edit that file, not the JSON.

## 6. Test the webhook directly

```powershell
$secret = (Select-String -Path .env -Pattern '^FLOWOPS_INTERNAL_SECRET=(.*)$').Matches[0].Groups[1].Value
$body = @{ customer_name='Webhook Tester'; customer_email='webhook.tester@example.com'; subject='Router offline since morning'; description='Our router has been offline since this morning and we cannot work.'; product='Managed Wi-Fi for Business'; submitted_on=(Get-Date -Format 'yyyy-MM-dd'); idempotency_key=[guid]::NewGuid().ToString() } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:5680/webhook/flowops/complaint-intake -Headers @{ 'x-flowops-secret' = $secret } -ContentType 'application/json' -Body $body
```

Expected response (values vary):

```json
{ "complaint_id": "…uuid…", "reference": "FO-01141", "duplicate": false, "ai_mode": "demo", "requires_manual_review": false, "notification_status": "pending" }
```

Sending the same body again returns `"duplicate": true` with the same id. A wrong secret returns HTTP 403; missing fields return HTTP 422 with `fields`.

## 7. Local development (app outside Docker)

Start only the database and n8n:

```powershell
docker compose up -d flowops-postgres flowops-n8n
```

Copy `web/.env.local.example` to `web/.env.local` and use the same password and secret as `.env`. Then, in `web/`:

```powershell
npm install
```

```powershell
npm run db:migrate
```

```powershell
npm run db:seed
```

```powershell
npm run dev
```

Note: in this mode n8n (inside Docker) calls the app at `http://flowops-web:3000`, which does not exist. The intake workflow then takes its *AI Failure Fallback* path. To use your local dev server instead, set `FLOWOPS_APP_URL=http://host.docker.internal:3010` on the n8n service.

Quality checks (in `web/`):

```powershell
npm run lint
```

```powershell
npm run typecheck
```

```powershell
npm test
```

## 8. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `docker compose up` says *Set POSTGRES_PASSWORD in .env* | `.env` is missing or the value is empty. |
| Port already in use | Change `FLOWOPS_WEB_PORT_HOST`, `FLOWOPS_N8N_PORT_HOST` or `FLOWOPS_DB_PORT_HOST` in `.env`. |
| Submissions show "processed directly … no email was sent" | n8n is unreachable or the workflow is inactive. See **Automation Status** → execution log for the exact reason, and `docker compose logs flowops-n8n`. |
| Automation log shows *n8n rejected the shared secret (HTTP 403)* | `FLOWOPS_INTERNAL_SECRET` changed. Recreate both containers: `docker compose up -d --force-recreate flowops-n8n flowops-web`. |
| Automation log shows *webhook not found (HTTP 404)* | Workflow not published. Check `docker compose logs flowops-n8n` for `publishing workflow`, or publish it in the editor. |
| Every new complaint is **Fallback · manual review** | The AI provider call fails. Settings → Test AI analysis shows the provider error (invalid key, unknown model, quota). |
| Settings shows *AI_PROVIDER is "openai" but OPENAI_API_KEY is not set* | Add the key, then `docker compose up -d flowops-web`. |
| n8n credentials can't be decrypted after changing `N8N_ENCRYPTION_KEY` | Restore the old key, or remove only the n8n volume: `docker compose down`, then `docker volume rm flowops_n8n_data`, then `docker compose up -d`. |
| Docker Desktop on Windows crashes at start with *Inference manager … dockerInference: The file cannot be accessed by the system* | A stale socket file. Quit Docker Desktop, rename `%LOCALAPPDATA%\Docker\run` (e.g. to `run.old`), start Docker Desktop again. |
| Dashboard shows "Couldn't load this data" | PostgreSQL is not reachable. Run `docker compose ps` and `docker compose logs flowops-postgres`. |
