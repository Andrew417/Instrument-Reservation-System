import { Router, Request, Response } from "express";
import {
  createReservation,
  createReservationSeries,
  editReservation,
  editReservationSeries,
  cancelReservation,
  runStatusTransitions,
  ensureCurrentReservationStatuses,
  evaluateReservationSubmission,
  getHardLimits,
} from "../services/reservation-logic.js";
import { db } from "../db/index.js";
import {
  reservations,
  users,
  admins,
  messages,
  reservationHistory,
} from "../db/schema.js";
import { asc, eq, sql } from "drizzle-orm";
import { validateSession } from "./session-manager.js";
import {
  getCairoDateString,
  getCairoParts,
  cairoDateTimeToDate,
  addDaysToDateString,
  parseLocalDate,
} from "../lib/date-utils.js";
import { sendPushToUser, sendPushToAdmins } from "../lib/push-service.js";
import { sendSafeErrorResponse } from "./error-response.js";
import { isFlexibleTimeEnabled } from "./dev-flags.js";
import { FLEXIBLE_MIN_DURATION_MINUTES } from "../constants/reservationTimes.js";
import { isDoorPasscodeStale } from "../services/door-passcode-logic.js";

const router = Router();

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

/**
 * 0. Get current hard limits
 */
router.get("/limits", async (_req: Request, res: Response): Promise<void> => {
  try {
    res.set(
      "Cache-Control",
      "no-store, no-cache, must-revalidate, proxy-revalidate",
    );
    const limits = await getHardLimits();
    res.json({ success: true, limits });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Reservations] Limits fetch error:", err);
  }
});

/**
 * Helper to safely extract user or admin ID from valid session token
 */
async function extractSessionIdentity(req: Request) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return null;
  }
  const token = authHeader.substring(7).trim();
  try {
    const sessionRes = await validateSession(token);
    if (sessionRes.valid && sessionRes.session) {
      const role = sessionRes.session.role;
      const isAdminPrivilege = role === "admin" || role === "super_admin";
      const hasAdminRow = isAdminPrivilege || role === "room_servant";
      return {
        userId: hasAdminRow ? null : sessionRes.session.userId,
        adminId: hasAdminRow ? sessionRes.session.adminId : null,
        role,
        isAdminPrivilege,
      };
    }
  } catch {
    // Ignore and fallback to body parameters
  }
  return null;
}

/**
 * Resolves who owns a new booking. Admins may book for a member via
 * `onBehalfOfUserId`; the admin id always comes from the session.
 */
async function resolveBookingOwner(req: Request) {
  const identity = await extractSessionIdentity(req);
  const onBehalfOfUserId = String(req.body?.onBehalfOfUserId ?? "").trim();

  if (!onBehalfOfUserId) {
    return identity
      ? { userId: identity.userId, adminId: identity.adminId }
      : {};
  }

  if (!identity?.isAdminPrivilege || !identity?.adminId) {
    throw new Error("Not authorized to book on behalf of a member.");
  }

  const [member] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, onBehalfOfUserId))
    .limit(1);
  if (!member) throw new Error("Member not found.");

  return { userId: member.id, adminId: identity.adminId };
}

/**
 * Resolve the calling user's OWN identity for "self-booking" features
 * like quick-rebook. Returns the users.id when a member session is present,
 * or the admins.id when an admin / super_admin / room_servant session is present.
 */
async function extractSelfBookingIdentity(
  req: Request,
): Promise<{ id: string; kind: "user" | "admin" } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const token = authHeader.substring(7).trim();
  try {
    const { valid, session } = await validateSession(token);
    if (!valid || !session) return null;
    const role = (session as any).role;
    const hasAdminRow =
      role === "admin" || role === "super_admin" || role === "room_servant";
    if (hasAdminRow) {
      const adminId =
        (session as any).adminId ?? (session as any).admin?.id ?? null;
      if (!adminId) return null;
      return { id: adminId, kind: "admin" };
    }
    const userId = (session as any).userId ?? (session as any).user?.id ?? null;
    if (!userId) return null;
    return { id: userId, kind: "user" };
  } catch {
    return null;
  }
}

/**
 * FIX: Returns true only when the Bearer token belongs to a super_admin session.
 * Never reads from the request body.
 */
async function resolveIsSuperAdmin(req: Request): Promise<boolean> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.substring(7).trim();
  try {
    const { valid, session } = await validateSession(token);
    if (valid && session) {
      return (
        (session as any).role === "super_admin" ||
        Boolean((session as any).user?.isSuperAdmin)
      );
    }
  } catch {
    // fall through
  }
  return false;
}

/**
 * Mask retired/vault or reserve pool instruments to preserve confidentiality
 */
export function getMaskedInstrumentName(type?: string | null): string {
  const cleanType = (type || "").trim();
  if (/keyboard/i.test(cleanType) || /piano/i.test(cleanType)) {
    return "Church Assigned Piano";
  }
  if (/drum/i.test(cleanType)) return "Church Assigned Drum Kit";
  if (/guitar/i.test(cleanType)) return "Church Assigned Guitar";
  if (/violin/i.test(cleanType)) return "Church Assigned Violin";
  if (/brass|wind/i.test(cleanType)) return "Church Assigned Wind Instrument";
  if (/string/i.test(cleanType)) return "Church Assigned Strings";
  if (/audio/i.test(cleanType)) return "Church Assigned Audio Equipment";
  return cleanType
    ? `Church Assigned ${cleanType}`
    : "Church Assigned Instrument";
}

/**
 * 1. Evaluate/Dry-run submission without creating a row
 */
router.post("/evaluate", async (req: Request, res: Response): Promise<void> => {
  try {
    const owner = await resolveBookingOwner(req);
    const payload = {
      ...req.body,
      ...owner,
    };
    const result = await evaluateReservationSubmission(payload);
    res.json({ success: true, evaluation: result });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Reservations] Evaluate error:", err);
  }
});

/**
 * 2. Create recurring reservation series
 */
router.post("/series", async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.body.serviceName || !req.body.serviceName.trim()) {
      res.status(400).json({
        success: false,
        error: "What this reservation is for (service_name) is required.",
      });
      return;
    }
    if (!req.body.musicianName || !req.body.musicianName.trim()) {
      res.status(400).json({
        success: false,
        error: "Musician name is required.",
      });
      return;
    }
    if (!req.body.isTypeRequest && !req.body.instrumentId) {
      res.status(400).json({
        success: false,
        error: "Instrument is required.",
      });
      return;
    }
    if (
      req.body.isTypeRequest &&
      (!req.body.requestedType || !req.body.requestedType.trim())
    ) {
      res.status(400).json({
        success: false,
        error: "Requested instrument type is required.",
      });
      return;
    }
    if (
      !Array.isArray(req.body.occurrences) ||
      req.body.occurrences.length === 0
    ) {
      res.status(400).json({
        success: false,
        error: "Series must have at least one occurrence.",
      });
      return;
    }

    const payload = { ...req.body, ...(await resolveBookingOwner(req)) };
    const result = await createReservationSeries(payload);
    res.status(201).json({ success: true, ...result });
  } catch (err: any) {
    sendSafeErrorResponse(res, "Reservation series create error:", err, {
      includeConflicts: true,
    });
  }
});

/**
 * 3. Create single reservation
 */
router.post("/", async (req: Request, res: Response): Promise<void> => {
  try {
    if (!req.body.serviceName || !req.body.serviceName.trim()) {
      res.status(400).json({
        success: false,
        error: "What this reservation is for (service_name) is required.",
      });
      return;
    }
    if (!req.body.musicianName || !req.body.musicianName.trim()) {
      res.status(400).json({
        success: false,
        error: "Musician name is required.",
      });
      return;
    }
    const payload = { ...req.body, ...(await resolveBookingOwner(req)) };
    const result = await createReservation(payload);
    res.status(201).json({ success: true, ...result });
  } catch (err: any) {
    sendSafeErrorResponse(res, "Reservation create error:", err);
  }
});

/**
 * Bulk edit upcoming occurrences of a recurring series (owner or admin)
 */
router.patch(
  "/series/:seriesId",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      if (!isValidUuid(seriesId)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }
      const sessionIdentity = await extractSessionIdentity(req);
      const rawBody = (req.body ?? {}) as Record<string, unknown>;

      const actor = sessionIdentity
        ? {
            userId: sessionIdentity.userId,
            adminId: sessionIdentity.adminId,
            isSuperAdmin: await resolveIsSuperAdmin(req),
            isAdminPrivilege: sessionIdentity.isAdminPrivilege,
          }
        : {
            userId: (rawBody.userId as string | undefined) ?? null,
            adminId: null,
            isSuperAdmin: false,
            isAdminPrivilege: false,
          };

      const result = await editReservationSeries(seriesId, req.body, actor);

      res.json({
        success: true,
        updatedCount: result.updatedCount,
        statusSummary: result.statusSummary,
        ...(result.message ? { message: result.message } : {}),
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Series edit error:", err, {
        includeConflicts: true,
      });
    }
  },
);

/**
 * FIX: Actor identity is ALWAYS resolved from the Bearer session token — never
 * trusted from the request body. This is what lets Admins / Super Admin edit
 * reservations belonging to other users.
 */
