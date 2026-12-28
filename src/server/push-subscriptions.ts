import { sql } from "drizzle-orm";
import { db } from "../db/index.js";

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

const PUSH_SERVICE_HOSTS = new Set([
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

export function isValidPushSubscription(
  value: unknown,
): value is PushSubscriptionPayload {
  if (typeof value !== "object" || value === null) return false;

  const subscription = value as Partial<PushSubscriptionPayload>;
  if (
    typeof subscription.endpoint !== "string" ||
    subscription.endpoint.length > 4096 ||
    typeof subscription.keys !== "object" ||
    subscription.keys === null ||
    typeof subscription.keys.p256dh !== "string" ||
    typeof subscription.keys.auth !== "string" ||
    !subscription.keys.p256dh ||
    !subscription.keys.auth ||
    subscription.keys.p256dh.length > 512 ||
    subscription.keys.auth.length > 512
  ) {
    return false;
  }

  try {
    const endpoint = new URL(subscription.endpoint);
    return (
      endpoint.protocol === "https:" &&
      !endpoint.username &&
      !endpoint.password &&
      PUSH_SERVICE_HOSTS.has(endpoint.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export async function savePushSubscription(
  account: { userId: string | null; adminId: string | null },
  subscription: PushSubscriptionPayload,
  userAgent: string | null,
  language: string,
): Promise<boolean> {
  if (Boolean(account.userId) === Boolean(account.adminId)) {
    throw new Error("A push subscription must belong to exactly one account.");
  }

  const result = await db.execute(sql`
    INSERT INTO push_subscriptions (
      user_id, admin_id, endpoint, p256dh, auth, user_agent, language, updated_at
    ) VALUES (
      ${account.userId},
      ${account.adminId},
      ${subscription.endpoint},
      ${subscription.keys.p256dh},
      ${subscription.keys.auth},
      ${userAgent},
      ${language === "en" ? "en" : "ar"},
      NOW()
    )
    ON CONFLICT (endpoint) DO UPDATE SET
      p256dh = EXCLUDED.p256dh,
      auth = EXCLUDED.auth,
      user_agent = EXCLUDED.user_agent,
      language = EXCLUDED.language,
      updated_at = NOW()
    WHERE push_subscriptions.user_id IS NOT DISTINCT FROM EXCLUDED.user_id
      AND push_subscriptions.admin_id IS NOT DISTINCT FROM EXCLUDED.admin_id
    RETURNING id
  `);

  return ((result as { rows?: unknown[] }).rows?.length || 0) > 0;
}
