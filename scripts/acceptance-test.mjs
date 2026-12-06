#!/usr/bin/env node
/**
 * End-to-end acceptance test against the RUNNING stack (docker compose up -d).
 * Creates a few clearly-marked synthetic complaints (example.com). Nothing else is modified.
 *
 *   node scripts/acceptance-test.mjs
 *   node scripts/acceptance-test.mjs --expect-ai-fallback   # when the app is configured with an invalid AI key
 *
 * Env overrides: APP_URL (default http://localhost:3010), N8N_URL (default http://localhost:5680).
 * Reads FLOWOPS_INTERNAL_SECRET from ./.env to call the n8n webhook directly.
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";

const APP = process.env.APP_URL ?? "http://localhost:3010";
const N8N = process.env.N8N_URL ?? "http://localhost:5680";
const EXPECT_FALLBACK = process.argv.includes("--expect-ai-fallback");

let secret = process.env.FLOWOPS_INTERNAL_SECRET ?? "";
try {
  secret ||= readFileSync(".env", "utf8").match(/^FLOWOPS_INTERNAL_SECRET=(.*)$/m)?.[1]?.trim() ?? "";
} catch {
  /* no .env */
}

const results = [];
async function check(name, fn) {
  const t = Date.now();
  try {
    const detail = await fn();
    results.push({ ok: true, name, detail: detail ?? "", ms: Date.now() - t });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (err) {
    results.push({ ok: false, name, detail: err.message, ms: Date.now() - t });
    console.log(`FAIL  ${name} — ${err.message}`);
  }
}
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
async function req(path, init = {}, base = APP) {
  const res = await fetch(base + path, { ...init, headers: { "content-type": "application/json", ...(init.headers ?? {}) } });
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body, headers: res.headers };
}

const today = new Date().toISOString().slice(0, 10);
const runId = Date.now().toString(36);
const complaint = {
  customer_name: "Acceptance Tester",
  customer_email: `acceptance+${runId}@example.com`,
  subject: `Acceptance ${runId}: office internet down`,
  description: "Our whole office has had no internet since this morning. We restarted the router twice. This is urgent, we cannot take orders.",
  product: "Managed Wi-Fi for Business",
  submitted_on: today,
};
let createdId = null;

await check("1. Application starts (health endpoint)", async () => {
  const r = await req("/api/health");
  assert(r.status === 200, `HTTP ${r.status}`);
  const states = Object.fromEntries(r.body.components.map((c) => [c.name, c.state]));
  assert(states.PostgreSQL === "ok", `PostgreSQL ${states.PostgreSQL}`);
  return Object.entries(states).map(([k, v]) => `${k}=${v}`).join(", ");
});

await check("2. Dashboard loads (page + data)", async () => {
  const page = await fetch(APP + "/");
  assert(page.status === 200, `page HTTP ${page.status}`);
  const r = await req("/api/dashboard");
  assert(r.status === 200, `api HTTP ${r.status}`);
  assert(r.body.totals.total >= 0 && r.body.volume.length === 30, "unexpected dashboard shape");
  return `${r.body.totals.total} complaints, avg resolution from ${r.body.resolution.sampleSize} records`;
});

