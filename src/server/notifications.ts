import { Router, Request, Response } from "express";
import { db } from "../db/index.js";
import { notifications } from "../db/schema.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { validateSession } from "./session-manager.js";
import { sendSafeErrorResponse } from "./error-response.js";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeUuidList(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of input) {
    if (typeof item === "string" && UUID_REGEX.test(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out.slice(0, 200);
}

const router = Router();

/**
 * Helper to resolve authenticated user ID from Authorization header or query param
 */
async function resolveAccountId(
  req: Request,
): Promise<{ userId: string | null; adminId: string | null }> {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.substring(7)
    : (req.headers["x-session-token"] as string);

  if (token) {
    const { valid, session } = await validateSession(token);
    if (valid && session) {
      if (session.role === "user" && session.userId) {
        return { userId: session.userId, adminId: null };
      }
      if (
        (session.role === "admin" ||
          session.role === "super_admin" ||
          session.role === "room_servant") &&
        session.adminId
      ) {
        return { userId: null, adminId: session.adminId };
      }
    }
  }
  return { userId: null, adminId: null };
}

/**
 * 1. GET /api/notifications
 * Fetch user notifications with unread badge count
 */
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, adminId } = await resolveAccountId(req);
    if (!userId && !adminId) {
      res.json({ success: true, notifications: [], unreadCount: 0 });
      return;
    }

    const condition = userId
      ? sql`n.user_id = ${userId}`
      : sql`n.admin_id = ${adminId}`;

    const result = await db.execute(sql`
      SELECT n.id, n.user_id, n.admin_id, n.type, n.message, n.is_read, n.reservation_id, n.created_at,
             r.status as reservation_status, r.service_name, r.rejection_reason, r.series_id, r.is_type_request, r.instrument_id, i.name as instrument_name, i.alias as instrument_alias,
             r.user_id as reservation_user_id,
             COALESCE(u.name, ru.name) as user_name,
             (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date::text as reservation_date,
             to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'FMHH24:MI') as start_time_24,
             to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'FMHH24:MI') as end_time_24,
             to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'FMHH12:MI AM') as start_time_12,
             to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'FMHH12:MI AM') as end_time_12,
             round(extract(epoch from (upper(r.time_range) - lower(r.time_range))) / 3600)::int as duration_hours
      FROM notifications n
      LEFT JOIN reservations r ON n.reservation_id = r.id
      LEFT JOIN instruments i ON r.instrument_id = i.id
      LEFT JOIN users u ON n.user_id = u.id
      LEFT JOIN users ru ON r.user_id = ru.id
      WHERE ${condition}
      ORDER BY n.created_at DESC
      LIMIT 100
    `);

    const countRes = await db.execute(sql`
      SELECT COUNT(*)::int as unread_count FROM notifications n WHERE ${condition} AND n.is_read = false
    `);

    res.json({
      success: true,
      notifications: (result as any).rows || [],
      unreadCount: Number((countRes as any).rows?.[0]?.unread_count || 0),
    });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Notifications] Fetch error:", err);
  }
});

/**
 * 2. POST /api/notifications/bulk-read
 * Mark selected notifications belonging to the authenticated account as read
 */
router.post("/bulk-read", async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, adminId } = await resolveAccountId(req);
    if (!userId && !adminId) {
      res.status(401).json({ success: false, error: "Not authenticated" });
      return;
    }

    const ids = sanitizeUuidList(req.body?.ids);
    if (ids.length === 0) {
      res.status(400).json({ success: false, error: "No notification IDs provided." });
      return;
    }

    const ownerCond = userId
      ? eq(notifications.userId, userId)
      : eq(notifications.adminId, adminId!);

    const updated = await db
      .update(notifications)
      .set({ isRead: true })
      .where(and(ownerCond, inArray(notifications.id, ids)))
      .returning({ id: notifications.id });

    res.json({
      success: true,
      updatedCount: updated.length,
    });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Notifications] Bulk read error:", err);
  }
});

/**
 * 3. DELETE /api/notifications/bulk
 * Delete selected notifications belonging to the authenticated account
 */
router.delete("/bulk", async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, adminId } = await resolveAccountId(req);
    if (!userId && !adminId) {
      res.status(401).json({ success: false, error: "Not authenticated" });
      return;
    }

    const ids = sanitizeUuidList(req.body?.ids);
    if (ids.length === 0) {
      res.status(400).json({ success: false, error: "No notification IDs provided." });
      return;
    }

    const ownerCond = userId
      ? eq(notifications.userId, userId)
      : eq(notifications.adminId, adminId!);

    const deleted = await db
      .delete(notifications)
      .where(and(ownerCond, inArray(notifications.id, ids)))
      .returning({ id: notifications.id });

    res.json({
      success: true,
      deletedCount: deleted.length,
    });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Notifications] Bulk delete error:", err);
  }
});

/**
 * 4. POST /api/notifications/:id/read
 * Mark a single notification as read
 */
router.post("/:id/read", async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    const { userId, adminId } = await resolveAccountId(req);
    if (!userId && !adminId) {
      res.status(401).json({ success: false, error: "Not authenticated" });
      return;
    }

    const ownerCond = userId
      ? sql`user_id = ${userId}`
      : sql`admin_id = ${adminId}`;

    const result = await db.execute(sql`
      UPDATE notifications 
      SET is_read = true 
      WHERE id = ${id} AND ${ownerCond}
      RETURNING *
    `);

    res.json({ success: true, notification: (result as any).rows?.[0] });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Notifications] Mark read error:", err);
  }
});

/**
 * 5. POST /api/notifications/mark-all-read
 * Mark all notifications for user as read
 */

router.post(
  "/mark-all-read",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { userId, adminId } = await resolveAccountId(req);

      if (!userId && !adminId) {
        res.status(400).json({ success: false, error: "Not authenticated" });
        return;
      }

      const condition = userId
        ? sql`user_id = ${userId}`
        : sql`admin_id = ${adminId}`;

      await db.execute(sql`
        UPDATE notifications SET is_read = true WHERE ${condition} AND is_read = false
      `);

      res.json({ success: true, message: "All notifications marked as read" });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Notifications] Mark all read error:", err);
    }
  },
);

export default router;
