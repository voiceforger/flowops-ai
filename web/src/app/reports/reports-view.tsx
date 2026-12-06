"use client";

import clsx from "clsx";
import { Download } from "lucide-react";
import { useState } from "react";
import { ChartTable, HBarChart, PriorityChart, ResolutionByCategoryChart, VolumeChart } from "@/components/charts";
import { Card, CardHeader, EmptyState, ErrorState, Input, PageHeader, Skeleton, StatCard } from "@/components/ui";
import { formatHours, formatPercent, shortDay, todayIso } from "@/lib/format";
import { useApi } from "@/lib/use-api";

type Reports = {
  range: { from: string; to: string };
  total: number;
  volume: Array<{ day: string; count: number }>;
  byCategory: Array<{ name: string; count: number }>;
  byPriority: Array<{ name: string; count: number }>;
  byStatus: Array<{ name: string; count: number }>;
  resolution: {
    resolved: number;
    resolutionRate: number | null;
    sampleSize: number;
    averageHours: number | null;
    medianHours: number | null;
    p90Hours: number | null;
    byCategory: Array<{ name: string; averageHours: number | null; resolved: number }>;
  };
};

const daysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const PRESETS = [
  { label: "7 days", days: 7 },
  { label: "30 days", days: 30 },
  { label: "90 days", days: 90 },
];

export function ReportsView() {
  const [range, setRange] = useState({ from: daysAgo(29), to: todayIso() });
  const qs = new URLSearchParams(range).toString();
  const { data, error, loading, reload } = useApi<Reports>(`/api/reports?${qs}`);
  const activePreset = PRESETS.find((p) => range.to === todayIso() && range.from === daysAgo(p.days - 1));

  return (
    <>
      <PageHeader
        title="Reports"
        description="Complaint volume, mix and resolution performance for the selected period."
        actions={
          <a
            href={`/api/reports/export?${qs}`}
            className="inline-flex h-8 items-center gap-2 rounded-lg bg-accent px-3 text-xs font-medium text-white shadow-sm hover:bg-accent-strong"
            download
          >
            <Download className="size-3.5" aria-hidden /> Export CSV
          </a>
        }
      />

      {/* Filters: one row above the charts */}
      <Card className="mb-5" padded={false}>
        <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="inline-flex rounded-lg border border-border-strong p-0.5" role="group" aria-label="Date range presets">
            {PRESETS.map((p) => (
              <button
                key={p.days}
                onClick={() => setRange({ from: daysAgo(p.days - 1), to: todayIso() })}
                className={clsx("rounded-md px-3 py-1.5 text-xs font-medium", activePreset?.days === p.days ? "bg-accent text-white" : "text-ink-secondary hover:bg-surface-muted")}
                aria-pressed={activePreset?.days === p.days}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <label htmlFor="from" className="text-ink-muted">From</label>
            <Input id="from" type="date" value={range.from} max={range.to} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} className="h-9 w-40" />
            <label htmlFor="to" className="text-ink-muted">to</label>
            <Input id="to" type="date" value={range.to} min={range.from} max={todayIso()} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} className="h-9 w-40" />
          </div>
          {loading && data && <span className="text-xs text-ink-muted sm:ml-auto">Updating…</span>}
        </div>
      </Card>

      {error && !data ? (
        <Card>
          <ErrorState message={error} onRetry={reload} />
        </Card>
      ) : (
        <div className={clsx("flex flex-col gap-5", loading && data && "opacity-70 transition-opacity")}>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <StatCard label="Complaints" value={data?.total ?? 0} loading={!data} />
            <StatCard label="Resolution rate" value={formatPercent(data?.resolution.resolutionRate)} loading={!data} hint={data ? `${data.resolution.resolved} resolved or closed` : undefined} />
            <StatCard label="Average resolution" value={formatHours(data?.resolution.averageHours)} loading={!data} hint={data ? `From ${data.resolution.sampleSize} resolved records` : undefined} />
            <StatCard label="Median resolution" value={formatHours(data?.resolution.medianHours)} loading={!data} />
            <StatCard label="90th percentile" value={formatHours(data?.resolution.p90Hours)} loading={!data} hint="9 in 10 resolved within" />
          </div>

          {data && data.total === 0 ? (
            <Card>
              <EmptyState title="No complaints in this period" description="Choose a wider date range to see reports." />
            </Card>
          ) : (
            <>
              <Card>
                <CardHeader title="Complaint volume by date" description={data ? `${shortDay(data.range.from)} – ${shortDay(data.range.to)}` : undefined} />
                {data ? (
                  <>
                    <VolumeChart data={data.volume} height={260} />
                    <ChartTable caption="Complaints per day" headers={["Day", "Complaints"]} rows={data.volume.map((d) => [d.day, d.count])} />
                  </>
                ) : (
                  <Skeleton className="h-64 w-full" />
                )}
              </Card>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <Card>
                  <CardHeader title="Complaints by category" />
                  {data ? (
                    <>
                      <HBarChart data={data.byCategory.map((d) => ({ name: d.name, value: d.count }))} />
                      <ChartTable caption="By category" headers={["Category", "Complaints"]} rows={data.byCategory.map((d) => [d.name, d.count])} />
                    </>
                  ) : (
                    <Skeleton className="h-60 w-full" />
                  )}
                </Card>
                <Card>
                  <CardHeader title="Complaints by priority" description="Low → Critical" />
                  {data ? (
                    <>
                      <PriorityChart data={data.byPriority} />
                      <ChartTable caption="By priority" headers={["Priority", "Complaints"]} rows={data.byPriority.map((d) => [d.name, d.count])} />
                    </>
                  ) : (
                    <Skeleton className="h-40 w-full" />
                  )}
                </Card>
                <Card>
                  <CardHeader title="Complaints by status" description="Workflow order" />
                  {data ? (
                    <>
                      <HBarChart data={data.byStatus.map((d) => ({ name: d.name, value: d.count }))} keepOrder />
                      <ChartTable caption="By status" headers={["Status", "Complaints"]} rows={data.byStatus.map((d) => [d.name, d.count])} />
                    </>
                  ) : (
                    <Skeleton className="h-52 w-full" />
                  )}
                </Card>
                <Card>
                  <CardHeader title="Average resolution time by category" description="Resolved and closed complaints only" />
                  {data ? (
                    data.resolution.sampleSize === 0 ? (
                      <EmptyState title="No resolved complaints yet" description="Resolution statistics appear once complaints are resolved." />
                    ) : (
                      <>
                        <ResolutionByCategoryChart data={data.resolution.byCategory} />
                        <ChartTable
                          caption="Resolution time by category"
                          headers={["Category", "Average (resolved count)"]}
                          rows={data.resolution.byCategory.map((d) => [d.name, d.averageHours === null ? "—" : `${formatHours(d.averageHours)} (${d.resolved})`])}
                        />
                      </>
                    )
                  ) : (
                    <Skeleton className="h-52 w-full" />
                  )}
                </Card>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
