import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema.js";
declare global {
  var _postgresPool: Pool | undefined;
}

function handleIdleClientError(err: any) {
  const msg = err?.message || String(err);
  // Normal idle socket closures by Cloud SQL proxy / PostgreSQL are auto-recycled by pg pool
  const isExpectedIdleClose =
    msg.includes("Connection terminated") ||
    msg.includes("ECONNRESET") ||
    msg.includes("57P01") ||
    msg.includes("socket closed") ||
    err?.code === "ECONNRESET";

  if (!isExpectedIdleClose && process.env.NODE_ENV !== "production") {
    console.log("[DB Pool Notice] Client recycled:", msg);
  }
}

export const createPool = () => {
  if (!global._postgresPool) {
    const isServerless =
      process.env.VERCEL === "1" ||
      Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME);

    const dbUrl = process.env.DATABASE_URL?.trim();
    const isLocalDbUrl =
      !dbUrl || dbUrl.includes("localhost") || dbUrl.includes("127.0.0.1");

    // In AI Studio / Cloud Run, SQL_HOST provides the Cloud SQL Unix socket path
    // (AI Studio also sets a localhost DATABASE_URL alongside SQL_HOST)
    if (process.env.SQL_HOST && isLocalDbUrl) {
      console.log(`[DB] connecting via: ${process.env.SQL_HOST}`);
      global._postgresPool = new Pool({
        host: process.env.SQL_HOST,
        user: process.env.SQL_USER,
        password: process.env.SQL_PASSWORD,
        database: process.env.SQL_DB_NAME,
        max: isServerless ? 1 : 10,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 45000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
      });

      // Prevent unhandled pool-level errors from crashing the application
      global._postgresPool.on("error", handleIdleClientError);
    } else if (dbUrl) {
      // In Vercel / Neon / standalone production environments
      let dbHost = "DATABASE_URL";
      try {
        dbHost = new URL(dbUrl).host || "DATABASE_URL";
      } catch {
        dbHost = "DATABASE_URL";
      }
      console.log(`[DB] connecting via: ${dbHost}`);
      const requiresSsl =
        dbUrl.includes("sslmode=require") ||
        (!isLocalDbUrl && process.env.NODE_ENV === "production");

      global._postgresPool = new Pool({
        connectionString: dbUrl,
        max: isServerless ? 1 : 10,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 45000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
        ssl: requiresSsl ? { rejectUnauthorized: false } : undefined,
      });

      global._postgresPool.on("error", handleIdleClientError);
    } else {
      console.log("[DB] connecting via: 127.0.0.1");
      global._postgresPool = new Pool({
        host: "127.0.0.1",
        user: "postgres",
        password: "",
        database: "postgres",
        max: isServerless ? 1 : 10,
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 45000,
        keepAlive: true,
        keepAliveInitialDelayMillis: 10000,
      });

      global._postgresPool.on("error", handleIdleClientError);
    }
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
export type DatabaseExecutor =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Generic retry helper for database operations to gracefully handle
 * Cloud SQL scale-to-zero wake-up latency and transient connection resets.
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  options: {
    retries?: number;
    delayMs?: number;
    label?: string;
  } = {},
): Promise<T> {
  const { retries = 5, delayMs = 2000, label = "Database operation" } = options;
  let lastError: any;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await operation();
    } catch (err: any) {
      lastError = err;
      const msg = [
        err?.message,
        err?.cause?.message,
        err?.cause?.cause?.message,
      ]
        .filter(Boolean)
        .join(" ");
      const isTransient =
        msg.includes("Connection terminated") ||
        msg.includes("timeout") ||
        msg.includes("ECONNREFUSED") ||
        msg.includes("ENOENT") ||
        msg.includes("57P01") || // admin_shutdown
        err?.code === "ECONNRESET" ||
        err?.code === "ETIMEDOUT" ||
        err?.code === "ECONNREFUSED" ||
        err?.code === "ENOENT" ||
        err?.code === "57P01";

      const cause = err instanceof Error ? err.cause : undefined;
      console.warn(
        `[${label}] Attempt ${attempt}/${retries} failed (${msg || "Unknown error"}). Cause:`,
        cause ?? err,
      );

      if (!isTransient || attempt === retries) {
        if (err instanceof Error) {
          throw err;
        }
        throw new Error(msg || `${label} failed`, { cause: err });
      }
      const waitTime = delayMs * Math.pow(1.5, attempt - 1);
      console.warn(
        `[${label}] Retrying in ${Math.round(waitTime)}ms...`,
      );
      await new Promise((resolve) => setTimeout(resolve, waitTime));
    }
  }
  if (lastError instanceof Error) {
    throw lastError;
  }
  throw new Error(`${label} failed`, { cause: lastError });
}