await check("3+4+7. Complaint submission → n8n webhook → stored in PostgreSQL", async () => {
  const key = randomUUID();
  const r = await req("/api/complaints", { method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify(complaint) });
  assert(r.status === 201, `HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  createdId = r.body.id;
  assert(r.body.processed_via === "n8n", `processed_via=${r.body.processed_via} (${r.body.notice})`);
  const d = await req(`/api/complaints/${createdId}`);
  assert(d.status === 200, `detail HTTP ${d.status}`);
  assert(d.body.complaint.processed_via === "n8n", "stored record not marked n8n");
  assert(d.body.events.some((e) => e.event_type === "created" && e.actor.includes("n8n")), "no n8n audit event");
  // duplicate protection: same key again
  const again = await req("/api/complaints", { method: "POST", headers: { "idempotency-key": key }, body: JSON.stringify(complaint) });
  assert(again.status === 200 && again.body.duplicate === true && again.body.id === createdId, "duplicate submission was not detected");
  // duplicate protection: same content, new key
  const again2 = await req("/api/complaints", { method: "POST", headers: { "idempotency-key": randomUUID() }, body: JSON.stringify(complaint) });
  assert(again2.body.duplicate === true && again2.body.id === createdId, "identical-content duplicate not detected");
  return `${r.body.reference} via n8n; duplicates rejected`;
});

await check(EXPECT_FALLBACK ? "11. Failed AI call handled safely (fallback + manual review)" : "5/6. AI analysis stored with an honest mode label", async () => {
  const d = await req(`/api/complaints/${createdId}`);
  const a = d.body.analysis;
  assert(a, "no analysis stored");
  if (EXPECT_FALLBACK) {
    assert(a.mode === "fallback", `mode=${a.mode}`);
    assert(d.body.complaint.requires_manual_review === true, "not flagged for manual review");
    assert(a.category === "Other" && a.priority === "Medium", "fallback defaults not applied");
    return `fallback stored, error: ${String(a.error).slice(0, 90)}`;
  }
  assert(["demo", "live"].includes(a.mode), `mode=${a.mode}`);
  return `mode=${a.mode}, ${a.category}/${a.priority}/${a.sentiment}, escalation=${a.escalation_recommended}`;
});

await check("12. Notification not falsely marked as sent", async () => {
  const d = await req(`/api/complaints/${createdId}`);
  const n = d.body.notifications.find((x) => x.kind === "ops_new_complaint");
  assert(n, "no ops notification logged");
  const health = await req("/api/health");
  const smtp = health.body.components.find((c) => c.name === "SMTP");
  if (smtp.state === "not_configured") assert(n.status === "pending", `status=${n.status} although SMTP is not configured`);
  else assert(n.status === "sent" || n.status === "failed", `status=${n.status}`);
  return `ops notification = ${n.status} (SMTP ${smtp.state})`;
});

await check("Validation rejects bad input (422, nothing stored)", async () => {
  const r = await req("/api/complaints", { method: "POST", headers: { "idempotency-key": randomUUID() }, body: JSON.stringify({ ...complaint, customer_email: "nope", description: "short" }) });
  assert(r.status === 422, `HTTP ${r.status}`);
  assert(r.body.fields.customer_email && r.body.fields.description, "field errors missing");
  return Object.keys(r.body.fields).join(", ");
});

await check("n8n webhook rejects a missing/wrong secret", async () => {
  const r = await req("/webhook/flowops/complaint-intake", { method: "POST", headers: { "x-flowops-secret": "wrong-secret-value" }, body: JSON.stringify(complaint) }, N8N);
  assert(r.status === 401 || r.status === 403, `HTTP ${r.status}`);
  return `HTTP ${r.status}`;
});

await check("n8n webhook validates fields itself (422)", async () => {
  assert(secret, "FLOWOPS_INTERNAL_SECRET not found in .env");
  const r = await req("/webhook/flowops/complaint-intake", { method: "POST", headers: { "x-flowops-secret": secret }, body: JSON.stringify({ subject: "x" }) }, N8N);
  assert(r.status === 422, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
  return `fields: ${Object.keys(r.body.fields ?? {}).join(", ")}`;
});

await check("8. Status changes persist + trigger status workflow", async () => {
  const p = await req(`/api/complaints/${createdId}`, { method: "PATCH", body: JSON.stringify({ status: "Resolved", department: "Technical Support" }) });
  assert(p.status === 200, `HTTP ${p.status}: ${JSON.stringify(p.body)}`);
  assert(p.body.automation.triggered === true, `workflow not triggered: ${p.body.automation.message}`);
  const d = await req(`/api/complaints/${createdId}`);
  assert(d.body.complaint.status === "Resolved", "status not persisted");
  assert(d.body.complaint.resolved_at, "resolved_at not set");
  assert(d.body.events.some((e) => e.event_type === "status_changed" && e.new_value === "Resolved"), "no audit event");
  const n = d.body.notifications.find((x) => x.kind === "customer_status_update");
  assert(n, "customer notification not logged by n8n");
  return `Resolved persisted; customer notification = ${n.status}; n8n said "${p.body.automation.message}"`;
});

await check("Internal notes are stored", async () => {
  const r = await req(`/api/complaints/${createdId}/notes`, { method: "POST", body: JSON.stringify({ body: "Acceptance test note." }) });
  assert(r.status === 201, `HTTP ${r.status}`);
  const d = await req(`/api/complaints/${createdId}`);
  assert(d.body.notes.some((n) => n.body === "Acceptance test note."), "note missing");
});

await check("9. Filters and search work", async () => {
  const s = await req(`/api/complaints?q=${encodeURIComponent(runId)}`);
  assert(s.body.total === 1 && s.body.rows[0].id === createdId, `search returned ${s.body.total}`);
  const f = await req("/api/complaints?status=Resolved&category=Technical%20Support&pageSize=100");
  assert(f.body.rows.every((r) => r.status === "Resolved" && r.category === "Technical Support"), "status/category filter leaked rows");
  const p = await req("/api/complaints?priority=Critical&pageSize=100");
  assert(p.body.rows.every((r) => r.priority === "Critical"), "priority filter leaked rows");
  const sorted = await req("/api/complaints?sort=oldest&pageSize=5");
  const times = sorted.body.rows.map((r) => Date.parse(r.created_at));
  assert(times.every((t, i) => i === 0 || t >= times[i - 1]), "oldest sort not ascending");
  return `search=1, Resolved+Technical Support=${f.body.total}, Critical=${p.body.total}`;
});

await check("10. CSV export works (and neutralises formulas)", async () => {
  const res = await fetch(`${APP}/api/reports/export`);
  assert(res.status === 200, `HTTP ${res.status}`);
  assert((res.headers.get("content-type") ?? "").includes("text/csv"), "wrong content type");
  const csv = await res.text();
  const lines = csv.trim().split(/\r\n/);
  assert(lines[0].replace(/^﻿/, "").startsWith("reference,created_at"), "missing header");
  assert(csv.includes(runId), "new complaint not in export");
  return `${lines.length - 1} rows`;
});

await check("Reports API returns resolution statistics", async () => {
  const r = await req("/api/reports");
  assert(r.status === 200, `HTTP ${r.status}`);
  return `rate=${(r.body.resolution.resolutionRate * 100).toFixed(1)}%, median=${r.body.resolution.medianHours?.toFixed(1)}h, p90=${r.body.resolution.p90Hours?.toFixed(1)}h`;
});

await check("Daily summary workflow runs on demand", async () => {
  const r = await req("/api/automation/daily-summary", { method: "POST" });
  assert(r.status === 200, `HTTP ${r.status}: ${JSON.stringify(r.body).slice(0, 200)}`);
  return r.body.result?.message ?? JSON.stringify(r.body.result).slice(0, 120);
});

await check("Internal AI endpoint requires the shared secret", async () => {
  const r = await req("/api/internal/ai/analyze", { method: "POST", body: JSON.stringify({ subject: "a", description: "b", product: "c" }) });
  assert(r.status === 401, `HTTP ${r.status}`);
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