router.put("/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(404).json({ success: false, error: "Reservation not found" });
      return;
    }

    const rawBody = (req.body ?? {}) as Record<string, unknown>;
    const updates: Record<string, unknown> = { ...rawBody };
    delete updates.userId;
    delete updates.adminId;
    delete updates.isSuperAdmin;

    const sessionIdentity = await extractSessionIdentity(req);

    const actor: {
      userId?: string | null;
      adminId?: string | null;
      isSuperAdmin?: boolean;
      isAdminPrivilege?: boolean;
    } = sessionIdentity
      ? {
          userId: sessionIdentity.userId,
          adminId: sessionIdentity.adminId,
          isSuperAdmin: await resolveIsSuperAdmin(req),
          isAdminPrivilege: sessionIdentity.isAdminPrivilege,
        }
      : {
          userId: (rawBody.userId as string | undefined) ?? null,
          adminId: null,
          isSuperAdmin: false,
          isAdminPrivilege: false,
        };

    const updated = await editReservation(
      id,
      updates as Parameters<typeof editReservation>[1],
      actor,
    );
    res.json({ success: true, reservation: updated });
  } catch (err: any) {
    sendSafeErrorResponse(res, "Reservation edit error:", err);
  }
});

/**
 * 4b. Record or update pre-handover instrument condition & damage check
 */
router.put(
  "/:id/condition-check",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }

      const sessionIdentity = await extractSessionIdentity(req);
      if (!sessionIdentity) {
        res.status(401).json({
          success: false,
          error: "Authentication required. Please sign in.",
        });
        return;
      }

      const { notes, tags, checkedBy, photoUrl, removePhoto } = req.body || {};

      const lookup = await db.execute(sql`
        SELECT
          r.id,
          r.user_id,
          r.admin_id,
          r.musician_name,
          r.service_name,
          r.instrument_id,
          r.status,
          r.condition_photo_url,
          i.name as instrument_name
        FROM reservations r
        LEFT JOIN instruments i ON r.instrument_id = i.id
        WHERE r.id = ${id}
        LIMIT 1
      `);
      const rows = (lookup as any).rows || [];
      if (rows.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Reservation not found" });
        return;
      }

      const resRecord = rows[0];
      const isAdminActor = Boolean(sessionIdentity.isAdminPrivilege);
      const isOwner =
        (sessionIdentity.userId &&
          resRecord.user_id === sessionIdentity.userId) ||
        (sessionIdentity.adminId &&
          resRecord.admin_id === sessionIdentity.adminId &&
          !resRecord.user_id);
      if (!isAdminActor && !isOwner) {
        res.status(403).json({ success: false, error: "Not authorized" });
        return;
      }

      if (!resRecord.instrument_id) {
        res.status(400).json({
          success: false,
          error:
            "A problem can only be reported once an instrument is assigned to this reservation.",
        });
        return;
      }

      const windowCheck = await db.execute(sql`
        SELECT status
        FROM reservations
        WHERE id = ${id}
          AND (
            status IN ('approved', 'ongoing')
            OR (status = 'completed' AND NOW() <= upper(time_range) + INTERVAL '48 hours')
          )
        LIMIT 1
      `);
      if (((windowCheck as any).rows || []).length === 0) {
        res.status(400).json({
          success: false,
          error:
            "Problem reporting is available for active reservations and up to 48 hours after completion.",
        });
        return;
      }

      const cleanNotes =
        typeof notes === "string" ? notes.trim().slice(0, 2000) : "";
      const validConditionTags = new Set([
        "scratches_dents",
        "broken_missing_string",
        "sticky_key_loose_knob",
        "missing_pedal_stand",
        "pedal_not_working",
        "power_adapter_not_working",
        "power_adapter_missing",
        "damaged_cable",
        "case_torn_zipper_broken",
        "stand_damaged_unstable",
        "loose_broken_part",
        "audio_jack_noise",
        "drum_skin_cymbal",
      ]);
      const cleanTags =
        typeof tags === "string"
          ? tags
              .split(",")
              .map((tag: string) => tag.trim())
              .filter((tag: string) => validConditionTags.has(tag))
              .join(",")
          : "";

      let nextPhotoUrl: string | null = resRecord.condition_photo_url || null;
      if (removePhoto === true) {
        nextPhotoUrl = null;
      } else if (typeof photoUrl === "string" && photoUrl.trim()) {
        const rawPhoto = photoUrl.trim();
        const isSafeDataImage =
          /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(
            rawPhoto,
          );
        const isSafeHttpsUrl = (() => {
          try {
            const parsed = new URL(rawPhoto);
            return parsed.protocol === "https:";
          } catch {
            return false;
          }
        })();
        if (!isSafeDataImage && !isSafeHttpsUrl) {
          res.status(400).json({
            success: false,
            error:
              "Invalid photo format. Please upload a PNG, JPG, WebP, or GIF image.",
          });
          return;
        }
        if (isSafeDataImage && rawPhoto.length > 4_500_000) {
          res.status(400).json({
            success: false,
            error: "Photo is too large. Please choose a smaller image.",
          });
          return;
        }
        nextPhotoUrl = rawPhoto;
      }

      if (!cleanNotes && !cleanTags && !nextPhotoUrl) {
        res.status(400).json({
          success: false,
          error:
            "Select a problem, add a note, or attach a photo before submitting.",
        });
        return;
      }

      const cleanCheckedBy = String(
        checkedBy || resRecord.musician_name || "Musician",
      )
        .trim()
        .slice(0, 120);

      const updateRes = await db.execute(sql`
        UPDATE reservations
        SET condition_status = 'reported_issues',
            condition_notes = ${cleanNotes || null},
            condition_tags = ${cleanTags || null},
            condition_photo_url = ${nextPhotoUrl},
            condition_checked_at = NOW(),
            condition_checked_by = ${cleanCheckedBy},
            condition_resolution_status = 'open',
            condition_resolved_at = NULL,
            condition_resolved_by = NULL
        WHERE id = ${id}
        RETURNING *
      `);

      const updated = (updateRes as any).rows?.[0];

      // Notify admins in-app (non-blocking)
      if (!isAdminActor) {
        try {
          const instLabel = resRecord.instrument_name || "an instrument";
          const alertMsg = `${cleanCheckedBy} reported an issue with ${instLabel} (${resRecord.service_name || "Reservation"}).`;
          await db.execute(sql`
            INSERT INTO notifications (admin_id, reservation_id, type, message, is_read, created_at)
            SELECT a.id, ${id}::uuid, 'instrument_issue_reported', ${alertMsg}, false, NOW()
            FROM admins a
            WHERE a.role IN ('admin', 'super_admin') OR a.is_super_admin = true
          `);
        } catch {
          // Non-fatal
        }
      }

      res.json({
        success: true,
        reservation: updated,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Condition check error:", err);
    }
  },
);

/**
 * 4b. Bulk cancel member's own selected reservation occurrences
 */
router.post(
  "/bulk-cancel",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const sessionIdentity = await extractSessionIdentity(req);
      if (!sessionIdentity?.userId && !sessionIdentity?.isAdminPrivilege) {
        res.status(401).json({ success: false, error: "Not authenticated" });
        return;
      }
      const rawIds: unknown[] = Array.isArray(req.body?.ids)
        ? req.body.ids
        : [];
      const ids = Array.from(
        new Set(
          rawIds.filter(
            (x): x is string => typeof x === "string" && isValidUuid(x),
          ),
        ),
      ).slice(0, 100);
      if (ids.length === 0) {
        res
          .status(400)
          .json({ success: false, error: "No reservation IDs provided." });
        return;
      }
      const cancellationReason =
        typeof req.body?.cancellationReason === "string"
          ? req.body.cancellationReason.trim().slice(0, 500)
          : undefined;

      const cancelledIds: string[] = [];
      const errors: { id: string; error: string }[] = [];

      for (const id of ids) {
        try {
          await cancelReservation(
            id,
            { cancelMode: "single", cancellationReason },
            {
              userId: sessionIdentity.userId || undefined,
              adminId: sessionIdentity.adminId || undefined,
              isAdminPrivilege: sessionIdentity.isAdminPrivilege,
            },
          );
          cancelledIds.push(id);
        } catch (err: any) {
          errors.push({
            id,
            error: err?.message || "Failed to cancel reservation.",
          });
        }
      }

      res.json({
        success: true,
        cancelledCount: cancelledIds.length,
        cancelledIds,
        errors,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Bulk cancel error:", err);
    }
  },
);

/**
 * 4c. Bulk mark member conversations as read or unread
 */
router.post(
  "/bulk-read-state",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const sessionIdentity = await extractSessionIdentity(req);
      const actorId = sessionIdentity?.userId;
      if (!actorId && !sessionIdentity?.isAdminPrivilege) {
        res.status(401).json({ success: false, error: "Not authenticated" });
        return;
      }
      const rawIds: unknown[] = Array.isArray(req.body?.ids)
        ? req.body.ids
        : [];
      const ids = Array.from(
        new Set(
          rawIds.filter(
            (x): x is string => typeof x === "string" && isValidUuid(x),
          ),
        ),
      ).slice(0, 100);
      if (ids.length === 0) {
        res
          .status(400)
          .json({ success: false, error: "No conversation IDs provided." });
        return;
      }
      const isRead = Boolean(req.body?.isRead);
      let affectedCount = 0;

      for (const id of ids) {
        if (!sessionIdentity?.isAdminPrivilege && actorId) {
          const ownRes = await db.execute(sql`
            SELECT id FROM reservations WHERE id = ${id}::uuid AND user_id = ${actorId}::uuid LIMIT 1
          `);
          if (!((ownRes as any).rows?.length > 0)) continue;
        }
        if (isRead) {
          await db.execute(sql`
            UPDATE messages
            SET is_read = true
            WHERE reservation_id = ${id}::uuid
              AND sender_role = 'admin'
              AND is_read = false
          `);
          if (actorId) {
            await db
              .execute(sql`
                UPDATE notifications
                SET is_read = true
                WHERE reservation_id = ${id}::uuid
                  AND user_id = ${actorId}::uuid
                  AND is_read = false
              `)
              .catch(() => {});
          }
          affectedCount += 1;
        } else {
          const upd = await db.execute(sql`
            UPDATE messages
            SET is_read = false
            WHERE id = (
              SELECT id FROM messages
              WHERE reservation_id = ${id}::uuid
                AND sender_role = 'admin'
              ORDER BY created_at DESC
              LIMIT 1
            )
            RETURNING id
          `);
          if ((upd as any).rows?.length > 0) affectedCount += 1;
        }
      }

      res.json({ success: true, affectedCount, isRead });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Bulk read-state error:", err);
    }
  },
);

