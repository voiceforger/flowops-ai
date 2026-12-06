import "server-only";
import { runConfiguredAnalysis } from "./ai/service";
import { getConfig } from "./config";
import type { ComplaintInput } from "./domain";
import { N8nUnavailableError, postN8nWebhook } from "./n8n";
import { WORKFLOWS, logAutomationEvent, logNotification } from "./repo/automation";
import { findByIdempotencyKey, findRecentDuplicate, saveComplaintWithAnalysis } from "./repo/complaints";

export type IntakeOutcome =
  | {
      ok: true;
      complaintId: string;
      reference: string;
      duplicate: boolean;
      processedVia: "n8n" | "direct";
      notice: string | null;
    }
  | { ok: false; status: number; error: string; fields?: Record<string, string> };

/**
 * Complaint intake.
 * 1. Duplicate protection (idempotency key, then identical content within 10 minutes).
 * 2. Normal path: n8n webhook → AI analysis → PostgreSQL → notification → response.
 * 3. If n8n is unreachable/failing and N8N_FALLBACK_TO_DIRECT=true, the app runs the same steps
 *    itself and records why. It never fabricates a notification as sent.
 */
export async function submitComplaint(input: ComplaintInput, idempotencyKey: string): Promise<IntakeOutcome> {
  const cfg = getConfig();

  const byKey = await findByIdempotencyKey(idempotencyKey);
  if (byKey) return dup(byKey, "This submission was already received.");
  const byContent = await findRecentDuplicate(input.customer_email, input.subject, input.description);
  if (byContent) return dup(byContent, "An identical complaint was submitted in the last 10 minutes, so it was not stored twice.");

  let reasonForDirect = "n8n integration is disabled (N8N_ENABLED=false).";

  if (cfg.n8n.enabled) {
    try {
      const res = await postN8nWebhook(cfg.n8n.intakePath, { ...input, idempotency_key: idempotencyKey });
      const d = res.data;
      if ((res.status === 200 || res.status === 201) && typeof d.complaint_id === "string") {
        return {
          ok: true,
          complaintId: d.complaint_id,
          reference: String(d.reference ?? ""),
          duplicate: d.duplicate === true,
          processedVia: "n8n",
          notice: d.duplicate === true ? "This submission was already received." : null,
        };
      }
      if (res.status === 422) {
        return { ok: false, status: 422, error: String(d.error ?? "Validation failed in the automation workflow."), fields: d.fields as Record<string, string> };
      }
      reasonForDirect =
        res.status === 401 || res.status === 403
          ? `n8n rejected the shared secret (HTTP ${res.status}). Check FLOWOPS_INTERNAL_SECRET in both services.`
          : res.status === 404
            ? "n8n intake webhook not found (HTTP 404). Is the workflow imported and active?"
            : `n8n intake workflow returned HTTP ${res.status}: ${String(d.error ?? d.message ?? d.raw ?? "no details").slice(0, 200)}`;
    } catch (err) {
      if (!(err instanceof N8nUnavailableError)) throw err;
      reasonForDirect = err.message;
    }

    await logAutomationEvent({
      workflow: WORKFLOWS.intake,
      level: "error",
      event: "n8n_unavailable",
      message: `${reasonForDirect}${cfg.n8n.fallbackToDirect ? " Falling back to direct processing." : ""}`,
    });

    // A workflow that failed after a timeout may still have stored the record; check before redoing work.
    const late = await findByIdempotencyKey(idempotencyKey);
    if (late) {
      return { ok: true, complaintId: late.id, reference: late.reference, duplicate: false, processedVia: "n8n", notice: "Stored by the automation workflow after a delay." };
    }

    if (!cfg.n8n.fallbackToDirect) {
      return { ok: false, status: 503, error: "The automation service is unavailable. Your complaint was not saved; please try again shortly." };
    }
  }

  // ---- Direct processing (same steps as the n8n workflow) ----
  const result = await runConfiguredAnalysis(input);
  const saved = await saveComplaintWithAnalysis({
    ...input,
    idempotency_key: idempotencyKey,
    processed_via: "direct",
    requires_manual_review: result.requires_manual_review,
    analysis: {
      mode: result.mode,
      provider: result.provider,
      model: result.model,
      ...result.analysis,
      error: result.error,
      latency_ms: result.latency_ms,
      raw: result.raw,
    },
  });

  if (saved.created) {
    await logNotification({
      complaintId: saved.id,
      kind: "ops_new_complaint",
      recipient: cfg.smtp.opsEmail || null,
      subject: `[FlowOps] New ${result.analysis.priority} complaint ${saved.reference}`,
      status: "pending",
      reason: `Not sent: processed without n8n (${reasonForDirect.slice(0, 160)}). Email is only sent by the n8n workflow.`,
      workflow: WORKFLOWS.app,
    });
    await logAutomationEvent({
      workflow: WORKFLOWS.app,
      level: result.mode === "fallback" ? "warning" : "info",
      event: "complaint_processed_direct",
      message: `Complaint ${saved.reference} processed by the app directly (analysis: ${result.mode}).${result.error ? ` AI error: ${result.error}` : ""}`,
      complaintId: saved.id,
    });
  }

  return {
    ok: true,
    complaintId: saved.id,
    reference: saved.reference,
    duplicate: !saved.created,
    processedVia: "direct",
    notice: cfg.n8n.enabled ? "Saved, but the automation service was unavailable, so it was processed directly and no email was sent." : null,
  };
}

function dup(row: { id: string; reference: string }, notice: string | null, via: "n8n" | "direct" = "direct"): IntakeOutcome {
  return { ok: true, complaintId: row.id, reference: row.reference, duplicate: true, processedVia: via, notice };
}
