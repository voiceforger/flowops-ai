"use client";

import clsx from "clsx";
import { AlertTriangle, CheckCircle2, CircleDashed, Play, RefreshCw, XCircle } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { LevelBadge, NotificationStatusBadge } from "@/components/badges";
import { useToast } from "@/components/toast";
import { Button, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import type { AutomationEventRow, NotificationRow } from "@/lib/domain";
import { formatDateTime, relativeTime } from "@/lib/format";
import { apiFetch, useApi } from "@/lib/use-api";

type HealthState = "ok" | "degraded" | "down" | "not_configured";
type Overview = {
  health: { overall: HealthState; components: Array<{ name: string; state: HealthState; detail: string; latencyMs?: number }>; checkedAt: string };
  workflows: Array<{ name: string; info: number; warning: number; error: number; lastEventAt: string | null }>;
  events: AutomationEventRow[];
  notifications: NotificationRow[];
  notificationCounts: Record<string, number>;
};

const STATE = {
  ok: { icon: CheckCircle2, cls: "text-emerald-600", label: "Healthy" },
  degraded: { icon: AlertTriangle, cls: "text-amber-600", label: "Degraded" },
  down: { icon: XCircle, cls: "text-red-600", label: "Down" },
  not_configured: { icon: CircleDashed, cls: "text-ink-muted", label: "Not configured" },
} as const;

const WORKFLOW_INFO: Record<string, string> = {
  complaint_intake_and_ai_analysis: "Webhook → validate → AI analysis → PostgreSQL → ops email → response",
  complaint_status_notification: "Status change → load complaint → customer email (Waiting/Resolved/Closed)",
  daily_operations_summary: "Every day 08:00 (or Run now) → 24h stats → ops summary email",
  app: "Direct processing when n8n is unavailable (fallback path)",
};

export function AutomationView() {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Overview>("/api/automation");
  const [running, setRunning] = useState(false);
  const [tab, setTab] = useState<"events" | "notifications">("events");

  const runSummary = async () => {
    setRunning(true);
    try {
      const r = await apiFetch<{ result: { message?: string } }>("/api/automation/daily-summary", { method: "POST" });
      toast({ tone: "success", title: "Daily summary workflow ran", description: r.result?.message });
      reload();
    } catch (e) {
      toast({ tone: "error", title: "Daily summary did not run", description: (e as Error).message });
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Automation status"
        description="Live health of the services FlowOps depends on, plus the workflow execution and notification logs stored in PostgreSQL."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={runSummary} loading={running} icon={<Play className="size-3.5" aria-hidden />}>
              Run daily summary now
            </Button>
            <Button variant="secondary" size="sm" onClick={reload} loading={loading && Boolean(data)} icon={<RefreshCw className="size-3.5" aria-hidden />}>
              Refresh
            </Button>
          </>
        }
      />

      {error && !data ? (
        <Card>
          <ErrorState message={error} onRetry={reload} />
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {!data
              ? Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28" />)
              : data.health.components.map((c) => {
                  const s = STATE[c.state];
                  const Icon = s.icon;
                  return (
                    <Card key={c.name}>
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold text-ink">{c.name}</p>
                        <span className={clsx("inline-flex items-center gap-1 text-xs font-medium", s.cls)}>
                          <Icon className="size-4" aria-hidden />
                          {s.label}
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{c.detail}</p>
                      {c.latencyMs !== undefined && <p className="tabular mt-1 text-xs text-ink-muted">{c.latencyMs} ms</p>}
                    </Card>
                  );
                })}
          </div>

          <Card padded={false}>
            <div className="p-5 pb-3">
              <CardHeader title="Workflows" description="Events recorded in the last 7 days" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-y border-border text-xs text-ink-muted">
                    <th className="px-5 py-2.5 font-medium">Workflow</th>
                    <th className="px-4 py-2.5 text-right font-medium">Info</th>
                    <th className="px-4 py-2.5 text-right font-medium">Warnings</th>
                    <th className="px-4 py-2.5 text-right font-medium">Errors</th>
                    <th className="px-5 py-2.5 text-right font-medium">Last event</th>
                  </tr>
                </thead>
                <tbody>
                  {!data ? (
                    <tr>
                      <td colSpan={5} className="p-5">
                        <Skeleton className="h-24 w-full" />
                      </td>
                    </tr>
                  ) : (
                    data.workflows.map((w) => (
                      <tr key={w.name} className="border-b border-border/70 last:border-0">
                        <td className="px-5 py-3">
                          <p className="font-mono text-xs font-medium text-ink">{w.name}</p>
                          <p className="mt-0.5 text-xs text-ink-muted">{WORKFLOW_INFO[w.name]}</p>
                        </td>
                        <td className="tabular px-4 py-3 text-right">{w.info}</td>
                        <td className={clsx("tabular px-4 py-3 text-right", w.warning > 0 && "font-medium text-amber-700")}>{w.warning}</td>
                        <td className={clsx("tabular px-4 py-3 text-right", w.error > 0 && "font-medium text-red-700")}>{w.error}</td>
                        <td className="whitespace-nowrap px-5 py-3 text-right text-xs text-ink-muted">{w.lastEventAt ? relativeTime(w.lastEventAt) : "No events"}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card padded={false}>
            <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 pt-4">
              {(["events", "notifications"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={clsx("-mb-px border-b-2 px-1 pb-3 text-sm font-medium", tab === t ? "border-accent text-ink" : "border-transparent text-ink-muted hover:text-ink")}
                  aria-pressed={tab === t}
                >
                  {t === "events" ? "Execution log" : "Notification log"}
                </button>
              ))}
              {data && tab === "notifications" && (
                <span className="mb-3 ml-auto text-xs text-ink-muted">
                  {(["sent", "pending", "failed"] as const).map((s) => `${data.notificationCounts[s] ?? 0} ${s}`).join(" · ")}
                </span>
              )}
            </div>
            {!data ? (
              <div className="p-5">
                <Skeleton className="h-40 w-full" />
              </div>
            ) : tab === "events" ? (
              data.events.length === 0 ? (
                <EmptyState title="No workflow events yet" description="Events appear here when n8n workflows or the app's fallback path run." />
              ) : (
                <ul className="divide-y divide-border">
                  {data.events.map((e) => (
                    <li key={e.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:gap-4">
                      <div className="flex shrink-0 items-center gap-2 sm:w-44">
                        <LevelBadge level={e.level} />
                        <span className="text-xs text-ink-muted" title={formatDateTime(e.created_at)}>{relativeTime(e.created_at)}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm text-ink">{e.message}</p>
                        <p className="mt-0.5 text-xs text-ink-muted">
                          <span className="font-mono">{e.workflow}</span> · {e.event}
                          {e.reference && e.complaint_id && (
                            <>
                              {" · "}
                              <Link href={`/complaints/${e.complaint_id}`} className="font-mono text-accent hover:underline">{e.reference}</Link>
                            </>
                          )}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            ) : data.notifications.length === 0 ? (
              <EmptyState title="No notifications logged" />
            ) : (
              <ul className="divide-y divide-border">
                {data.notifications.map((n) => (
                  <li key={n.id} className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-start sm:gap-4">
                    <div className="flex shrink-0 items-center gap-2 sm:w-44">
                      <NotificationStatusBadge status={n.status} />
                      <span className="text-xs text-ink-muted" title={formatDateTime(n.created_at)}>{relativeTime(n.created_at)}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-ink">{n.subject}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">
                        {n.recipient ? `To ${n.recipient} · ` : ""}
                        <span className="font-mono">{n.workflow}</span>
                        {n.reference && n.complaint_id && (
                          <>
                            {" · "}
                            <Link href={`/complaints/${n.complaint_id}`} className="font-mono text-accent hover:underline">{n.reference}</Link>
                          </>
                        )}
                      </p>
                      {n.reason && <p className="mt-0.5 text-xs text-ink-muted">{n.reason}</p>}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {data && <p className="text-xs text-ink-muted">Health checked {formatDateTime(data.health.checkedAt)}.</p>}
        </div>
      )}
    </>
  );
}
