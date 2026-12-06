"use client";

import { AlertOctagon, CheckCircle2, Clock, FolderOpen, Inbox, PlusCircle, RefreshCw, Timer } from "lucide-react";
import { ChartTable, HBarChart, PriorityChart, VolumeChart } from "@/components/charts";
import { ComplaintTable } from "@/components/complaint-table";
import { Banner, Button, ButtonLink, Card, CardHeader, EmptyState, ErrorState, PageHeader, Skeleton, StatCard } from "@/components/ui";
import type { ComplaintRow } from "@/lib/domain";
import { formatHours, shortDay } from "@/lib/format";
import { useApi } from "@/lib/use-api";

type Dashboard = {
  totals: { total: number; open: number; inProgress: number; resolved: number; highPriorityOpen: number; highPriorityTotal: number };
  resolution: { averageHours: number | null; sampleSize: number };
  manualReviewOpen: number;
  analysisModes: Record<string, number>;
  volume: Array<{ day: string; count: number }>;
  byCategory: Array<{ name: string; count: number }>;
  byPriority: Array<{ name: string; count: number }>;
  recent: ComplaintRow[];
  aiMode: { provider: string; warning: string | null };
};

export function DashboardView() {
  const { data, error, loading, reload } = useApi<Dashboard>("/api/dashboard");
  const t = data?.totals;
  const last30 = data?.volume.reduce((a, d) => a + d.count, 0) ?? 0;

  return (
    <>
      <PageHeader
        title="Operations dashboard"
        description="Live view of customer complaints, AI triage and resolution performance."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={reload} loading={loading && Boolean(data)} icon={<RefreshCw className="size-3.5" aria-hidden />}>
              Refresh
            </Button>
            <ButtonLink href="/submit" variant="primary" size="sm" icon={<PlusCircle className="size-3.5" aria-hidden />}>
              New complaint
            </ButtonLink>
          </>
        }
      />

      {error && !data ? (
        <Card>
          <ErrorState message={error} onRetry={reload} />
        </Card>
      ) : (
        <div className="flex flex-col gap-5">
          {data && (data.aiMode.provider === "demo" || data.manualReviewOpen > 0) && (
            <div className="flex flex-col gap-3">
              {data.aiMode.provider === "demo" && (
                <Banner tone="info" title="Demo AI mode is active" action={<ButtonLink href="/settings" size="sm">Configure AI</ButtonLink>}>
                  {data.aiMode.warning ?? "No AI provider key is configured, so new complaints receive deterministic demo analysis. Every record shows which mode analysed it."}
                </Banner>
              )}
              {data.manualReviewOpen > 0 && (
                <Banner tone="warning" title={`${data.manualReviewOpen} open complaint${data.manualReviewOpen === 1 ? "" : "s"} need manual review`} action={<ButtonLink href="/complaints?review=1" size="sm">Review queue</ButtonLink>}>
                  AI analysis was unavailable or invalid for these records, so safe defaults were applied.
                </Banner>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Total complaints" value={t?.total ?? 0} loading={!data} icon={<Inbox className="size-4" aria-hidden />} href="/complaints" hint={data ? `${last30} in the last 30 days` : undefined} />
            <StatCard label="Open" value={t?.open ?? 0} loading={!data} icon={<FolderOpen className="size-4" aria-hidden />} href="/complaints?status=open" hint="New, Assigned, Waiting" />
            <StatCard label="In progress" value={t?.inProgress ?? 0} loading={!data} icon={<Clock className="size-4" aria-hidden />} href="/complaints?status=In%20Progress" />
            <StatCard label="Resolved" value={t?.resolved ?? 0} loading={!data} icon={<CheckCircle2 className="size-4" aria-hidden />} href="/complaints?status=resolved" hint="Resolved + Closed" />
            <StatCard
              label="High priority (open)"
              value={t?.highPriorityOpen ?? 0}
              loading={!data}
              tone={t && t.highPriorityOpen > 0 ? "alert" : "default"}
              icon={<AlertOctagon className="size-4" aria-hidden />}
              href="/complaints?priority=urgent&status=unresolved&sort=priority"
              hint={t ? `${t.highPriorityTotal} High/Critical overall` : undefined}
            />
            <StatCard
              label="Avg. resolution time"
              value={formatHours(data?.resolution.averageHours)}
              loading={!data}
              icon={<Timer className="size-4" aria-hidden />}
              hint={data ? `Calculated from ${data.resolution.sampleSize} resolved sample record${data.resolution.sampleSize === 1 ? "" : "s"}` : undefined}
            />
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader title="Complaint volume" description="New complaints per day, last 30 days" />
              {data ? (
                <>
                  <VolumeChart data={data.volume} />
                  <ChartTable caption="Complaints per day" headers={["Day", "Complaints"]} rows={data.volume.map((d) => [shortDay(d.day), d.count])} />
                </>
              ) : (
                <Skeleton className="h-60 w-full" />
              )}
            </Card>
            <Card>
              <CardHeader title="Priority distribution" description="All complaints, Low → Critical" />
              {data ? (
                <>
                  <PriorityChart data={data.byPriority} />
                  <ChartTable caption="Complaints by priority" headers={["Priority", "Complaints"]} rows={data.byPriority.map((d) => [d.name, d.count])} />
                </>
              ) : (
                <Skeleton className="h-40 w-full" />
              )}
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <Card>
              <CardHeader title="Category distribution" description="All complaints by AI-assigned or staff-corrected category" />
              {data ? (
                <>
                  <HBarChart data={data.byCategory.map((d) => ({ name: d.name, value: d.count }))} />
                  <ChartTable caption="Complaints by category" headers={["Category", "Complaints"]} rows={data.byCategory.map((d) => [d.name, d.count])} />
                </>
              ) : (
                <Skeleton className="h-60 w-full" />
              )}
            </Card>
            <Card className="xl:col-span-2" padded={false}>
              <div className="p-5 pb-0">
                <CardHeader title="Recent complaints" description="Latest eight submissions" actions={<ButtonLink href="/complaints" size="sm" variant="ghost">View all</ButtonLink>} />
              </div>
              {!data ? (
                <div className="space-y-3 p-5">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Skeleton key={i} className="h-9 w-full" />
                  ))}
                </div>
              ) : data.recent.length === 0 ? (
                <EmptyState title="No complaints yet" description="Submit the first complaint to see it analysed and routed." action={<ButtonLink href="/submit" variant="primary" size="sm">Submit a complaint</ButtonLink>} />
              ) : (
                <ComplaintTable rows={data.recent} compact />
              )}
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
