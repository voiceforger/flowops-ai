import "server-only";
import { getConfig } from "../config";
import { analyzeComplaint, type AnalysisResult } from "./analyze";
import type { ComplaintForAnalysis } from "./prompt";
import { PROVIDERS } from "./providers";

/** Runs the configured provider. API keys are read here, on the server, and never returned. */
export function runConfiguredAnalysis(c: ComplaintForAnalysis): Promise<AnalysisResult> {
  const { ai } = getConfig();
  return analyzeComplaint(c, { provider: ai.provider, apiKey: ai.apiKey, model: ai.model, timeoutMs: ai.timeoutMs }, PROVIDERS);
}
