import { connection } from "next/server";
import { handleRouteError, json } from "@/lib/http";
import { getHealth } from "@/lib/health";
import { getAutomationOverview } from "@/lib/repo/automation";

export async function GET() {
  await connection();
  try {
    const [health, overview] = await Promise.all([getHealth(), getAutomationOverview()]);
    return json({ health, ...overview });
  } catch (err) {
    return handleRouteError(err, "GET /api/automation");
  }
}
