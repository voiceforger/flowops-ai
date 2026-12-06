import clsx from "clsx";
import { AlertOctagon, ArrowDown, ArrowUp, Bot, CheckCircle2, CircleDashed, Clock, FlaskConical, Minus, ShieldAlert, XCircle } from "lucide-react";
import type { ReactNode } from "react";
import type { AnalysisMode, Priority, Sentiment, Status } from "@/lib/domain";

function Pill({ className, children, title }: { className: string; children: ReactNode; title?: string }) {
  return (
    <span title={title} className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium", className)}>
      {children}
    </span>
  );
}

const STATUS_STYLE: Record<Status, string> = {
  New: "border-blue-200 bg-blue-50 text-blue-700",
  Assigned: "border-indigo-200 bg-indigo-50 text-indigo-700",
  "In Progress": "border-amber-200 bg-amber-50 text-amber-800",
  "Waiting for Customer": "border-purple-200 bg-purple-50 text-purple-700",
  Resolved: "border-emerald-200 bg-emerald-50 text-emerald-700",
  Closed: "border-slate-200 bg-slate-100 text-slate-600",
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <Pill className={STATUS_STYLE[status] ?? STATUS_STYLE.New}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {status}
    </Pill>
  );
}

const PRIORITY: Record<Priority, { cls: string; icon: ReactNode }> = {
  Low: { cls: "border-slate-200 bg-white text-slate-600", icon: <ArrowDown className="size-3" aria-hidden /> },
  Medium: { cls: "border-sky-200 bg-sky-50 text-sky-700", icon: <Minus className="size-3" aria-hidden /> },
  High: { cls: "border-orange-200 bg-orange-50 text-orange-700", icon: <ArrowUp className="size-3" aria-hidden /> },
  Critical: { cls: "border-red-300 bg-red-50 text-red-700", icon: <AlertOctagon className="size-3" aria-hidden /> },
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  const p = PRIORITY[priority] ?? PRIORITY.Medium;
  return (
    <Pill className={p.cls}>
      {p.icon}
      {priority}
    </Pill>
  );
}

export function CategoryBadge({ category }: { category: string }) {
  return <Pill className="border-border bg-surface-muted text-ink-secondary">{category}</Pill>;
}

export function SentimentBadge({ sentiment }: { sentiment: Sentiment }) {
  const cls = sentiment === "Negative" ? "border-rose-200 bg-rose-50 text-rose-700" : sentiment === "Positive" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-600";
  return <Pill className={cls}>{sentiment}</Pill>;
}

export function AnalysisModeBadge({ mode }: { mode: AnalysisMode | null | undefined }) {
  if (mode === "live")
    return (
      <Pill className="border-blue-200 bg-blue-50 text-blue-700" title="Analysed by the configured AI provider">
        <Bot className="size-3" aria-hidden /> Live AI
      </Pill>
    );
  if (mode === "demo")
    return (
      <Pill className="border-violet-200 bg-violet-50 text-violet-700" title="Deterministic demo analysis — no AI provider was called">
        <FlaskConical className="size-3" aria-hidden /> Demo analysis
      </Pill>
    );
  if (mode === "fallback")
    return (
      <Pill className="border-amber-300 bg-amber-50 text-amber-800" title="AI unavailable or invalid — safe defaults applied">
        <ShieldAlert className="size-3" aria-hidden /> Fallback · manual review
      </Pill>
    );
  return <Pill className="border-border bg-surface-muted text-ink-muted">No analysis</Pill>;
}

export function ManualReviewBadge() {
  return (
    <Pill className="border-amber-300 bg-amber-50 text-amber-800" title="Requires manual review">
      <ShieldAlert className="size-3" aria-hidden /> Manual review
    </Pill>
  );
}

export function NotificationStatusBadge({ status }: { status: "pending" | "sent" | "failed" | "skipped" }) {
  const map = {
    sent: { cls: "border-emerald-200 bg-emerald-50 text-emerald-700", icon: <CheckCircle2 className="size-3" aria-hidden />, label: "Sent" },
    pending: { cls: "border-amber-200 bg-amber-50 text-amber-800", icon: <Clock className="size-3" aria-hidden />, label: "Pending" },
    failed: { cls: "border-red-200 bg-red-50 text-red-700", icon: <XCircle className="size-3" aria-hidden />, label: "Failed" },
    skipped: { cls: "border-slate-200 bg-slate-50 text-slate-600", icon: <CircleDashed className="size-3" aria-hidden />, label: "Skipped" },
  }[status];
  return (
    <Pill className={map.cls}>
      {map.icon}
      {map.label}
    </Pill>
  );
}

export function LevelBadge({ level }: { level: "info" | "warning" | "error" }) {
  const cls = level === "error" ? "border-red-200 bg-red-50 text-red-700" : level === "warning" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-200 bg-slate-50 text-slate-600";
  return <Pill className={cls}>{level}</Pill>;
}
