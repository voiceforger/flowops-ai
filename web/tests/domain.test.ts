import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "@/lib/csv";
import { complaintInputSchema, complaintUpdateSchema } from "@/lib/domain";
import { parseRange } from "@/lib/range";
import { SAVE_COMPLAINT_SQL } from "@/lib/save-complaint-sql";
import { fillDailySeries, median, percentile } from "@/lib/stats";

const today = new Date().toISOString().slice(0, 10);
const good = { customer_name: "Alex Morgan", customer_email: "Alex@Example.com ", subject: "Late delivery", description: "My parcel is two weeks late.", product: "Smart Plug", submitted_on: today };

describe("complaint input validation", () => {
  it("accepts a valid complaint and normalises email", () => {
    const r = complaintInputSchema.safeParse(good);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.customer_email).toBe("alex@example.com");
  });

  it.each([
    ["customer_name", "A"],
    ["customer_email", "not-an-email"],
    ["subject", "x"],
    ["description", "short"],
    ["product", ""],
    ["submitted_on", "2020-13-45"],
    ["submitted_on", "2999-01-01"],
  ])("rejects invalid %s", (field, value) => {
    const r = complaintInputSchema.safeParse({ ...good, [field]: value });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.issues[0].path[0]).toBe(field);
  });

  it("update schema rejects unknown fields and empty patches", () => {
    expect(complaintUpdateSchema.safeParse({}).success).toBe(false);
    expect(complaintUpdateSchema.safeParse({ status: "Deleted" }).success).toBe(false);
    expect(complaintUpdateSchema.safeParse({ customer_email: "x@example.com" }).success).toBe(false);
    expect(complaintUpdateSchema.safeParse({ status: "Resolved" }).success).toBe(true);
  });
});

describe("CSV export", () => {
  it("neutralises spreadsheet formulas", () => {
    expect(csvCell("=HYPERLINK(\"http://x\")")).toBe("\"'=HYPERLINK(\"\"http://x\"\")\"");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("-5")).toBe("'-5");
  });

  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
    expect(csvCell(null)).toBe("");
  });

  it("builds CRLF rows with a BOM", () => {
    const csv = toCsv(["a", "b"], [[1, "x"]]);
    expect(csv.startsWith("﻿a,b\r\n1,x")).toBe(true);
  });
});

describe("statistics", () => {
  it("median and p90", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90)).toBe(9);
  });

  it("fills missing days with zero", () => {
    const s = fillDailySeries([{ day: "2026-01-02", count: 5 }], "2026-01-01", "2026-01-03");
    expect(s).toEqual([
      { day: "2026-01-01", count: 0 },
      { day: "2026-01-02", count: 5 },
      { day: "2026-01-03", count: 0 },
    ]);
  });

  it("parseRange defaults, swaps and clamps", () => {
    const r = parseRange(new URLSearchParams("from=2026-03-10&to=2026-03-01"));
    expect(r).toEqual({ from: "2026-03-01", to: "2026-03-10" });
    const bad = parseRange(new URLSearchParams("from=nope"));
    expect(bad.to).toBe(today);
    const wide = parseRange(new URLSearchParams("from=2000-01-01&to=2026-01-01"));
    expect(wide.from > "2024-12-01").toBe(true);
  });
});

describe("n8n workflow exports", () => {
  const dir = path.resolve(__dirname, "../../n8n/workflows");
  const load = (f: string) => JSON.parse(readFileSync(path.join(dir, f), "utf8"));

  it("intake workflow stores complaints with the exact same SQL as the app", () => {
    const wf = load("complaint_intake_and_ai_analysis.json");
    const save = wf.nodes.find((n: { name: string }) => n.name === "Save Complaint + Analysis");
    expect(save.parameters.query).toBe(SAVE_COMPLAINT_SQL);
  });

  it.each(["complaint_intake_and_ai_analysis.json", "complaint_status_notification.json", "daily_operations_summary.json"])(
    "%s has valid connections and never marks email sent outside the Send Email success output",
    (file) => {
      const wf = load(file);
      const names = new Set(wf.nodes.map((n: { name: string }) => n.name));
      for (const [from, conn] of Object.entries(wf.connections as Record<string, { main: Array<Array<{ node: string }>> }>)) {
        expect(names.has(from)).toBe(true);
        for (const out of conn.main) for (const c of out) expect(names.has(c.node)).toBe(true);
      }
      // The only path into "Log Notification: Sent" is output 0 (success) of a Send Email node.
      for (const [from, conn] of Object.entries(wf.connections as Record<string, { main: Array<Array<{ node: string }>> }>)) {
        conn.main.forEach((out, idx) => {
          if (out.some((c) => c.node === "Log Notification: Sent")) {
            const node = wf.nodes.find((n: { name: string }) => n.name === from);
            expect(node.type).toBe("n8n-nodes-base.emailSend");
            expect(idx).toBe(0);
          }
        });
      }
      // Webhooks are protected by header auth.
      for (const n of wf.nodes.filter((n: { type: string }) => n.type === "n8n-nodes-base.webhook")) {
        expect(n.parameters.authentication).toBe("headerAuth");
      }
    },
  );
});
