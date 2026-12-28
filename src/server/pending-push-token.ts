import crypto from "crypto";
import { and, eq, gt, lte } from "drizzle-orm";
import { db } from "../db/index.js";
import { pendingPushTokens, users } from "../db/schema.js";

export const PENDING_PUSH_TOKEN_TTL_MS = 30 * 60 * 1000;

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createPendingPushToken(userId: string): Promise<{
  token: string;
  expiresAt: string;
}> {
  const now = new Date();
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(now.getTime() + PENDING_PUSH_TOKEN_TTL_MS);

  await db.delete(pendingPushTokens).where(lte(pendingPushTokens.expiresAt, now));
  await db.delete(pendingPushTokens).where(eq(pendingPushTokens.userId, userId));
  await db.insert(pendingPushTokens).values({
    userId,
    tokenHash: hashToken(token),
    expiresAt,
  });

  return { token, expiresAt: expiresAt.toISOString() };
}

export async function resolvePendingPushToken(
  token: string,
): Promise<string | null> {
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;

  const [record] = await db
    .select({ userId: pendingPushTokens.userId })
    .from(pendingPushTokens)
    .innerJoin(users, eq(users.id, pendingPushTokens.userId))
    .where(
      and(
        eq(pendingPushTokens.tokenHash, hashToken(token)),
        gt(pendingPushTokens.expiresAt, new Date()),
        eq(users.approvalStatus, "pending"),
        eq(users.isActive, false),
      ),
    )
    .limit(1);

  return record?.userId || null;
}

export async function consumePendingPushToken(token: string): Promise<void> {
  if (!/^[a-f0-9]{64}$/i.test(token)) return;
  await db
    .delete(pendingPushTokens)
    .where(eq(pendingPushTokens.tokenHash, hashToken(token)));
}
