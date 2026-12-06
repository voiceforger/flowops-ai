import "server-only";
import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { getConfig } from "./config";

declare global {
  var __flowopsPool: Pool | undefined;
}

export class DatabaseUnavailableError extends Error {
  constructor(message = "The database is not reachable.") {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

function pool(): Pool {
  if (!globalThis.__flowopsPool) {
    const { databaseUrl } = getConfig();
    if (!databaseUrl) throw new DatabaseUnavailableError("DATABASE_URL is not configured.");
    globalThis.__flowopsPool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    globalThis.__flowopsPool.on("error", (err) => console.error("[db] idle client error", err.message));
  }
  return globalThis.__flowopsPool;
}

const CONNECTION_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "EAI_AGAIN", "57P01", "57P03", "3D000", "28P01"]);

function wrap(err: unknown): never {
  const code = (err as { code?: string })?.code;
  const msg = (err as Error)?.message ?? "";
  if ((code && CONNECTION_CODES.has(code)) || /timeout exceeded when trying to connect|Connection terminated/i.test(msg)) {
    throw new DatabaseUnavailableError();
  }
  throw err;
}

export async function query<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
  try {
    const res = await pool().query<T>(text, params);
    return res.rows;
  } catch (err) {
    wrap(err);
  }
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  let client: PoolClient;
  try {
    client = await pool().connect();
  } catch (err) {
    wrap(err);
  }
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    wrap(err);
  } finally {
    client.release();
  }
}
