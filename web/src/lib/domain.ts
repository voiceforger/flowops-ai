import { z } from "zod";

export const STATUSES = ["New", "Assigned", "In Progress", "Waiting for Customer", "Resolved", "Closed"] as const;
export const CATEGORIES = [
  "Installation",
  "Technical Support",
  "Billing",
  "Delivery",
  "Product Defect",
  "Customer Service",
  "Other",
] as const;
export const PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;
export const SENTIMENTS = ["Positive", "Neutral", "Negative"] as const;
export const DEPARTMENTS = [
  "Field Services",
  "Technical Support",
  "Finance & Billing",
  "Logistics",
  "Quality Assurance",
  "Customer Care",
] as const;

export type Status = (typeof STATUSES)[number];
export type Category = (typeof CATEGORIES)[number];
export type Priority = (typeof PRIORITIES)[number];
export type Sentiment = (typeof SENTIMENTS)[number];
export type Department = (typeof DEPARTMENTS)[number];
export type AnalysisMode = "live" | "demo" | "fallback";

export const DEFAULT_DEPARTMENT: Record<Category, Department> = {
  Installation: "Field Services",
  "Technical Support": "Technical Support",
  Billing: "Finance & Billing",
  Delivery: "Logistics",
  "Product Defect": "Quality Assurance",
  "Customer Service": "Customer Care",
  Other: "Customer Care",
};

/** Statuses that count as "open" work. */
export const OPEN_STATUSES: Status[] = ["New", "Assigned", "Waiting for Customer"];
export const RESOLVED_STATUSES: Status[] = ["Resolved", "Closed"];
/** Status changes that trigger a customer email (via n8n). */
export const CUSTOMER_NOTIFY_STATUSES: Status[] = ["Waiting for Customer", "Resolved", "Closed"];

const trimmed = (min: number, max: number, label: string) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .min(min, `${label} must be at least ${min} characters`)
    .max(max, `${label} must be at most ${max} characters`);

const isoDate = /^\d{4}-\d{2}-\d{2}$/;

export const complaintInputSchema = z.object({
  customer_name: trimmed(2, 120, "Customer name"),
  customer_email: z
    .string({ error: "Customer email is required" })
    .trim()
    .toLowerCase()
    .min(1, "Customer email is required")
    .max(254, "Email is too long")
    .pipe(z.email("Enter a valid email address")),
  subject: trimmed(3, 200, "Subject"),
  description: trimmed(10, 5000, "Description"),
  product: trimmed(2, 120, "Product or service"),
  submitted_on: z
    .string({ error: "Submission date is required" })
    .min(1, "Submission date is required")
    .regex(isoDate, "Use the format YYYY-MM-DD")
    .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "Enter a valid date")
    .refine((v) => {
      const d = Date.parse(`${v}T00:00:00Z`);
      const tomorrow = Date.now() + 36 * 3600 * 1000; // allow for time zones
      const yearAgo = Date.now() - 366 * 24 * 3600 * 1000;
      return d <= tomorrow && d >= yearAgo;
    }, "Date must be within the last year and not in the future"),
});
export type ComplaintInput = z.infer<typeof complaintInputSchema>;

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid idempotency key");

/** The strict structure every AI provider must return. */
export const aiAnalysisSchema = z.object({
  category: z.enum(CATEGORIES),
  priority: z.enum(PRIORITIES),
  sentiment: z.enum(SENTIMENTS),
  summary: z.string().trim().min(5).max(400),
  suggested_department: z.enum(DEPARTMENTS),
  suggested_next_action: z.string().trim().min(5).max(500),
  escalation_recommended: z.boolean(),
});
export type AiAnalysis = z.infer<typeof aiAnalysisSchema>;

export const complaintUpdateSchema = z
  .object({
    status: z.enum(STATUSES).optional(),
    priority: z.enum(PRIORITIES).optional(),
    category: z.enum(CATEGORIES).optional(),
    department: z.enum(DEPARTMENTS).optional(),
    requires_manual_review: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export type ComplaintUpdate = z.infer<typeof complaintUpdateSchema>;

export const noteInputSchema = z.object({
  body: trimmed(1, 2000, "Note"),
});

export type ComplaintRow = {
  id: string;
  reference: string;
  customer_name: string;
  customer_email: string;
  subject: string;
  description: string;
  product: string;
  submitted_on: string;
  status: Status;
  category: Category;
  priority: Priority;
  department: Department;
  requires_manual_review: boolean;
  processed_via: "n8n" | "direct" | "seed";
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  analysis_mode?: AnalysisMode | null;
  sentiment?: Sentiment | null;
};

export type AnalysisRow = {
  mode: AnalysisMode;
  provider: string;
  model: string | null;
  category: Category;
  priority: Priority;
  sentiment: Sentiment;
  summary: string;
  suggested_department: Department;
  suggested_action: string;
  escalation_recommended: boolean;
  error: string | null;
  latency_ms: number | null;
  created_at: string;
};

export type NoteRow = { id: string; author: string; body: string; created_at: string };
export type EventRow = {
  id: string;
  event_type: string;
  field: string | null;
  old_value: string | null;
  new_value: string | null;
  actor: string;
  created_at: string;
};
export type NotificationRow = {
  id: string;
  complaint_id: string | null;
  reference?: string | null;
  kind: string;
  recipient: string | null;
  subject: string;
  status: "pending" | "sent" | "failed" | "skipped";
  reason: string | null;
  workflow: string;
  created_at: string;
  sent_at: string | null;
};
export type AutomationEventRow = {
  id: string;
  workflow: string;
  level: "info" | "warning" | "error";
  event: string;
  message: string;
  complaint_id: string | null;
  reference?: string | null;
  created_at: string;
};