/**
 * 5. Cancel a reservation (single or series)
 */
router.post(
  "/:id/cancel",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }
      const { userId, adminId, cancelMode, cancellationReason } = req.body;
      const sessionIdentity = await extractSessionIdentity(req);
      const result = await cancelReservation(
        id,
        { cancelMode, cancellationReason },
        sessionIdentity
          ? {
              userId: sessionIdentity.userId || undefined,
              adminId: sessionIdentity.adminId || undefined,
              isAdminPrivilege: sessionIdentity.isAdminPrivilege,
            }
          : { userId, adminId },
      );
      res.json({ success: true, ...result });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Cancel error:", err);
    }
  },
);

/**
 * Run scheduled status transitions
 */
router.post(
  "/transitions/run",
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await runStatusTransitions();
      res.json({ success: true, ...result });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Status transitions error:", err);
    }
  },
);

/**
 * 12. Get payment settings (Instapay details)
 */
router.get(
  "/payment-settings",
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await db.execute(
        sql`SELECT * FROM payment_settings LIMIT 1`,
      );
      let rows = (result as any).rows || [];
      if (rows.length === 0) {
        const inserted = await db.execute(sql`
        INSERT INTO payment_settings (instapay_number, instapay_link, updated_at)
        VALUES ('0100 123 4567', 'https://ipn.eg/coptic-church-instruments', NOW())
        RETURNING *
      `);
        rows = (inserted as any).rows || [];
      }
      res.json({ success: true, settings: rows[0] });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Payment settings error:", err);
    }
  },
);

/**
 * 12b. User Conversations (Chat with Church Administration scoped strictly to user's reservations)
 */
router.get(
  "/user-conversations",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const sessionIdentity = await extractSessionIdentity(req);
      if (!sessionIdentity?.userId && !sessionIdentity?.adminId) {
        res.status(401).json({ success: false, error: "Authentication required" });
        return;
      }

      const actorId = sessionIdentity.userId || sessionIdentity.adminId;
      const isMember = Boolean(sessionIdentity.userId);

      const rows = await db.execute(sql`
        WITH msg_agg AS (
          SELECT 
            reservation_id,
            COUNT(*)::int AS total_messages,
            COUNT(CASE WHEN sender_role = 'admin' AND is_read = false THEN 1 END)::int AS unread_count,
            MAX(created_at) AS latest_message_at
          FROM messages
          GROUP BY reservation_id
        ),
        latest_msg AS (
          SELECT DISTINCT ON (reservation_id)
            reservation_id,
            content AS latest_message_content,
            sender_role AS latest_sender_role,
            sender_name AS latest_sender_name,
            created_at AS latest_message_created_at
          FROM messages
          ORDER BY reservation_id, created_at DESC
        )
        SELECT 
          r.id,
          r.service_name,
          r.service_location,
          r.musician_name,
          r.status,
          r.reservation_type,
          r.series_id,
          r.is_type_request,
          r.requested_type,
          lower(r.time_range) AS start_time,
          upper(r.time_range) AS end_time,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
          to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm,
          r.created_at AS reservation_created_at,
          COALESCE(i.name, r.requested_type, 'Instrument') AS instrument_name,
          i.alias AS instrument_alias,
          i.type AS instrument_type,
          i.photo_url AS instrument_photo_url,
          COALESCE(ma.total_messages, 0) AS total_messages,
          COALESCE(ma.unread_count, 0) AS unread_count,
          lm.latest_message_content,
          lm.latest_sender_role,
          lm.latest_sender_name,
          lm.latest_message_created_at AS latest_message_at,
          COALESCE(ma.latest_message_at, r.created_at) AS sort_time
        FROM reservations r
        LEFT JOIN instruments i ON r.instrument_id = i.id
        LEFT JOIN msg_agg ma ON r.id = ma.reservation_id
        LEFT JOIN latest_msg lm ON r.id = lm.reservation_id
        WHERE (${isMember ? sql`r.user_id = ${actorId}` : sql`(r.admin_id = ${actorId} AND r.user_id IS NULL)`})
        ORDER BY
          COALESCE(ma.unread_count, 0) > 0 DESC,
          COALESCE(ma.latest_message_at, r.created_at) DESC
      `);

      const conversations = (rows as any).rows || [];
      res.json({ success: true, conversations });
    } catch (err: any) {
      sendSafeErrorResponse(res, "User conversations fetch error:", err);
    }
  },
);

/**
 * 12c. Overall unread count of Admin messages across all user's reservations
 */
router.get(
  "/user-conversations/unread-count",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const sessionIdentity = await extractSessionIdentity(req);
      if (!sessionIdentity?.userId && !sessionIdentity?.adminId) {
        res.json({ success: true, unreadCount: 0 });
        return;
      }

      const actorId = sessionIdentity.userId || sessionIdentity.adminId;
      const isMember = Boolean(sessionIdentity.userId);

      const result = await db.execute(sql`
        SELECT COUNT(*)::int AS unread_count
        FROM messages m
        JOIN reservations r ON m.reservation_id = r.id
        WHERE m.sender_role = 'admin' 
          AND m.is_read = false
          AND (${isMember ? sql`r.user_id = ${actorId}` : sql`(r.admin_id = ${actorId} AND r.user_id IS NULL)`})
      `);

      const count = Number((result as any).rows?.[0]?.unread_count || 0);
      res.json({ success: true, unreadCount: count });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Unread count error:", err);
    }
  },
);

/**
 * 12d. Mark admin messages in a reservation thread as read by the member
 */
router.post(
  "/:id/mark-user-read",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }
      const sessionIdentity = await extractSessionIdentity(req);
      const actorId = sessionIdentity?.userId || sessionIdentity?.adminId;

      const updateRes = await db.execute(sql`
        UPDATE messages
        SET is_read = true
        WHERE reservation_id = ${id}
          AND sender_role = 'admin'
          AND is_read = false
        RETURNING id
      `);

      if (actorId) {
        await db.execute(sql`
          UPDATE notifications
          SET is_read = true
          WHERE reservation_id = ${id}
            AND (user_id = ${actorId} OR admin_id = ${actorId})
            AND is_read = false
        `).catch(() => {});
      }

      const markedCount = (updateRes as any).rows?.length || 0;
      res.json({ success: true, markedCount });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Mark user read error:", err);
    }
  },
);

/**
 * 13. Get single reservation messages (scoped to this reservation)
 */
router.get(
  "/:id/messages",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }
      const result = await db.execute(sql`
      SELECT 
        m.id,
        m.reservation_id,
        m.admin_id,
        m.user_id,
        m.sender_role,
        m.sender_name,
        m.content,
        m.is_read,
        m.created_at,
        COALESCE(m.sender_name, a.name, u.name, CASE WHEN m.sender_role = 'admin' THEN 'Church Administrator' ELSE 'Member' END) as author_name,
        a.name as admin_name,
        u.name as user_name
      FROM messages m
      LEFT JOIN admins a ON m.admin_id = a.id
      LEFT JOIN users u ON m.user_id = u.id
      WHERE m.reservation_id = ${id}
      ORDER BY m.created_at ASC
    `);

      res.json({ success: true, messages: (result as any).rows || [] });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Messages fetch error:", err);
    }
  },
);

/**
 * 14. Upload / update payment screenshot for reservation
 */
router.post(
  "/:id/payment-screenshot",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }
      const { screenshotUrl } = req.body;

      if (!screenshotUrl) {
        res
          .status(400)
          .json({ success: false, error: "screenshotUrl is required" });
        return;
      }

      const sessionIdentity = await extractSessionIdentity(req);

      const lookup = await db.execute(sql`
        SELECT id, user_id, admin_id
        FROM reservations
        WHERE id = ${id}
        LIMIT 1
      `);
      const lookupRows = (lookup as any).rows || [];
      if (lookupRows.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Reservation not found" });
        return;
      }

      const existing = lookupRows[0];
      if (sessionIdentity) {
        const isAdminActor = Boolean(sessionIdentity.isAdminPrivilege);
        const isOwner =
          (sessionIdentity.userId &&
            existing.user_id === sessionIdentity.userId) ||
          (sessionIdentity.adminId &&
            existing.admin_id === sessionIdentity.adminId &&
            !existing.user_id);

        if (!isAdminActor && !isOwner) {
          res.status(403).json({ success: false, error: "Not authorized" });
          return;
        }
      }

      const result = await db.execute(sql`
      UPDATE reservations
      SET payment_screenshot_url = ${screenshotUrl}
      WHERE id = ${id}
      RETURNING *
    `);

      const rows = (result as any).rows || [];
      if (rows.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Reservation not found" });
        return;
      }

      res.json({ success: true, reservation: rows[0] });
    } catch (err: any) {
      sendSafeErrorResponse(
        res,
        "[Reservations] Payment screenshot upload error:",
        err,
      );
    }
  },
);

