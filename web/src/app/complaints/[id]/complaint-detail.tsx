"use client";

import { ArrowLeft, Bot, Info, Mail, MessageSquarePlus, Save, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { AnalysisModeBadge, CategoryBadge, ManualReviewBadge, NotificationStatusBadge, PriorityBadge, SentimentBadge, StatusBadge } from "@/components/badges";
import { useToast } from "@/components/toast";
import { Banner, Button, Card, CardHeader, DefinitionList, EmptyState, ErrorState, Field, Select, Skeleton, Textarea } from "@/components/ui";
import { CATEGORIES, DEPARTMENTS, PRIORITIES, STATUSES, type AnalysisRow, type ComplaintRow, type EventRow, type NoteRow, type NotificationRow } from "@/lib/domain";
import { formatDate, formatDateTime, relativeTime } from "@/lib/format";
import { ApiError, apiFetch, useApi } from "@/lib/use-api";

type Detail = { complaint: ComplaintRow; analysis: AnalysisRow | null; notes: NoteRow[]; events: EventRow[]; notifications: NotificationRow[] };

export function ComplaintDetail() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, reload } = useApi<Detail>(`/api/complaints/${id}`);

  if (error && !data) {
    return (
      <>
        <BackLink />
        <Card>
          {error.includes("not found") ? (
            <EmptyState title="Complaint not found" description="It may have been removed, or the link is incorrect." />
          ) : (
            <ErrorState message={error} onRetry={reload} />
          )}
        </Card>
      </>
    );
  }
  if (!data) {
    return (
      <>
        <BackLink />
        <div className="grid gap-5 lg:grid-cols-3">
          <Skeleton className="h-72 lg:col-span-2" />
          <Skeleton className="h-72" />
        </div>
      </>
    );
  }

  const c = data.complaint;
  return (
    <>
      <BackLink />
      <div className="mb-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-medium text-ink-muted">{c.reference}</span>
          <StatusBadge status={c.status} />
          <PriorityBadge priority={c.priority} />
          <CategoryBadge category={c.category} />
          {c.requires_manual_review && <ManualReviewBadge />}
          {c.is_demo && <span className="text-xs text-ink-muted">· synthetic demo record</span>}
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">{c.subject}</h1>
        <p className="text-sm text-ink-muted">
          Received {formatDateTime(c.created_at)} · processed via {c.processed_via === "n8n" ? "n8n workflow" : c.processed_via === "direct" ? "app (n8n unavailable)" : "seed script"} · last updated {relativeTime(c.updated_at)}
        </p>
      </div>

      <div className={`grid grid-cols-1 gap-5 lg:grid-cols-3 ${loading ? "opacity-80" : ""}`}>
        <div className="flex flex-col gap-5 lg:col-span-2">
          <Card>
            <CardHeader title="Complaint" />
            <DefinitionList
              items={[
                ["Customer", c.customer_name],
                ["Email", <a key="e" href={`mailto:${c.customer_email}`} className="text-accent hover:underline">{c.customer_email}</a>],
                ["Product or service", c.product],
                ["Submission date", formatDate(c.submitted_on)],
              ]}
            />
            <div className="mt-4 rounded-lg border border-border bg-surface-muted p-4">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{c.description}</p>
            </div>
          </Card>

          <AnalysisCard analysis={data.analysis} complaint={c} />
          <NotesCard id={c.id} notes={data.notes} onAdded={reload} />
          <ActivityCard events={data.events} />
        </div>

        <div className="flex flex-col gap-5">
          <ManageCard complaint={c} onSaved={reload} />
          <NotificationsCard notifications={data.notifications} />
        </div>
      </div>
    </>
  );
}

function BackLink() {
  return (
    <Link href="/complaints" className="mb-4 inline-flex items-center gap-1.5 text-sm text-ink-secondary hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden /> All complaints
    </Link>
  );
}

