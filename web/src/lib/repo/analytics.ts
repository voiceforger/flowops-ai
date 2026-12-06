import "server-only";
import { query, queryOne } from "../db";
import { CATEGORIES, PRIORITIES, STATUSES, type ComplaintRow } from "../domain";
import { fillDailySeries, mean, median, percentile } from "../stats";

const toNum = (v: unknown) => Number(v ?? 0);

function isoDay(d: Date) {
  return d.toISOString().slice(0, 10);
}

function countsFor<T extends readonly string[]>(keys: T, rows: Array<{ key: string; n: string }>) {
  const map = new Map(rows.map((r) => [r.key, toNum(r.n)]));
  return keys.map((k) => ({ name: k, count: map.get(k) ?? 0 }));
}

export async function getDashboard() {
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 86_400_000);

  const [totals, daily, byCat, byPri, recent, resolution, review, modes] = await Promise.all([
    queryOne<Record<string, string>>(
      `SELECT count(*) AS total,
              count(*) FILTER (WHERE status IN ('New','Assigned','Waiting for Customer')) AS open,
              count(*) FILTER (WHERE status = 'In Progress') AS in_progress,
              count(*) FILTER (WHERE status IN ('Resolved','Closed')) AS resolved,
              count(*) FILTER (WHERE priority IN ('High','Critical') AND status NOT IN ('Resolved','Closed')) AS high_open,
              count(*) FILTER (WHERE priority IN ('High','Critical')) AS high_total
         FROM complaints`,
    ),
    query<{ day: string; n: string }>(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS n
         FROM complaints WHERE created_at >= $1::date GROUP BY 1`,
      [isoDay(from)],
    ),
    query<{ key: string; n: string }>("SELECT category AS key, count(*) AS n FROM complaints GROUP BY 1"),
    query<{ key: string; n: string }>("SELECT priority AS key, count(*) AS n FROM complaints GROUP BY 1"),
    query<ComplaintRow>(
      `SELECT c.id, c.reference, c.customer_name, c.subject, c.status, c.category, c.priority, c.department,
              c.requires_manual_review, c.created_at, a.mode AS analysis_mode
         FROM complaints c LEFT JOIN ai_analyses a ON a.complaint_id = c.id
        ORDER BY c.created_at DESC LIMIT 8`,
    ),
    queryOne<{ avg_hours: string | null; n: string }>(
      `SELECT avg(extract(epoch FROM resolved_at - created_at) / 3600) AS avg_hours, count(*) AS n
         FROM complaints WHERE resolved_at IS NOT NULL`,
    ),
    queryOne<{ n: string }>("SELECT count(*) AS n FROM complaints WHERE requires_manual_review AND status NOT IN ('Resolved','Closed')"),
    query<{ mode: string; n: string }>("SELECT mode, count(*) AS n FROM ai_analyses GROUP BY 1"),
  ]);

  return {
    totals: {
      total: toNum(totals?.total),
      open: toNum(totals?.open),
      inProgress: toNum(totals?.in_progress),
      resolved: toNum(totals?.resolved),
      highPriorityOpen: toNum(totals?.high_open),
      highPriorityTotal: toNum(totals?.high_total),
    },
    resolution: {
      averageHours: resolution?.avg_hours == null ? null : Number(resolution.avg_hours),
      sampleSize: toNum(resolution?.n),
    },
    manualReviewOpen: toNum(review?.n),
    analysisModes: Object.fromEntries(modes.map((m) => [m.mode, toNum(m.n)])),
    volume: fillDailySeries(daily.map((d) => ({ day: d.day, count: toNum(d.n) })), isoDay(from), isoDay(to)),
    byCategory: countsFor(CATEGORIES, byCat),
    byPriority: countsFor(PRIORITIES, byPri),
    recent,
  };
}

export type ReportRange = { from: string; to: string };

export async function getReports({ from, to }: ReportRange) {
  const range = [from, to];
  const inRange = "created_at >= $1::date AND created_at < ($2::date + 1)";

  const [daily, byCat, byPri, byStatus, resolvedRows, byCatResolution] = await Promise.all([
    query<{ day: string; n: string }>(
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS n FROM complaints WHERE ${inRange} GROUP BY 1`,
      range,
    ),
    query<{ key: string; n: string }>(`SELECT category AS key, count(*) AS n FROM complaints WHERE ${inRange} GROUP BY 1`, range),
    query<{ key: string; n: string }>(`SELECT priority AS key, count(*) AS n FROM complaints WHERE ${inRange} GROUP BY 1`, range),
    query<{ key: string; n: string }>(`SELECT status AS key, count(*) AS n FROM complaints WHERE ${inRange} GROUP BY 1`, range),
    query<{ hours: string }>(
      `SELECT extract(epoch FROM resolved_at - created_at) / 3600 AS hours FROM complaints WHERE ${inRange} AND resolved_at IS NOT NULL`,
      range,
    ),
    query<{ category: string; avg_hours: string; n: string }>(
      `SELECT category, avg(extract(epoch FROM resolved_at - created_at) / 3600) AS avg_hours, count(*) AS n
         FROM complaints WHERE ${inRange} AND resolved_at IS NOT NULL GROUP BY 1`,
      range,
    ),
  ]);

  const statusCounts = countsFor(STATUSES, byStatus);
  const total = statusCounts.reduce((a, s) => a + s.count, 0);
  const resolvedCount = statusCounts.filter((s) => s.name === "Resolved" || s.name === "Closed").reduce((a, s) => a + s.count, 0);
  const hours = resolvedRows.map((r) => Number(r.hours));
  const catMap = new Map(byCatResolution.map((r) => [r.category, r]));

  return {
    range: { from, to },
    total,
    volume: fillDailySeries(daily.map((d) => ({ day: d.day, count: toNum(d.n) })), from, to),
    byCategory: countsFor(CATEGORIES, byCat),
    byPriority: countsFor(PRIORITIES, byPri),
    byStatus: statusCounts,
    resolution: {
      resolved: resolvedCount,
      resolutionRate: total ? resolvedCount / total : null,
      sampleSize: hours.length,
      averageHours: mean(hours),
      medianHours: median(hours),
      p90Hours: percentile(hours, 90),
      byCategory: CATEGORIES.map((c) => ({
        name: c,
        averageHours: catMap.has(c) ? Number(catMap.get(c)!.avg_hours) : null,
        resolved: toNum(catMap.get(c)?.n),
      })),
    },
  };
}

export async function exportRows({ from, to }: ReportRange) {
  return query<Record<string, unknown>>(
    `SELECT c.reference, c.created_at, to_char(c.submitted_on, 'YYYY-MM-DD') AS submitted_on, c.customer_name, c.customer_email,
            c.product, c.subject, c.status, c.category, c.priority, c.department, c.requires_manual_review,
            a.sentiment, a.escalation_recommended, a.mode AS analysis_mode, a.summary AS ai_summary,
            c.resolved_at, round((extract(epoch FROM c.resolved_at - c.created_at) / 3600)::numeric, 1) AS resolution_hours,
            c.processed_via
       FROM complaints c LEFT JOIN ai_analyses a ON a.complaint_id = c.id
      WHERE c.created_at >= $1::date AND c.created_at < ($2::date + 1)
      ORDER BY c.created_at DESC`,
    [from, to],
  );
}
