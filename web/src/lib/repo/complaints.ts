import "server-only";
import { query, queryOne, withTransaction } from "../db";
import {
  CATEGORIES,
  PRIORITIES,
  STATUSES,
  RESOLVED_STATUSES,
  type AnalysisRow,
  type ComplaintRow,
  type ComplaintUpdate,
  type EventRow,
  type NoteRow,
  type NotificationRow,
} from "../domain";
import { SAVE_COMPLAINT_SQL } from "../save-complaint-sql";

const COMPLAINT_COLUMNS = `c.id, c.reference, c.customer_name, c.customer_email, c.subject, c.description, c.product,
  to_char(c.submitted_on, 'YYYY-MM-DD') AS submitted_on, c.status, c.category, c.priority, c.department,
  c.requires_manual_review, c.processed_via, c.is_demo, c.created_at, c.updated_at, c.resolved_at`;

export async function findByIdempotencyKey(key: string) {
  return queryOne<{ id: string; reference: string }>("SELECT id, reference FROM complaints WHERE idempotency_key = $1", [key]);
}

/** Same email + subject + description within the window → treat as a duplicate submission. */
export async function findRecentDuplicate(email: string, subject: string, description: string, minutes = 10) {
  return queryOne<{ id: string; reference: string }>(
    `SELECT id, reference FROM complaints
      WHERE lower(customer_email) = lower($1) AND subject = $2 AND description = $3
        AND created_at > now() - make_interval(mins => $4)
      ORDER BY created_at DESC LIMIT 1`,
    [email, subject, description, minutes],
  );
}

export async function saveComplaintWithAnalysis(payload: Record<string, unknown>) {
  const row = await queryOne<{ id: string; reference: string; created: boolean }>(SAVE_COMPLAINT_SQL, [JSON.stringify(payload)]);
  if (row) return row;
  // Lost a race with a concurrent insert of the same key (e.g. n8n finished after the app timed out).
  const existing = await findByIdempotencyKey(String(payload.idempotency_key));
  if (existing) return { ...existing, created: false };
  throw new Error("Complaint was not stored (no row returned).");
}

export async function getComplaint(id: string): Promise<ComplaintRow | null> {
  if (!isUuid(id)) return null;
  return queryOne<ComplaintRow>(
    `SELECT ${COMPLAINT_COLUMNS}, a.mode AS analysis_mode, a.sentiment
       FROM complaints c LEFT JOIN ai_analyses a ON a.complaint_id = c.id WHERE c.id = $1`,
    [id],
  );
}

export async function getComplaintDetail(id: string) {
  const complaint = await getComplaint(id);
  if (!complaint) return null;
  const [analysis, notes, events, notifications] = await Promise.all([
    queryOne<AnalysisRow>(
      `SELECT mode, provider, model, category, priority, sentiment, summary, suggested_department, suggested_action,
              escalation_recommended, error, latency_ms, created_at FROM ai_analyses WHERE complaint_id = $1`,
      [id],
    ),
    query<NoteRow>("SELECT id, author, body, created_at FROM complaint_notes WHERE complaint_id = $1 ORDER BY created_at DESC", [id]),
    query<EventRow>(
      "SELECT id, event_type, field, old_value, new_value, actor, created_at FROM complaint_events WHERE complaint_id = $1 ORDER BY created_at DESC, id",
      [id],
    ),
    query<NotificationRow>(
      `SELECT id, complaint_id, kind, recipient, subject, status, reason, workflow, created_at, sent_at
         FROM notifications WHERE complaint_id = $1 ORDER BY created_at DESC`,
      [id],
    ),
  ]);
  return { complaint, analysis, notes, events, notifications };
}

export type ListFilters = {
  q?: string;
  status?: string;
  category?: string;
  priority?: string;
  review?: boolean;
  sort?: "newest" | "oldest" | "priority" | "updated";
  page?: number;
  pageSize?: number;
};

const SORTS: Record<NonNullable<ListFilters["sort"]>, string> = {
  newest: "c.created_at DESC",
  oldest: "c.created_at ASC",
  updated: "c.updated_at DESC",
  priority: "array_position(ARRAY['Critical','High','Medium','Low'], c.priority), c.created_at DESC",
};

