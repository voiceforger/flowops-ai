import { connection } from "next/server";
import { handleRouteError, json } from "@/lib/http";
import { parseRange } from "@/lib/range";
import { getReports } from "@/lib/repo/analytics";

export async function GET(req: Request) {
  await connection();
  try {
    return json(await getReports(parseRange(new URL(req.url).searchParams)));
  } catch (err) {
    return handleRouteError(err, "GET /api/reports");
  }
}