/**
 * Idempotently verifies the new columns for Band Pack and Handover Condition Check exist.
 * Note: DDL / schema alterations are handled via Drizzle & Cloud SQL migrations.
 */
export async function ensureEnhancedColumns(): Promise<void> {
  try {
    await withRetry(
      async () => {
        const res = await pool.query(`
          SELECT column_name 
          FROM information_schema.columns 
          WHERE table_name = 'reservations' 
            AND column_name IN (
              'band_pack_id', 
              'condition_status', 
              'condition_notes', 
              'condition_photo_url', 
              'condition_tags', 
              'condition_checked_at', 
              'condition_checked_by'
            );
        `);
        const foundColumns = res.rows.map((r: any) => r.column_name);
        console.log(
          `[DB] Enhanced reservation columns verified (${foundColumns.length}/7 present).`,
        );
      },
      { retries: 5, delayMs: 2500, label: "Enhanced Columns Check" },
    );
  } catch (err: any) {
    console.warn("[DB Warning] Column check notice:", err?.message || err);
  }
}

/**
 * Idempotently verifies push notification tables exist.
 * Note: DDL / schema alterations are handled via Drizzle migrations.
 */
export async function ensurePushTables(): Promise<void> {
  try {
    await withRetry(
      async () => {
        const res = await pool.query(`
          SELECT table_name 
          FROM information_schema.tables 
          WHERE table_name IN ('push_subscriptions', 'admin_push_preferences');
        `);
        const found = res.rows.map((r: any) => r.table_name);
        console.log(
          `[DB] Push notification tables verified (${found.length}/2 present).`,
        );
      },
      { retries: 5, delayMs: 2000, label: "Push Notification Tables Check" },
    );
  } catch (err: any) {
    console.warn("[DB Warning] Push tables check notice:", err?.message || err);
  }
}

/**
 * Idempotently verifies service-specific instrument visibility tables and columns exist.
 * Note: DDL / schema alterations are handled via Drizzle & Cloud SQL migrations.
 */
export async function ensureServiceVisibilitySchema(): Promise<void> {
  try {
    await withRetry(
      async () => {
        const [tablesRes, colsRes] = await Promise.all([
          pool.query(`
            SELECT table_name 
            FROM information_schema.tables 
            WHERE table_schema = 'public'
              AND table_name IN ('services', 'user_services', 'service_assignment_audit_log');
          `),
          pool.query(`
            SELECT column_name 
            FROM information_schema.columns 
            WHERE table_schema = 'public'
              AND table_name = 'instruments' 
              AND column_name = 'service_id';
          `),
        ]);
        const foundTables = tablesRes.rows.map((r: any) => r.table_name);
        const hasServiceIdCol = colsRes.rows.length > 0;
        console.log(
          `[DB] Service visibility schema verified (${foundTables.length}/3 tables, service_id column: ${hasServiceIdCol ? "present" : "missing"}).`,
        );
      },
      { retries: 5, delayMs: 2000, label: "Service Visibility Tables Check" },
    );
  } catch (err: any) {
    console.warn(
      "[DB Warning] Service visibility tables check notice:",
      err?.message || err,
    );
  }
}

/**
 * Idempotently verifies door access tables and columns exist.
 * Note: DDL / schema alterations are handled via Drizzle migrations.
 */
export async function ensureDoorAccessSchema(): Promise<void> {
  try {
    await withRetry(
      async () => {
        const [tablesRes, resColsRes, pushColsRes] = await Promise.all([
          pool.query(`
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
              AND table_name = 'door_passcodes';
          `),
          pool.query(`
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'reservations'
              AND column_name IN (
                'door_access_type',
                'door_passcode_id',
                'door_access_message',
                'door_temp_code',
                'door_opener_admin_id',
                'door_closer_admin_id'
              );
          `),
          pool.query(`
            SELECT column_name
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'admin_push_preferences'
              AND column_name = 'notify_auto_approved';
          `),
        ]);
        const hasTable = tablesRes.rows.length > 0;
        const foundResCols = resColsRes.rows.length;
        const hasAutoApprovedCol = pushColsRes.rows.length > 0;
        console.log(
          `[DB] Door access schema verified (door_passcodes: ${hasTable ? "present" : "missing"}, reservation cols: ${foundResCols}/6, notify_auto_approved: ${hasAutoApprovedCol ? "present" : "missing"}).`,
        );
      },
      { retries: 5, delayMs: 2000, label: "Door Access Schema Check" },
    );
  } catch (err: any) {
    console.warn(
      "[DB Warning] Door access schema check notice:",
      err?.message || err,
    );
  }
}
