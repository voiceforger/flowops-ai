import "server-only";
import { Socket } from "node:net";
import { getConfig } from "./config";
import { query } from "./db";

export type HealthState = "ok" | "degraded" | "down" | "not_configured";
export type ComponentHealth = { name: string; state: HealthState; detail: string; latencyMs?: number };

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = Date.now();
  const r = await fn();
  return [r, Date.now() - t];
}

async function checkDatabase(): Promise<ComponentHealth> {
  try {
    const [rows, ms] = await timed(() => query<{ n: string }>("SELECT count(*) AS n FROM complaints"));
    return { name: "PostgreSQL", state: "ok", detail: `Connected · ${rows[0]?.n ?? 0} complaints stored`, latencyMs: ms };
  } catch (err) {
    const msg = (err as Error).message;
    return { name: "PostgreSQL", state: "down", detail: /relation .* does not exist/.test(msg) ? "Connected, but migrations have not been applied" : msg.slice(0, 160) };
  }
}

async function checkN8n(): Promise<ComponentHealth> {
  const { n8n } = getConfig();
  if (!n8n.enabled) return { name: "n8n", state: "not_configured", detail: "Disabled (N8N_ENABLED=false). Complaints are processed directly by the app." };
  try {
    const [res, ms] = await timed(() => fetch(`${n8n.baseUrl}/healthz`, { signal: AbortSignal.timeout(4000), cache: "no-store" }));
    if (!res.ok) return { name: "n8n", state: "degraded", detail: `Health endpoint returned HTTP ${res.status}`, latencyMs: ms };
    return { name: "n8n", state: "ok", detail: `Reachable at ${n8n.baseUrl}`, latencyMs: ms };
  } catch {
    return {
      name: "n8n",
      state: "down",
      detail: `Not reachable at ${n8n.baseUrl}.${n8n.fallbackToDirect ? " Submissions fall back to direct processing." : ""}`,
    };
  }
}

function checkAi(): ComponentHealth {
  const { ai } = getConfig();
  if (ai.provider === "demo") {
    return { name: "AI provider", state: ai.warning ? "degraded" : "not_configured", detail: ai.warning ?? "Demo mode: deterministic analysis, no API key needed." };
  }
  return { name: "AI provider", state: "ok", detail: `${ai.provider} · ${ai.model} (key set; use Settings → Test AI analysis to verify)` };
}

/** SMTP: we only test that the server accepts a TCP connection. Delivery is confirmed per message by n8n. */
async function checkSmtp(): Promise<ComponentHealth> {
  const { smtp } = getConfig();
  if (!smtp.host) return { name: "SMTP", state: "not_configured", detail: "Not configured. Notifications are logged as pending, never as sent." };
  const ok = await new Promise<boolean>((resolve) => {
    const s = new Socket();
    const done = (v: boolean) => {
      s.destroy();
      resolve(v);
    };
    s.setTimeout(3000);
    s.once("connect", () => done(true));
    s.once("timeout", () => done(false));
    s.once("error", () => done(false));
    s.connect(smtp.port, smtp.host);
  });
  return ok
    ? { name: "SMTP", state: "ok", detail: `${smtp.host}:${smtp.port} accepts connections (credentials verified only when n8n sends)` }
    : { name: "SMTP", state: "down", detail: `${smtp.host}:${smtp.port} is not reachable from the app` };
}

export async function getHealth() {
  const components = await Promise.all([checkDatabase(), checkN8n(), Promise.resolve(checkAi()), checkSmtp()]);
  const overall: HealthState = components.some((c) => c.name === "PostgreSQL" && c.state === "down")
    ? "down"
    : components.some((c) => c.state === "down" || c.state === "degraded")
      ? "degraded"
      : "ok";
  return { overall, components, checkedAt: new Date().toISOString() };
}
