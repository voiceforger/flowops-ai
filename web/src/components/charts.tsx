"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis, type TooltipContentProps } from "recharts";
import { formatHours, shortDay } from "@/lib/format";

/*
 * Chart conventions (see dataviz method): single-hue blue for magnitude, an ordinal blue ramp for
 * priority (Low → Critical), 2px lines, rounded bar ends, recessive grid, hover tooltips on every
 * chart, and an accessible data table alternative via <ChartTable>.
 */

const AXIS = { fontSize: 11, fill: "var(--chart-axis)" };
const PRIORITY_RAMP: Record<string, string> = {
  Low: "var(--chart-ramp-1)",
  Medium: "var(--chart-ramp-2)",
  High: "var(--chart-ramp-3)",
  Critical: "var(--chart-ramp-4)",
};

function TooltipBox({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg">
      <p className="font-medium text-ink">{title}</p>
      {rows.map(([k, v]) => (
        <p key={k} className="tabular mt-0.5 text-ink-secondary">
          {k}: <span className="font-medium text-ink">{v}</span>
        </p>
      ))}
    </div>
  );
}

export function VolumeChart({ data, height = 240 }: { data: Array<{ day: string; count: number }>; height?: number }) {
  const tooltip = ({ active, payload, label }: TooltipContentProps) =>
    active && payload?.length ? <TooltipBox title={shortDay(String(label))} rows={[["Complaints", String(payload[0].value)]]} /> : null;
  return (
    <div style={{ height }} role="img" aria-label={`Complaints per day, ${data.length} days`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
          <defs>
            <linearGradient id="volFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.01} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="day" tickFormatter={shortDay} tick={AXIS} tickLine={false} axisLine={false} minTickGap={28} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} width={40} />
          <Tooltip content={tooltip} cursor={{ stroke: "var(--chart-axis)", strokeDasharray: "3 3" }} />
          <Area type="monotoneX" dataKey="count" stroke="var(--chart-1)" strokeWidth={2} fill="url(#volFill)" activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Horizontal bars for counts per category/status. Sorted by value unless `keepOrder`. */
export function HBarChart({
  data,
  valueLabel = "Complaints",
  keepOrder = false,
  format = (v: number) => String(v),
  colorFor,
  height,
}: {
  data: Array<{ name: string; value: number | null }>;
  valueLabel?: string;
  keepOrder?: boolean;
  format?: (v: number) => string;
  colorFor?: (name: string) => string;
  height?: number;
}) {
  const rows = (keepOrder ? data : [...data].sort((a, b) => (b.value ?? 0) - (a.value ?? 0))).map((d) => ({ ...d, value: d.value ?? 0 }));
  const h = height ?? Math.max(140, rows.length * 34 + 16);
  const tooltip = ({ active, payload }: TooltipContentProps) =>
    active && payload?.length ? <TooltipBox title={String(payload[0].payload.name)} rows={[[valueLabel, format(Number(payload[0].value))]]} /> : null;
  return (
    <div style={{ height: h }} role="img" aria-label={`${valueLabel} by ${rows.map((r) => `${r.name} ${format(r.value)}`).join(", ")}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 40, bottom: 0, left: 0 }} barCategoryGap={8}>
          <CartesianGrid stroke="var(--chart-grid)" horizontal={false} />
          <XAxis type="number" hide allowDecimals={false} />
          <YAxis type="category" dataKey="name" tick={{ ...AXIS, fill: "var(--text-secondary)" }} tickLine={false} axisLine={false} width={124} />
          <Tooltip content={tooltip} cursor={{ fill: "var(--surface-muted)" }} />
          <Bar
            dataKey="value"
            radius={[0, 4, 4, 0]}
            maxBarSize={18}
            label={{ position: "right", fontSize: 11, fill: "var(--text-secondary)", formatter: (v: unknown) => (Number(v) ? format(Number(v)) : "") }}
          >
            {rows.map((r) => (
              <Cell key={r.name} fill={colorFor ? colorFor(r.name) : "var(--chart-1)"} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PriorityChart({ data }: { data: Array<{ name: string; count: number }> }) {
  return <HBarChart data={data.map((d) => ({ name: d.name, value: d.count }))} keepOrder colorFor={(n) => PRIORITY_RAMP[n] ?? "var(--chart-1)"} />;
}

export function ResolutionByCategoryChart({ data }: { data: Array<{ name: string; averageHours: number | null; resolved: number }> }) {
  return <HBarChart data={data.filter((d) => d.averageHours !== null).map((d) => ({ name: d.name, value: Number(d.averageHours?.toFixed(1)) }))} valueLabel="Average resolution" format={formatHours} />;
}

/** Visually hidden-by-default table alternative for screen readers and "view data". */
export function ChartTable({ caption, headers, rows }: { caption: string; headers: [string, string]; rows: Array<[string, string | number]> }) {
  return (
    <details className="mt-3 text-xs text-ink-secondary">
      <summary className="cursor-pointer select-none text-ink-muted hover:text-ink">View data table</summary>
      <table className="tabular mt-2 w-full text-left">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-border text-ink-muted">
            <th className="py-1 font-medium">{headers[0]}</th>
            <th className="py-1 text-right font-medium">{headers[1]}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-b border-border/60">
              <td className="py-1">{k}</td>
              <td className="py-1 text-right">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
