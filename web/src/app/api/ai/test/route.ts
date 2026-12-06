import { z } from "zod";
import { runConfiguredAnalysis } from "@/lib/ai/service";
import { BadRequestError, clientIp, errorResponse, handleRouteError, json, rateLimit, readJson, tooManyRequests, validationError } from "@/lib/http";

const schema = z.object({
  subject: z.string().trim().min(3, "Subject must be at least 3 characters").max(200),
  description: z.string().trim().min(10, "Description must be at least 10 characters").max(5000),
  product: z.string().trim().min(2, "Product must be at least 2 characters").max(120),
});

/** Settings → "Test AI analysis". Runs the configured provider without storing anything. */
export async function POST(req: Request) {
  const limit = rateLimit("ai-test", clientIp(req), 6);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);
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
    });
  } catch (err) {
    if (err instanceof BadRequestError) return errorResponse(400, err.message);
    return handleRouteError(err, "POST /api/ai/test");
  }
}
