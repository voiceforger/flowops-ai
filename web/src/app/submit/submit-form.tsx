"use client";

import { CheckCircle2, FileText, Send, Sparkles, Workflow } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AnalysisModeBadge, CategoryBadge, PriorityBadge, SentimentBadge } from "@/components/badges";
import { useToast } from "@/components/toast";
import { Banner, Button, ButtonLink, Card, CardHeader, Field, Input, PageHeader, Textarea } from "@/components/ui";
import { complaintInputSchema, type AnalysisRow, type ComplaintRow } from "@/lib/domain";
import { todayIso } from "@/lib/format";
import { ApiError, apiFetch } from "@/lib/use-api";

type FormState = { customer_name: string; customer_email: string; subject: string; description: string; product: string; submitted_on: string };
type SubmitResult = { id: string; reference: string; duplicate: boolean; processed_via: "n8n" | "direct"; notice: string | null };

const SAMPLES: Array<Omit<FormState, "submitted_on">> = [
  {
    customer_name: "Jordan Ellery",
    customer_email: "jordan.ellery@example.com",
    subject: "Router keeps dropping the connection",
    description: "Since last Tuesday our office router drops the internet connection every hour. We have restarted it several times. Our team of 12 cannot work reliably and we are losing customer calls.",
    product: "Managed Wi-Fi for Business",
  },
  {
    customer_name: "Priya Castell",
    customer_email: "priya.castell@example.com",
    subject: "Charged twice for my December invoice",
    description: "My card was charged twice for invoice INV-20931 (£58.40 each). Please correct this — I only have one subscription.",
    product: "Fibre Broadband 500",
  },
  {
    customer_name: "Marek Oduya",
    customer_email: "marek.oduya@example.com",
    subject: "Charger cable is very hot and smells of burning",
    description: "The EV charger cable gets very hot after 20 minutes and there is a burning smell near the plug. I have stopped using it. Please advise urgently, I am worried it is unsafe.",
    product: "EV Charger Wallbox 22kW",
  },
  {
    customer_name: "Lena Whitcombe",
    customer_email: "lena.whitcombe@example.com",
    subject: "Delivery missed again",
    description: "The courier has missed the delivery window again. This is the third time I have stayed home for the thermostat delivery and nothing arrived.",
    product: "SmartHeat Thermostat Pro",
  },
];

