"use client";

import { CheckCircle2, CircleDashed, ExternalLink, FlaskConical } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { AnalysisModeBadge, CategoryBadge, PriorityBadge, SentimentBadge } from "@/components/badges";
import { Banner, Button, Card, CardHeader, ErrorState, Field, Input, PageHeader, Skeleton, Textarea } from "@/components/ui";
import type { AiAnalysis, AnalysisMode } from "@/lib/domain";
import { apiFetch, useApi } from "@/lib/use-api";

type Settings = {
  ai: { requestedProvider: string; effectiveProvider: string; model: string; timeoutMs: number; warning: string | null; keys: Record<string, boolean> };
  n8n: { enabled: boolean; baseUrl: string; editorUrl: string; intakePath: string; statusPath: string; summaryPath: string; fallbackToDirect: boolean; timeoutMs: number };
  smtp: { configured: boolean; host: string | null; port: number; opsEmailSet: boolean };
  security: { internalSecretSet: boolean; rateLimitPerMinute: number };
  database: { configured: boolean };
};
type TestResult = { mode: AnalysisMode; provider: string; model: string | null; analysis: AiAnalysis; requires_manual_review: boolean; error: string | null; latency_ms: number };

function IsSet({ value, yes = "Set", no = "Not set" }: { value: boolean; yes?: string; no?: string }) {
  return value ? (
    <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-3.5" aria-hidden /> {yes}</span>
  ) : (
    <span className="inline-flex items-center gap-1 text-ink-muted"><CircleDashed className="size-3.5" aria-hidden /> {no}</span>
  );
}

