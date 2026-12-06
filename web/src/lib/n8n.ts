import "server-only";
import { getConfig } from "./config";

export class N8nUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "N8nUnavailableError";
  }
}

export type WebhookResult = { status: number; data: Record<string, unknown> };

/** POSTs to an n8n production webhook with the shared secret header. Throws only for network/timeouts. */
export async function postN8nWebhook(path: string, body: unknown, timeoutMs?: number): Promise<WebhookResult> {
  const { n8n, internalSecret } = getConfig();
  const url = `${n8n.baseUrl}/webhook/${path.replace(/^\/+/, "")}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-flowops-secret": internalSecret },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs ?? n8n.timeoutMs),
      cache: "no-store",
    });
  } catch (err) {
    const name = (err as Error).name;
    if (name === "TimeoutError" || name === "AbortError") throw new N8nUnavailableError(`n8n did not respond within ${timeoutMs ?? n8n.timeoutMs} ms`);
    const cause = (err as { cause?: { code?: string } }).cause?.code;
    throw new N8nUnavailableError(`n8n is unreachable at ${n8n.baseUrl}${cause ? ` (${cause})` : ""}`);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  return { status: res.status, data };
}