/**
 * 14b. Delete payment screenshot for reservation
 */
router.delete(
  "/:id/payment-screenshot",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }

      const sessionIdentity = await extractSessionIdentity(req);

      const lookup = await db.execute(sql`
        SELECT id, user_id, admin_id, payment_screenshot_url
        FROM reservations
        WHERE id = ${id}
        LIMIT 1
      `);
      const lookupRows = (lookup as any).rows || [];
      if (lookupRows.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Reservation not found" });
        return;
      }

      const reservation = lookupRows[0];

      if (sessionIdentity) {
        const isAdminActor = Boolean(sessionIdentity.isAdminPrivilege);
        const isOwner =
          (sessionIdentity.userId &&
            reservation.user_id === sessionIdentity.userId) ||
          (sessionIdentity.adminId &&
            reservation.admin_id === sessionIdentity.adminId &&
            !reservation.user_id);

        if (!isAdminActor && !isOwner) {
          res.status(403).json({ success: false, error: "Not authorized" });
          return;
        }
      }

      const result = await db.execute(sql`
        UPDATE reservations
        SET payment_screenshot_url = NULL
        WHERE id = ${id}
        RETURNING id, payment_screenshot_url
      `);

      const rows = (result as any).rows || [];
      if (rows.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Reservation not found" });
        return;
      }

      res.json({ success: true, reservation: rows[0] });
    } catch (err: any) {
      sendSafeErrorResponse(
        res,
        "[Reservations] Payment screenshot delete error:",
        err,
      );
    }
  },
);

/**
 * 14c. Confirm payment (member presses "Save") → email all approved admins
 */
router.post(
  "/:id/confirm-paid",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }

      const sessionIdentity = await extractSessionIdentity(req);

      const lookup = await db.execute(sql`
        SELECT
          r.id,
          r.user_id,
          r.admin_id,
          r.service_name,
          r.musician_name,
          r.payment_screenshot_url,
          r.fee_snapshot,
          r.outside_fee_per_day,
          r.reservation_type,
          lower(r.time_range) as start_time,
          upper(r.time_range) as end_time,
          COALESCE(u.name, 'A member') AS member_name,
          u.email AS user_email,
          u.phone_number AS user_phone,
          COALESCE(i.name, 'an instrument') AS instrument_name
        FROM reservations r
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN instruments i ON r.instrument_id = i.id
        WHERE r.id = ${id}
        LIMIT 1
      `);
      const rows = (lookup as any).rows || [];
      if (rows.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Reservation not found" });
        return;
      }
      const r = rows[0];

      if (sessionIdentity) {
        const isAdminActor = Boolean(sessionIdentity.isAdminPrivilege);
        const isOwner =
          (sessionIdentity.userId && r.user_id === sessionIdentity.userId) ||
          (sessionIdentity.adminId &&
            r.admin_id === sessionIdentity.adminId &&
            !r.user_id);
        if (!isAdminActor && !isOwner) {
          res.status(403).json({ success: false, error: "Not authorized" });
          return;
        }
      }
      const feeAmount = r.fee_snapshot ?? r.outside_fee_per_day ?? 0;
      const memberName = r.member_name || "A member";
      const instrumentName = r.instrument_name || "an instrument";
      const serviceName = r.service_name || "Reservation";

      let emailSent = false;
      let emailError: string | null = null;
      let recipientCount = 0;
      try {
        const { sendReservationPaidEmail } = await import("../lib/mailer.js");
        const result = await sendReservationPaidEmail({
          reservationId: r.id,
          instrumentName,
          serviceName,
          musicianName: r.musician_name || undefined,
          memberName,
          memberEmail: r.user_email || undefined,
          memberPhone: r.user_phone || undefined,
          reservationType: r.reservation_type,
          startTime: r.start_time,
          endTime: r.end_time,
          feeSnapshot: feeAmount,
        });
        emailSent = result.sent;
        emailError = result.error || null;
        recipientCount = result.recipientCount || 0;
      } catch (mailErr: any) {
        emailError = mailErr.message || "Mailer threw";
        console.warn("Confirm-paid email failed:", emailError);
      }

      try {
        const adminIdsRes = await db.execute(sql`
          SELECT id FROM admins WHERE approval_status = 'approved' AND role IN ('admin', 'super_admin')
        `);
        const adminIds = ((adminIdsRes as any).rows || []).map(
          (a: any) => a.id,
        );
        const notifMsg = `${memberName} marked the outside-church payment as PAID for "${serviceName}" (${instrumentName}). Please verify the receipt.`;
        for (const adminId of adminIds) {
          await db.execute(sql`
            INSERT INTO notifications
              (admin_id, type, message, is_read, reservation_id, created_at)
            VALUES (
              ${adminId},
              'reservation_paid',
              ${notifMsg},
              false,
              ${id},
              NOW()
            )
          `);
        }
      } catch (notifErr: any) {
        console.warn("Paid notification insert failed:", notifErr.message);
      }

      res.json({
        success: true,
        emailSent,
        emailError,
        recipientCount,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Confirm-paid error:", err);
    }
  },
);

/**
 * 15. Post message or reply to reservation (by user or admin)
 */