function Rows({ rows }: { rows: Array<[string, ReactNode]> }) {
  return (
    <dl className="divide-y divide-border text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between gap-4 py-2.5">
          <dt className="min-w-0 flex-1 text-ink-secondary">{k}</dt>
          <dd className="max-w-[60%] text-right text-ink [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const code = (s: string) => <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-xs">{s}</code>;

export function SettingsView() {
  const { data, error, reload } = useApi<Settings>("/api/settings");
  const [test, setTest] = useState({ product: "Managed Wi-Fi for Business", subject: "Internet down at our office", description: "Our whole office has had no internet since this morning. We have restarted the router twice. This is urgent, we cannot take customer orders." });
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const runTest = async (e: FormEvent) => {
    e.preventDefault();
    setTesting(true);
    setTestError(null);
    try {
      setResult(await apiFetch<TestResult>("/api/ai/test", { method: "POST", body: JSON.stringify(test) }));
    } catch (err) {
      setTestError((err as Error).message);
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <PageHeader title="Settings" description="Effective configuration read from server-side environment variables. Secret values are never sent to the browser — only whether they are set." />
      {error && !data ? (
        <Card><ErrorState message={error} onRetry={reload} /></Card>
      ) : !data ? (
        <div className="grid gap-5 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-56" />)}
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          {data.ai.warning && <Banner tone="warning" title="AI configuration">{data.ai.warning}</Banner>}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card>
              <CardHeader title="AI provider" description="Set AI_PROVIDER and the matching key in .env, then restart the app." />
              <Rows
                rows={[
                  ["Requested provider", code(data.ai.requestedProvider)],
                  ["Effective provider", data.ai.effectiveProvider === "demo" ? <span key="d" className="inline-flex items-center gap-1 text-violet-700"><FlaskConical className="size-3.5" aria-hidden /> Demo mode</span> : code(data.ai.effectiveProvider)],
                  ["Model", code(data.ai.model)],
                  ["Timeout", `${data.ai.timeoutMs / 1000} s`],
                  ["OPENAI_API_KEY", <IsSet key="o" value={data.ai.keys.OPENAI_API_KEY} />],
                  ["GEMINI_API_KEY", <IsSet key="g" value={data.ai.keys.GEMINI_API_KEY} />],
                  ["GROQ_API_KEY", <IsSet key="q" value={data.ai.keys.GROQ_API_KEY} />],
                ]}
              />
            </Card>
            <Card>
              <CardHeader
                title="n8n automation"
                actions={
                  <a href={data.n8n.editorUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline">
                    Open n8n <ExternalLink className="size-3" aria-hidden />
                  </a>
                }
              />
              <Rows
                rows={[
                  ["Integration", <IsSet key="e" value={data.n8n.enabled} yes="Enabled" no="Disabled" />],
                  ["Base URL (from the app)", code(data.n8n.baseUrl)],
                  ["Intake webhook", code(`/webhook/${data.n8n.intakePath}`)],
                  ["Status webhook", code(`/webhook/${data.n8n.statusPath}`)],
                  ["Summary webhook", code(`/webhook/${data.n8n.summaryPath}`)],
                  ["Fallback to direct processing", <IsSet key="f" value={data.n8n.fallbackToDirect} yes="On" no="Off" />],
                  ["Webhook timeout", `${data.n8n.timeoutMs / 1000} s`],
                ]}
              />
            </Card>
            <Card>
              <CardHeader title="Email (SMTP)" description="Email is sent by n8n. Without SMTP, notifications are logged as pending — never as sent." />
              <Rows
                rows={[
                  ["SMTP", <IsSet key="s" value={data.smtp.configured} yes="Configured" no="Not configured" />],
                  ["Host", data.smtp.host ? code(`${data.smtp.host}:${data.smtp.port}`) : "—"],
                  ["OPS_NOTIFICATION_EMAIL", <IsSet key="o" value={data.smtp.opsEmailSet} />],
                ]}
              />
            </Card>
            <Card>
              <CardHeader title="Security & reliability" />
              <Rows
                rows={[
                  ["FLOWOPS_INTERNAL_SECRET (≥16 chars)", <IsSet key="i" value={data.security.internalSecretSet} />],
                  ["Submission rate limit", `${data.security.rateLimitPerMinute} per minute per IP`],
                  ["Duplicate protection", "Idempotency key + 10-minute content check"],
                  ["Database", <IsSet key="d" value={data.database.configured} yes="DATABASE_URL set" />],
                ]}
              />
            </Card>
          </div>

          <Card>
            <CardHeader title="Test AI analysis" description="Runs the configured provider on sample text. Nothing is stored. Use synthetic text only." />
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <form onSubmit={runTest} className="flex flex-col gap-3">
                <Field label="Product or service" htmlFor="t-product">
                  <Input id="t-product" value={test.product} onChange={(e) => setTest({ ...test, product: e.target.value })} />
                </Field>
                <Field label="Subject" htmlFor="t-subject">
                  <Input id="t-subject" value={test.subject} onChange={(e) => setTest({ ...test, subject: e.target.value })} />
                </Field>
                <Field label="Description" htmlFor="t-description">
                  <Textarea id="t-description" rows={4} value={test.description} onChange={(e) => setTest({ ...test, description: e.target.value })} />
                </Field>
                <div>
                  <Button type="submit" loading={testing}>Run analysis</Button>
                </div>
              </form>
              <div className="rounded-lg border border-border bg-surface-muted p-4">
                {testError ? (
                  <p className="text-sm text-red-700" role="alert">{testError}</p>
                ) : !result ? (
                  <p className="text-sm text-ink-muted">The structured result will appear here.</p>
                ) : (
                  <div className="flex flex-col gap-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-ink-muted">{result.provider}{result.model ? ` · ${result.model}` : ""} · {result.latency_ms} ms</span>
                      <AnalysisModeBadge mode={result.mode} />
                    </div>
                    {result.error && <Banner tone="warning" title="Fallback used">{result.error}</Banner>}
                    <p className="text-ink">{result.analysis.summary}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <CategoryBadge category={result.analysis.category} />
                      <PriorityBadge priority={result.analysis.priority} />
                      <SentimentBadge sentiment={result.analysis.sentiment} />
                    </div>
                    <p><span className="text-ink-muted">Department:</span> {result.analysis.suggested_department}</p>
                    <p><span className="text-ink-muted">Next action:</span> {result.analysis.suggested_next_action}</p>
                    <p><span className="text-ink-muted">Escalation:</span> {result.analysis.escalation_recommended ? "Recommended" : "Not needed"}</p>
                    <details>
                      <summary className="cursor-pointer text-xs text-ink-muted">Raw JSON</summary>
                      <pre className="mt-2 overflow-x-auto rounded bg-surface p-2 text-xs">{JSON.stringify(result.analysis, null, 2)}</pre>
                    </details>
                  </div>
                )}
              </div>
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
