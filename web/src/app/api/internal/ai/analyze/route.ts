import { z } from "zod";
import { runConfiguredAnalysis } from "@/lib/ai/service";
import { BadRequestError, errorResponse, handleRouteError, hasValidInternalSecret, json, readJson, validationError } from "@/lib/http";

const schema = z.object({
  subject: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  product: z.string().trim().min(1).max(120),
});

/**
 * Internal endpoint called by the n8n intake workflow (header x-flowops-secret).
 * Provider API keys stay in the app; n8n receives only the validated result.
 * Always returns 200 with mode "live" | "demo" | "fallback" unless the request itself is invalid.
 */
export async function POST(req: Request) {
  if (!hasValidInternalSecret(req)) return errorResponse(401, "Unauthorized.");
  try {
    const parsed = schema.safeParse(await readJson(req));
    if (!parsed.success) return validationError(parsed.error);
    const r = await runConfiguredAnalysis(parsed.data);
    return json({
      mode: r.mode,
      provider: r.provider,
      model: r.model,
      analysis: r.analysis,
      requires_manual_review: r.requires_manual_review,
      error: r.error,
      latency_ms: r.latency_ms,
      raw: r.raw,
    });
  } catch (err) {
    if (err instanceof BadRequestError) return errorResponse(400, err.message);
    return handleRouteError(err, "POST /api/internal/ai/analyze");
  }
}
