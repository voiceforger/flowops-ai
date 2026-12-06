# FlowOps AI — Testing

Three layers of tests, all runnable on your machine:

1. **Static checks**: ESLint and TypeScript (`web/`).
2. **Unit tests**: Vitest, 34 tests (`web/tests/`), no services needed.
3. **End-to-end acceptance**: `scripts/acceptance-test.mjs`, 15 checks against the running Docker stack, plus the manual failure-path procedures below.

## 1. How to run

From `web/`:

```powershell
npm run lint
```

```powershell
npm run typecheck
```

```powershell
npm test
```

```powershell
npm run build
```

From the project root, with the stack running (`docker compose up -d`):

```powershell
node scripts/acceptance-test.mjs
```

The acceptance script creates one clearly marked synthetic complaint (`acceptance+…@example.com`). It does not modify anything else.

## 2. Unit tests (`web/tests`)

| File | Covers |
|---|---|
| `ai.test.ts` | Deterministic demo analysis (safety → Critical + escalation, billing routing); model-output parsing (fenced JSON, case/alias normalisation, enum rejection, non-JSON); responsible-AI guard (refunds → "requires manager approval"); `analyzeComplaint` live / provider-error fallback / invalid-JSON fallback / demo without provider calls; prompt-injection delimiter stripping. |
| `domain.test.ts` | Input validation for every field; update schema rejects unknown fields; CSV formula-injection protection and quoting; median / p90 / daily gap filling; date-range parsing; **n8n exports**: intake SQL identical to the app's `SAVE_COMPLAINT_SQL`, every connection points at an existing node, `Log Notification: Sent` is reachable only from a Send Email success output, every webhook uses Header Auth. |

## 3. Acceptance criteria and results

Results recorded on **6 December 2026**, Windows 11, Docker 29.2 / Compose 5.0, images `postgres:17.12-alpine`, `n8nio/n8n:3.4.4`, app built from this repository. They were run on a **clean install** (`docker compose down -v` then `docker compose up -d`; all services healthy after 95 s).

