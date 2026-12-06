import { connection } from "next/server";
import { publicConfigSummary } from "@/lib/config";
import { json } from "@/lib/http";

export async function GET() {
  await connection();
  return json(publicConfigSummary());
}