export async function listComplaints(f: ListFilters) {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    params.push(v);
    where.push(sql.replace("?", `$${params.length}`));
  };

  if (f.q) {
    const like = `%${f.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    params.push(like);
    const n = params.length;
    where.push(
      `(c.reference ILIKE $${n} OR c.customer_name ILIKE $${n} OR c.customer_email ILIKE $${n} OR c.subject ILIKE $${n} OR c.description ILIKE $${n} OR c.product ILIKE $${n})`,
    );
  }
  if (f.status && (STATUSES as readonly string[]).includes(f.status)) add("c.status = ?", f.status);
  // Grouped filters used by the dashboard cards (same definitions as the dashboard counts).
  if (f.status === "open") where.push(`c.status IN ('New','Assigned','Waiting for Customer')`);
  if (f.status === "resolved") where.push(`c.status IN ('Resolved','Closed')`);
  if (f.status === "unresolved") where.push(`c.status NOT IN ('Resolved','Closed')`);
  if (f.priority === "urgent") where.push(`c.priority IN ('High','Critical')`);
  if (f.category && (CATEGORIES as readonly string[]).includes(f.category)) add("c.category = ?", f.category);
  if (f.priority && (PRIORITIES as readonly string[]).includes(f.priority)) add("c.priority = ?", f.priority);
  if (f.review) where.push("c.requires_manual_review = true");

  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const pageSize = Math.min(Math.max(f.pageSize ?? 15, 5), 100);
  const page = Math.max(f.page ?? 1, 1);
  const order = SORTS[f.sort ?? "newest"] ?? SORTS.newest;

  const [rows, total] = await Promise.all([
    query<ComplaintRow>(
      `SELECT ${COMPLAINT_COLUMNS}, a.mode AS analysis_mode, a.sentiment
         FROM complaints c LEFT JOIN ai_analyses a ON a.complaint_id = c.id
         ${whereSql} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
      params,
    ),
    queryOne<{ n: string }>(`SELECT count(*) AS n FROM complaints c ${whereSql}`, params),
  ]);
  return { rows, total: Number(total?.n ?? 0), page, pageSize };
}

export async function updateComplaint(id: string, patch: ComplaintUpdate, actor: string) {
  return withTransaction(async (db) => {
    const cur = await db.query<ComplaintRow>(`SELECT ${COMPLAINT_COLUMNS} FROM complaints c WHERE c.id = $1 FOR UPDATE`, [id]);
    const before = cur.rows[0];
    if (!before) return null;

    const changes: Array<{ field: keyof ComplaintUpdate; old: string; new: string }> = [];
    for (const [field, value] of Object.entries(patch) as Array<[keyof ComplaintUpdate, string | boolean]>) {
      if (value === undefined) continue;
      const old = before[field as keyof ComplaintRow];
      if (String(old) !== String(value)) changes.push({ field, old: String(old), new: String(value) });
    }
    if (changes.length === 0) return { complaint: before, changes };

    const sets: string[] = [];
    const params: unknown[] = [id];
    for (const ch of changes) {
      params.push(patch[ch.field]);
      sets.push(`${ch.field} = $${params.length}`);
    }
    const statusChange = changes.find((c) => c.field === "status");
    if (statusChange) {
      const nowResolved = (RESOLVED_STATUSES as string[]).includes(statusChange.new);
      const wasResolved = (RESOLVED_STATUSES as string[]).includes(statusChange.old);
      if (nowResolved && !wasResolved) sets.push("resolved_at = now()");
      if (!nowResolved) sets.push("resolved_at = NULL");
    }
    sets.push("updated_at = now()");
    await db.query(`UPDATE complaints SET ${sets.join(", ")} WHERE id = $1`, params);

    for (const ch of changes) {
      await db.query(
        `INSERT INTO complaint_events (complaint_id, event_type, field, old_value, new_value, actor)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, ch.field === "status" ? "status_changed" : "field_changed", ch.field, ch.old, ch.new, actor],
      );
    }
    const after = await db.query<ComplaintRow>(`SELECT ${COMPLAINT_COLUMNS} FROM complaints c WHERE c.id = $1`, [id]);
    return { complaint: after.rows[0], changes };
  });
}

export async function addNote(id: string, body: string, author: string) {
  return withTransaction(async (db) => {
    const exists = await db.query("SELECT 1 FROM complaints WHERE id = $1 FOR UPDATE", [id]);
    if (exists.rowCount === 0) return null;
    const note = await db.query<NoteRow>(
      "INSERT INTO complaint_notes (complaint_id, author, body) VALUES ($1, $2, $3) RETURNING id, author, body, created_at",
      [id, author, body],
    );
    await db.query(
      "INSERT INTO complaint_events (complaint_id, event_type, new_value, actor) VALUES ($1, 'note_added', $2, $3)",
      [id, body.length > 80 ? `${body.slice(0, 79)}…` : body, author],
    );
    await db.query("UPDATE complaints SET updated_at = now() WHERE id = $1", [id]);
    return note.rows[0];
  });
}

export function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
