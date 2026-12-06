import { connection } from "next/server";
import { json } from "@/lib/http";
import { getHealth } from "@/lib/health";

/** Used by the Docker health check and the Automation Status page. 503 only when the database is down. */
export async function GET() {
  await connection();
  const health = await getHealth();
  return json(health, health.overall === "down" ? 503 : 200);
}