router.post(
  "/:id/messages",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }
      const { content, senderRole: bodyRole, senderName: bodyName } = req.body;
      let { adminId, userId } = req.body;

      if (!content || !content.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Message content is required" });
        return;
      }

      const sessionIdentity = await extractSessionIdentity(req);
      let senderRole = bodyRole;
      let senderName = bodyName || null;

      if (sessionIdentity) {
        if (sessionIdentity.isAdminPrivilege && sessionIdentity.adminId) {
          adminId = sessionIdentity.adminId;
          senderRole = "admin";
          const adm = await db.execute(
            sql`SELECT name FROM admins WHERE id = ${adminId}`,
          );
          if ((adm as any).rows?.length > 0) {
            senderName = (adm as any).rows[0].name;
          }
        } else if (sessionIdentity.adminId) {
          adminId = sessionIdentity.adminId;
          userId = null;
          senderRole = "user";
          const adm = await db.execute(
            sql`SELECT name FROM admins WHERE id = ${adminId}`,
          );
          if ((adm as any).rows?.length > 0) {
            senderName = (adm as any).rows[0].name;
          }
        } else if (sessionIdentity.userId) {
          userId = sessionIdentity.userId;
          senderRole = "user";
          const usr = await db.execute(
            sql`SELECT name FROM users WHERE id = ${userId}`,
          );
          if ((usr as any).rows?.length > 0) {
            senderName = (usr as any).rows[0].name;
          }
        }
      }

      const resInfo = await db.execute(sql`
        SELECT
          r.user_id,
          r.admin_id,
          r.service_name,
          r.musician_name,
          r.status,
          r.created_at,
          lower(r.time_range) as start_time,
          upper(r.time_range) as end_time,
          u.name as user_name,
          u.email as user_email,
          COALESCE(i.name, 'Instrument') as instrument_name
        FROM reservations r
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN instruments i ON r.instrument_id = i.id
        WHERE r.id = ${id}
      `);
      const resRows = (resInfo as any).rows || [];
      const resRecord = resRows[0];

      if (!resRecord) {
        res.status(404).json({ success: false, error: "Reservation not found." });
        return;
      }

      if (sessionIdentity && !sessionIdentity.isAdminPrivilege) {
        const isMsgOwner =
          (sessionIdentity.userId &&
            resRecord.user_id === sessionIdentity.userId) ||
          (sessionIdentity.adminId &&
            resRecord.admin_id === sessionIdentity.adminId &&
            !resRecord.user_id);
        if (!isMsgOwner) {
          res.status(403).json({
            success: false,
            error: "Not authorized to send messages on this reservation.",
          });
          return;
        }
      }

      // Option A Grace Period enforcement:
      // - Pending, Approved, Ongoing: Open
      // - Completed: Open for 48 hours after end_time, then closed
      // - Rejected / Auto-rejected: Open for 48 hours after creation, then closed
      // - Cancelled / Expired: Closed immediately
      const nowMs = Date.now();
      const GRACE_PERIOD_MS = 48 * 60 * 60 * 1000;
      let isThreadClosed = false;
      const resStatus = resRecord.status;

      if (resStatus === "cancelled" || resStatus === "expired") {
        isThreadClosed = true;
      } else if (resStatus === "completed") {
        const endTimeMs = resRecord.end_time ? new Date(resRecord.end_time).getTime() : 0;
        if (endTimeMs && nowMs - endTimeMs > GRACE_PERIOD_MS) {
          isThreadClosed = true;
        }
      } else if (resStatus === "rejected" || resStatus === "auto_rejected") {
        const createdAtMs = resRecord.created_at ? new Date(resRecord.created_at).getTime() : 0;
        if (createdAtMs && nowMs - createdAtMs > GRACE_PERIOD_MS) {
          isThreadClosed = true;
        }
      }

      if (isThreadClosed) {
        res.status(403).json({
          success: false,
          error: "This conversation has concluded. New messages can no longer be sent for this reservation.",
          isThreadClosed: true,
        });
        return;
      }

      if (!senderRole) {
        if (userId || (!adminId && resRecord?.user_id)) {
          senderRole = "user";
        } else {
          senderRole = "admin";
        }
      }

      if (senderRole === "user") {
        if (!userId && resRecord?.user_id) {
          userId = resRecord.user_id;
        }
        if (!senderName) {
          senderName = resRecord?.user_name || "Member";
        }
      } else {
        if (!adminId) {
          const adminRes = await db.execute(
            sql`SELECT id, name FROM admins LIMIT 1`,
          );
          const adminsList = (adminRes as any).rows || [];
          if (adminsList.length > 0) {
            adminId = adminsList[0].id;
            if (!senderName) senderName = adminsList[0].name;
          }
        }
      }

      const inserted = await db.execute(sql`
      INSERT INTO messages (reservation_id, admin_id, user_id, sender_role, sender_name, content, is_read, created_at)
      VALUES (
        ${id}, 
        ${adminId || null}, 
        ${userId || null}, 
        ${senderRole}, 
        ${senderName}, 
        ${content.trim()}, 
        false, 
        NOW()
      )
      RETURNING *
    `);

      const createdMessage = (inserted as any).rows?.[0];

      try {
        if (senderRole === "user") {
          const adminList = await db.execute(
            sql`SELECT id FROM admins WHERE approval_status = 'approved' AND role IN ('admin', 'super_admin')`,
          );
          const allAdmins = (adminList as any).rows || [];
          for (const adm of allAdmins) {
            await db.execute(sql`
            INSERT INTO notifications (admin_id, type, message, is_read, reservation_id, created_at)
            VALUES (
              ${adm.id},
              'user_reply',
              ${`${senderName || "Member"} replied on reservation "${resRecord?.service_name || "Reservation"}": "${content.trim()}"`},
              false,
              ${id},
              NOW()
            )
          `);
          }
        } else {
          if (resRecord?.user_id) {
            await db.execute(sql`
            INSERT INTO notifications (user_id, type, message, is_read, reservation_id, created_at)
            VALUES (
              ${resRecord.user_id}, 
              'admin_message', 
              ${`New message from administration regarding "${resRecord.service_name || "Reservation"}": "${content.trim()}"`}, 
              false, 
              ${id}, 
              NOW()
            )
          `);
          }
        }
      } catch (notifErr: any) {
        console.warn(
          "Could not insert chat message notification:",
          notifErr.message,
        );
      }

      try {
        const cleanContent = content.trim();
        const snippet =
          cleanContent.length > 70
            ? cleanContent.substring(0, 67) + "..."
            : cleanContent;
        const resTitle =
          resRecord?.service_name ||
          resRecord?.instrument_name ||
          "Reservation";

        if (senderRole === "user") {
          const memberLabelAr = senderName || resRecord?.user_name || "عضو";
          const memberLabelEn =
            senderName || resRecord?.user_name || "A member";

          sendPushToAdmins(
            {
              titleAr: `رسالة جديدة من ${memberLabelAr}`,
              titleEn: `New message from ${memberLabelEn}`,
              bodyAr: `${resTitle}: "${snippet}"`,
              bodyEn: `${resTitle}: "${snippet}"`,
              tag: `chat-${id}`,
              url: `/?reservationId=${id}&adminTab=messaging&tab=chat`,
              data: {
                reservationId: id,
                adminTab: "messaging",
                tab: "chat",
                type: "chat_message",
              },
            },
            "member_messages",
          ).catch((e) =>
            console.warn("[Push chat member->admin error]:", e.message),
          );
        } else {
          if (resRecord?.user_id) {
            sendPushToUser(resRecord.user_id, {
              titleAr: "رسالة من إدارة الكنيسة",
              titleEn: "Message from Church Administration",
              bodyAr: `${resTitle}: "${snippet}"`,
              bodyEn: `${resTitle}: "${snippet}"`,
              tag: `chat-${id}`,
              url: `/?reservationId=${id}&tab=chat`,
              data: { reservationId: id, tab: "chat", type: "chat_message" },
            }).catch((e) =>
              console.warn("[Push chat admin->member error]:", e.message),
            );
          }
        }
      } catch (pushErr: any) {
        console.warn(
          "Could not dispatch chat push notification (non-fatal):",
          pushErr.message,
        );
      }

      let emailSent = false;
      let emailError: string | null = null;
      let emailRecipientCount = 0;
      try {
        if (senderRole === "user") {
          const { sendNewMessageToAdminsEmail } =
            await import("../lib/mailer.js");
          const result = await sendNewMessageToAdminsEmail({
            memberName: senderName || resRecord?.user_name || "A member",
            instrumentName: resRecord?.instrument_name || "an instrument",
            serviceName: resRecord?.service_name || undefined,
            startTime: resRecord?.start_time || null,
            endTime: resRecord?.end_time || null,
            reservationId: id,
            messageContent: content.trim(),
          });
          emailSent = result.sent;
          emailError = result.error || null;
          emailRecipientCount = result.recipientCount || 0;
        } else {
          if (resRecord?.user_id && resRecord?.user_email) {
            const { sendNewMessageToMemberEmail } =
              await import("../lib/mailer.js");
            const result = await sendNewMessageToMemberEmail({
              email: resRecord.user_email,
              memberName: resRecord.user_name || "Member",
              adminName: senderName || "Church Administration",
              instrumentName: resRecord.instrument_name || "an instrument",
              serviceName: resRecord.service_name || undefined,
              startTime: resRecord.start_time || null,
              endTime: resRecord.end_time || null,
              reservationId: id,
              messageContent: content.trim(),
            });
            emailSent = result.sent;
            emailError = result.error || null;
            emailRecipientCount = result.sent ? 1 : 0;
          } else {
            emailError = "No member email on reservation to notify";
          }
        }
      } catch (mailErr: any) {
        emailError = mailErr.message || "Mailer threw";
        console.warn("Chat-message email dispatch failed:", emailError);
      }

      res.json({
        success: true,
        emailSent,
        emailError,
        emailRecipientCount,
        message: {
          ...createdMessage,
          author_name:
            senderName ||
            (senderRole === "admin" ? "Church Administrator" : "Member"),
          admin_name: senderRole === "admin" ? senderName : null,
          user_name: senderRole === "user" ? senderName : null,
        },
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] Post message error:", err);
    }
  },
);

/**
 * 15b. Musician Ministry Profile Stats (celebration & recognition)
 */
router.get(
  "/ministry-stats",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const sessionIdentity = await extractSessionIdentity(req);
      const targetUserId =
        (req.query.userId as string) || sessionIdentity?.userId;

      if (!targetUserId) {
        res.status(400).json({ success: false, error: "User ID is required." });
        return;
      }

      const userRes = await db.execute(sql`
        SELECT id, name, phone_number, created_at, is_trusted
        FROM users WHERE id = ${targetUserId} LIMIT 1
      `);
      const userRows = (userRes as any).rows || [];
      if (userRows.length === 0) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }
      const user = userRows[0];

      const reservationsRes = await db.execute(sql`
        SELECT 
          r.id,
          r.status,
          r.service_name,
          r.musician_name,
          r.band_pack_id,
          r.condition_status,
          r.condition_checked_at,
          r.is_no_show,
          lower(r.time_range) as start_time,
          upper(r.time_range) as end_time,
          ROUND(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0, 1) as duration_hours,
          i.name as instrument_name,
          i.type as instrument_type
        FROM reservations r
        JOIN instruments i ON r.instrument_id = i.id
        WHERE r.user_id = ${targetUserId}
        ORDER BY lower(r.time_range) DESC
      `);

      const rows = (reservationsRes as any).rows || [];

      let totalHours = 0;
      let totalServices = 0;
      let noShows = 0;
      let conditionChecksCount = 0;
      const instrumentHours: Record<
        string,
        { count: number; hours: number; type: string }
      > = {};
      const serviceCategoryCounts: Record<string, number> = {};

      for (const r of rows) {
        const hours = Number(r.duration_hours) || 0;
        if (r.is_no_show) {
          noShows++;
        }
        if (["approved", "completed", "ongoing"].includes(r.status)) {
          totalHours += hours;
          totalServices++;

          const instName = r.instrument_name || "Instrument";
          if (!instrumentHours[instName]) {
            instrumentHours[instName] = {
              count: 0,
              hours: 0,
              type: r.instrument_type || "Instrument",
            };
          }
          instrumentHours[instName].count += 1;
          instrumentHours[instName].hours += hours;

          const sName = (r.service_name || "").toLowerCase();
          let cat = "Other Church Service";
          if (sName.includes("شباب") || sName.includes("youth")) {
            cat = "Youth Meeting (اجتماع الشباب)";
          } else if (
            sName.includes("قداس") ||
            sName.includes("liturgy") ||
            sName.includes("أحد") ||
            sName.includes("جمعة")
          ) {
            cat = "Liturgy & Worship (قداسات وصلوات)";
          } else if (
            sName.includes("كورال") ||
            sName.includes("choir") ||
            sName.includes("ترانيم")
          ) {
            cat = "Choir Rehearsal (بروفة كورال)";
          } else if (
            sName.includes("صلاة") ||
            sName.includes("prayer") ||
            sName.includes("عشية")
          ) {
            cat = "Prayer & Praise (اجتماع صلاة وتسبيح)";
          } else if (r.service_name) {
            cat = r.service_name;
          }

          serviceCategoryCounts[cat] = (serviceCategoryCounts[cat] || 0) + 1;
        }

        if (r.condition_status && r.condition_status !== "uninspected") {
          conditionChecksCount++;
        }
      }

      const topInstruments = Object.entries(instrumentHours)
        .map(([name, data]) => ({ name, ...data }))
        .sort((a, b) => b.hours - a.hours)
        .slice(0, 5);

      const badges = [
        {
          id: "faithful_servant",
          titleAr: "خادم أمين وموثوق",
          titleEn: "Faithful & Reliable Servant",
          descAr: "حضور كامل ومسؤول بدون أي غياب مسجل",
          descEn: "100% attendance with zero no-shows recorded",
          icon: "ShieldCheck",
          unlocked: noShows === 0 && totalServices >= 2,
          progress: `${Math.min(totalServices, 2)}/2`,
        },
        {
          id: "dedicated_worshipper",
          titleAr: "عازف تسبيح مكرّس",
          titleEn: "Dedicated Musician",
          descAr: "خدم أكثر من 6 ساعات في التسبيح والبروفات",
          descEn: "Served 6+ hours in church musical ministry",
          icon: "Music2",
          unlocked: totalHours >= 6,
          progress: `${Math.round(totalHours)}/6h`,
        },
        {
          id: "instrument_caretaker",
          titleAr: "حارس أمانة الآلات",
          titleEn: "Asset Caretaker",
          descAr: "إجراء فحوصات الاستلام لحماية الآلات",
          descEn: "Documented condition checks for instrument care",
          icon: "CheckCircle2",
          unlocked: conditionChecksCount >= 1,
          progress: `${conditionChecksCount}/1`,
        },
      ];

      res.json({
        success: true,
        stats: {
          userId: user.id,
          userName: user.name,
          userPhone: user.phone_number,
          memberSince: user.created_at,
          isTrusted: user.is_trusted,
          totalHours: Math.round(totalHours * 10) / 10,
          totalServices,
          noShows,
          reliabilityScore:
            totalServices > 0
              ? Math.max(
                  0,
                  Math.round(((totalServices - noShows) / totalServices) * 100),
                )
              : 100,
          conditionChecksCount,
          topInstruments,
          serviceCategoryCounts,
          badges,
        },
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Ministry stats error:", err);
    }
  },
);

