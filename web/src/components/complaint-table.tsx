import Link from "next/link";
import type { ComplaintRow } from "@/lib/domain";
import { relativeTime } from "@/lib/format";
import { AnalysisModeBadge, CategoryBadge, ManualReviewBadge, PriorityBadge, StatusBadge } from "./badges";

/** Responsive complaints table: a table on ≥md screens, stacked cards on mobile. */
export function ComplaintTable({ rows, compact = false }: { rows: ComplaintRow[]; compact?: boolean }) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs text-ink-muted">
              <th className="pl-4 pr-3 py-2.5 font-medium">Reference</th>
              <th className="px-3 py-2.5 font-medium">Subject</th>
              <th className={`px-3 py-2.5 font-medium ${compact ? "hidden 2xl:table-cell" : ""}`}>Category</th>
              <th className="px-3 py-2.5 font-medium">Priority</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              {!compact && <th className="hidden px-3 py-2.5 font-medium xl:table-cell">Department</th>}
              {!compact && <th className="hidden px-3 py-2.5 font-medium xl:table-cell">Analysis</th>}
              <th className="pl-3 pr-4 py-2.5 text-right font-medium">Received</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id} className="group border-b border-border/70 last:border-0 hover:bg-surface-muted/60">
                <td className="pl-4 pr-3 py-3 align-top">
                  <Link href={`/complaints/${c.id}`} className="whitespace-nowrap font-mono text-xs font-medium text-accent hover:underline">
                    {c.reference}
                  </Link>
                </td>
                <td className={`${compact ? "max-w-[18rem]" : "max-w-xs"} px-3 py-3 align-top`}>
                  <Link href={`/complaints/${c.id}`} className="block truncate font-medium text-ink group-hover:text-accent-strong">
                    {c.subject}
                  </Link>
                  <p className="truncate text-xs text-ink-muted">{c.customer_name}</p>
                  {c.requires_manual_review && (
                    <div className="mt-1">
                      <ManualReviewBadge />
                    </div>
                  )}
                </td>
                <td className={`px-3 py-3 align-top ${compact ? "hidden 2xl:table-cell" : ""}`}>
                  <CategoryBadge category={c.category} />
                </td>
                <td className="px-3 py-3 align-top">
                  <PriorityBadge priority={c.priority} />
                </td>
                <td className="px-3 py-3 align-top">
                  <StatusBadge status={c.status} />
                </td>
                {!compact && <td className="hidden whitespace-nowrap px-3 py-3 align-top text-ink-secondary xl:table-cell">{c.department}</td>}
                {!compact && (
                  <td className="hidden px-3 py-3 align-top xl:table-cell">
                    <AnalysisModeBadge mode={c.analysis_mode} />
                  </td>
                )}
                <td className="whitespace-nowrap pl-3 pr-4 py-3 text-right align-top text-xs text-ink-muted" title={new Date(c.created_at).toLocaleString()}>
                  {relativeTime(c.created_at)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="divide-y divide-border md:hidden">
        {rows.map((c) => (
          <li key={c.id}>
            <Link href={`/complaints/${c.id}`} className="block px-4 py-3 hover:bg-surface-muted/60">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-medium text-accent">{c.reference}</span>
                <span className="text-xs text-ink-muted">{relativeTime(c.created_at)}</span>
              </div>
              <p className="mt-1 text-sm font-medium text-ink">{c.subject}</p>
              <p className="text-xs text-ink-muted">{c.customer_name}</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <StatusBadge status={c.status} />
                <PriorityBadge priority={c.priority} />
                <CategoryBadge category={c.category} />
                {c.requires_manual_review && <ManualReviewBadge />}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