| # | Criterion | How it was verified | Result |
|---|---|---|---|
| 1 | Application starts successfully | All three containers `healthy`; `/api/health` → PostgreSQL ok, n8n ok | ✅ Pass |
| 2 | Dashboard loads | `/` renders; `/api/dashboard` returns totals, 30-day series, charts; checked in the browser | ✅ Pass |
| 3 | Complaint submission works | `POST /api/complaints` → 201, and via the UI form (success panel + toast) | ✅ Pass |
| 4 | n8n webhook receives data | Record stored with `processed_via = n8n` and audit actor `n8n · complaint_intake_and_ai_analysis`; wrong secret → 403; invalid body → n8n's own 422 | ✅ Pass |
| 5 | AI analysis works when configured | Configured with OpenAI: the full provider call, parsing, validation and error path were exercised (see #11). **A successful live call was not run because no real API key was available here**, so add a key and use Settings → Test AI analysis to confirm. | ⚠️ Pending your key |
| 6 | Demo mode works without credentials | No keys set → every analysis stored with mode `demo`, labelled "Demo analysis" in the UI | ✅ Pass |
| 7 | Complaint saved in PostgreSQL | Complaint, analysis and `created` event rows present; same idempotency key and same content within 10 min both return the existing record (no duplicate) | ✅ Pass |
| 8 | Status changes persist | PATCH → status, department, `resolved_at` and `status_changed` event persisted; status workflow ran and logged the customer notification | ✅ Pass |
| 9 | Filters and search work | Search by run id → exactly 1; status + category, priority, and oldest-first sort all verified | ✅ Pass |
| 10 | CSV export works | `text/csv`, header row, new record present; formula cells prefixed (unit-tested) | ✅ Pass |
| 11 | Failed AI calls handled safely | App started with `AI_PROVIDER=openai` and a deliberately invalid key → OpenAI returned **HTTP 401**; complaint stored with mode `fallback`, category Other, priority Medium, **manual review required**, error text saved. Separately, with the app stopped, n8n's *AI Failure Fallback* stored the complaint (`getaddrinfo ENOTFOUND flowops-web`). | ✅ Pass |
| 12 | Notifications not falsely marked as sent | No SMTP → `pending`. With a local SMTP sink (Mailpit): 3 real emails delivered and logged `sent`. With the SMTP port closed → `failed` (`ECONNREFUSED`). | ✅ Pass |

Additional checks that passed: internal notes stored; reports API (resolution rate, median, p90); daily-summary workflow on demand; internal AI endpoint rejects requests without the secret (401); n8n restart reuses the initialised database.

### Failure-path results (manual procedures, 6 Dec 2026)

| Scenario | Procedure | Observed |
|---|---|---|
| n8n down | `docker compose stop flowops-n8n`, submit | 201 with `processed_via: direct`, notice "processed directly and no email was sent"; ops notification `pending` with reason *n8n is unreachable … (ENOTFOUND)*; Automation Status shows n8n **Down** |
| Database down (n8n path) | `docker compose stop flowops-postgres`, POST to the n8n webhook | HTTP 500 `{"error":"The complaint could not be stored (database error)."}` |
| Database down (app) | same, submit via the app | HTTP 503 "The database is not reachable right now"; `/api/health` → 503 |
| SMTP sending | Temporary Mailpit container on `flowops_net`, `SMTP_HOST=flowops-mailpit-test SMTP_PORT=1025` | Ops alert, customer status update and daily summary received; all logged `sent` |
| SMTP failing | `SMTP_PORT=2599` (closed) | All three logged `failed` with `connect ECONNREFUSED` |
| Special characters | Description containing commas, `"` and `$` sent through n8n | Stored byte-for-byte (single JSON parameter, no SQL text interpolation) |

### Commands to reproduce the failure paths

AI failure (invalid key, real provider error):

```powershell
$env:AI_PROVIDER='openai'; $env:OPENAI_API_KEY='sk-invalid-test'; docker compose up -d flowops-web
```

```powershell
node scripts/acceptance-test.mjs --expect-ai-fallback
```

```powershell
Remove-Item Env:AI_PROVIDER, Env:OPENAI_API_KEY; docker compose up -d flowops-web
```

n8n unavailable:

```powershell
docker compose stop flowops-n8n
```

Submit a complaint in the UI, then check Automation Status:

```powershell
docker compose start flowops-n8n
```

## 4. UI checks (built-in browser, 6 Dec 2026)

Checked on Dashboard, Complaints (filters, priority sort), Complaint detail, Submit (empty-form validation, sample data, successful submission through n8n), Reports, Automation Status and Settings (Test AI analysis). Layout problems found during this pass were fixed and re-checked: the filter row overflowing at mid widths, reference numbers wrapping, mid-word breaks in Settings rows, and the notification title wrapping. Empty required fields now say "… is required".

## 5. Expected outputs for manual testing

| Action | Expected |
|---|---|
| Submit the sample "Router keeps dropping the connection" | Category Technical Support, priority High, sentiment Negative, department Technical Support, mode Demo analysis (no key) |
| Submit the sample "Charger cable … burning" | Priority **Critical**, escalation **Recommended**, action starts "Escalate to the duty manager today" |
| Submit the same form twice quickly | Second response "Already received as FO-…" (no new row) |
| Change status to Resolved | Toast "Changes saved — Customer notification logged as pending (SMTP not configured)"; activity shows the change; Notifications card shows a *Customer update* entry |
| Automation Status → Run daily summary now | Toast with "Summary built: N new and M open complaints…"; new execution log entry |
| Reports → Export CSV | Download `flowops-complaints_<from>_to_<to>.csv` |

## 6. Known limitations

- A live AI provider response has not been verified in this environment (no key). Everything up to the HTTP call is verified, and the provider error is shown verbatim.
- No authentication (see README).
- In-memory rate limiting (single instance).
- n8n's internal Python task runner is not available in the official image. FlowOps uses JavaScript Code nodes only, so the startup warning about Python is harmless.
