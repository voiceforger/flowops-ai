import "server-only";

/**
 * Server-side configuration. Everything is read from environment variables at request time,
 * so the same build works in Docker and locally. Secrets never leave this module except
 * where a server-side call needs them; `publicConfigSummary()` is what the UI may see.
 */

export type AiProviderName = "openai" | "gemini" | "groq" | "demo";

const env = (name: string, fallback = ""): string => (process.env[name] ?? fallback).trim();
const bool = (name: string, fallback: boolean): boolean => {
  const v = env(name);
  if (!v) return fallback;
  return ["1", "true", "yes", "on"].includes(v.toLowerCase());
};
const int = (name: string, fallback: number): number => {
  const n = Number.parseInt(env(name), 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

const PROVIDER_KEYS: Record<Exclude<AiProviderName, "demo">, { key: string; model: string; defaultModel: string }> = {
  openai: { key: "OPENAI_API_KEY", model: "OPENAI_MODEL", defaultModel: "gpt-5-mini" },
  gemini: { key: "GEMINI_API_KEY", model: "GEMINI_MODEL", defaultModel: "gemini-2.5-flash" },
  groq: { key: "GROQ_API_KEY", model: "GROQ_MODEL", defaultModel: "llama-3.3-70b-versatile" },
};

export function getConfig() {
  const requested = env("AI_PROVIDER", "demo").toLowerCase() as AiProviderName;
  const validRequested: AiProviderName = ["openai", "gemini", "groq", "demo"].includes(requested) ? requested : "demo";

  let provider: AiProviderName = validRequested;
  let apiKey = "";
  let model = "deterministic-rules-v1";
  let providerWarning: string | null = null;

  if (validRequested !== "demo") {
    const spec = PROVIDER_KEYS[validRequested];
    apiKey = env(spec.key);
    model = env(spec.model, spec.defaultModel) || spec.defaultModel;
    if (!apiKey) {
      providerWarning = `AI_PROVIDER is "${validRequested}" but ${spec.key} is not set. Using demo analysis instead.`;
      provider = "demo";
      model = "deterministic-rules-v1";
    }
  } else if (requested !== "demo") {
    providerWarning = `Unknown AI_PROVIDER "${requested}". Using demo analysis.`;
  }

  return {
    databaseUrl: env("DATABASE_URL"),
    internalSecret: env("FLOWOPS_INTERNAL_SECRET"),
    ai: {
      requested: validRequested,
      provider,
      apiKey,
      model,
      timeoutMs: int("AI_TIMEOUT_MS", 20000),
      warning: providerWarning,
    },
    n8n: {
      enabled: bool("N8N_ENABLED", true),
      baseUrl: env("N8N_BASE_URL", "http://localhost:5680").replace(/\/+$/, ""),
      intakePath: env("N8N_INTAKE_WEBHOOK_PATH", "flowops/complaint-intake"),
      statusPath: env("N8N_STATUS_WEBHOOK_PATH", "flowops/status-changed"),
      summaryPath: env("N8N_SUMMARY_WEBHOOK_PATH", "flowops/daily-summary"),
      timeoutMs: int("N8N_TIMEOUT_MS", 45000),
      fallbackToDirect: bool("N8N_FALLBACK_TO_DIRECT", true),
      editorUrl: env("N8N_EDITOR_URL", "http://localhost:5680"),
    },
    smtp: {
      host: env("SMTP_HOST"),
      port: int("SMTP_PORT", 587),
      opsEmail: env("OPS_NOTIFICATION_EMAIL"),
    },
    rateLimitPerMinute: int("RATE_LIMIT_PER_MINUTE", 10),
    staffName: env("STAFF_DISPLAY_NAME", "Operations Staff"),
  };
}

export type AppConfig = ReturnType<typeof getConfig>;

/** Configuration safe to show in the UI. No secret values, only whether they are set. */
export function publicConfigSummary() {
  const c = getConfig();
  return {
    ai: {
      requestedProvider: c.ai.requested,
      effectiveProvider: c.ai.provider,
      model: c.ai.model,
      timeoutMs: c.ai.timeoutMs,
      warning: c.ai.warning,
      keys: {
        OPENAI_API_KEY: Boolean(env("OPENAI_API_KEY")),
        GEMINI_API_KEY: Boolean(env("GEMINI_API_KEY")),
        GROQ_API_KEY: Boolean(env("GROQ_API_KEY")),
      },
    },
    n8n: {
      enabled: c.n8n.enabled,
      baseUrl: c.n8n.baseUrl,
      editorUrl: c.n8n.editorUrl,
      intakePath: c.n8n.intakePath,
      statusPath: c.n8n.statusPath,
      summaryPath: c.n8n.summaryPath,
      fallbackToDirect: c.n8n.fallbackToDirect,
      timeoutMs: c.n8n.timeoutMs,
    },
    smtp: {
      configured: Boolean(c.smtp.host),
      host: c.smtp.host || null,
      port: c.smtp.port,
      opsEmailSet: Boolean(c.smtp.opsEmail),
    },
    security: {
      internalSecretSet: c.internalSecret.length >= 16,
      rateLimitPerMinute: c.rateLimitPerMinute,
    },
    database: { configured: Boolean(c.databaseUrl) },
  };
}
