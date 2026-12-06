#!/usr/bin/env node
/**
 * Source of the three importable n8n workflow exports in ../workflows.
 * Run:  node n8n/tools/build-workflows.mjs
 *
 * Why generate instead of hand-editing JSON: node IDs, positions and connections stay consistent,
 * and the complaint-storage SQL is read from web/src/lib/save-complaint-sql.ts so the n8n path and
 * the app's fallback path always run the identical statement.
 *
 * Conventions used by every workflow:
 *  - Webhooks use Header Auth (credential "FlowOps Shared Secret", header x-flowops-secret).
 *  - Every SQL statement takes ONE parameter, a JSON document ($1::jsonb), so customer text never
 *    becomes part of the SQL string and commas inside values are never split.
 *  - Nodes that can fail have "On Error → Continue (using error output)" with an explicit path.
 *  - A notification is logged "sent" only on the success output of the Send Email node.
 */
import { randomUUID, createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const outDir = path.resolve(here, "../workflows");
mkdirSync(outDir, { recursive: true });

const sqlSource = readFileSync(path.join(root, "web/src/lib/save-complaint-sql.ts"), "utf8");
const SAVE_COMPLAINT_SQL = sqlSource.match(/SAVE_COMPLAINT_SQL = `([\s\S]*?)`;/)[1];

const CREDS = {
  postgres: { postgres: { id: "flowopsPostgres1", name: "FlowOps PostgreSQL" } },
  headerAuth: { httpHeaderAuth: { id: "flowopsSecret001", name: "FlowOps Shared Secret" } },
  smtp: { smtp: { id: "flowopsSmtp00001", name: "FlowOps SMTP" } },
};

// Deterministic UUIDs so regenerating produces a stable diff.
const uid = (seed) => {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
void randomUUID;

function workflow(id, name, description) {
  const nodes = [];
  const connections = {};
  const api = {
    node(nodeName, type, typeVersion, position, parameters, extra = {}) {
      nodes.push({ id: uid(`${id}:${nodeName}`), name: nodeName, type, typeVersion, position, parameters, ...extra });
      return nodeName;
    },
    connect(from, to, output = 0) {
      connections[from] ??= { main: [] };
      while (connections[from].main.length <= output) connections[from].main.push([]);
      connections[from].main[output].push({ node: to, type: "main", index: 0 });
    },
    note(key, content, position, width = 340, height = 200, color = 7) {
      nodes.push({ id: uid(`${id}:note:${key}`), name: `Note: ${key}`, type: "n8n-nodes-base.stickyNote", typeVersion: 1, position, parameters: { content, width, height, color } });
    },
    build() {
      return {
        id,
        name,
        active: true,
        isArchived: false,
        nodes,
        connections,
        settings: { executionOrder: "v1", saveManualExecutions: true, saveDataErrorExecution: "all", saveDataSuccessExecution: "all", callerPolicy: "workflowsFromSameOwner" },
        pinData: {},
        meta: { templateCredsSetupCompleted: true, description },
        tags: [],
      };
    },
  };
  return api;
}

// ---------- node helpers ----------
const webhook = (path, responseMode = "responseNode") => ({
  type: "n8n-nodes-base.webhook",
  version: 2,
  params: { httpMethod: "POST", path, authentication: "headerAuth", responseMode, options: {} },
  extra: { webhookId: uid(`webhook:${path}`), credentials: CREDS.headerAuth },
});

const code = (jsCode) => ({ type: "n8n-nodes-base.code", version: 2, params: { jsCode } });

const pg = (query, replacement, extra = {}) => ({
  type: "n8n-nodes-base.postgres",
  version: 2.9,
  params: { operation: "executeQuery", query, options: replacement ? { queryReplacement: replacement } : {} },
  extra: { credentials: CREDS.postgres, ...extra },
});

const ifBool = (expr, seed) => ({
  type: "n8n-nodes-base.if",
  version: 2.2,
  params: {
    conditions: {
      options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 },
      conditions: [{ id: uid(`if:${seed}`), leftValue: expr, rightValue: "", operator: { type: "boolean", operation: "true", singleValue: true } }],
      combinator: "and",
    },
    looseTypeValidation: true,
    options: {},
  },
});

const respond = (code, bodyExpr) => ({
  type: "n8n-nodes-base.respondToWebhook",
  version: 1.1,
  params: { respondWith: "json", responseBody: bodyExpr, options: { responseCode: code } },
});

const sendEmail = (toExpr, subjectExpr, textExpr) => ({
  type: "n8n-nodes-base.emailSend",
  version: 2.1,
  params: {
    fromEmail: "={{ $env.SMTP_FROM || 'flowops@example.com' }}",
    toEmail: toExpr,
    subject: subjectExpr,
    emailFormat: "text",
    text: textExpr,
    options: { appendAttribution: false },
  },
  extra: { credentials: CREDS.smtp, onError: "continueErrorOutput" },
});

function add(w, name, spec, position, extra = {}) {
  return w.node(name, spec.type, spec.version, position, spec.params, { ...(spec.extra ?? {}), ...extra });
}

// Shared SQL for logs (single JSON parameter)
const LOG_NOTIFICATION_SQL = `INSERT INTO notifications (complaint_id, kind, recipient, subject, status, reason, workflow, sent_at)
SELECT NULLIF(j->>'complaint_id','')::uuid, j->>'kind', NULLIF(j->>'recipient',''), j->>'subject', j->>'status', j->>'reason', j->>'workflow',
       CASE WHEN j->>'status' = 'sent' THEN now() END
FROM (SELECT $1::jsonb AS j) p
RETURNING id, status;`;

const LOG_EVENT_SQL = `INSERT INTO automation_events (workflow, level, event, message, complaint_id, details)
SELECT j->>'workflow', j->>'level', j->>'event', j->>'message', NULLIF(j->>'complaint_id','')::uuid, j->'details'
FROM (SELECT $1::jsonb AS j) p
RETURNING id;`;

const SMTP_READY = "={{ Boolean($env.SMTP_HOST) && Boolean($env.OPS_NOTIFICATION_EMAIL) }}";
const SMTP_HOST_READY = "={{ Boolean($env.SMTP_HOST) }}";

// =====================================================================================
// 1. complaint_intake_and_ai_analysis
// =====================================================================================
function buildIntake() {
  const W = "complaint_intake_and_ai_analysis";
  const w = workflow("flowopsIntake001", W, "Webhook intake → validation → AI analysis → PostgreSQL → ops notification → response.");

  w.note(
    "Overview",
    `## Complaint intake + AI analysis\n**Trigger:** POST /webhook/flowops/complaint-intake (header \`x-flowops-secret\`).\n\n1. Validate fields (mirrors the app's Zod schema)\n2. Skip if the idempotency key is already stored\n3. Call the app's AI service (keys stay in the app)\n4. Re-validate AI JSON; invalid/failed → safe fallback + manual review\n5. ONE SQL statement stores complaint + analysis + audit event\n6. Email ops if SMTP is configured, else log **pending**\n7. Log execution, respond to the app\n\nError paths: AI failure → fallback · DB failure → HTTP 500 · email failure → logged **failed**.`,
    [-80, -420],
    460,
    330,
    4,
  );
  w.note("Credentials", "### Credentials used\n- **FlowOps Shared Secret** (Header Auth) – webhook + AI call\n- **FlowOps PostgreSQL**\n- **FlowOps SMTP** (only used when `SMTP_HOST` is set)\n\nCreated automatically by `n8n/docker-entrypoint.sh` from `.env`.", [420, -420], 360, 200);

  const wh = webhook("flowops/complaint-intake");
  add(w, "Complaint Intake Webhook", wh, [0, 0]);

  add(
    w,
    "Validate Request",
    code(`// Mirrors web/src/lib/domain.ts complaintInputSchema. Never trust the caller.
const body = $input.first().json.body ?? {};
const errors = {};
const str = (k) => (typeof body[k] === 'string' ? body[k].trim() : '');
const need = (k, label, min, max) => {
  const v = str(k);
  if (v.length < min) errors[k] = v ? \`\${label} must be at least \${min} characters\` : \`\${label} is required\`;
  else if (v.length > max) errors[k] = \`\${label} must be at most \${max} characters\`;
  return v;
};
const payload = {
  customer_name: need('customer_name', 'Customer name', 2, 120),
  customer_email: need('customer_email', 'Customer email', 3, 254).toLowerCase(),
  subject: need('subject', 'Subject', 3, 200),
  description: need('description', 'Description', 10, 5000),
  product: need('product', 'Product or service', 2, 120),
  submitted_on: str('submitted_on'),
  idempotency_key: str('idempotency_key'),
};
if (payload.customer_email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(payload.customer_email)) errors.customer_email = 'Enter a valid email address';
if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(payload.submitted_on) || isNaN(Date.parse(payload.submitted_on))) errors.submitted_on = 'Use the format YYYY-MM-DD';
if (!/^[A-Za-z0-9_-]{8,100}$/.test(payload.idempotency_key)) errors.idempotency_key = 'A valid idempotency key is required';
return [{ json: { valid: Object.keys(errors).length === 0, errors, payload } }];`),
    [220, 0],
  );
  w.connect("Complaint Intake Webhook", "Validate Request");

  add(w, "Request Valid?", ifBool("={{ $json.valid }}", "intake-valid"), [440, 0]);
  w.connect("Validate Request", "Request Valid?");

  add(w, "Respond: Invalid Request", respond(422, "={{ JSON.stringify({ error: 'Please correct the highlighted fields.', fields: $json.errors }) }}"), [660, 200]);
  w.connect("Request Valid?", "Respond: Invalid Request", 1);

  add(
    w,
    "Check Existing Submission",
    pg(
      "SELECT c.id, c.reference FROM complaints c, (SELECT $1::jsonb AS j) p WHERE c.idempotency_key = p.j->>'idempotency_key' LIMIT 1;",
      "={{ JSON.stringify({ idempotency_key: $json.payload.idempotency_key }) }}",
      { alwaysOutputData: true, onError: "continueErrorOutput" },
    ),
    [660, -20],
  );
  w.connect("Request Valid?", "Check Existing Submission", 0);

  add(w, "Already Stored?", ifBool("={{ Boolean($json.id) }}", "intake-dup"), [880, -40]);
  w.connect("Check Existing Submission", "Already Stored?", 0);
  w.connect("Check Existing Submission", "Respond: Database Error", 1);

  add(w, "Respond: Duplicate", respond(200, "={{ JSON.stringify({ complaint_id: $json.id, reference: $json.reference, duplicate: true }) }}"), [1100, -220]);
  w.connect("Already Stored?", "Respond: Duplicate", 0);

  add(
    w,
    "Call AI Analysis Service",
    {
      type: "n8n-nodes-base.httpRequest",
      version: 4.2,
      params: {
        method: "POST",
        url: "={{ ($env.FLOWOPS_APP_URL || 'http://flowops-web:3000') + '/api/internal/ai/analyze' }}",
        authentication: "genericCredentialType",
        genericAuthType: "httpHeaderAuth",
        sendBody: true,
        specifyBody: "json",
        jsonBody: "={{ JSON.stringify({ subject: $('Validate Request').first().json.payload.subject, description: $('Validate Request').first().json.payload.description, product: $('Validate Request').first().json.payload.product }) }}",
        options: { timeout: 30000 },
      },
      extra: { credentials: CREDS.headerAuth, retryOnFail: true, maxTries: 3, waitBetweenTries: 1500, onError: "continueErrorOutput" },
    },
    [1100, 0],
  );
  w.connect("Already Stored?", "Call AI Analysis Service", 1);

  add(
    w,
    "Validate AI Result",
    code(`// Defence in depth: the app already validated, but n8n checks the contract again before saving.
const r = $input.first().json;
const CATEGORIES = ['Installation','Technical Support','Billing','Delivery','Product Defect','Customer Service','Other'];
const PRIORITIES = ['Low','Medium','High','Critical'];
const SENTIMENTS = ['Positive','Neutral','Negative'];
const DEPARTMENTS = ['Field Services','Technical Support','Finance & Billing','Logistics','Quality Assurance','Customer Care'];
const a = r.analysis ?? {};
const problems = [];
if (!['live','demo','fallback'].includes(r.mode)) problems.push('mode');
if (!CATEGORIES.includes(a.category)) problems.push('category');
if (!PRIORITIES.includes(a.priority)) problems.push('priority');
if (!SENTIMENTS.includes(a.sentiment)) problems.push('sentiment');
if (!DEPARTMENTS.includes(a.suggested_department)) problems.push('suggested_department');
if (typeof a.summary !== 'string' || a.summary.length < 5) problems.push('summary');
if (typeof a.suggested_next_action !== 'string' || a.suggested_next_action.length < 5) problems.push('suggested_next_action');
if (typeof a.escalation_recommended !== 'boolean') problems.push('escalation_recommended');
if (problems.length) {
  return [{ json: { ai_ok: false, ai_error: 'AI result failed n8n validation: ' + problems.join(', '), provider: r.provider ?? 'unknown', model: r.model ?? null } }];
}
return [{ json: { ai_ok: true, result: r } }];`),
    [1320, -60],
  );
  w.connect("Call AI Analysis Service", "Validate AI Result", 0);

  add(
    w,
    "AI Failure Fallback",
    code(`// The AI service could not be reached (after retries) or returned an HTTP error.
const err = $input.first().json.error;
const message = typeof err === 'string' ? err : (err?.message ?? 'AI analysis service unavailable');
return [{ json: { ai_ok: false, ai_error: 'AI service request failed: ' + String(message).slice(0, 300), provider: 'unavailable', model: null } }];`),
    [1320, 140],
  );
  w.connect("Call AI Analysis Service", "AI Failure Fallback", 1);

  add(
    w,
    "Build Database Record",
    code(`// Combines the validated request with the AI result, or with safe defaults + manual review.
const req = $('Validate Request').first().json.payload;
const x = $input.first().json;
let analysis, requires_manual_review;
if (x.ai_ok) {
  const r = x.result;
  analysis = { ...r.analysis, mode: r.mode, provider: r.provider, model: r.model, error: r.error ?? null, latency_ms: r.latency_ms ?? null, raw: r.raw ?? null };
  requires_manual_review = Boolean(r.requires_manual_review) || r.mode === 'fallback';
} else {
  analysis = {
    mode: 'fallback', provider: x.provider, model: x.model,
    category: 'Other', priority: 'Medium', sentiment: 'Neutral',
    summary: (req.subject + ' — automatic analysis unavailable; needs manual review.').slice(0, 300),
    suggested_department: 'Customer Care',
    suggested_next_action: 'Manual review required: read the complaint, set category and priority, and assign a department.',
    escalation_recommended: false, error: x.ai_error, latency_ms: null, raw: null,
  };
  requires_manual_review = true;
}
const record = { ...req, processed_via: 'n8n', requires_manual_review, analysis };
return [{ json: { record, db_payload: JSON.stringify(record) } }];`),
    [1540, 0],
  );
  w.connect("Validate AI Result", "Build Database Record");
  w.connect("AI Failure Fallback", "Build Database Record");

  add(w, "Save Complaint + Analysis", pg(SAVE_COMPLAINT_SQL, "={{ $json.db_payload }}", { onError: "continueErrorOutput" }), [1760, 0]);
  w.connect("Build Database Record", "Save Complaint + Analysis");

  add(
    w,
    "Respond: Database Error",
    respond(500, "={{ JSON.stringify({ error: 'The complaint could not be stored (database error).', detail: String($json.error?.message ?? $json.error ?? 'unknown').slice(0, 300) }) }}"),
    [1980, 260],
  );
  w.connect("Save Complaint + Analysis", "Respond: Database Error", 1);

  add(w, "Newly Created?", ifBool("={{ $json.created === true }}", "intake-created"), [1980, -20]);
  w.connect("Save Complaint + Analysis", "Newly Created?", 0);
  w.connect("Newly Created?", "Respond: Duplicate", 1);

  add(
    w,
    "Compose Ops Email",
    code(`const saved = $('Save Complaint + Analysis').first().json;
const rec = $('Build Database Record').first().json.record;
const a = rec.analysis;
const subject = \`[FlowOps] New \${a.priority} complaint \${saved.reference}: \${rec.subject}\`.slice(0, 200);
const text = [
  \`Reference: \${saved.reference}\`,
  \`Customer: \${rec.customer_name} <\${rec.customer_email}>\`,
  \`Product: \${rec.product}\`,
  \`Category / priority: \${a.category} / \${a.priority}  (analysis: \${a.mode})\`,
  \`Suggested department: \${a.suggested_department}\`,
  \`Escalation recommended: \${a.escalation_recommended ? 'YES' : 'no'}\`,
  rec.requires_manual_review ? 'MANUAL REVIEW REQUIRED: AI analysis was unavailable or invalid.' : '',
  '',
  \`Summary: \${a.summary}\`,
  \`Suggested next action (recommendation only): \${a.suggested_next_action}\`,
  '',
  \`Open: \${($env.FLOWOPS_PUBLIC_URL || 'http://localhost:3010')}/complaints/\${saved.id}\`,
].filter((l) => l !== '').join('\\n');
return [{ json: { complaint_id: saved.id, reference: saved.reference, recipient: $env.OPS_NOTIFICATION_EMAIL || '', subject, text } }];`),
    [2200, -40],
  );
  w.connect("Newly Created?", "Compose Ops Email", 0);

  add(w, "SMTP Configured?", ifBool(SMTP_READY, "intake-smtp"), [2420, -40]);
  w.connect("Compose Ops Email", "SMTP Configured?");

  add(w, "Send Ops Email", sendEmail("={{ $json.recipient }}", "={{ $json.subject }}", "={{ $json.text }}"), [2640, -160]);
  w.connect("SMTP Configured?", "Send Ops Email", 0);

  const notif = (status, reasonExpr) =>
    `={{ JSON.stringify({ complaint_id: $('Compose Ops Email').first().json.complaint_id, kind: 'ops_new_complaint', recipient: $('Compose Ops Email').first().json.recipient, subject: $('Compose Ops Email').first().json.subject, status: '${status}', reason: ${reasonExpr}, workflow: '${W}' }) }}`;

  add(w, "Log Notification: Sent", pg(LOG_NOTIFICATION_SQL, notif("sent", "'Accepted by the SMTP server.'")), [2860, -260]);
  w.connect("Send Ops Email", "Log Notification: Sent", 0);
  add(w, "Log Notification: Failed", pg(LOG_NOTIFICATION_SQL, notif("failed", "'SMTP error: ' + String($json.error?.message ?? $json.error ?? 'unknown').slice(0, 300)")), [2860, -80]);
  w.connect("Send Ops Email", "Log Notification: Failed", 1);
  add(w, "Log Notification: Pending", pg(LOG_NOTIFICATION_SQL, notif("pending", "'SMTP not configured; email was not sent.'")), [2860, 100]);
  w.connect("SMTP Configured?", "Log Notification: Pending", 1);

  add(
    w,
    "Log Automation Event",
    pg(
      LOG_EVENT_SQL,
      `={{ JSON.stringify({ workflow: '${W}', level: $('Build Database Record').first().json.record.requires_manual_review ? 'warning' : 'info', event: 'complaint_processed', complaint_id: $('Save Complaint + Analysis').first().json.id, message: 'Complaint ' + $('Save Complaint + Analysis').first().json.reference + ' stored (analysis: ' + $('Build Database Record').first().json.record.analysis.mode + ', notification: ' + $json.status + ')' + ($('Build Database Record').first().json.record.analysis.error ? '. AI error: ' + $('Build Database Record').first().json.record.analysis.error : ''), details: { notification_status: $json.status } }) }}`,
      { onError: "continueRegularOutput" },
    ),
    [3080, -80],
  );
  w.connect("Log Notification: Sent", "Log Automation Event");
  w.connect("Log Notification: Failed", "Log Automation Event");
  w.connect("Log Notification: Pending", "Log Automation Event");

  add(
    w,
    "Respond: Success",
    respond(
      201,
      "={{ JSON.stringify({ complaint_id: $('Save Complaint + Analysis').first().json.id, reference: $('Save Complaint + Analysis').first().json.reference, duplicate: false, ai_mode: $('Build Database Record').first().json.record.analysis.mode, requires_manual_review: $('Build Database Record').first().json.record.requires_manual_review, notification_status: $('Log Notification: Sent').isExecuted ? 'sent' : $('Log Notification: Failed').isExecuted ? 'failed' : 'pending' }) }}",
    ),
    [3300, -80],
  );
  w.connect("Log Automation Event", "Respond: Success");

  return w.build();
}

// =====================================================================================
// 2. complaint_status_notification
// =====================================================================================
function buildStatus() {
  const W = "complaint_status_notification";
  const w = workflow("flowopsStatus001", W, "Emails the customer when a complaint moves to Waiting for Customer, Resolved or Closed.");
  w.note(
    "Overview",
    "## Status change notification\n**Trigger:** the app POSTs to /webhook/flowops/status-changed after saving a status change.\n\n- Loads the complaint from PostgreSQL (source of truth)\n- Skips stale events (status changed again since)\n- Emails the customer only for **Waiting for Customer**, **Resolved**, **Closed**\n- No SMTP → notification logged **pending**, never sent\n\nThe email is informational and makes no commitments (no refunds or compensation).",
    [-80, -380],
    460,
    290,
    4,
  );

  add(w, "Status Change Webhook", webhook("flowops/status-changed"), [0, 0]);
  add(
    w,
    "Validate Event",
    code(`const b = $input.first().json.body ?? {};
const STATUSES = ['New','Assigned','In Progress','Waiting for Customer','Resolved','Closed'];
const valid = /^[0-9a-f-]{36}$/i.test(b.complaint_id ?? '') && STATUSES.includes(b.new_status);
return [{ json: { valid, complaint_id: b.complaint_id, old_status: b.old_status ?? null, new_status: b.new_status, db_payload: JSON.stringify({ id: b.complaint_id }) } }];`),
    [220, 0],
  );
  w.connect("Status Change Webhook", "Validate Event");
  add(w, "Event Valid?", ifBool("={{ $json.valid }}", "status-valid"), [440, 0]);
  w.connect("Validate Event", "Event Valid?");
  add(w, "Respond: Invalid Event", respond(422, "={{ JSON.stringify({ error: 'complaint_id (uuid) and a valid new_status are required.' }) }}"), [660, 200]);
  w.connect("Event Valid?", "Respond: Invalid Event", 1);

  add(
    w,
    "Load Complaint",
    pg(
      "SELECT c.id, c.reference, c.customer_name, c.customer_email, c.subject, c.status FROM complaints c, (SELECT $1::jsonb AS j) p WHERE c.id = (p.j->>'id')::uuid;",
      "={{ $json.db_payload }}",
      { alwaysOutputData: true, onError: "continueErrorOutput" },
    ),
    [660, -20],
  );
  w.connect("Event Valid?", "Load Complaint", 0);
  add(w, "Respond: Database Error", respond(500, "={{ JSON.stringify({ error: 'Database error while loading the complaint.' }) }}"), [880, 260]);
  w.connect("Load Complaint", "Respond: Database Error", 1);

  add(w, "Status Still Current?", ifBool("={{ Boolean($json.id) && $json.status === $('Validate Event').first().json.new_status }}", "status-current"), [880, -40]);
  w.connect("Load Complaint", "Status Still Current?", 0);
  add(w, "Respond: Skipped (Stale)", respond(200, "={{ JSON.stringify({ message: 'Skipped: complaint not found or status has changed again since this event.' }) }}"), [1100, 160]);
  w.connect("Status Still Current?", "Respond: Skipped (Stale)", 1);

  add(w, "Customer Notification Needed?", ifBool("={{ ['Waiting for Customer','Resolved','Closed'].includes($json.status) }}", "status-needed"), [1100, -60]);
  w.connect("Status Still Current?", "Customer Notification Needed?", 0);
  add(w, "Respond: No Email Needed", respond(200, "={{ JSON.stringify({ message: 'Status saved. No customer email is sent for ' + $json.status + '.' }) }}"), [1320, 120]);
  w.connect("Customer Notification Needed?", "Respond: No Email Needed", 1);

  add(
    w,
    "Compose Customer Email",
    code(`const c = $('Load Complaint').first().json;
const lines = {
  'Waiting for Customer': 'Our team needs a little more information from you to continue. Please reply to this email with any details or photos that could help.',
  'Resolved': 'Our team has marked your complaint as resolved. If anything is still not right, simply reply to this email and we will reopen it.',
  'Closed': 'Your complaint has now been closed. Thank you for your patience. If you need anything else, reply to this email.',
};
const subject = \`Update on your complaint \${c.reference}: \${c.status}\`;
const text = [\`Hello \${c.customer_name},\`, '', \`Re: \${c.subject} (\${c.reference})\`, '', lines[c.status], '', 'Kind regards,', 'Customer Operations Team'].join('\\n');
return [{ json: { complaint_id: c.id, reference: c.reference, recipient: c.customer_email, subject, text } }];`),
    [1320, -80],
  );
  w.connect("Customer Notification Needed?", "Compose Customer Email", 0);

  add(w, "SMTP Configured?", ifBool(SMTP_HOST_READY, "status-smtp"), [1540, -80]);
  w.connect("Compose Customer Email", "SMTP Configured?");
  add(w, "Send Customer Email", sendEmail("={{ $json.recipient }}", "={{ $json.subject }}", "={{ $json.text }}"), [1760, -200]);
  w.connect("SMTP Configured?", "Send Customer Email", 0);

  const notif = (status, reasonExpr) =>
    `={{ JSON.stringify({ complaint_id: $('Compose Customer Email').first().json.complaint_id, kind: 'customer_status_update', recipient: $('Compose Customer Email').first().json.recipient, subject: $('Compose Customer Email').first().json.subject, status: '${status}', reason: ${reasonExpr}, workflow: '${W}' }) }}`;
  add(w, "Log Notification: Sent", pg(LOG_NOTIFICATION_SQL, notif("sent", "'Accepted by the SMTP server.'")), [1980, -300]);
  w.connect("Send Customer Email", "Log Notification: Sent", 0);
  add(w, "Log Notification: Failed", pg(LOG_NOTIFICATION_SQL, notif("failed", "'SMTP error: ' + String($json.error?.message ?? $json.error ?? 'unknown').slice(0, 300)")), [1980, -120]);
  w.connect("Send Customer Email", "Log Notification: Failed", 1);
  add(w, "Log Notification: Pending", pg(LOG_NOTIFICATION_SQL, notif("pending", "'SMTP not configured; email was not sent.'")), [1980, 60]);
  w.connect("SMTP Configured?", "Log Notification: Pending", 1);

  add(
    w,
    "Log Automation Event",
    pg(
      LOG_EVENT_SQL,
      `={{ JSON.stringify({ workflow: '${W}', level: $json.status === 'failed' ? 'error' : $json.status === 'pending' ? 'warning' : 'info', event: 'customer_notification_' + $json.status, complaint_id: $('Compose Customer Email').first().json.complaint_id, message: $('Compose Customer Email').first().json.reference + ': customer update for status "' + $('Load Complaint').first().json.status + '" ' + ($json.status === 'sent' ? 'sent' : $json.status === 'failed' ? 'failed to send' : 'logged as pending (SMTP not configured)') + '.' }) }}`,
      { onError: "continueRegularOutput" },
    ),
    [2200, -120],
  );
  w.connect("Log Notification: Sent", "Log Automation Event");
  w.connect("Log Notification: Failed", "Log Automation Event");
  w.connect("Log Notification: Pending", "Log Automation Event");
  add(
    w,
    "Respond: Done",
    respond(200, "={{ JSON.stringify({ message: 'Customer notification ' + ($('Log Notification: Sent').isExecuted ? 'sent.' : $('Log Notification: Failed').isExecuted ? 'failed; logged for follow-up.' : 'logged as pending (SMTP not configured).') }) }}"),
    [2420, -120],
  );
  w.connect("Log Automation Event", "Respond: Done");
  return w.build();
}

// =====================================================================================
// 3. daily_operations_summary
// =====================================================================================
function buildSummary() {
  const W = "daily_operations_summary";
  const w = workflow("flowopsSummary01", W, "Daily 24-hour operations summary emailed to the ops team (or logged as pending).");
  w.note(
    "Overview",
    "## Daily operations summary\n**Triggers:** every day at 08:00 (container timezone, `GENERIC_TIMEZONE`) **or** POST /webhook/flowops/daily-summary (the *Run daily summary now* button).\n\nCollects the last 24h from PostgreSQL, composes a plain-text summary and emails `OPS_NOTIFICATION_EMAIL` if SMTP is configured; otherwise the summary is logged as a **pending** notification.",
    [-80, -360],
    460,
    250,
    4,
  );

  w.node("Every Day at 08:00", "n8n-nodes-base.scheduleTrigger", 1.2, [0, -80], { rule: { interval: [{ field: "cronExpression", expression: "0 8 * * *" }] } });
  add(w, "Run Now Webhook", webhook("flowops/daily-summary", "lastNode"), [0, 120]);

  add(
    w,
    "Collect 24h Statistics",
    pg(
      `SELECT
  count(*) FILTER (WHERE created_at > now() - interval '24 hours')                                  AS new_24h,
  count(*) FILTER (WHERE resolved_at > now() - interval '24 hours')                                 AS resolved_24h,
  count(*) FILTER (WHERE status NOT IN ('Resolved','Closed'))                                       AS open_total,
  count(*) FILTER (WHERE priority = 'Critical' AND status NOT IN ('Resolved','Closed'))             AS critical_open,
  count(*) FILTER (WHERE priority = 'High' AND status NOT IN ('Resolved','Closed'))                 AS high_open,
  count(*) FILTER (WHERE requires_manual_review AND status NOT IN ('Resolved','Closed'))            AS manual_review_open,
  round((avg(extract(epoch FROM resolved_at - created_at) / 3600)
        FILTER (WHERE resolved_at > now() - interval '24 hours'))::numeric, 1)                      AS avg_resolution_hours_24h,
  (SELECT coalesce(json_agg(x ORDER BY x.n DESC), '[]'::json) FROM (
     SELECT category, count(*) AS n FROM complaints WHERE created_at > now() - interval '24 hours' GROUP BY category) x) AS by_category
FROM complaints;`,
      "",
      { onError: "continueErrorOutput" },
    ),
    [240, 20],
  );
  w.connect("Every Day at 08:00", "Collect 24h Statistics");
  w.connect("Run Now Webhook", "Collect 24h Statistics");

  add(
    w,
    "Report Database Error",
    code(`// Database unavailable: nothing can be logged to PostgreSQL. The execution itself is visible in n8n.
return [{ json: { ok: false, message: 'Daily summary failed: database error — ' + String($input.first().json.error?.message ?? $input.first().json.error ?? 'unknown').slice(0, 200) } }];`),
    [480, 240],
  );
  w.connect("Collect 24h Statistics", "Report Database Error", 1);

  add(
    w,
    "Compose Summary",
    code(`const s = $input.first().json;
const day = new Date().toISOString().slice(0, 10);
const cats = (s.by_category || []).map((c) => \`  - \${c.category}: \${c.n}\`).join('\\n') || '  - none';
const subject = \`[FlowOps] Daily operations summary \${day}: \${s.new_24h} new, \${s.open_total} open\`;
const text = [
  \`FlowOps daily operations summary — \${day}\`,
  '',
  \`New complaints (24h): \${s.new_24h}\`,
  \`Resolved (24h): \${s.resolved_24h}\`,
  \`Average resolution time of those (h): \${s.avg_resolution_hours_24h ?? 'n/a'}\`,
  \`Open complaints: \${s.open_total}  (Critical: \${s.critical_open}, High: \${s.high_open})\`,
  \`Awaiting manual review: \${s.manual_review_open}\`,
  '',
  'New complaints by category (24h):',
  cats,
  '',
  \`Dashboard: \${($env.FLOWOPS_PUBLIC_URL || 'http://localhost:3010')}\`,
].join('\\n');
return [{ json: { stats: s, recipient: $env.OPS_NOTIFICATION_EMAIL || '', subject, text } }];`),
    [480, 0],
  );
  w.connect("Collect 24h Statistics", "Compose Summary", 0);

  add(w, "SMTP Configured?", ifBool(SMTP_READY, "summary-smtp"), [700, 0]);
  w.connect("Compose Summary", "SMTP Configured?");
  add(w, "Send Summary Email", sendEmail("={{ $json.recipient }}", "={{ $json.subject }}", "={{ $json.text }}"), [920, -120]);
  w.connect("SMTP Configured?", "Send Summary Email", 0);

  const notif = (status, reasonExpr) =>
    `={{ JSON.stringify({ complaint_id: '', kind: 'daily_summary', recipient: $('Compose Summary').first().json.recipient, subject: $('Compose Summary').first().json.subject, status: '${status}', reason: ${reasonExpr}, workflow: '${W}' }) }}`;
  add(w, "Log Notification: Sent", pg(LOG_NOTIFICATION_SQL, notif("sent", "'Accepted by the SMTP server.'")), [1140, -220]);
  w.connect("Send Summary Email", "Log Notification: Sent", 0);
  add(w, "Log Notification: Failed", pg(LOG_NOTIFICATION_SQL, notif("failed", "'SMTP error: ' + String($json.error?.message ?? $json.error ?? 'unknown').slice(0, 300)")), [1140, -40]);
  w.connect("Send Summary Email", "Log Notification: Failed", 1);
  add(w, "Log Notification: Pending", pg(LOG_NOTIFICATION_SQL, notif("pending", "'SMTP or OPS_NOTIFICATION_EMAIL not configured; summary was not emailed.'")), [1140, 140]);
  w.connect("SMTP Configured?", "Log Notification: Pending", 1);

  add(
    w,
    "Log Automation Event",
    pg(
      LOG_EVENT_SQL,
      `={{ JSON.stringify({ workflow: '${W}', level: $json.status === 'failed' ? 'error' : $json.status === 'pending' ? 'warning' : 'info', event: 'daily_summary_' + $json.status, message: 'Daily summary: ' + $('Compose Summary').first().json.stats.new_24h + ' new, ' + $('Compose Summary').first().json.stats.open_total + ' open; email ' + ($json.status === 'sent' ? 'sent' : $json.status === 'failed' ? 'failed' : 'pending (SMTP not configured)') + '.', details: $('Compose Summary').first().json.stats }) }}`,
      { onError: "continueRegularOutput" },
    ),
    [1360, -40],
  );
  w.connect("Log Notification: Sent", "Log Automation Event");
  w.connect("Log Notification: Failed", "Log Automation Event");
  w.connect("Log Notification: Pending", "Log Automation Event");

  add(
    w,
    "Build Response",
    code(`const s = $('Compose Summary').first().json.stats;
const status = $('Log Notification: Sent').isExecuted ? 'sent' : $('Log Notification: Failed').isExecuted ? 'failed' : 'pending';
return [{ json: { ok: true, notification_status: status, stats: s, message: \`Summary built: \${s.new_24h} new and \${s.open_total} open complaints. Email \${status === 'pending' ? 'logged as pending (SMTP not configured)' : status}.\` } }];`),
    [1580, -40],
  );
  w.connect("Log Automation Event", "Build Response");
  return w.build();
}

const outputs = {
  "complaint_intake_and_ai_analysis.json": buildIntake(),
  "complaint_status_notification.json": buildStatus(),
  "daily_operations_summary.json": buildSummary(),
};
for (const [file, wf] of Object.entries(outputs)) {
  writeFileSync(path.join(outDir, file), `${JSON.stringify(wf, null, 2)}\n`);
  console.log(`wrote n8n/workflows/${file} (${wf.nodes.length} nodes)`);
}
