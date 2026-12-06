import { connection } from "next/server";
import { getConfig } from "@/lib/config";
import { complaintInputSchema, idempotencyKeySchema } from "@/lib/domain";
import { BadRequestError, PayloadTooLargeError, clientIp, errorResponse, handleRouteError, json, rateLimit, readJson, tooManyRequests, validationError } from "@/lib/http";
import { submitComplaint } from "@/lib/intake";
import { listComplaints, type ListFilters } from "@/lib/repo/complaints";

export async function GET(req: Request) {
  await connection();
  try {
    const sp = new URL(req.url).searchParams;
    const sort = sp.get("sort");
    const filters: ListFilters = {
      q: sp.get("q")?.trim().slice(0, 120) || undefined,
      status: sp.get("status") || undefined,
      category: sp.get("category") || undefined,
      priority: sp.get("priority") || undefined,
      review: sp.get("review") === "1",
      sort: sort === "oldest" || sort === "priority" || sort === "updated" ? sort : "newest",
      page: Number(sp.get("page")) || 1,
      pageSize: Number(sp.get("pageSize")) || 15,
    };
    return json(await listComplaints(filters));
  } catch (err) {
    return handleRouteError(err, "GET /api/complaints");
  }
}

export async function POST(req: Request) {
  const limit = rateLimit("submit", clientIp(req), getConfig().rateLimitPerMinute);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);

  try {
    const body = (await readJson(req)) as Record<string, unknown>;
    const key = idempotencyKeySchema.safeParse(req.headers.get("idempotency-key") ?? body.idempotency_key);
    if (!key.success) return errorResponse(400, "A valid Idempotency-Key header is required.");

    const parsed = complaintInputSchema.safeParse(body);
    if (!parsed.success) return validationError(parsed.error);

    const outcome = await submitComplaint(parsed.data, key.data);
    if (!outcome.ok) return errorResponse(outcome.status, outcome.error, outcome.fields ? { fields: outcome.fields } : {});

    return json(
      {
        id: outcome.complaintId,
        reference: outcome.reference,
        duplicate: outcome.duplicate,
        processed_via: outcome.processedVia,
        notice: outcome.notice,
      },
      outcome.duplicate ? 200 : 201,
    );
  } catch (err) {
    if (err instanceof BadRequestError) return errorResponse(400, err.message);
    if (err instanceof PayloadTooLargeError) return errorResponse(413, "Request is too large.");
    return handleRouteError(err, "POST /api/complaints");
  }
}
