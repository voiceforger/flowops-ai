import { getConfig } from "@/lib/config";
import { clientIp, errorResponse, handleRouteError, json, rateLimit, tooManyRequests } from "@/lib/http";
import { N8nUnavailableError, postN8nWebhook } from "@/lib/n8n";

/** "Run now" for the daily_operations_summary workflow (it also runs on its own schedule). */
export async function POST(req: Request) {
  const limit = rateLimit("summary", clientIp(req), 3);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);
  const cfg = getConfig();
  if (!cfg.n8n.enabled) return errorResponse(409, "n8n is disabled (N8N_ENABLED=false), so the summary workflow cannot run.");
  try {
    const res = await postN8nWebhook(cfg.n8n.summaryPath, { triggered_by: cfg.staffName }, 20000);
    if (res.status >= 200 && res.status < 300) return json({ ok: true, result: res.data });
    return errorResponse(502, `The summary workflow returned HTTP ${res.status}. Is it imported and active in n8n?`);
  } catch (err) {
    if (err instanceof N8nUnavailableError) return errorResponse(503, err.message);
    return handleRouteError(err, "POST /api/automation/daily-summary");
  }
}