/**
 * 15b. GET /quick-rebook-suggestion
 * Analyzes the calling user's (or admin's) routine service patterns and
 * returns the next upcoming routine slot for 1-Tap Quick Re-Book.
 *
 * Admins are musicians too — this endpoint resolves the caller's OWN
 * identity whether they're a regular user or an admin, then looks at
 * their own bookings on the appropriate column (r.user_id or r.admin_id).
 */
router.get(
  "/quick-rebook-suggestion",
  async (req: Request, res: Response): Promise<void> => {
    try {
      // Admins are musicians too — resolve their own identity as either
      // a user (r.user_id) or an admin (r.admin_id). Both kinds can self-book.
      const selfIdentity = await extractSelfBookingIdentity(req);
      if (!selfIdentity) {
        res.json({
          success: true,
          hasSuggestion: false,
          reason: "no-session",
        });
        return;
      }
      const { id: actorId, kind: actorKind } = selfIdentity;

      // A row counts as the caller's own booking when:
      //
      //   - Admin caller:  admin_id = caller  AND  user_id IS NULL
      //   - Member caller: user_id = caller
      //
      // `booked_by_admin` is IGNORED because in this system it is set to
      // `true` on every admin-created row (self or on-behalf), so it cannot
      // distinguish the two. `musician_name` is IGNORED because the spelling
      // varies between reservations.
      //
      // Rows where a member UUID is set in `user_id` are "Book For" bookings
      // made on behalf of someone else and are excluded.
      const ownPredicate =
        actorKind === "user"
          ? sql`r.user_id = ${actorId}`
          : sql`(
              r.admin_id = ${actorId}
              AND r.user_id IS NULL
            )`;

      // 1. Resolve display name & booking permissions (user or admin)
      let userName = "Musician";
      let isCallerAdmin = false;
      let isCallerMusician = false;
      if (actorKind === "user") {
        const userRes = await db.execute(sql`
          SELECT name, is_musician FROM users WHERE id = ${actorId} LIMIT 1
        `);
        const uRow = (userRes as any).rows?.[0];
        userName = uRow?.name || "Musician";
        isCallerMusician = Boolean(uRow?.is_musician);
      } else {
        const adminRes = await db.execute(sql`
          SELECT name, role, is_super_admin FROM admins WHERE id = ${actorId} LIMIT 1
        `);
        const aRow = (adminRes as any).rows?.[0];
        userName = aRow?.name || "Administrator";
        isCallerAdmin = Boolean(
          aRow?.is_super_admin || (aRow?.role && aRow.role !== "room_servant"),
        );
      }

      const instrumentVisibilitySql = isCallerAdmin
        ? sql`(
            i.visibility_level IN ('public', 'musician', 'room_stock')
            OR (
              i.visibility_level = 'service'
              AND EXISTS (
                SELECT 1 FROM services s
                WHERE s.id = i.service_id AND s.is_archived = false
              )
            )
          )`
        : actorKind === "user"
          ? sql`(
              i.visibility_level = 'public'
              OR (${isCallerMusician} AND i.visibility_level = 'musician')
              OR (
                i.visibility_level = 'service'
                AND EXISTS (
                  SELECT 1
                  FROM user_services us
                  JOIN services s ON us.service_id = s.id
                  WHERE us.user_id = ${actorId}::uuid
                    AND us.service_id = i.service_id
                    AND s.is_archived = false
                )
              )
            )`
          : sql`i.visibility_level = 'public'`;

      // 2. Fetch the actor's latest 25 own bookings. The predicate above
      //    selects admin self-bookings (user_id IS NULL) and member
      //    self-bookings (user_id = caller).
      const pastRes = await db.execute(sql`
        SELECT 
          r.id,
          r.instrument_id,
          r.service_name,
          r.musician_name,
          r.reservation_type,
          r.status,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') as date_str,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'FMHH24:MI') as start_time_cairo,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_time_cairo_padded,
          extract(dow from (lower(r.time_range) AT TIME ZONE 'Africa/Cairo'))::int as dow,
          ROUND(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0, 1) as duration_hours,
          (EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0) as exact_duration_hours,
          i.name as instrument_name,
          i.alias as instrument_alias,
          i.type as instrument_type
        FROM reservations r
        JOIN instruments i ON r.instrument_id = i.id
        WHERE ${ownPredicate}
          AND r.status IN ('approved', 'pending', 'completed')
          AND i.is_removed = false
          AND i.is_out_of_service = false
          AND ${instrumentVisibilitySql}
        ORDER BY lower(r.time_range) DESC
        LIMIT 25
      `);

      const rows = (pastRes as any).rows || [];
      const routineCandidates: any[] = [];

      if (rows.length > 0) {
        // Group by (normalized service name + weekday + start time), NOT by
        // instrument. This collapses the same routine booked on two different
        // instruments (e.g. Roland E-09 and Yamaha E-443 on Sunday 17:00)
        // into ONE suggestion. Rows are ordered DESC by start time, so the
        // first sample we keep is always the member's most recent — that
        // instrument is the one offered on the card.
        const patternCounts: Record<string, { count: number; sample: any }> =
          {};
        for (const row of rows) {
          const svc = String(row.service_name || "")
            .trim()
            .toLowerCase();
          if (!svc) continue; // skip rows without a service name
          const key = `${svc}__${row.dow}__${row.start_time_cairo}`;
          if (!patternCounts[key]) {
            patternCounts[key] = { count: 0, sample: row };
          }
          patternCounts[key].count += 1;
        }

        const sortedPatterns = Object.values(patternCounts)
          .filter(
            (p) =>
              p.sample.service_name && p.sample.service_name.trim().length > 1,
          )
          .sort((a, b) => b.count - a.count);

        if (sortedPatterns.length > 0) {
          // Offer up to 4 distinct routines so the member can pick between
          // multiple equally-valid weekday patterns.
          const top = sortedPatterns.slice(0, 4).map((p) => p.sample);
          for (const candidate of top) routineCandidates.push(candidate);
        } else if (
          rows[0] &&
          rows[0].service_name &&
          rows[0].service_name.trim().length > 1
        ) {
          routineCandidates.push(rows[0]);
        }
      }

      // No hardcoded fallbacks: only real booking history drives suggestions.
      // If the caller has no past self-bookings, the card is not shown.
      if (routineCandidates.length === 0) {
        res.json({
          success: true,
          hasSuggestion: false,
          reason: "no-history",
        });
        return;
      }

      const dayNamesEn = [
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ];
      const dayNamesAr = [
        "الأحد",
        "الإثنين",
        "الثلاثاء",
        "الأربعاء",
        "الخميس",
        "الجمعة",
        "السبت",
      ];

      const suggestionsList: any[] = [];

      for (const routine of routineCandidates) {
        // Skip candidates with no meaningful service name — they'd render
        // as blank cards and confuse the member.
        if (!routine.service_name || !routine.service_name.trim()) {
          continue;
        }

        const targetDow =
          routine.dow !== null && routine.dow !== undefined
            ? Number(routine.dow)
            : 5;
        const nowParts = getCairoParts(new Date());
        const currentDow = new Date(
          Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day, 12, 0, 0),
        ).getUTCDay();
        let diff = targetDow - currentDow;

        const flexibleTime = isFlexibleTimeEnabled();
        const routineStartTime = flexibleTime
          ? routine.start_time_cairo_padded ||
            routine.start_time_cairo ||
            "18:00"
          : routine.start_time_cairo || "18:00";

        const [startH, startM] = routineStartTime.split(":").map(Number);
        if (diff === 0) {
          if (
            nowParts.hour < startH ||
            (nowParts.hour === startH && nowParts.minute + 15 <= (startM || 0))
          ) {
            diff = 0;
          } else {
            diff = 7;
          }
        } else if (diff < 0) {
          diff += 7;
        }

        const targetDateStr = addDaysToDateString(getCairoDateString(), diff);
        const startLocal = cairoDateTimeToDate(
          targetDateStr,
          routineStartTime,
        );
        const durationHours = flexibleTime
          ? Math.max(
              FLEXIBLE_MIN_DURATION_MINUTES / 60,
              Math.min(8, Number(routine.exact_duration_hours) || 2),
            )
          : Math.max(1, Math.min(8, Number(routine.duration_hours) || 2));
        const endLocal = new Date(
          startLocal.getTime() + Math.round(durationHours * 3600 * 1000),
        );

        // Already-booked check uses the same ownPredicate so admins see
        // "Already Booked" correctly against their own self-bookings
        // (rows where user_id IS NULL).
        const existingUserBooking = await db.execute(sql`
          SELECT id, status FROM reservations r
          WHERE ${ownPredicate}
            AND r.instrument_id = ${routine.instrument_id}
            AND r.status IN ('approved', 'pending')
            AND r.time_range && tstzrange(${startLocal.toISOString()}, ${endLocal.toISOString()}, '[)')
          LIMIT 1
        `);
        const alreadyBookedRow = (existingUserBooking as any).rows?.[0];

        const conflictCheck = await db.execute(sql`
          SELECT id FROM reservations r
          WHERE r.instrument_id = ${routine.instrument_id}
            AND r.status IN ('approved', 'pending')
            AND r.time_range && tstzrange(${startLocal.toISOString()}, ${endLocal.toISOString()}, '[)')
            ${alreadyBookedRow ? sql`AND r.id != ${alreadyBookedRow.id}` : sql``}
          LIMIT 1
        `);
        const isAvailable = (conflictCheck as any).rows?.length === 0;

        const endTotalMinutes =
          startH * 60 + (startM || 0) + Math.round(durationHours * 60);
        const endH = Math.floor(endTotalMinutes / 60);
        const endM = endTotalMinutes % 60;
        const endTimeCairo = `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;

        suggestionsList.push({
          instrumentId: routine.instrument_id,
          instrumentName: routine.instrument_name,
          instrumentAlias: routine.instrument_alias || null,
          instrumentType: routine.instrument_type,
          serviceName: routine.service_name || "",
          musicianName: routine.musician_name || userName,
          date: targetDateStr,
          dayNameEn: dayNamesEn[targetDow],
          dayNameAr: dayNamesAr[targetDow],
          startTime: routineStartTime,
          endTime: endTimeCairo,
          duration: durationHours,
          reservationType: routine.reservation_type || "in_church",
          isAvailable,
          alreadyBooked: Boolean(alreadyBookedRow),
          alreadyBookedStatus: alreadyBookedRow?.status || null,
          alreadyBookedId: alreadyBookedRow?.id || null,
        });
      }

      // Final safety net: dedupe by (serviceName + day + startTime) so the
      // same routine can never appear twice in the dropdown, and drop any
      // entry that ended up with an empty service name.
      const seen = new Set<string>();
      const dedupedSuggestions = suggestionsList.filter((s) => {
        if (!s.serviceName || !String(s.serviceName).trim()) return false;
        const key = `${String(s.serviceName).trim().toLowerCase()}__${s.dayNameEn}__${s.startTime}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });

      if (
        typeof process !== "undefined" &&
        process.env?.NODE_ENV !== "production"
      ) {
        // console.info(
        //   "[QuickRebook] actor=",
        //   actorId,
        //   "kind=",
        //   actorKind,
        //   "historyRows=",
        //   rows.length,
        //   "deduped=",
        //   dedupedSuggestions.length,
        // );
      }

      res.json({
        success: true,
        hasSuggestion: dedupedSuggestions.length > 0,
        suggestion: dedupedSuggestions[0] || null,
        allSuggestions: dedupedSuggestions,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Quick rebook suggestion error:", err);
    }
  },
);

