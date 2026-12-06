"use client";

import { ChevronLeft, ChevronRight, PlusCircle, Search, X } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ComplaintTable } from "@/components/complaint-table";
import { Button, ButtonLink, Card, EmptyState, ErrorState, Input, PageHeader, Select, Skeleton } from "@/components/ui";
import { CATEGORIES, PRIORITIES, STATUSES, type ComplaintRow } from "@/lib/domain";
import { useApi } from "@/lib/use-api";

type ListResponse = { rows: ComplaintRow[]; total: number; page: number; pageSize: number };

const FILTER_KEYS = ["q", "status", "category", "priority", "review", "sort", "page"] as const;

export function ComplaintsList() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const get = (k: string) => sp.get(k) ?? "";

  const [q, setQ] = useState(get("q"));
  // Keep the input in sync when the URL changes from elsewhere (e.g. the top-bar search).
  const urlQ = get("q");
  const [lastUrlQ, setLastUrlQ] = useState(urlQ);
  if (urlQ !== lastUrlQ) {
    setLastUrlQ(urlQ);
    setQ(urlQ);
  }

  const update = (patch: Record<string, string>) => {
    const next = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in patch)) next.delete("page");
    router.replace(`${pathname}${next.toString() ? `?${next}` : ""}`, { scroll: false });
  };

  // Debounced search
  useEffect(() => {
    if (q === get("q")) return;
    const t = setTimeout(() => update({ q: q.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const apiQuery = new URLSearchParams();
  for (const k of FILTER_KEYS) if (sp.get(k)) apiQuery.set(k, sp.get(k)!);
  const { data, error, loading, reload } = useApi<ListResponse>(`/api/complaints?${apiQuery}`);

  const active = FILTER_KEYS.filter((k) => k !== "sort" && k !== "page" && sp.get(k)).length;
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const page = data?.page ?? 1;

  return (
    <>
      <PageHeader
        title="Complaints"
        description="Search, filter and manage every complaint. Open a record to change its status, reassign it or add notes."
        actions={
          <ButtonLink href="/submit" variant="primary" size="sm" icon={<PlusCircle className="size-3.5" aria-hidden />}>
            New complaint
          </ButtonLink>
        }
      />

      <Card padded={false}>
        <div className="flex flex-col gap-3 border-b border-border p-4 xl:flex-row xl:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
            <Input aria-label="Search complaints" placeholder="Search reference, customer, email, subject, product…" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:flex">
            <Select aria-label="Filter by status" value={get("status")} onChange={(e) => update({ status: e.target.value })} className="xl:w-44">
              <option value="">All statuses</option>
              <optgroup label="Groups">
                <option value="open">Open (New, Assigned, Waiting)</option>
                <option value="unresolved">All unresolved</option>
                <option value="resolved">Resolved + Closed</option>
              </optgroup>
              <optgroup label="Status">
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </optgroup>
            </Select>
            <Select aria-label="Filter by category" value={get("category")} onChange={(e) => update({ category: e.target.value })} className="xl:w-44">
              <option value="">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Select aria-label="Filter by priority" value={get("priority")} onChange={(e) => update({ priority: e.target.value })} className="xl:w-36">
              <option value="">All priorities</option>
              <option value="urgent">High + Critical</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </Select>
            <Select aria-label="Sort" value={get("sort") || "newest"} onChange={(e) => update({ sort: e.target.value === "newest" ? "" : e.target.value })} className="xl:w-40">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="priority">Priority (highest)</option>
              <option value="updated">Recently updated</option>
            </Select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 text-xs text-ink-muted">
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={get("review") === "1"} onChange={(e) => update({ review: e.target.checked ? "1" : "" })} />
            Needs manual review only
          </label>
          <span className="ml-auto tabular" aria-live="polite">
            {data ? `${data.total} complaint${data.total === 1 ? "" : "s"}` : "Loading…"}
          </span>
          {active > 0 && (
            <Button
              variant="ghost"
              size="sm"
              icon={<X className="size-3.5" aria-hidden />}
              onClick={() => {
                setQ("");
                router.replace(pathname, { scroll: false });
              }}
            >
              Clear filters
            </Button>
          )}
        </div>

        <div className={loading && data ? "opacity-60 transition-opacity" : undefined}>
          {error && !data ? (
            <ErrorState message={error} onRetry={reload} />
          ) : !data ? (
            <div className="space-y-3 p-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : data.rows.length === 0 ? (
            <EmptyState
              title={active ? "No complaints match these filters" : "No complaints yet"}
              description={active ? "Try a different search term or clear the filters." : "Submitted complaints will appear here once they are analysed."}
              action={active ? undefined : <ButtonLink href="/submit" variant="primary" size="sm">Submit a complaint</ButtonLink>}
            />
          ) : (
            <ComplaintTable rows={data.rows} />
          )}
        </div>

        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm">
            <span className="tabular text-ink-muted">
              Page {page} of {pages}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })} icon={<ChevronLeft className="size-3.5" aria-hidden />}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => update({ page: String(page + 1) })}>
                Next <ChevronRight className="size-3.5" aria-hidden />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
