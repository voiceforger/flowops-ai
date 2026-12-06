import { connection } from "next/server";
import { getConfig } from "@/lib/config";
import { handleRouteError, json } from "@/lib/http";
import { getDashboard } from "@/lib/repo/analytics";

export async function GET() {
  await connection();
  try {
    const data = await getDashboard();
    const { ai } = getConfig();
    return json({ ...data, aiMode: { provider: ai.provider, warning: ai.warning } });
  } catch (err) {
    return handleRouteError(err, "GET /api/dashboard");
  }
}
