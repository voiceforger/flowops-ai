import { connection } from "next/server";
import { getConfig } from "@/lib/config";
import { CUSTOMER_NOTIFY_STATUSES, complaintUpdateSchema, type Status } from "@/lib/domain";
import { BadRequestError, errorResponse, handleRouteError, json, readJson, validationError } from "@/lib/http";
import { N8nUnavailableError, postN8nWebhook } from "@/lib/n8n";
import { WORKFLOWS, logAutomationEvent } from "@/lib/repo/automation";
import { getComplaintDetail, isUuid, updateComplaint } from "@/lib/repo/complaints";

export async function GET(_req: Request, ctx: RouteContext<"/api/complaints/[id]">) {
  await connection();
  try {
    const { id } = await ctx.params;
    const detail = await getComplaintDetail(id);
    if (!detail) return errorResponse(404, "Complaint not found.");
    return json(detail);
  } catch (err) {
    return handleRouteError(err, "GET /api/complaints/[id]");
  }
}

export async function PATCH(req: Request, ctx: RouteContext<"/api/complaints/[id]">) {
  try {
    const { id } = await ctx.params;
    if (!isUuid(id)) return errorResponse(404, "Complaint not found.");
    const parsed = complaintUpdateSchema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);

    const cfg = getConfig();
    const result = await updateComplaint(id, parsed.data, cfg.staffName);
    if (!result) return errorResponse(404, "Complaint not found.");

    const statusChange = result.changes.find((c) => c.field === "status");
    let automation: { triggered: boolean; message: string } = { triggered: false, message: "No status change." };

    if (statusChange) {
      automation = await notifyStatusChange(id, result.complaint.reference, statusChange.old, statusChange.new);
    }

    return json({ complaint: result.complaint, changes: result.changes, automation });
  } catch (err) {
    if (err instanceof BadRequestError) return errorResponse(400, err.message);
    return handleRouteError(err, "PATCH /api/complaints/[id]");
  }
}

/** Hands the status change to n8n. The change itself is already committed; failures are logged, not hidden. */
async function notifyStatusChange(id: string, reference: string, oldStatus: string, newStatus: string) {
  const cfg = getConfig();
  const willEmail = (CUSTOMER_NOTIFY_STATUSES as string[]).includes(newStatus as Status);
  if (!cfg.n8n.enabled) {
    if (willEmail) {
      await logAutomationEvent({
        workflow: WORKFLOWS.status,
        level: "warning",
        event: "status_notification_skipped",
        message: `${reference}: status changed to ${newStatus}, but n8n is disabled so no customer email was sent.`,
        complaintId: id,
      });
    }
    return { triggered: false, message: "n8n is disabled; no notification was sent." };
  }
  try {
    const res = await postN8nWebhook(
      cfg.n8n.statusPath,
      { complaint_id: id, old_status: oldStatus, new_status: newStatus, changed_at: new Date().toISOString() },
      8000,
    );
    if (res.status >= 200 && res.status < 300) {
      return { triggered: true, message: String(res.data.message ?? "Status notification workflow ran.") };
    }
    throw new N8nUnavailableError(`n8n status workflow returned HTTP ${res.status}`);
  } catch (err) {
    const message = (err as Error).message;
    await logAutomationEvent({
      workflow: WORKFLOWS.status,
      level: "error",
      event: "status_webhook_failed",
      message: `${reference}: status saved (${oldStatus} → ${newStatus}) but the notification workflow could not run: ${message}`,
      complaintId: id,
    });
    return { triggered: false, message: "Status saved. The notification workflow could not be reached; this has been logged." };
  }
}