/**
 * 16. Query reservations (with bounds extracted)
 */
router.get("/", async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, instrumentId, status, seriesId } = req.query;

    await ensureCurrentReservationStatuses().catch(() => {});

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : (req.headers["x-session-token"] as string);

    let isAdmin = false;
    let isRoomServant = false;
    let isMusician = false;
    let currentUserId: string | null = null;
    if (token) {
      try {
        const { valid, session } = await validateSession(token);
        if (valid && session) {
          currentUserId = session.user?.id || session.userId || null;
          if (
            session.role === "admin" ||
            session.role === "super_admin" ||
            session.user?.isSuperAdmin
          ) {
            isAdmin = true;
          } else if (session.role === "room_servant") {
            isRoomServant = true;
          }
          if (session.user?.isMusician) {
            isMusician = true;
          }
        }
      } catch {
        // Continue with guest/standard permissions
      }
    }

    const canViewAdminRows = isAdmin;
    const canViewSelfAdminRows =
      (isAdmin || isRoomServant) &&
      Boolean(userId && currentUserId && String(userId) === currentUserId);

    const result = await db.execute(sql`
      SELECT 
        r.id,
        r.series_id,
        r.user_id,
        r.admin_id,
        r.instrument_id,
        r.service_name,
        r.service_location,
        r.musician_name,
        r.note,
        r.reservation_type,
        r.fee_snapshot,
        r.status,
        r.rejection_reason,
        r.payment_screenshot_url,
        r.band_pack_id,
        r.condition_status,
        r.condition_notes,
        r.condition_photo_url,
        r.condition_tags,
        r.condition_checked_at,
        r.condition_checked_by,
        r.created_at,
        r.is_no_show,
        r.no_show_marked_at,
        r.no_show_admin_id,
        r.booked_by_admin,
        lower(r.time_range) as start_time,
        upper(r.time_range) as end_time,
        to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
        to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm,
        ROUND(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0, 1) as duration_hours,
        COALESCE(i.name, r.requested_type, 'Awaiting assignment') as instrument_name,
        i.alias as instrument_alias,
        COALESCE(i.type, r.requested_type) as instrument_type,
        i.booking_mode,
        i.visibility_level,
        i.is_out_of_service,
        i.outside_fee_per_day,
        i.is_reserve_pool,
        i.is_removed as instrument_is_removed,
        i.photo_url as instrument_photo_url,
        i.description as instrument_description,
        r.is_type_request,
        r.requested_type,
        r.exceeded_limits,
        s.pattern_type as series_pattern_type,
        COALESCE(u.name, a.name, 'Administrator') as user_name,
        u.phone_number as user_phone,
        u.is_trusted as user_is_trusted,
        a.name as admin_name
      FROM reservations r
      LEFT JOIN instruments i ON r.instrument_id = i.id
      LEFT JOIN reservation_series s ON r.series_id = s.id
      LEFT JOIN users u ON r.user_id = u.id
      LEFT JOIN admins a ON r.admin_id = a.id
      WHERE 1=1
      ${
        userId
          ? sql`AND (r.user_id = ${userId as string} OR ${canViewAdminRows || canViewSelfAdminRows ? sql`(r.admin_id = ${userId as string} AND r.user_id IS NULL)` : sql`false`})`
          : sql`AND (r.is_type_request = false OR r.is_type_request IS NULL OR r.status = 'approved')
                AND (${isAdmin || isRoomServant ? sql`true` : isMusician ? sql`(i.visibility_level IN ('public', 'musician') OR i.visibility_level IS NULL)` : sql`(i.visibility_level = 'public' OR i.visibility_level IS NULL)`})`
      }
      ${instrumentId ? sql`AND r.instrument_id = ${instrumentId as string}` : sql``}
      ${status ? ((status as string).includes(",") ? sql`AND r.status = ANY(string_to_array(${status as string}, ','))` : sql`AND r.status = ${status as string}`) : sql``}
      ${seriesId ? sql`AND r.series_id = ${seriesId as string}` : sql``}
      ORDER BY lower(r.time_range) ASC
    `);

    const rows = (result as any).rows || [];
    const sanitizedRows = rows.map((r: any) => {
      const isFullDay =
        (r.start_hhmm === "09:00" && r.end_hhmm === "22:00") ||
        Number(r.duration_hours) >= 13;
      const isOwn =
        currentUserId &&
        (r.user_id === currentUserId ||
          (r.admin_id === currentUserId && !r.user_id));

      if (isAdmin) {
        return {
          ...r,
          is_full_day: isFullDay,
          isFullDay,
          instrument_is_masked: false,
        };
      }

      const shouldMask = false;
      const maskedName = r.instrument_name;
      const maskedDesc = r.instrument_description;
      const maskedPhoto = r.instrument_photo_url;

      if (isOwn && userId && String(userId) === currentUserId) {
        return {
          ...r,
          instrument_name: maskedName,
          instrument_description: maskedDesc,
          instrument_photo_url: maskedPhoto,
          instrument_is_masked: shouldMask,
          is_full_day: isFullDay,
          isFullDay,
        };
      }
      if (isRoomServant) {
        return {
          ...r,
          instrument_name: maskedName,
          instrument_description: maskedDesc,
          instrument_photo_url: maskedPhoto,
          instrument_is_masked: shouldMask,
          is_full_day: isFullDay,
          isFullDay,
          user_phone: undefined,
          payment_screenshot_url: undefined,
        };
      }
      return {
        ...r,
        instrument_name: maskedName,
        instrument_description: maskedDesc,
        instrument_photo_url: maskedPhoto,
        instrument_is_masked: shouldMask,
        is_full_day: isFullDay,
        isFullDay,
        user_name: undefined,
        user_phone: undefined,
        service_name: undefined,
        payment_screenshot_url: undefined,
        user_id: undefined,
        admin_id: undefined,
      };
    });

    res.json({ success: true, reservations: sanitizedRows });
  } catch (err: any) {
    sendSafeErrorResponse(res, "Reservations list error:", err);
  }
});

