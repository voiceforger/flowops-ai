import "server-only";
import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getConfig } from "./config";
import { DatabaseUnavailableError } from "./db";

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(data, { status, headers: { "cache-control": "no-store", ...headers } });
}

export function errorResponse(status: number, message: string, extra: Record<string, unknown> = {}) {
  return json({ error: message, ...extra }, status);
}

export function validationError(err: ZodError) {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_";
    if (!fields[key]) fields[key] = issue.message;
  }
  return errorResponse(422, "Please correct the highlighted fields.", { fields });
}

/** Converts unexpected errors into safe responses. Internal details go to the server log only. */
export function handleRouteError(err: unknown, context: string) {
  if (err instanceof ZodError) return validationError(err);
  if (err instanceof DatabaseUnavailableError) {
    console.error(`[${context}] database unavailable:`, err.message);
    return errorResponse(503, "The database is not reachable right now. Please try again shortly.");
  }
  console.error(`[${context}]`, err);
  return errorResponse(500, "Something went wrong on the server. The error has been logged.");
}

export async function readJson(req: Request, maxBytes = 64_000): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new PayloadTooLargeError();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    throw new BadRequestError("Request body must be valid JSON.");
  }
}

export class BadRequestError extends Error {}
export class PayloadTooLargeError extends Error {}

export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "local";
}

// ---------------------------------------------------------------------------
// Sliding-window rate limiter (in memory, per process). Good enough for a single app instance;
// a multi-instance deployment would move this to Redis or the database.
// ---------------------------------------------------------------------------
declare global {
  var __flowopsRate: Map<string, number[]> | undefined;
}

export function rateLimit(bucket: string, key: string, limit: number, windowMs = 60_000): { ok: boolean; retryAfter: number } {
  const store: Map<string, number[]> = (globalThis.__flowopsRate ??= new Map<string, number[]>());
  const now = Date.now();
  const id = `${bucket}:${key}`;
  const hits = (store.get(id) ?? []).filter((t) => now - t < windowMs);
  if (hits.length >= limit) {
    store.set(id, hits);
    return { ok: false, retryAfter: Math.ceil((windowMs - (now - hits[0])) / 1000) };
  }
  hits.push(now);
  store.set(id, hits);
  if (store.size > 5000) {
    for (const [k, v] of store) if (!v.some((t) => now - t < windowMs)) store.delete(k);
  }
  return { ok: true, retryAfter: 0 };
}

export function tooManyRequests(retryAfter: number) {
  return json({ error: `Too many requests. Please wait ${retryAfter} seconds and try again.` }, 429, { "retry-after": String(retryAfter) });
}

/** Constant-time check of the shared secret used between n8n and the app. */
export function hasValidInternalSecret(req: Request): boolean {
  const expected = getConfig().internalSecret;
  const given = req.headers.get("x-flowops-secret") ?? "";
  if (expected.length < 16 || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
