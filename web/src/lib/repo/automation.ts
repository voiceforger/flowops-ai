import "server-only";
import { query } from "../db";
import type { AutomationEventRow, NotificationRow } from "../domain";

export const WORKFLOWS = {
  intake: "complaint_intake_and_ai_analysis",
  status: "complaint_status_notification",
  summary: "daily_operations_summary",
  app: "app",
} as const;

export async function logAutomationEvent(e: {
  workflow: string;
  level: "info" | "warning" | "error";
  event: string;
  message: string;
  complaintId?: string | null;
  details?: Record<string, unknown>;
}) {
  try {
    await query(
      "INSERT INTO automation_events (workflow, level, event, message, complaint_id, details) VALUES ($1, $2, $3, $4, $5, $6)",
      [e.workflow, e.level, e.event, e.message.slice(0, 1000), e.complaintId ?? null, e.details ? JSON.stringify(e.details) : null],
    );
  } catch (err) {
    // Logging must never break the request that triggered it.
    console.error("[automation] could not write automation event:", (err as Error).message, e);
  }
}

export async function logNotification(n: {
  complaintId: string | null;
  kind: "ops_new_complaint" | "customer_status_update" | "daily_summary";
  recipient: string | null;
  subject: string;
  status: "pending" | "failed" | "skipped";
  reason: string;
  workflow: string;
}) {
  // The app never sends email itself, so it can only ever log pending/failed/skipped — never "sent".
  await query(
    "INSERT INTO notifications (complaint_id, kind, recipient, subject, status, reason, workflow) VALUES ($1, $2, $3, $4, $5, $6, $7)",
    [n.complaintId, n.kind, n.recipient, n.subject, n.status, n.reason, n.workflow],
  );
}

export async function getAutomationOverview() {
  const [byWorkflow, events, notifications, notifCounts] = await Promise.all([
    query<{ workflow: string; level: string; n: string; last_at: string }>(
      `SELECT workflow, level, count(*) AS n, max(created_at) AS last_at
         FROM automation_events WHERE created_at > now() - interval '7 days' GROUP BY 1, 2`,
    ),
    query<AutomationEventRow>(
      `SELECT e.id, e.workflow, e.level, e.event, e.message, e.complaint_id, c.reference, e.created_at
         FROM automation_events e LEFT JOIN complaints c ON c.id = e.complaint_id
        ORDER BY e.created_at DESC LIMIT 60`,
    ),
    query<NotificationRow>(
      `SELECT n.id, n.complaint_id, c.reference, n.kind, n.recipient, n.subject, n.status, n.reason, n.workflow, n.created_at, n.sent_at
         FROM notifications n LEFT JOIN complaints c ON c.id = n.complaint_id
        ORDER BY n.created_at DESC LIMIT 60`,
    ),
    query<{ status: string; n: string }>("SELECT status, count(*) AS n FROM notifications GROUP BY 1"),
  ]);

  const workflows = [WORKFLOWS.intake, WORKFLOWS.status, WORKFLOWS.summary, WORKFLOWS.app].map((name) => {
    const rows = byWorkflow.filter((r) => r.workflow === name);
    const get = (lvl: string) => Number(rows.find((r) => r.level === lvl)?.n ?? 0);
    const last = rows.map((r) => r.last_at).sort().at(-1) ?? null;
    return { name, info: get("info"), warning: get("warning"), error: get("error"), lastEventAt: last };
  });

  return {
    workflows,
    events,
    notifications,
    notificationCounts: Object.fromEntries(notifCounts.map((r) => [r.status, Number(r.n)])) as Record<string, number>,
  };
}
