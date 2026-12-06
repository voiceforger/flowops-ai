import { connection } from "next/server";
import { toCsv } from "@/lib/csv";
import { handleRouteError } from "@/lib/http";
import { parseRange } from "@/lib/range";
import { exportRows } from "@/lib/repo/analytics";

const COLUMNS = [
  "reference",
  "created_at",
  "submitted_on",
  "customer_name",
  "customer_email",
  "product",
  "subject",
  "status",
  "category",
  "priority",
  "department",
  "requires_manual_review",
  "sentiment",
  "escalation_recommended",
  "analysis_mode",
  "ai_summary",
  "resolved_at",
  "resolution_hours",
  "processed_via",
];

export async function GET(req: Request) {
  await connection();
  try {
    const range = parseRange(new URL(req.url).searchParams);
    const rows = await exportRows(range);
    const csv = toCsv(
      COLUMNS,
      rows.map((r) => COLUMNS.map((c) => r[c])),
    );
    return new Response(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="flowops-complaints_${range.from}_to_${range.to}.csv"`,
        "cache-control": "no-store",
      },
    });
  } catch (err) {
    return handleRouteError(err, "GET /api/reports/export");
  }
}