const empty = (): FormState => ({ customer_name: "", customer_email: "", subject: "", description: "", product: "", submitted_on: todayIso() });
const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(36).slice(2)}`);

export function SubmitForm() {
  const toast = useToast();
  const [form, setForm] = useState<FormState>(empty);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // One idempotency key per logical submission: reused on retries/double clicks, renewed after success.
  const [idemKey, setIdemKey] = useState(newKey);
  const [sampleIdx, setSampleIdx] = useState(0);
  const [result, setResult] = useState<{ submit: SubmitResult; complaint: ComplaintRow; analysis: AnalysisRow | null } | null>(null);

  const set = (k: keyof FormState) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: undefined }));
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = complaintInputSchema.safeParse(form);
    if (!parsed.success) {
      const fe: Partial<Record<keyof FormState, string>> = {};
      for (const i of parsed.error.issues) fe[i.path[0] as keyof FormState] ??= i.message;
      setErrors(fe);
      setFormError("Please correct the highlighted fields.");
      return;
    }
    setSubmitting(true);
    try {
      const submit = await apiFetch<SubmitResult>("/api/complaints", { method: "POST", headers: { "idempotency-key": idemKey }, body: JSON.stringify(parsed.data) });
      const detail = await apiFetch<{ complaint: ComplaintRow; analysis: AnalysisRow | null }>(`/api/complaints/${submit.id}`);
      setResult({ submit, ...detail });
      setForm(empty());
      setErrors({});
      setIdemKey(newKey());
      toast({
        tone: submit.duplicate ? "info" : submit.processed_via === "direct" ? "warning" : "success",
        title: submit.duplicate ? `Already received as ${submit.reference}` : `Complaint ${submit.reference} submitted`,
        description: submit.notice ?? (submit.processed_via === "n8n" ? "Analysed and stored by the n8n workflow." : undefined),
      });
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields as Partial<Record<keyof FormState, string>>);
      setFormError(err instanceof Error ? err.message : "Submission failed.");
      toast({ tone: "error", title: "Complaint not submitted", description: err instanceof Error ? err.message : undefined });
    } finally {
      setSubmitting(false);
    }
  };

  const fillSample = () => {
    const s = SAMPLES[sampleIdx % SAMPLES.length];
    setSampleIdx((i) => i + 1);
    setForm({ ...s, submitted_on: todayIso() });
    setErrors({});
    setFormError(null);
    setIdemKey(newKey());
  };

  const field = (k: keyof FormState) => ({ id: k, name: k, value: form[k], onChange: set(k), invalid: Boolean(errors[k]), "aria-describedby": errors[k] ? `${k}-error` : undefined });

  return (
    <>
      <PageHeader
        title="Submit a complaint"
        description="Log a customer complaint. It is sent to the n8n intake workflow, analysed by AI, stored in PostgreSQL and routed to a department."
        actions={
          <Button variant="secondary" size="sm" type="button" onClick={fillSample} icon={<Sparkles className="size-3.5" aria-hidden />}>
            Fill with sample data
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            {formError && <Banner tone="error" title={formError} />}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Customer name" htmlFor="customer_name" error={errors.customer_name} required>
                <Input {...field("customer_name")} autoComplete="off" maxLength={120} placeholder="e.g. Alex Morgan" />
              </Field>
              <Field label="Customer email" htmlFor="customer_email" error={errors.customer_email} required>
                <Input {...field("customer_email")} type="email" autoComplete="off" maxLength={254} placeholder="name@example.com" />
              </Field>
            </div>
            <Field label="Subject" htmlFor="subject" error={errors.subject} required>
              <Input {...field("subject")} maxLength={200} placeholder="Short summary of the problem" />
            </Field>
            <Field label="Complaint description" htmlFor="description" error={errors.description} hint={`${form.description.length}/5000 characters · minimum 10`} required>
              <Textarea {...field("description")} rows={6} maxLength={5000} placeholder="What happened, when, and what the customer expects…" />
            </Field>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Product or service" htmlFor="product" error={errors.product} required>
                <Input {...field("product")} maxLength={120} placeholder="e.g. Fibre Broadband 500" />
              </Field>
              <Field label="Submission date" htmlFor="submitted_on" error={errors.submitted_on} required>
                <Input {...field("submitted_on")} type="date" max={todayIso()} />
              </Field>
            </div>
            <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-ink-muted">Use synthetic details only — this is a demo environment.</p>
              <Button type="submit" loading={submitting} icon={<Send className="size-4" aria-hidden />}>
                {submitting ? "Analysing…" : "Submit complaint"}
              </Button>
            </div>
          </form>
        </Card>

        <div className="flex flex-col gap-5 lg:col-span-2">
          {result ? (
            <Card className="border-emerald-200">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-ink">{result.submit.duplicate ? "Already received" : "Complaint submitted"}</p>
                  <p className="mt-0.5 text-sm text-ink-secondary">
                    Reference <span className="font-mono font-medium text-ink">{result.submit.reference}</span> · processed via {result.submit.processed_via === "n8n" ? "n8n workflow" : "the app directly"}
                  </p>
                  {result.submit.notice && <p className="mt-2 text-xs text-amber-800">{result.submit.notice}</p>}
                </div>
              </div>
              {result.analysis && (
                <div className="mt-4 rounded-lg border border-border p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-xs font-medium text-ink-muted">AI analysis</p>
                    <AnalysisModeBadge mode={result.analysis.mode} />
                  </div>
                  <p className="text-sm text-ink">{result.analysis.summary}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <CategoryBadge category={result.analysis.category} />
                    <PriorityBadge priority={result.analysis.priority} />
                    <SentimentBadge sentiment={result.analysis.sentiment} />
                  </div>
                  <p className="mt-3 text-xs text-ink-muted">Routed to {result.complaint.department}</p>
                </div>
              )}
              <div className="mt-4 flex gap-2">
                <ButtonLink href={`/complaints/${result.submit.id}`} variant="primary" size="sm">
                  Open complaint
                </ButtonLink>
                <Button variant="secondary" size="sm" onClick={() => setResult(null)}>
                  Dismiss
                </Button>
              </div>
            </Card>
          ) : null}
          <Card>
            <CardHeader title="What happens next" />
            <ol className="flex flex-col gap-3 text-sm text-ink-secondary">
              {[
                [Workflow, "n8n receives the complaint through a secured webhook and validates it."],
                [Sparkles, "AI returns category, priority, sentiment, summary, department and next action as strict JSON, validated twice."],
                [FileText, "The complaint, analysis and an audit event are stored in PostgreSQL in one transaction."],
                [Send, "The operations team is emailed if SMTP is configured; otherwise the notification is logged as pending."],
              ].map(([Icon, text], i) => {
                const I = Icon as typeof Workflow;
                return (
                  <li key={i} className="flex gap-3">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
                      <I className="size-3.5" aria-hidden />
                    </span>
                    <span>{text as string}</span>
                  </li>
                );
              })}
            </ol>
            <p className="mt-4 text-xs text-ink-muted">If an AI call fails or returns invalid output, the complaint is still saved with safe defaults and flagged for manual review.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