function AnalysisCard({ analysis: a, complaint: c }: { analysis: AnalysisRow | null; complaint: ComplaintRow }) {
  if (!a) {
    return (
      <Card>
        <CardHeader title="AI analysis" />
        <EmptyState icon={<Bot className="size-5" aria-hidden />} title="No analysis stored" description="This record has no AI analysis." />
      </Card>
    );
  }
  const differs: string[] = [];
  if (a.category !== c.category) differs.push("category");
  if (a.priority !== c.priority) differs.push("priority");
  if (a.suggested_department !== c.department) differs.push("department");

  return (
    <Card>
      <CardHeader
        title="AI analysis"
        description={`${a.provider}${a.model ? ` · ${a.model}` : ""} · ${formatDateTime(a.created_at)}${a.latency_ms != null ? ` · ${a.latency_ms} ms` : ""}`}
        actions={<AnalysisModeBadge mode={a.mode} />}
      />
      {a.mode === "fallback" && (
        <div className="mb-4">
          <Banner tone="warning" title="AI analysis unavailable — safe defaults applied">
            {a.error ?? "The AI response was missing or invalid."} Please set the category, priority and department manually.
          </Banner>
        </div>
      )}
      {a.mode === "demo" && (
        <p className="mb-4 flex items-start gap-2 rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-800">
          <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          Demo analysis: produced by deterministic rules because no AI provider key is configured. No external AI was called.
        </p>
      )}
      <p className="text-sm leading-relaxed text-ink">{a.summary}</p>
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Mini label="Category"><CategoryBadge category={a.category} /></Mini>
        <Mini label="Priority"><PriorityBadge priority={a.priority} /></Mini>
        <Mini label="Sentiment"><SentimentBadge sentiment={a.sentiment} /></Mini>
        <Mini label="Escalation">
          <span className={`text-sm font-medium ${a.escalation_recommended ? "text-red-700" : "text-ink-secondary"}`}>{a.escalation_recommended ? "Recommended" : "Not needed"}</span>
        </Mini>
      </div>
      <div className="mt-4 rounded-lg border border-border p-3">
        <p className="text-xs font-medium text-ink-muted">Suggested department</p>
        <p className="mt-0.5 text-sm text-ink">{a.suggested_department}</p>
        <p className="mt-3 text-xs font-medium text-ink-muted">Suggested next action</p>
        <p className="mt-0.5 text-sm text-ink">{a.suggested_action}</p>
      </div>
      <p className="mt-3 flex items-start gap-1.5 text-xs text-ink-muted">
        <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        AI output is a recommendation. Staff decide status, priority and routing.
        {differs.length > 0 && ` Staff have changed the ${differs.join(", ")} since the original recommendation, which is kept here for audit.`}
      </p>
    </Card>
  );
}

function Mini({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs text-ink-muted">{label}</p>
      {children}
    </div>
  );
}

