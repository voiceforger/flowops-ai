import { CATEGORIES, DEFAULT_DEPARTMENT, DEPARTMENTS, PRIORITIES, SENTIMENTS, aiAnalysisSchema, type AiAnalysis, type AnalysisMode } from "../domain";
import { demoAnalysis } from "./demo";
import type { ComplaintForAnalysis } from "./prompt";
import type { ProviderCall } from "./providers";

export type AnalysisResult = {
  mode: AnalysisMode;
  provider: string;
  model: string | null;
  analysis: AiAnalysis;
  requires_manual_review: boolean;
  error: string | null;
  latency_ms: number;
  raw: unknown;
};

export type AnalyzerSettings = {
  provider: "openai" | "gemini" | "groq" | "demo";
  apiKey: string;
  model: string;
  timeoutMs: number;
};

/** Pull a JSON object out of model text (handles ```json fences and leading prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1));
    throw new Error("No JSON object found in model output");
  }
}

function matchEnum<T extends readonly string[]>(values: T, v: unknown): T[number] | unknown {
  if (typeof v !== "string") return v;
  const hit = values.find((x) => x.toLowerCase() === v.trim().toLowerCase());
  return hit ?? v;
}

/** Light normalisation before strict validation: tolerate case differences and common key aliases. */
export function normalizeAnalysis(input: unknown): unknown {
  if (!input || typeof input !== "object" || Array.isArray(input)) return input;
  const o = input as Record<string, unknown>;
  const esc = o.escalation_recommended ?? o.human_escalation ?? o.escalate;
  return {
    category: matchEnum(CATEGORIES, o.category),
    priority: matchEnum(PRIORITIES, o.priority),
    sentiment: matchEnum(SENTIMENTS, o.sentiment),
    summary: o.summary,
    suggested_department: matchEnum(DEPARTMENTS, o.suggested_department ?? o.department),
    suggested_next_action: o.suggested_next_action ?? o.suggested_action ?? o.next_action,
    escalation_recommended: typeof esc === "string" ? ["true", "yes"].includes(esc.toLowerCase()) : esc,
  };
}

/**
 * Responsible-AI guard: the AI recommends, staff decide. If the suggested action reads like a
 * commitment to pay or compensate, rephrase it as requiring approval.
 */
export function enforceRecommendationOnly(a: AiAnalysis): AiAnalysis {
  const money = /\b(refund|reimburs\w*|compensat\w*|credit (the|their)|issue a credit|waive\w*|free of charge)\b/i;
  if (money.test(a.suggested_next_action) && !/approv/i.test(a.suggested_next_action)) {
    return { ...a, suggested_next_action: `${a.suggested_next_action.replace(/\.?\s*$/, "")} (requires manager approval).`.slice(0, 500) };
  }
  return a;
}

export function fallbackAnalysis(c: ComplaintForAnalysis, reason: string): AiAnalysis {
  const summary = `${c.subject.trim()} — automatic analysis unavailable; needs manual review.`.slice(0, 300);
  return {
    category: "Other",
    priority: "Medium",
    sentiment: "Neutral",
    summary,
    suggested_department: DEFAULT_DEPARTMENT.Other,
    suggested_next_action: `Manual review required: read the complaint, set category and priority, and assign a department. (AI: ${reason})`.slice(0, 500),
    escalation_recommended: false,
  };
}

export function validateModelOutput(text: string): { ok: true; analysis: AiAnalysis; parsed: unknown } | { ok: false; error: string; parsed: unknown } {
  let parsed: unknown;
  try {
    parsed = extractJson(text);
  } catch (err) {
    return { ok: false, error: `Invalid JSON from model: ${(err as Error).message}`, parsed: text.slice(0, 2000) };
  }
  const result = aiAnalysisSchema.safeParse(normalizeAnalysis(parsed));
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
    return { ok: false, error: `Model output failed validation: ${issues}`.slice(0, 500), parsed };
  }
  return { ok: true, analysis: enforceRecommendationOnly(result.data), parsed };
}

export async function analyzeComplaint(
  complaint: ComplaintForAnalysis,
  settings: AnalyzerSettings,
  providers: Partial<Record<"openai" | "gemini" | "groq", ProviderCall>>,
): Promise<AnalysisResult> {
  const started = Date.now();

  if (settings.provider === "demo") {
    const analysis = enforceRecommendationOnly(demoAnalysis(complaint));
    return {
      mode: "demo",
      provider: "demo",
      model: "deterministic-rules-v1",
      analysis,
      requires_manual_review: false,
      error: null,
      latency_ms: Date.now() - started,
      raw: null,
    };
  }

  const call = providers[settings.provider];
  const fail = (error: string, raw: unknown = null): AnalysisResult => ({
    mode: "fallback",
    provider: settings.provider,
    model: settings.model,
    analysis: fallbackAnalysis(complaint, error.slice(0, 120)),
    requires_manual_review: true,
    error,
    latency_ms: Date.now() - started,
    raw,
  });

  if (!call) return fail(`Provider "${settings.provider}" is not available`);

  let text: string;
  try {
    text = await call({ apiKey: settings.apiKey, model: settings.model, timeoutMs: settings.timeoutMs, complaint });
  } catch (err) {
    return fail(`AI request failed: ${(err as Error).message}`.slice(0, 500));
  }

  const v = validateModelOutput(text);
  if (!v.ok) return fail(v.error, v.parsed);

  return {
    mode: "live",
    provider: settings.provider,
    model: settings.model,
    analysis: v.analysis,
    requires_manual_review: false,
    error: null,
    latency_ms: Date.now() - started,
    raw: v.parsed,
  };
}