/**
 * Reservation history is private to the reservation owner and full admins.
 */
router.get(
  "/:id/history",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }

      const identity = await extractSessionIdentity(req);
      if (!identity) {
        res.status(401).json({ success: false, error: "Authentication required" });
        return;
      }

      const [reservation] = await db
        .select({
          id: reservations.id,
          userId: reservations.userId,
          adminId: reservations.adminId,
        })
        .from(reservations)
        .where(eq(reservations.id, id))
        .limit(1);
      if (!reservation) {
        res.status(404).json({ success: false, error: "Reservation not found" });
        return;
      }

      const isOwner =
        (identity.userId && reservation.userId === identity.userId) ||
        (identity.adminId && reservation.adminId === identity.adminId);
      if (!identity.isAdminPrivilege && !isOwner) {
        res.status(403).json({ success: false, error: "Not authorized" });
        return;
      }

      const history = await db
        .select({
          id: reservationHistory.id,
          action: reservationHistory.action,
          actorRole: reservationHistory.actorRole,
          reason: reservationHistory.reason,
          changes: reservationHistory.changes,
          createdAt: reservationHistory.createdAt,
          actorUserName: users.name,
          actorAdminName: admins.name,
        })
        .from(reservationHistory)
        .leftJoin(users, eq(reservationHistory.actorUserId, users.id))
        .leftJoin(admins, eq(reservationHistory.actorAdminId, admins.id))
        .where(eq(reservationHistory.reservationId, id))
        .orderBy(asc(reservationHistory.createdAt), asc(reservationHistory.id));

      res.json({
        success: true,
        history: history.map((entry) => ({
          ...entry,
          actorName: entry.actorUserName || entry.actorAdminName || null,
        })),
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Reservations] History fetch error:", err);
    }
  },
);

/**
 * 17. Get single reservation detail (registered after all literal GET routes)
 */
router.get("/:id", async (req: Request, res: Response): Promise<void> => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      res.status(404).json({ success: false, error: "Reservation not found" });
      return;
    }

    await ensureCurrentReservationStatuses().catch(() => {});

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : (req.headers["x-session-token"] as string);

    let isAdmin = false;
    let viewerRole: string | null = null;
    let viewerUserId: string | null = null;
    if (token) {
      try {
        const { valid, session } = await validateSession(token);
        if (valid && session) {
          viewerRole = session.role ?? null;
          viewerUserId = session.userId ?? null;
          if (
            session.role === "admin" ||
            session.role === "super_admin" ||
            session.user?.isSuperAdmin
          ) {
            isAdmin = true;
          }
        }
      } catch {
        // Continue with standard permissions
      }
    }

    const result = await db.execute(sql`
      SELECT 
        r.id,
        r.series_id,
        r.user_id,
        r.admin_id,
        r.instrument_id,
        r.service_name,
        r.service_location,
        r.musician_name,
        r.note,
        r.reservation_type,
        r.fee_snapshot,
        r.status,
        r.rejection_reason,
        r.payment_screenshot_url,
        r.band_pack_id,
        r.condition_status,
        r.condition_notes,
        r.condition_photo_url,
        r.condition_tags,
        r.condition_checked_at,
        r.condition_checked_by,
        r.condition_resolution_status,
        r.condition_admin_notes,
        r.condition_resolved_at,
        r.condition_resolved_by,
        r.created_at,
        r.is_no_show,
        r.no_show_marked_at,
        r.no_show_admin_id,
        r.booked_by_admin,
        lower(r.time_range) as start_time,
        upper(r.time_range) as end_time,
        to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
        to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm,
        ROUND(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0, 1) as duration_hours,
        COALESCE(i.name, r.requested_type, 'Awaiting assignment') as instrument_name,
        i.alias as instrument_alias,
        COALESCE(i.type, r.requested_type) as instrument_type,
        i.booking_mode,
        i.visibility_level,
        i.is_out_of_service,
        i.outside_fee_per_day,
        i.is_reserve_pool,
        i.is_removed as instrument_is_removed,
        i.photo_url as instrument_photo_url,
        i.description as instrument_description,
        r.is_type_request,
        r.requested_type,
        r.exceeded_limits,
        r.door_passcode_id,
        r.door_access_type,
        s.pattern_type as series_pattern_type,
        u.name as user_name,
        u.phone_number as user_phone,
        u.is_trusted as user_is_trusted,
        a.name as admin_name
      FROM reservations r
      LEFT JOIN instruments i ON r.instrument_id = i.id
      LEFT JOIN reservation_series s ON r.series_id = s.id
      LEFT JOIN users u ON r.user_id = u.id
      LEFT JOIN admins a ON r.admin_id = a.id
      WHERE r.id = ${id}
      LIMIT 1
    `);

    const rows = (result as any).rows || [];
    if (rows.length === 0) {
      res.status(404).json({ success: false, error: "Reservation not found" });
      return;
    }

    const r = rows[0];
    const isFullDay =
      (r.start_hhmm === "09:00" && r.end_hhmm === "22:00") ||
      Number(r.duration_hours) >= 13;

    let bandPackItems: any[] = [];
    if (r.band_pack_id) {
      const packRes = await db.execute(sql`
        SELECT 
          r2.id,
          r2.instrument_id,
          r2.musician_name,
          r2.status,
          r2.condition_status,
          i2.name as instrument_name,
          i2.alias as instrument_alias,
          i2.type as instrument_type,
          i2.photo_url as instrument_photo_url,
          i2.is_removed as instrument_is_removed,
          i2.is_reserve_pool
        FROM reservations r2
        JOIN instruments i2 ON r2.instrument_id = i2.id
        WHERE r2.band_pack_id = ${r.band_pack_id}
        ORDER BY r2.created_at ASC
      `);
      bandPackItems = ((packRes as any).rows || []).map((bp: any) => {
        return {
          ...bp,
          instrument_is_masked: false,
        };
      });
    }

    let linkedDoorPasscode: {
      id: string;
      slotNumber: number;
      code: string;
      label: string | null;
      confirmedOnLock: boolean;
      createdAt: Date | string;
      isStale: boolean;
    } | null = null;
    let memberDoorPasscode: { code: string } | null = null;

    const HIDDEN_MEMBER_DOOR_STATUSES = new Set([
      "cancelled",
      "rejected",
      "auto_rejected",
      "expired",
    ]);
    const isMemberOwnerEligible =
      !isAdmin &&
      viewerRole === "user" &&
      Boolean(viewerUserId) &&
      viewerUserId === r.user_id &&
      !HIDDEN_MEMBER_DOOR_STATUSES.has(String(r.status));

    if (isAdmin && r.door_passcode_id) {
      const passcodeRes = await db.execute(sql`
        SELECT
          dp.id,
          dp.slot_number,
          dp.code,
          dp.label,
          dp.confirmed_on_lock,
          dp.created_at,
          COALESCE(BOOL_OR(r2.status IN ('approved', 'ongoing')), false) AS has_active_or_upcoming,
          MAX(upper(r2.time_range)) FILTER (WHERE r2.status = 'completed') AS latest_ended_at
        FROM door_passcodes dp
        LEFT JOIN reservations r2 ON r2.door_passcode_id = dp.id
        WHERE dp.id = ${r.door_passcode_id}
        GROUP BY dp.id
        LIMIT 1
      `);
      const dpRow = ((passcodeRes as any).rows || [])[0];
      if (dpRow) {
        linkedDoorPasscode = {
          id: dpRow.id,
          slotNumber: Number(dpRow.slot_number),
          code: dpRow.code,
          label: dpRow.label ?? null,
          confirmedOnLock: Boolean(dpRow.confirmed_on_lock),
          createdAt: dpRow.created_at,
          isStale: isDoorPasscodeStale({
            createdAt: dpRow.created_at,
            hasActiveOrUpcomingReservation: Boolean(
              dpRow.has_active_or_upcoming,
            ),
            latestReservationEndedAt: dpRow.latest_ended_at ?? null,
          }),
        };
      }
    } else if (isMemberOwnerEligible && r.door_passcode_id) {
      const memberCodeRes = await db.execute(sql`
        SELECT code
        FROM door_passcodes
        WHERE id = ${r.door_passcode_id}
        LIMIT 1
      `);
      const dpRow = ((memberCodeRes as any).rows || [])[0];
      if (dpRow?.code) {
        memberDoorPasscode = { code: String(dpRow.code) };
      }
    }

    const {
      door_passcode_id: rawDoorPasscodeId,
      door_access_type: rawDoorAccessType,
      ...baseReservationRow
    } = r;

    const processedReservation = {
      ...baseReservationRow,
      ...(isAdmin
        ? {
            door_passcode_id: rawDoorPasscodeId ?? null,
            door_access_type: rawDoorAccessType ?? null,
            door_passcode: linkedDoorPasscode,
          }
        : isMemberOwnerEligible
          ? {
              door_passcode: memberDoorPasscode,
            }
          : {}),
      instrument_is_masked: false,
      is_full_day: isFullDay,
      isFullDay,
      band_pack_items: bandPackItems,
    };

    res.json({
      success: true,
      reservation: processedReservation,
    });
  } catch (err: any) {
    sendSafeErrorResponse(res, "Reservation detail error:", err);
  }
});

export default router;