function ManageCard({ complaint: c, onSaved }: { complaint: ComplaintRow; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ status: c.status, priority: c.priority, category: c.category, department: c.department });
  const [saving, setSaving] = useState(false);
  // Re-sync the form after a reload brings a newer record.
  const [synced, setSynced] = useState(c.updated_at);
  if (synced !== c.updated_at) {
    setSynced(c.updated_at);
    setForm({ status: c.status, priority: c.priority, category: c.category, department: c.department });
  }

  const dirty = form.status !== c.status || form.priority !== c.priority || form.category !== c.category || form.department !== c.department;

  const save = async (patch: Record<string, unknown>) => {
    setSaving(true);
    try {
      const res = await apiFetch<{ changes: unknown[]; automation: { triggered: boolean; message: string } }>(`/api/complaints/${c.id}`, { method: "PATCH", body: JSON.stringify(patch) });
      toast({ tone: "success", title: "Changes saved", description: res.changes.length ? res.automation.message : "Nothing changed." });
      onSaved();
    } catch (e) {
      toast({ tone: "error", title: "Could not save changes", description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const patch: Record<string, unknown> = {};
    if (form.status !== c.status) patch.status = form.status;
    if (form.priority !== c.priority) patch.priority = form.priority;
    if (form.category !== c.category) patch.category = form.category;
    if (form.department !== c.department) patch.department = form.department;
    if (c.requires_manual_review && (patch.category || patch.priority || patch.department)) patch.requires_manual_review = false;
    void save(patch);
  };

  return (
    <Card>
      <CardHeader title="Manage" description="Changes are saved to PostgreSQL and recorded in the activity log." />
      <form onSubmit={onSubmit} className="flex flex-col gap-3">
        <Field label="Status" htmlFor="m-status">
          <Select id="m-status" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as typeof form.status })}>
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
        <Field label="Priority" htmlFor="m-priority">
          <Select id="m-priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as typeof form.priority })}>
            {PRIORITIES.map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
        <Field label="Category" htmlFor="m-category">
          <Select id="m-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as typeof form.category })}>
            {CATEGORIES.map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
        <Field label="Department" htmlFor="m-department">
          <Select id="m-department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value as typeof form.department })}>
            {DEPARTMENTS.map((s) => <option key={s}>{s}</option>)}
          </Select>
        </Field>
        <p className="text-xs text-ink-muted">Moving to Waiting for Customer, Resolved or Closed triggers the customer notification workflow in n8n.</p>
        <Button type="submit" disabled={!dirty} loading={saving} icon={<Save className="size-4" aria-hidden />}>
          Save changes
        </Button>
        {c.requires_manual_review && (
          <Button type="button" variant="secondary" disabled={saving} onClick={() => save({ requires_manual_review: false })} icon={<ShieldCheck className="size-4" aria-hidden />}>
            Mark manual review complete
          </Button>
        )}
      </form>
    </Card>
  );
}

function NotesCard({ id, notes, onAdded }: { id: string; notes: NoteRow[]; onAdded: () => void }) {
  const toast = useToast();
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!body.trim()) {
      setErr("Write a note first.");
      return;
    }
    setBusy(true);
    setErr(undefined);
    try {
      await apiFetch(`/api/complaints/${id}/notes`, { method: "POST", body: JSON.stringify({ body }) });
      setBody("");
      toast({ tone: "success", title: "Note added" });
      onAdded();
    } catch (e) {
      setErr(e instanceof ApiError && e.fields?.body ? e.fields.body : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHeader title="Internal notes" description="Visible to staff only. Never sent to the customer." />
      <form onSubmit={submit} className="flex flex-col gap-2">
        <label htmlFor="note" className="sr-only">New internal note</label>
        <Textarea id="note" rows={3} maxLength={2000} placeholder="Add an internal note…" value={body} onChange={(e) => setBody(e.target.value)} invalid={Boolean(err)} />
        {err && <p className="text-xs text-red-600" role="alert">{err}</p>}
        <div className="flex justify-end">
          <Button type="submit" size="sm" loading={busy} icon={<MessageSquarePlus className="size-3.5" aria-hidden />}>
            Add note
          </Button>
        </div>
      </form>
      {notes.length > 0 && (
        <ul className="mt-4 flex flex-col gap-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-lg border border-border p-3">
              <p className="whitespace-pre-wrap text-sm text-ink">{n.body}</p>
              <p className="mt-1.5 text-xs text-ink-muted">
                {n.author} · {formatDateTime(n.created_at)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function describeEvent(e: EventRow): string {
  switch (e.event_type) {
    case "created":
      return "Complaint received and analysed";
    case "status_changed":
      return `Status changed from ${e.old_value} to ${e.new_value}`;
    case "note_added":
      return `Note added: “${e.new_value}”`;
    case "field_changed":
      if (e.field === "requires_manual_review") return e.new_value === "false" ? "Manual review marked complete" : "Flagged for manual review";
      return `${(e.field ?? "Field").replace(/_/g, " ").replace(/^\w/, (m) => m.toUpperCase())} changed from ${e.old_value} to ${e.new_value}`;
    default:
      return e.event_type.replace(/_/g, " ");
  }
}

function ActivityCard({ events }: { events: EventRow[] }) {
  return (
    <Card>
      <CardHeader title="Activity" description="Full audit trail stored in PostgreSQL" />
      {events.length === 0 ? (
        <p className="text-sm text-ink-muted">No activity yet.</p>
      ) : (
        <ol className="relative ml-1.5 border-l border-border">
          {events.map((e) => (
            <li key={e.id} className="mb-4 ml-4 last:mb-0">
              <span className="absolute -left-[5px] mt-1.5 size-2.5 rounded-full border-2 border-surface bg-border-strong" aria-hidden />
              <p className="text-sm text-ink">{describeEvent(e)}</p>
              <p className="text-xs text-ink-muted">
                {e.actor} · {formatDateTime(e.created_at)}
              </p>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function NotificationsCard({ notifications }: { notifications: NotificationRow[] }) {
  return (
    <Card>
      <CardHeader title="Notifications" description="Marked sent only after the SMTP server accepted the message." />
      {notifications.length === 0 ? (
        <p className="text-sm text-ink-muted">No notifications for this complaint.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {notifications.map((n) => (
            <li key={n.id} className="rounded-lg border border-border p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="flex min-w-0 items-start gap-1.5 text-sm font-medium text-ink">
                  <Mail className="mt-0.5 size-3.5 shrink-0 text-ink-muted" aria-hidden />
                  {n.kind === "ops_new_complaint" ? "Ops team alert" : n.kind === "customer_status_update" ? "Customer update" : "Daily summary"}
                </p>
                <span className="shrink-0"><NotificationStatusBadge status={n.status} /></span>
              </div>
              <p className="mt-1 text-xs text-ink-secondary">{n.subject}</p>
              {n.recipient && <p className="text-xs text-ink-muted">To: {n.recipient}</p>}
              {n.reason && <p className="mt-1 text-xs text-ink-muted">{n.reason}</p>}
              <p className="mt-1 text-xs text-ink-muted">{formatDateTime(n.sent_at ?? n.created_at)}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
