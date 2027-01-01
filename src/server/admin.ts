import { Router, Request, Response } from "express";
import bcrypt from "bcryptjs";
import { db, withRetry } from "../db/index.js";
import {
  admins,
  users,
  instruments,
  reservations,
  reservationSeries,
  notifications,
  hardLimits,
  paymentSettings,
  trustedStatusAuditLog,
  musicianStatusAuditLog,
  instrumentTypeSettings,
  messages,
  sessions,
  notificationSettings,
  pushSubscriptions,
  services,
  userServices,
  serviceAssignmentAuditLog,
  doorPasscodes,
} from "../db/schema.js";
import { eq, ne, and, sql, desc, asc, inArray } from "drizzle-orm";
import { validateSession } from "./session-manager.js";
import { isValidUuid } from "./reservations.js";
import {
  DoorPasscodeValidationError,
  findLowestAvailableSlot,
  generateDoorPasscode,
  isDoorPasscodeStale,
  normalizePasscodeLabel,
  parsePasscodeLength,
  validateCustomDoorPasscode,
} from "../services/door-passcode-logic.js";
import { classifyError, sendSafeErrorResponse } from "./error-response.js";
import { getCairoDateString } from "../lib/date-utils.js";
import {
  normalizePhoneNumber,
  normalizeEmail,
  isValidEmail,
} from "../lib/auth-helpers.js";
import { sendAccountApprovedEmail, sendReservationRejectedEmail } from "../lib/mailer.js";
import { sendPushToUser, safeWaitUntil } from "../lib/push-service.js";
import { isReassignmentReason } from "../constants/reservationPresets.js";
import { recordReservationHistory } from "../services/reservation-history.js";
import {
  adminApproveReservation,
  adminTransformToFullDay,
  adminRejectReservation,
  adminApproveSeries,
  adminRejectSeries,
  adminBulkApprove,
  adminBulkReject,
  adminBulkCancel,
  removeInstrumentWithConfirmation,
  createReservation,
  createReservationSeries,
  editReservationSeries,
  notifyRoomServantsOfNewApprovedReservation,
  getHardLimits,
  cancelReservation,
  ensureCurrentReservationStatuses,
  getNotificationSettings,
  markReservationNoShow,
  unmarkReservationNoShow,
  NO_SHOW_WINDOW_HOURS,
  getTypeRequestCandidates,
  getSeriesTypeRequestCandidates,
  getReassignCandidates,
  adminAssignTypeRequest,
  adminAssignSeriesTypeRequest,
  adminReassignReservation,
  getFutureBookingsForInstrument,
} from "../services/reservation-logic.js";

const router = Router();

/**
 * Middleware: Verify Admin or Super Admin session
 */
async function requireAdminAuth(req: Request, res: Response, next: () => void) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : (req.headers["x-session-token"] as string);

    if (!token) {
      res.status(401).json({
        success: false,
        error: "Authentication required. Please sign in as an Administrator.",
      });
      return;
    }

    const { valid, session, error } = await validateSession(token);
    if (!valid || !session) {
      res.status(401).json({
        success: false,
        error: error || "Session expired. Please sign in again.",
      });
      return;
    }

    const isFullAdmin =
      session.role === "admin" || session.role === "super_admin";
    const isRoomServant = session.role === "room_servant";
    const isRoomServantAllowedRoute =
      isRoomServant &&
      req.method === "GET" &&
      (req.path === "/reservations" ||
        (/^\/reservations\/[^/]+$/.test(req.path) &&
          req.path !== "/reservations/handover-sheet"));

    if (!isFullAdmin && !isRoomServantAllowedRoute) {
      res.status(403).json({
        success: false,
        error: "Access denied. Administrator privileges required.",
      });
      return;
    }

    (req as any).adminSession = session;
    (req as any).adminUser = session.user;
    next();
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] Auth check error:", err);
  }
}

/**
 * Middleware: Verify Super Admin session only
 */
async function requireSuperAdminAuth(
  req: Request,
  res: Response,
  next: () => void,
) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ")
      ? authHeader.substring(7)
      : (req.headers["x-session-token"] as string);

    if (!token) {
      res.status(401).json({
        success: false,
        error: "Authentication required. Please sign in.",
      });
      return;
    }

    const { valid, session, error } = await validateSession(token);
    if (!valid || !session) {
      res.status(401).json({
        success: false,
        error: error || "Session expired. Please sign in again.",
      });
      return;
    }

    if (session.role !== "super_admin" && !session.user?.isSuperAdmin) {
      res.status(403).json({
        success: false,
        error: "Restricted Action. Super Administrator privileges required.",
      });
      return;
    }

    (req as any).adminSession = session;
    (req as any).adminUser = session.user;
    next();
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] Super admin auth check error:", err);
  }
}

// Apply admin authentication to all routes in this router
router.use(requireAdminAuth);

/* =========================================================================
   1. DASHBOARD & STATS (Shared: Admin & Super Admin)
   ========================================================================= */

router.get(
  "/dashboard-stats",
  async (req: Request, res: Response): Promise<void> => {
    try {
      // Ensure reservation statuses are up-to-date
      await ensureCurrentReservationStatuses().catch(() => {});

      const todayStr = (req.query.date as string) || getCairoDateString();

      // 1. Total active instruments
      const instCountRes = await db.execute(
        sql`SELECT COUNT(*)::int as count FROM instruments WHERE is_removed = false`,
      );
      const totalInstruments = Number(
        (instCountRes as any).rows?.[0]?.count || 0,
      );

      // 2. Pending requests count
      const pendingCountRes = await db.execute(
        sql`SELECT COUNT(*)::int as count FROM reservations WHERE status = 'pending'`,
      );
      const pendingRequests = Number(
        (pendingCountRes as any).rows?.[0]?.count || 0,
      );

      // 3. Today's reservations count (Approved, Ongoing, or Completed)
      const todayCountRes = await db.execute(sql`
      SELECT COUNT(*)::int as count 
      FROM reservations 
      WHERE status IN ('approved', 'ongoing', 'completed')
        AND (lower(time_range) AT TIME ZONE 'Africa/Cairo')::date = ${todayStr}::date
    `);
      const todayReservations = Number(
        (todayCountRes as any).rows?.[0]?.count || 0,
      );

      // 4. Total active members
      const membersCountRes = await db.execute(
        sql`SELECT COUNT(*)::int as count FROM users WHERE is_active = true AND approval_status = 'approved'`,
      );
      const activeUsers = Number(
        (membersCountRes as any).rows?.[0]?.count || 0,
      );

      // 5. Total pending user registration approvals
      const pendingUsersRes = await db.execute(
        sql`SELECT COUNT(*)::int as count FROM users WHERE approval_status = 'pending'`,
      );
      const pendingUserApprovals = Number(
        (pendingUsersRes as any).rows?.[0]?.count || 0,
      );

      // 6. Upcoming approved reservations (start time strictly in the future,
      //    Cairo time). Same status filter the user-facing Upcoming tab uses.
      const upcomingApprovedRes = await db.execute(sql`
        SELECT COUNT(*)::int as count
        FROM reservations
        WHERE status = 'approved'
          AND lower(time_range) > NOW()
      `);
      const upcomingApprovedCount = Number(
        (upcomingApprovedRes as any).rows?.[0]?.count || 0,
      );

      // 7. Open instrument issue reports
      const openReportsRes = await db.execute(sql`
        SELECT COUNT(*)::int as count
        FROM reservations
        WHERE condition_status = 'reported_issues'
          AND condition_resolution_status = 'open'
      `);
      const openIssueReports = Number(
        (openReportsRes as any).rows?.[0]?.count || 0,
      );

      res.json({
        success: true,
        stats: {
          totalInstruments,
          pendingRequests,
          todayReservations,
          activeUsers,
          pendingUserApprovals,
          upcomingApprovedCount,
          openIssueReports,
          todayStr,
        },
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Stats error:", err);
    }
  },
);

/**
 * 1b. Usage Analytics (Instruments, Days, Hours, Heatmap, Trends, Top Users, Summary)
 */
router.get("/analytics", async (req: Request, res: Response): Promise<void> => {
  try {
    // Ensure reservation statuses are up-to-date
    await ensureCurrentReservationStatuses().catch(() => {});

    const rawTo = typeof req.query.to === "string" ? req.query.to.trim() : "";
    const rawFrom =
      typeof req.query.from === "string" ? req.query.from.trim() : "";

    const todayCairo = getCairoDateString();
    let toDate = /^\d{4}-\d{2}-\d{2}$/.test(rawTo) ? rawTo : todayCairo;

    let fromDate = /^\d{4}-\d{2}-\d{2}$/.test(rawFrom) ? rawFrom : "";
    if (!fromDate) {
      // Default to last 30 days
      const d = new Date();
      d.setDate(d.getDate() - 30);
      fromDate = getCairoDateString(d);
    }

    // If from is after to, swap to keep valid range
    if (fromDate > toDate) {
      const tmp = fromDate;
      fromDate = toDate;
      toDate = tmp;
    }

    const [
      instrumentsRes,
      typesRes,
      weekdaysRes,
      hoursRes,
      heatmapRes,
      dailyRes,
      topUsersRes,
      summaryRes,
    ] = await Promise.all([
      // 1. instrumentsByUsage: instrument name, type, reservation count, total hours (top 10)
      db.execute(sql`
          SELECT 
            i.name as name,
            i.type as type,
            COUNT(r.id)::int as "reservationCount",
            ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0), 0)::numeric, 1)::float as "totalHours"
          FROM reservations r
          JOIN instruments i ON r.instrument_id = i.id
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
          GROUP BY i.id, i.name, i.type
          ORDER BY "reservationCount" DESC, "totalHours" DESC
          LIMIT 10
        `),

      // 2. typesByUsage: instrument type, reservation count, total hours
      db.execute(sql`
          SELECT 
            i.type as type,
            COUNT(r.id)::int as "reservationCount",
            ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0), 0)::numeric, 1)::float as "totalHours"
          FROM reservations r
          JOIN instruments i ON r.instrument_id = i.id
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
          GROUP BY i.type
          ORDER BY "reservationCount" DESC, "totalHours" DESC
        `),

      // 3. reservationsByWeekday: Sunday–Saturday, count
      db.execute(sql`
          SELECT 
            EXTRACT(DOW FROM lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::int as "dayIndex",
            COUNT(r.id)::int as count
          FROM reservations r
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
          GROUP BY "dayIndex"
          ORDER BY "dayIndex" ASC
        `),

      // 4. reservationsByHour: 9:00–22:00, count
      db.execute(sql`
          SELECT 
            EXTRACT(HOUR FROM lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::int as hour,
            COUNT(r.id)::int as count
          FROM reservations r
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
            AND EXTRACT(HOUR FROM lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::int BETWEEN 9 AND 22
          GROUP BY hour
          ORDER BY hour ASC
        `),

      // 5. weekdayHourHeatmap: weekday x hour, count
      db.execute(sql`
          SELECT 
            EXTRACT(DOW FROM lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::int as "weekday",
            EXTRACT(HOUR FROM lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::int as hour,
            COUNT(r.id)::int as count
          FROM reservations r
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
            AND EXTRACT(HOUR FROM lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::int BETWEEN 9 AND 22
          GROUP BY "weekday", hour
          ORDER BY "weekday" ASC, hour ASC
        `),

      // 6. dailyTrend: date, count
      db.execute(sql`
          SELECT 
            TO_CHAR((lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD') as date,
            COUNT(r.id)::int as count,
            ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0), 0)::numeric, 1)::float as "totalHours"
          FROM reservations r
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
          GROUP BY (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date
          ORDER BY (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date ASC
        `),

      // 7. topUsers: name, reservation count, total hours, no-show count (top 10)
      db.execute(sql`
          SELECT 
            COALESCE(u.name, a.name, 'Unknown') as name,
            COUNT(r.id)::int as "reservationCount",
            ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0), 0)::numeric, 1)::float as "totalHours",
            COUNT(CASE WHEN r.is_no_show = true THEN 1 END)::int as "noShowCount"
          FROM reservations r
          LEFT JOIN users u ON r.user_id = u.id
          LEFT JOIN admins a ON r.admin_id = a.id
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
          GROUP BY COALESCE(u.name, a.name, 'Unknown')
          ORDER BY "reservationCount" DESC, "totalHours" DESC
          LIMIT 10
        `),

      // 8. summary: total reservations, total hours, unique users, in-church vs outside-church count
      db.execute(sql`
          SELECT 
            COUNT(r.id)::int as "totalReservations",
            ROUND(COALESCE(SUM(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0), 0)::numeric, 1)::float as "totalHours",
            COUNT(DISTINCT COALESCE(r.user_id::text, r.admin_id::text, u.name, a.name))::int as "uniqueUsers",
            COUNT(CASE WHEN r.reservation_type = 'in_church' THEN 1 END)::int as "inChurchCount",
            COUNT(CASE WHEN r.reservation_type = 'outside_church' THEN 1 END)::int as "outsideChurchCount"
          FROM reservations r
          LEFT JOIN users u ON r.user_id = u.id
          LEFT JOIN admins a ON r.admin_id = a.id
          WHERE r.status IN ('approved', 'ongoing', 'completed')
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${fromDate}::date
            AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${toDate}::date
        `),
    ]);

    // Normalize instruments by usage
    const instrumentsByUsage = ((instrumentsRes as any).rows || []).map(
      (row: any) => ({
        name: String(row.name || ""),
        type: String(row.type || ""),
        reservationCount: Number(row.reservationCount || 0),
        totalHours: Number(row.totalHours || 0),
      }),
    );

    // Normalize types by usage
    const typesByUsage = ((typesRes as any).rows || []).map((row: any) => ({
      type: String(row.type || ""),
      reservationCount: Number(row.reservationCount || 0),
      totalHours: Number(row.totalHours || 0),
    }));

    // Normalize reservations by weekday (ensure all 7 days exist: Sun 0 to Sat 6)
    const weekdayNames = [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday",
    ];
    const weekdayKeys = [
      "sunday",
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
      "saturday",
    ];
    const weekdayCountsMap = new Map<number, number>();
    for (const row of (weekdaysRes as any).rows || []) {
      weekdayCountsMap.set(Number(row.dayIndex), Number(row.count));
    }
    const reservationsByWeekday = weekdayNames.map((name, idx) => ({
      dayIndex: idx,
      dayName: name,
      dayKey: weekdayKeys[idx],
      count: weekdayCountsMap.get(idx) || 0,
    }));

    // Normalize reservations by hour (ensure hours 9 through 22 exist)
    const hourCountsMap = new Map<number, number>();
    for (const row of (hoursRes as any).rows || []) {
      hourCountsMap.set(Number(row.hour), Number(row.count));
    }
    const reservationsByHour = [];
    for (let h = 9; h <= 22; h++) {
      reservationsByHour.push({
        hour: h,
        hourLabel: `${String(h).padStart(2, "0")}:00`,
        count: hourCountsMap.get(h) || 0,
      });
    }

    // Normalize weekdayHourHeatmap (all 7 days x 14 hours)
    const heatmapMap = new Map<string, number>();
    for (const row of (heatmapRes as any).rows || []) {
      heatmapMap.set(`${row.weekday}-${row.hour}`, Number(row.count));
    }
    const weekdayHourHeatmap = [];
    for (let d = 0; d < 7; d++) {
      for (let h = 9; h <= 22; h++) {
        weekdayHourHeatmap.push({
          weekday: d,
          dayName: weekdayNames[d],
          dayKey: weekdayKeys[d],
          hour: h,
          hourLabel: `${String(h).padStart(2, "0")}:00`,
          count: heatmapMap.get(`${d}-${h}`) || 0,
        });
      }
    }

    // Normalize dailyTrend with gap filling
    const trendMap = new Map<string, { count: number; totalHours: number }>();
    for (const row of (dailyRes as any).rows || []) {
      trendMap.set(row.date, {
        count: Number(row.count || 0),
        totalHours: Number(row.totalHours || 0),
      });
    }
    const dailyTrend = [];
    const curDate = new Date(fromDate + "T00:00:00Z");
    const endDate = new Date(toDate + "T00:00:00Z");
    let safetyCounter = 0;
    while (curDate <= endDate && safetyCounter < 370) {
      safetyCounter++;
      const dStr = curDate.toISOString().split("T")[0];
      const item = trendMap.get(dStr) || { count: 0, totalHours: 0 };
      dailyTrend.push({
        date: dStr,
        count: item.count,
        totalHours: item.totalHours,
      });
      curDate.setUTCDate(curDate.getUTCDate() + 1);
    }

    // Normalize topUsers
    const topUsers = ((topUsersRes as any).rows || []).map((row: any) => ({
      name: String(row.name || "Unknown"),
      reservationCount: Number(row.reservationCount || 0),
      totalHours: Number(row.totalHours || 0),
      noShowCount: Number(row.noShowCount || 0),
    }));

    // Normalize summary
    const sumRow = (summaryRes as any).rows?.[0] || {};
    const summary = {
      totalReservations: Number(sumRow.totalReservations || 0),
      totalHours: Number(sumRow.totalHours || 0),
      uniqueUsers: Number(sumRow.uniqueUsers || 0),
      inChurchCount: Number(sumRow.inChurchCount || 0),
      outsideChurchCount: Number(sumRow.outsideChurchCount || 0),
    };

    res.json({
      success: true,
      data: {
        dateRange: {
          from: fromDate,
          to: toDate,
        },
        summary,
        instrumentsByUsage,
        typesByUsage,
        reservationsByWeekday,
        reservationsByHour,
        weekdayHourHeatmap,
        dailyTrend,
        topUsers,
      },
    });
  } catch (err: any) {
    sendSafeErrorResponse(res, "Admin analytics error:", err);
  }
});

/* =========================================================================
   2. RESERVATIONS MANAGEMENT & REVIEW (Shared)
   ========================================================================= */

/**
 * Get reservations list with rich filters (instrument, status, date range, user name, quick tab)
 */
router.get(
  "/reservations",
  async (req: Request, res: Response): Promise<void> => {
    try {
      // Ensure reservation statuses are up-to-date
      await ensureCurrentReservationStatuses().catch(() => {});

      const {
        instrumentId,
        status,
        startDate,
        endDate,
        userName,
        search,
        quickTab,
      } = req.query;

      let querySql = sql`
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
        r.created_at,
        lower(r.time_range) as start_time,
        upper(r.time_range) as end_time,
        to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') as reservation_date,
        to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
        to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm,
        ROUND(EXTRACT(EPOCH FROM (upper(r.time_range) - lower(r.time_range))) / 3600.0, 1) as duration_hours,
        r.booked_by_admin,
        r.is_no_show,
        r.no_show_marked_at,
        r.no_show_admin_id,
        nsa.name as no_show_admin_name,
        COALESCE(i.name, r.requested_type, 'Awaiting assignment') as instrument_name,
        COALESCE(i.type, r.requested_type) as instrument_type,
        i.booking_mode,
        i.visibility_level,
        i.is_out_of_service,
        i.is_reserve_pool,
        i.is_removed as instrument_is_removed,
        i.photo_url as instrument_photo_url,
        r.is_type_request,
        r.requested_type,
        r.exceeded_limits,
        (
          CASE WHEN r.is_type_request = true THEN (
            SELECT COUNT(*)::int
            FROM instruments ci
            WHERE ci.is_removed = false
              AND ci.is_out_of_service = false
              AND ci.visibility_level <> 'service'
              AND ci.type ILIKE r.requested_type
              AND NOT EXISTS (
                SELECT 1 FROM reservations cr
                WHERE cr.instrument_id = ci.id
                  AND cr.status = 'approved'
                  AND cr.id != r.id
                  AND cr.time_range && r.time_range
              )
          )
          ELSE NULL
          END
        ) as free_instruments_count,
        s.pattern_type as series_pattern_type,
        u.name as user_name,
        u.phone_number as user_phone,
        u.is_trusted as user_is_trusted,
        u.is_musician as user_is_musician,
        u.is_active as user_is_active,
        COALESCE(a.name, u2.name) as admin_name
      FROM reservations r
      LEFT JOIN instruments i ON r.instrument_id = i.id
      LEFT JOIN reservation_series s ON r.series_id = s.id
      LEFT JOIN users u ON r.user_id = u.id
      LEFT JOIN admins a ON r.admin_id = a.id
      LEFT JOIN users u2 ON r.admin_id = u2.id
      LEFT JOIN admins nsa ON r.no_show_admin_id = nsa.id
      WHERE 1=1
    `;

      // Filter by quick tab
      const today = getCairoDateString();
      if (quickTab === "today") {
        querySql = sql`${querySql} AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date = ${today}::date AND r.status IN ('approved', 'ongoing', 'completed')`;
      } else if (quickTab === "pending") {
        querySql = sql`${querySql} AND r.status = 'pending'`;
      }

      if (req.query.upcoming === "true") {
        querySql = sql`${querySql} AND upper(r.time_range) > NOW()`;
      } else if (req.query.past === "true") {
        querySql = sql`${querySql} AND upper(r.time_range) <= NOW()`;
        if (!status || status === "all") {
          querySql = sql`${querySql} AND r.status IN ('approved', 'ongoing', 'completed')`;
        }
      }

      if (
        instrumentId &&
        typeof instrumentId === "string" &&
        instrumentId !== "all"
      ) {
        querySql = sql`${querySql} AND r.instrument_id = ${instrumentId}`;
      }

      if (status && typeof status === "string" && status !== "all") {
        querySql = sql`${querySql} AND r.status = ${status}`;
      }

      if (startDate && typeof startDate === "string") {
        querySql = sql`${querySql} AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${startDate}::date`;
      }

      if (endDate && typeof endDate === "string") {
        querySql = sql`${querySql} AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${endDate}::date`;
      }

      if (userName && typeof userName === "string" && userName.trim()) {
        const term = `%${userName.trim()}%`;
        querySql = sql`${querySql} AND (u.name ILIKE ${term} OR u.phone_number ILIKE ${term})`;
      }

      if (search && typeof search === "string" && search.trim()) {
        const term = `%${search.trim()}%`;
        querySql = sql`${querySql} AND (
        u.name ILIKE ${term} 
        OR u.phone_number ILIKE ${term} 
        OR r.service_name ILIKE ${term} 
        OR r.musician_name ILIKE ${term}
        OR i.name ILIKE ${term}
      )`;
      }

      if (req.query.upcoming === "true") {
        querySql = sql`${querySql} ORDER BY lower(r.time_range) ASC LIMIT 200`;
      } else {
        querySql = sql`${querySql} ORDER BY lower(r.time_range) DESC LIMIT 200`;
      }

      const result = await db.execute(querySql);
      const rows = (result as any).rows || [];
      const mapped = rows.map((r: any) => {
        const isFullDay =
          (r.start_hhmm === "09:00" && r.end_hhmm === "22:00") ||
          Number(r.duration_hours) >= 13;
        return {
          ...r,
          is_full_day: isFullDay,
          isFullDay,
        };
      });
      res.json({ success: true, reservations: mapped });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Pending reservations error:", err);
    }
  },
);

/**
 * Get approved reservations for the key-holder handover sheet within a date range (Day or Week)
 * Only 'approved' reservations are included.
 * Recurring series occurrences are expanded into independent rows.
 * Sorted chronologically: date ascending, then start time ascending.
 */
router.get(
  "/reservations/handover-sheet",
  async (req: Request, res: Response): Promise<void> => {
    try {
      await ensureCurrentReservationStatuses().catch(() => {});

      const { startDate, endDate } = req.query;

      if (
        !startDate ||
        !endDate ||
        typeof startDate !== "string" ||
        typeof endDate !== "string"
      ) {
        res.status(400).json({
          success: false,
          error:
            "Valid startDate and endDate query parameters (YYYY-MM-DD) are required.",
        });
        return;
      }

      const querySql = sql`
        SELECT 
          r.id,
          r.series_id,
          r.user_id,
          r.instrument_id,
          r.service_name,
          r.service_location,
          r.musician_name,
          r.note,
          r.reservation_type,
          r.status,
          lower(r.time_range) as start_time,
          upper(r.time_range) as end_time,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') as reservation_date,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
          to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm,
          i.name as instrument_name,
          i.type as instrument_type,
           -- ✅ FIX: Get user name from users table, fallback to admin name, then 'Church Member'
          COALESCE(u.name, a.name, 'Church Member') as user_name,
          -- ✅ FIX: Get user phone from users table, fallback to admin phone, then 'N/A'
          COALESCE(u.phone_number, a.phone_number, 'N/A') as user_phone
        FROM reservations r
        JOIN instruments i ON r.instrument_id = i.id
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN admins a ON r.admin_id = a.id
        WHERE r.status = 'approved'
          AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date >= ${startDate}::date
          AND (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date <= ${endDate}::date
        ORDER BY 
          (lower(r.time_range) AT TIME ZONE 'Africa/Cairo')::date ASC,
          lower(r.time_range) ASC
      `;

      const result = await db.execute(querySql);
      const rows = (result as any).rows || [];

      res.json({
        success: true,
        startDate,
        endDate,
        count: rows.length,
        reservations: rows,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservations list error:", err);
    }
  },
);

/**
 * Get a single reservation by ID.
 * Keep this after the handover-sheet route so the literal path is not treated
 * as a reservation ID by Express.
 */
router.get(
  "/reservations/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      // Ensure status transitions are up-to-date
      await ensureCurrentReservationStatuses().catch(() => {});

      const { id } = req.params;

      const result = await db.execute(sql`
        SELECT 
          r.id,
          r.series_id,
          r.user_id,
          r.admin_id,
          r.instrument_id,
          r.service_name,
          r.musician_name,
          r.note,
          r.reservation_type,
          r.fee_snapshot,
          r.status,
          r.rejection_reason,
          r.payment_screenshot_url,
          r.created_at,
          r.is_no_show,
          r.no_show_marked_at,
          r.no_show_admin_id,
          nsa.name as no_show_admin_name,
          lower(r.time_range) as start_time,
          upper(r.time_range) as end_time,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') as reservation_date,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
          to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm,
          i.name as instrument_name,
          i.type as instrument_type,
          i.booking_mode,
          i.photo_url as instrument_photo_url,
          i.description as instrument_description,
          u.name as user_name,
          u.phone_number as user_phone,
          u.is_trusted as user_is_trusted,
          a.name as admin_name,
          a.phone_number as admin_phone
        FROM reservations r
        JOIN instruments i ON r.instrument_id = i.id
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN admins a ON r.admin_id = a.id
        LEFT JOIN admins nsa ON r.no_show_admin_id = nsa.id
        WHERE r.id = ${id}
      `);

      const rows = (result as any).rows || [];
      if (rows.length === 0) {
        res.status(404).json({
          success: false,
          error: "Reservation not found.",
        });
        return;
      }

      const r = rows[0];
      const isFullDay =
        (r.start_hhmm === "09:00" && r.end_hhmm === "22:00") ||
        Number(r.duration_hours) >= 13;

      res.json({
        success: true,
        reservation: {
          ...r,
          is_full_day: isFullDay,
          isFullDay,
        },
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Approvals summary error:", err);
    }
  },
);

/**
 * Approve single reservation
 * (Force auto-rejects overlapping pending requests on the same slot)
 */
router.post(
  "/reservations/:id/approve",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { assignInstrumentId, serviceLocation } = req.body || {};
      const [approveTarget] = await db
        .select({
          isTypeRequest: reservations.isTypeRequest,
          instrumentId: reservations.instrumentId,
        })
        .from(reservations)
        .where(eq(reservations.id, id))
        .limit(1);
      if (
        approveTarget?.isTypeRequest &&
        !approveTarget.instrumentId &&
        !assignInstrumentId
      ) {
        res.status(400).json({
          success: false,
          error: "Assign an instrument before approving this category request.",
        });
        return;
      }
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminApproveReservation(id, adminId, {
        assignInstrumentId,
        serviceLocation,
      });
      res.json({
        success: true,
        reservation: result,
        message: "Reservation approved successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Approve reservation error:", err);
    }
  },
);

/**
 * Get all available & vault instruments for allocation with real-time conflict checking
 */
router.get(
  "/reservations/:id/assignment-options",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      // 1. Fetch reservation info
      const resInfo = await db.execute(sql`
        SELECT 
          r.id,
          r.service_name,
          r.service_location,
          r.musician_name,
          r.reservation_type,
          r.note,
          r.status,
          r.instrument_id,
          lower(r.time_range) as start_time,
          upper(r.time_range) as end_time,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') as reservation_date,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
          to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm,
          i.name as current_instrument_name,
          i.type as current_instrument_type,
          i.is_reserve_pool as current_is_reserve_pool,
          COALESCE(u.name, a.name, 'Member') as user_name,
          u.phone_number as user_phone
        FROM reservations r
        JOIN instruments i ON r.instrument_id = i.id
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN admins a ON r.admin_id = a.id
        WHERE r.id = ${id}
        LIMIT 1
      `);

      const resRows = (resInfo as any).rows || [];
      if (resRows.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Reservation not found." });
        return;
      }
      const reservation = resRows[0];

      // 2. Fetch ALL instruments (active standard, reserve pool, and retired vault instruments)
      const allInstsRes = await db.execute(sql`
        SELECT 
          id,
          name,
          type,
          photo_url,
          description,
          booking_mode,
          is_removed,
          is_reserve_pool
        FROM instruments
        ORDER BY 
          CASE 
            WHEN type = 'Keyboard' THEN 1
            WHEN type = 'Drums' THEN 2
            WHEN type = 'Percussion' THEN 3
            WHEN type = 'Strings' THEN 4
            WHEN type = 'Violin' THEN 5
            ELSE 6
          END,
          name ASC
      `);
      const allInsts = (allInstsRes as any).rows || [];

      // 3. Find any approved reservations for this exact time slot to detect conflicts
      const startIso = new Date(reservation.start_time).toISOString();
      const endIso = new Date(reservation.end_time).toISOString();

      const approvedConflictsRes = await db.execute(sql`
        SELECT 
          r.id,
          r.instrument_id,
          r.service_name,
          r.musician_name,
          COALESCE(u.name, a.name, 'Admin') as booked_by,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as start_hhmm,
          to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') as end_hhmm
        FROM reservations r
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN admins a ON r.admin_id = a.id
        WHERE r.status = 'approved'
          AND r.id != ${id}
          AND r.time_range && tstzrange(${startIso}, ${endIso}, '[)')
      `);
      const approvedConflicts = (approvedConflictsRes as any).rows || [];
      const conflictMap = new Map<string, any>();
      for (const conf of approvedConflicts) {
        conflictMap.set(conf.instrument_id, conf);
      }

      // 4. Format options with availability status
      const options = allInsts.map((inst: any) => {
        const conflict = conflictMap.get(inst.id);
        const isCurrent = inst.id === reservation.instrument_id;

        return {
          id: inst.id,
          name: inst.name,
          type: inst.type,
          photoUrl: inst.photo_url,
          description: inst.description,
          bookingMode: inst.booking_mode,
          isRemoved: Boolean(inst.is_removed),
          isReservePool: false,
          isCurrent,
          hasConflict: Boolean(conflict),
          conflictDetails: conflict
            ? `Booked for "${conflict.service_name}" (${conflict.start_hhmm} - ${conflict.end_hhmm}) by ${conflict.booked_by}`
            : null,
          categoryBadge: inst.is_removed ? "Inactive" : "Active Standard",
        };
      });

      res.json({
        success: true,
        reservation,
        options,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Assignment options error:", err);
    }
  },
);

/**
 * Assign an instrument and approve the reservation
 */
router.post(
  "/reservations/:id/assign-and-approve",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { assignInstrumentId, serviceLocation, note } = req.body;
      if (!assignInstrumentId) {
        res.status(400).json({
          success: false,
          error: "An instrument must be selected to allocate.",
        });
        return;
      }

      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      const result = await adminApproveReservation(id, adminId, {
        assignInstrumentId,
        serviceLocation,
      });

      // If an allocation note is provided, post it to the reservation conversation thread
      if (note && note.trim()) {
        const [adm] = await db
          .select({ name: admins.name })
          .from(admins)
          .where(eq(admins.id, adminId))
          .limit(1);

        await db.insert(messages).values({
          reservationId: id,
          adminId: adminId || null,
          senderRole: "admin",
          senderName: adm?.name || "Administrator",
          content: `[Gear Allocation Note] ${note.trim()}`,
          isRead: false,
        });
      }

      res.json({
        success: true,
        reservation: result,
        message: "Instrument assigned and reservation approved successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Assign and approve error:", err);
    }
  },
);

/**
 * Transform single reservation into a Full Day reservation (Admin Only)
 * Sets time to 09:00 - 22:00 Cairo time, auto-approves, and auto-rejects overlapping pending requests.
 */
router.post(
  "/reservations/:id/transform-full-day",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminTransformToFullDay(id, adminId);
      res.json({
        success: true,
        reservation: result,
        message: "Reservation transformed to Full Day successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);

router.post(
  "/reservations/:id/transform-to-full-day",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminTransformToFullDay(id, adminId);
      res.json({
        success: true,
        reservation: result,
        message: "Reservation transformed to Full Day successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);

/**
 * Reject single reservation
 */
router.post(
  "/reservations/:id/reject",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { reason } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminRejectReservation(
        id,
        reason || "Rejected by administrator.",
        adminId,
      );
      res.json({
        success: true,
        reservation: result,
        message: "Reservation rejected.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);

/**
 * Get candidate instruments for a type request
 */
router.get(
  "/reservations/:id/assignment-candidates",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const data = await getTypeRequestCandidates(id);
      res.json({ success: true, ...data });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);
/**
 * Candidates for REASSIGNING an already-approved booking to a different instrument.
 * Not restricted to type requests — works for any reservation that has an instrument.
 */
router.get(
  "/reservations/:id/reassign-candidates",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const data = await getReassignCandidates(id);
      res.json({ success: true, ...data });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);
/**
 * Get candidate instruments across a series of type requests
 */
router.get(
  "/series/:seriesId/assignment-candidates",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      const data = await getSeriesTypeRequestCandidates(seriesId);
      res.json({ success: true, ...data });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);

/**
 * Assign an instrument to a single type request and approve it
 */
router.post(
  "/reservations/:id/assign",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { instrumentId } = req.body;
      if (!instrumentId) {
        res
          .status(400)
          .json({ success: false, error: "Instrument ID is required." });
        return;
      }
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminAssignTypeRequest(id, instrumentId, adminId);
      res.json({
        success: true,
        reservation: result,
        message: "Instrument assigned and reservation approved successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);

/**
 * Assign an instrument across a recurring series of type requests
 */
router.post(
  "/series/:seriesId/assign",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      const { instrumentId, rejectConflicting, conflictRejectionReason } =
        req.body;
      if (!instrumentId) {
        res
          .status(400)
          .json({ success: false, error: "Instrument ID is required." });
        return;
      }
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminAssignSeriesTypeRequest(
        seriesId,
        instrumentId,
        adminId,
        {
          rejectConflicting: Boolean(rejectConflicting),
          conflictRejectionReason,
        },
      );
      res.json({
        success: true,
        ...result,
        message: "Series assigned successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);

/**
 * Reassign an approved reservation to a different instrument
 */
router.post(
  "/reservations/:id/reassign",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { newInstrumentId, instrumentId, reason, reasonDetails } = req.body;
      const targetId = newInstrumentId || instrumentId;
      if (!targetId) {
        res
          .status(400)
          .json({ success: false, error: "Target instrument ID is required." });
        return;
      }
      if (!isReassignmentReason(reason)) {
        res.status(400).json({
          success: false,
          error: "Choose a valid reason for changing the instrument.",
        });
        return;
      }
      if (reason === "other" && !String(reasonDetails || "").trim()) {
        res.status(400).json({
          success: false,
          error: "Add details when selecting the Other reason.",
        });
        return;
      }
      if (typeof reasonDetails === "string" && reasonDetails.length > 300) {
        res.status(400).json({
          success: false,
          error: "Reason details cannot exceed 300 characters.",
        });
        return;
      }
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminReassignReservation(
        id,
        targetId,
        adminId,
        reason,
        typeof reasonDetails === "string" ? reasonDetails : undefined,
      );
      res.json({
        success: true,
        reservation: result,
        message: "Reservation instrument reallocated successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation route error:", err);
    }
  },
);

/**
 * Bulk approve reservations
 */
router.post(
  "/reservations/bulk-approve",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { ids } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const bulkIds: string[] = Array.isArray(ids) ? ids : [];
      if (bulkIds.length > 0) {
        const [unassigned] = await db
          .select({ id: reservations.id })
          .from(reservations)
          .where(
            and(
              inArray(reservations.id, bulkIds),
              eq(reservations.isTypeRequest, true),
              sql`${reservations.instrumentId} IS NULL`,
            ),
          )
          .limit(1);
        if (unassigned) {
          res.status(400).json({
            success: false,
            error:
              "Selection includes category requests with no instrument assigned. Assign them first.",
          });
          return;
        }
      }
      const result = await adminBulkApprove(ids, adminId);
      res.json(result);
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk approve error:", err);
    }
  },
);

/**
 * Bulk reject reservations
 */
router.post(
  "/reservations/bulk-reject",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { ids, reason } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminBulkReject(
        ids,
        reason || "Bulk rejected by administrator.",
        adminId,
      );
      res.json(result);
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk reject error:", err);
    }
  },
);

/**
 * Bulk cancel reservations
 */
router.post(
  "/reservations/bulk-cancel",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { ids, cancellationReason } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminBulkCancel(ids, adminId, cancellationReason);
      res.json(result);
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk cancel error:", err);
    }
  },
);

/**
 * Bulk delete reservations (hard delete with cleanup; super-admin only)
 */
router.post(
  "/reservations/bulk-delete",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { ids } = req.body;
      const list = Array.isArray(ids) ? ids.filter(Boolean) : [];

      if (list.length === 0) {
        res.status(400).json({
          success: false,
          error: "No reservation IDs provided for bulk deletion.",
        });
        return;
      }

      const deleted: any[] = [];
      const errors: { id: string; error: string }[] = [];

      for (const id of list) {
        try {
          const [target] = await db
            .select()
            .from(reservations)
            .where(eq(reservations.id, id))
            .limit(1);
          if (!target) {
            errors.push({ id, error: "Reservation not found." });
            continue;
          }

          await db
            .delete(notifications)
            .where(eq(notifications.reservationId, id));
          await db.delete(messages).where(eq(messages.reservationId, id));
          const [removed] = await db
            .delete(reservations)
            .where(eq(reservations.id, id))
            .returning();
          deleted.push(removed);
        } catch (err: any) {
          console.error(
            "[Admin] Bulk delete item error:",
            err,
            "\nCause:",
            err instanceof Error ? err.cause : undefined,
          );
          errors.push({ id, error: classifyError(err).message });
        }
      }

      res.json({
        success: true,
        totalRequested: list.length,
        deletedCount: deleted.length,
        deleted,
        errors,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk delete error:", err);
    }
  },
);

/**
 * Delete single reservation (hard delete with cleanup; super-admin only)
 */
router.delete(
  "/reservations/:id",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const [target] = await db
        .select()
        .from(reservations)
        .where(eq(reservations.id, id))
        .limit(1);

      if (!target) {
        res.status(404).json({
          success: false,
          error: "Reservation not found in database.",
        });
        return;
      }

      await db.delete(notifications).where(eq(notifications.reservationId, id));
      await db.delete(messages).where(eq(messages.reservationId, id));
      const [deleted] = await db
        .delete(reservations)
        .where(eq(reservations.id, id))
        .returning();

      res.json({
        success: true,
        reservation: deleted,
        message: "Reservation permanently deleted from database.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation action error:", err);
    }
  },
);

/**
 * Mark a completed reservation as No-Show (admin-only, within window)
 */
router.post(
  "/reservations/:id/mark-no-show",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const updated = await markReservationNoShow(id, adminId);
      res.json({
        success: true,
        reservation: updated,
        message: "Reservation marked as No-Show.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation action error:", err);
    }
  },
);

/**
 * Unmark a reservation's No-Show status (admin-only, deliberate action)
 */
router.post(
  "/reservations/:id/unmark-no-show",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const updated = await unmarkReservationNoShow(id, adminId);
      res.json({
        success: true,
        reservation: updated,
        message: "Reservation No-Show status removed.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation action error:", err);
    }
  },
);

/**
 * Set No-Show status directly (accepts { isNoShow: boolean })
 */
router.post(
  "/reservations/:id/no-show",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { isNoShow } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const updated = isNoShow
        ? await markReservationNoShow(id, adminId)
        : await unmarkReservationNoShow(id, adminId);
      res.json({
        success: true,
        reservation: updated,
        message: isNoShow
          ? "Reservation marked as No-Show."
          : "Reservation No-Show status removed.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Reservation action error:", err);
    }
  },
);

/**
 * Approve recurring series (all occurrences)
 */
router.post(
  [
    "/reservations/series/:seriesId/approve",
    "/series/:seriesId/approve",
    "/series/:seriesId/approve-all",
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const [unassignedOccurrence] = await db
        .select({ id: reservations.id })
        .from(reservations)
        .where(
          and(
            eq(reservations.seriesId, seriesId),
            eq(reservations.status, "pending"),
            eq(reservations.isTypeRequest, true),
            sql`${reservations.instrumentId} IS NULL`,
          ),
        )
        .limit(1);
      if (unassignedOccurrence) {
        res.status(400).json({
          success: false,
          error: "Assign an instrument to this series before approving it.",
        });
        return;
      }
      const result = await adminApproveSeries(seriesId, adminId);
      res.json({
        success: true,
        ...result,
        message: "All pending series occurrences approved.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Series approve error:", err);
    }
  },
);

/**
 * Reject recurring series (all occurrences)
 */
router.post(
  [
    "/reservations/series/:seriesId/reject",
    "/series/:seriesId/reject",
    "/series/:seriesId/reject-all",
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      const { reason } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const result = await adminRejectSeries(
        seriesId,
        reason || "Series rejected by administrator.",
        adminId,
      );
      res.json({
        success: true,
        ...result,
        message: "All series occurrences rejected.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Series reject error:", err);
    }
  },
);

/**
 * Cancel all active occurrences in a recurring series.
 */
router.post(
  "/reservations/series/:seriesId/cancel",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const firstOccurrence = await db
        .select({ id: reservations.id })
        .from(reservations)
        .where(eq(reservations.seriesId, seriesId))
        .limit(1);

      if (!firstOccurrence[0]) {
        res.status(404).json({ success: false, error: "Series not found." });
        return;
      }

      const result = await cancelReservation(
        firstOccurrence[0].id,
        {
          cancelMode: "series",
          cancellationReason: "Cancelled by administrator.",
        },
        { adminId },
      );
      res.json({
        success: true,
        ...result,
        message: "Entire recurring series cancelled.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Series cancel error:", err);
    }
  },
);

/**
 * Get all occurrences of a series for admin inspect
 */
router.get(
  [
    "/reservations/series/:seriesId/occurrences",
    "/series/:seriesId/occurrences",
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      const result = await db.execute(sql`
      SELECT 
        r.id,
        r.series_id,
        r.status,
        lower(r.time_range) as start_time,
        upper(r.time_range) as end_time,
        r.service_name,
        r.musician_name,
        r.note
      FROM reservations r
      WHERE r.series_id = ${seriesId}
      ORDER BY lower(r.time_range) ASC
    `);
      res.json({ success: true, occurrences: (result as any).rows || [] });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Series occurrences fetch error:", err);
    }
  },
);

/* =========================================================================
   3. INSTRUMENT MANAGEMENT (Shared: Admin & Super Admin)
   ========================================================================= */

/**
 * Get all instruments (including removed ones with filter)
 */
router.get(
  "/instruments",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { includeRemoved } = req.query;
      const query = sql`
      SELECT 
        i.id,
        i.name,
        i.alias,
        i.type,
        i.photo_url,
        i.description,
        i.outside_fee_per_day,
        i.booking_mode,
        i.visibility_level,
        i.service_id,
        s.name as service_name,
        s.is_archived as service_is_archived,
        i.is_out_of_service,
        i.is_removed,
        i.is_reserve_pool,
        i.created_at,
        COUNT(r.id)::int as total_reservations,
        COUNT(CASE WHEN r.status IN ('pending', 'approved', 'ongoing') THEN 1 END)::int as active_reservations
      FROM instruments i
      LEFT JOIN services s ON i.service_id = s.id
      LEFT JOIN reservations r ON i.id = r.instrument_id
      ${includeRemoved === "true" ? sql`` : sql`WHERE i.is_removed = false`}
      GROUP BY i.id, s.name, s.is_archived
      ORDER BY i.type ASC, i.name ASC
    `;

      const resDb = await db.execute(query);
      const formatted = (resDb.rows as any[]).map((inst) => ({
        id: inst.id,
        name: inst.name,
        alias: inst.alias || null,
        type: inst.type,
        photoUrl: inst.photo_url,
        photo_url: inst.photo_url,
        description: inst.description,
        outsideFeePerDay: inst.outside_fee_per_day,
        outside_fee_per_day: inst.outside_fee_per_day,
        bookingMode: inst.booking_mode,
        booking_mode: inst.booking_mode,
        visibilityLevel: inst.visibility_level || "public",
        visibility_level: inst.visibility_level || "public",
        serviceId: inst.service_id || null,
        service_id: inst.service_id || null,
        serviceName: inst.service_name || null,
        service_name: inst.service_name || null,
        serviceIsArchived: Boolean(inst.service_is_archived),
        service_is_archived: Boolean(inst.service_is_archived),
        isOutOfService: Boolean(inst.is_out_of_service),
        is_out_of_service: Boolean(inst.is_out_of_service),
        isRemoved: inst.is_removed,
        is_removed: inst.is_removed,
        isReservePool: false,
        is_reserve_pool: false,
        createdAt: inst.created_at,
        created_at: inst.created_at,
        totalReservations: Number(inst.total_reservations || 0),
        total_reservations: Number(inst.total_reservations || 0),
        activeReservations: Number(inst.active_reservations || 0),
        active_reservations: Number(inst.active_reservations || 0),
      }));

      res.setHeader(
        "Cache-Control",
        "no-store, no-cache, must-revalidate, proxy-revalidate",
      );
      res.json({ success: true, instruments: formatted });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Series fetch error:", err);
    }
  },
);

/**
 * Create a new instrument
 */
router.post(
  "/instruments",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const {
        name,
        alias,
        type,
        photoUrl,
        description,
        outsideFeePerDay,
        bookingMode,
        isReservePool,
      } = req.body;

      if (!name || !name.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Instrument name is required." });
        return;
      }
      if (!type) {
        res.status(400).json({
          success: false,
          error: "Instrument type category is required.",
        });
        return;
      }

      const fee =
        outsideFeePerDay !== undefined &&
        outsideFeePerDay !== null &&
        outsideFeePerDay !== ""
          ? String(parseFloat(outsideFeePerDay) || 0)
          : "0.00";

      const mode = bookingMode === "manual" ? "manual" : "instant";

      const vLevel = ["public", "musician", "room_stock", "service"].includes(
        req.body.visibilityLevel,
      )
        ? req.body.visibilityLevel
        : "public";

      let targetServiceId = req.body.serviceId || req.body.service_id || null;
      let serviceName: string | null = null;

      if (vLevel === "service") {
        if (!targetServiceId) {
          res.status(400).json({
            success: false,
            error: "A service must be selected when visibility is set to service.",
          });
          return;
        }
        const [srv] = await db
          .select()
          .from(services)
          .where(eq(services.id, targetServiceId))
          .limit(1);
        if (!srv) {
          res
            .status(400)
            .json({ success: false, error: "Selected service not found." });
          return;
        }
        if (srv.isArchived) {
          res.status(400).json({
            success: false,
            error: "Cannot assign an instrument to an archived service.",
          });
          return;
        }
        serviceName = srv.name;
      } else {
        targetServiceId = null;
      }

      const inserted = await db
        .insert(instruments)
        .values({
          name: name.trim(),
          alias: alias?.trim() || null,
          type: type.trim(),
          photoUrl: photoUrl?.trim() || null,
          description: description?.trim() || null,
          outsideFeePerDay: fee,
          bookingMode: mode,
          visibilityLevel: vLevel,
          serviceId: targetServiceId,
          isOutOfService: Boolean(req.body.isOutOfService),
          isReservePool: false,
          isRemoved: false,
        })
        .returning();

      const inst = inserted[0];
      const formatted = {
        ...inst,
        alias: inst.alias || null,
        booking_mode: inst.bookingMode,
        outside_fee_per_day: inst.outsideFeePerDay,
        visibility_level: inst.visibilityLevel,
        visibilityLevel: inst.visibilityLevel,
        service_id: inst.serviceId,
        serviceId: inst.serviceId,
        service_name: serviceName,
        serviceName: serviceName,
        is_out_of_service: inst.isOutOfService,
        isOutOfService: inst.isOutOfService,
        photo_url: inst.photoUrl,
        is_removed: inst.isRemoved,
        created_at: inst.createdAt,
      };

      res.status(201).json({
        success: true,
        instrument: formatted,
        message: "Instrument created successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/**
 * Edit an existing instrument
 */
router.put(
  "/instruments/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const {
        name,
        alias,
        type,
        photoUrl,
        description,
        outsideFeePerDay,
        bookingMode,
        visibilityLevel,
        serviceId,
        service_id,
        isOutOfService,
      } = req.body;

      const updates: any = {};
      if (name !== undefined) updates.name = name.trim();
      if (alias !== undefined) updates.alias = alias ? alias.trim() : null;
      if (type !== undefined) updates.type = type.trim();
      if (photoUrl !== undefined) updates.photoUrl = photoUrl?.trim() || null;
      if (description !== undefined)
        updates.description = description?.trim() || null;
      if (outsideFeePerDay !== undefined) {
        updates.outsideFeePerDay = String(parseFloat(outsideFeePerDay) || 0);
      }
      if (bookingMode !== undefined) {
        updates.bookingMode = bookingMode === "manual" ? "manual" : "instant";
      }

      if (visibilityLevel !== undefined) {
        if (
          ["public", "musician", "room_stock", "service"].includes(
            visibilityLevel,
          )
        ) {
          updates.visibilityLevel = visibilityLevel;
          if (visibilityLevel === "service") {
            const targetSrvId = serviceId || service_id;
            if (!targetSrvId) {
              res.status(400).json({
                success: false,
                error:
                  "A service must be selected when visibility is set to service.",
              });
              return;
            }
            const [srv] = await db
              .select()
              .from(services)
              .where(eq(services.id, targetSrvId))
              .limit(1);
            if (!srv) {
              res
                .status(400)
                .json({ success: false, error: "Selected service not found." });
              return;
            }
            if (srv.isArchived) {
              res.status(400).json({
                success: false,
                error: "Cannot assign an instrument to an archived service.",
              });
              return;
            }
            updates.serviceId = targetSrvId;
          } else {
            updates.serviceId = null;
          }
        }
      } else if (serviceId !== undefined || service_id !== undefined) {
        // If visibility not changed, check current visibility
        const [curr] = await db
          .select()
          .from(instruments)
          .where(eq(instruments.id, id))
          .limit(1);
        if (curr?.visibilityLevel === "service") {
          const targetSrvId = serviceId || service_id;
          if (!targetSrvId) {
            res.status(400).json({
              success: false,
              error:
                "A service must be selected when visibility is set to service.",
            });
            return;
          }
          const [srv] = await db
            .select()
            .from(services)
            .where(eq(services.id, targetSrvId))
            .limit(1);
          if (!srv || srv.isArchived) {
            res.status(400).json({
              success: false,
              error: "Valid non-archived service is required.",
            });
            return;
          }
          updates.serviceId = targetSrvId;
        }
      }

      if (isOutOfService !== undefined) {
        updates.isOutOfService = Boolean(isOutOfService);
      }

      const updated = await db
        .update(instruments)
        .set(updates)
        .where(eq(instruments.id, id))
        .returning();

      if (updated.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Instrument not found." });
        return;
      }

      const inst = updated[0];

      let serviceName: string | null = null;
      if (inst.serviceId) {
        const [srv] = await db
          .select({ name: services.name })
          .from(services)
          .where(eq(services.id, inst.serviceId))
          .limit(1);
        serviceName = srv?.name || null;
      }

      const formatted = {
        ...inst,
        alias: inst.alias || null,
        booking_mode: inst.bookingMode,
        outside_fee_per_day: inst.outsideFeePerDay,
        visibility_level: inst.visibilityLevel,
        visibilityLevel: inst.visibilityLevel,
        service_id: inst.serviceId,
        serviceId: inst.serviceId,
        service_name: serviceName,
        serviceName: serviceName,
        is_out_of_service: inst.isOutOfService,
        isOutOfService: inst.isOutOfService,
        photo_url: inst.photoUrl,
        is_removed: inst.isRemoved,
        is_reserve_pool: inst.isReservePool,
        isReservePool: inst.isReservePool,
        created_at: inst.createdAt,
      };

      res.json({
        success: true,
        instrument: formatted,
        message: "Instrument updated successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/**
 * Upload / attach an image directly for an instrument
 */
router.post(
  "/instruments/upload-image",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { image, photoUrl } = req.body;
      const finalPhoto = (image || photoUrl)?.trim();
      if (!finalPhoto) {
        res
          .status(400)
          .json({ success: false, error: "No image data or URL provided." });
        return;
      }
      res.json({
        success: true,
        photoUrl: finalPhoto,
        message: "Image uploaded successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/**
 * Update instrument photo directly
 */
router.put(
  "/instruments/:id/photo",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { photoUrl } = req.body;
      const updated = await db
        .update(instruments)
        .set({ photoUrl: photoUrl?.trim() || null })
        .where(eq(instruments.id, id))
        .returning();

      if (updated.length === 0) {
        res
          .status(404)
          .json({ success: false, error: "Instrument not found." });
        return;
      }

      const inst = updated[0];
      res.json({
        success: true,
        instrument: {
          ...inst,
          booking_mode: inst.bookingMode,
          outside_fee_per_day: inst.outsideFeePerDay,
          photo_url: inst.photoUrl,
          is_removed: inst.isRemoved,
          created_at: inst.createdAt,
        },
        message: "Instrument photo updated successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/**
 * Force-remove an instrument with confirmation
 * (Cancels all future Approved + Pending reservations and notifies affected users)
 */
router.post(
  "/instruments/:id/remove",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { confirmForce } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      const result = await removeInstrumentWithConfirmation(
        id,
        { confirmForce: Boolean(confirmForce) },
        adminId,
      );

      res.json({ success: true, ...result });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/**
 * Restore an instrument to Available status (reverses Not Available).
 * Does NOT restore reservations cancelled while it was Not Available.
 */
router.post(
  "/instruments/:id/restore",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const [updated] = await db
        .update(instruments)
        .set({ isRemoved: false })
        .where(eq(instruments.id, id))
        .returning();

      if (!updated) {
        res
          .status(404)
          .json({ success: false, error: "Instrument not found." });
        return;
      }

      res.json({
        success: true,
        instrument: updated,
        message: `"${updated.name}" is now Available and visible to members again.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/**
 * Get future active, ongoing, and pending bookings for an instrument.
 * Used when toggling Out of Service to preview impact and offer reassign or contact actions.
 */
router.get(
  "/instruments/:id/future-bookings",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          error: "Invalid instrument ID format.",
        });
        return;
      }

      const [inst] = await db
        .select({
          id: instruments.id,
          name: instruments.name,
          type: instruments.type,
          isOutOfService: instruments.isOutOfService,
        })
        .from(instruments)
        .where(eq(instruments.id, id))
        .limit(1);

      if (!inst) {
        res.status(404).json({
          success: false,
          error: "Instrument not found.",
        });
        return;
      }

      const bookings = await getFutureBookingsForInstrument(id);
      res.json({
        success: true,
        instrument: inst,
        bookings,
        count: bookings.length,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments fetch error:", err);
    }
  },
);
/**
 * Permanently delete an instrument row from the database
 * (For correcting mistaken entries only; separate from Decommission)
 */
router.delete(
  "/instruments/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      // Check if instrument exists
      const [existing] = await db
        .select()
        .from(instruments)
        .where(eq(instruments.id, id));

      if (!existing) {
        res
          .status(404)
          .json({ success: false, error: "Instrument not found in database." });
        return;
      }

      // Clean up any associated reservations / messages / notifications / series to prevent FK violations
      const tiedReservations = await db
        .select({ id: reservations.id })
        .from(reservations)
        .where(eq(reservations.instrumentId, id));

      if (tiedReservations.length > 0) {
        const resIds = tiedReservations.map((r) => r.id);
        await db
          .delete(notifications)
          .where(inArray(notifications.reservationId, resIds));
        await db
          .delete(messages)
          .where(inArray(messages.reservationId, resIds));
        await db.delete(reservations).where(eq(reservations.instrumentId, id));
      }

      await db
        .delete(reservationSeries)
        .where(eq(reservationSeries.instrumentId, id));

      // Permanently remove the row from instruments table
      const [deleted] = await db
        .delete(instruments)
        .where(eq(instruments.id, id))
        .returning();

      res.json({
        success: true,
        instrument: deleted,
        message: `Instrument "${existing.name}" was permanently removed from the database.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/**
 * Get all instrument types with requestability and outside flat fee settings
 */
router.get("/types", async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await db.execute(sql`
      SELECT 
        i.type,
        COALESCE(s.can_be_requested, false) as can_be_requested,
        COALESCE(s.flat_fee_outside, '0.00') as flat_fee_outside,
        COUNT(CASE WHEN i.is_removed = false AND i.is_out_of_service = false THEN 1 END)::int as active_instruments_count
      FROM instruments i
      LEFT JOIN instrument_type_settings s ON LOWER(i.type) = LOWER(s.type)
      GROUP BY i.type, s.can_be_requested, s.flat_fee_outside
      ORDER BY i.type ASC
    `);
    res.json({ success: true, types: (result as any).rows || [] });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] Instruments fetch error:", err);
  }
});

/**
 * Update type settings (can_be_requested toggle, flat_fee_outside)
 */
router.put(
  "/types/:type",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { type } = req.params;
      const { canBeRequested, flatFeeOutside } = req.body;

      const fee =
        flatFeeOutside !== undefined
          ? String(parseFloat(flatFeeOutside) || 0)
          : "0.00";
      const canReq = Boolean(canBeRequested);

      const [existing] = await db
        .select()
        .from(instrumentTypeSettings)
        .where(sql`LOWER(${instrumentTypeSettings.type}) = LOWER(${type})`)
        .limit(1);

      let updated;
      if (existing) {
        const [row] = await db
          .update(instrumentTypeSettings)
          .set({
            canBeRequested: canReq,
            flatFeeOutside: fee,
            updatedAt: new Date(),
          })
          .where(eq(instrumentTypeSettings.type, type))
          .returning();
        updated = row;
      } else {
        const [row] = await db
          .insert(instrumentTypeSettings)
          .values({
            type,
            canBeRequested: canReq,
            flatFeeOutside: fee,
          })
          .returning();
        updated = row;
      }

      res.json({
        success: true,
        setting: updated,
        message: `Type settings for "${type}" updated successfully.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Instruments action error:", err);
    }
  },
);

/* =========================================================================
   4. USER MANAGEMENT (Shared: Admin & Super Admin)
   ========================================================================= */

/**
 * Get all registered church users
 */
router.get("/users", async (req: Request, res: Response): Promise<void> => {
  try {
    const { search, status } = req.query;

    let querySql = sql`
      SELECT 
        u.id,
        u.name,
        u.email,
        u.phone_number,
        u.is_trusted,
        u.is_musician,
        u.is_active,
        u.approval_status,
        u.created_at,
        COUNT(r.id)::int as total_reservations,
        COUNT(CASE WHEN r.status = 'approved' THEN 1 END)::int as approved_reservations,
        COUNT(CASE WHEN r.status = 'pending' THEN 1 END)::int as pending_reservations,
        COUNT(CASE WHEN r.is_no_show = true THEN 1 END)::int as no_show_count,
        COALESCE(
          (
            SELECT json_agg(json_build_object('id', s.id, 'name', s.name, 'isArchived', s.is_archived) ORDER BY s.name)
            FROM user_services us
            JOIN services s ON us.service_id = s.id
            WHERE us.user_id = u.id
          ),
          '[]'::json
        ) AS services
      FROM users u
      LEFT JOIN reservations r ON u.id = r.user_id
      WHERE 1=1
    `;

    if (status === "active") {
      querySql = sql`${querySql} AND u.is_active = true AND u.approval_status = 'approved'`;
    } else if (status === "deactivated") {
      querySql = sql`${querySql} AND u.is_active = false AND u.approval_status = 'approved'`;
    } else if (status === "trusted") {
      querySql = sql`${querySql} AND u.is_trusted = true`;
    } else if (status === "musician") {
      querySql = sql`${querySql} AND u.is_musician = true`;
    } else if (status === "pending") {
      querySql = sql`${querySql} AND u.approval_status = 'pending'`;
    } else if (status === "rejected") {
      querySql = sql`${querySql} AND u.approval_status = 'rejected'`;
    }

    if (search && typeof search === "string" && search.trim()) {
      const term = `%${search.trim()}%`;
      querySql = sql`${querySql} AND (u.name ILIKE ${term} OR u.email ILIKE ${term} OR u.phone_number ILIKE ${term})`;
    }

    querySql = sql`${querySql} GROUP BY u.id ORDER BY u.created_at DESC`;

    const result = await db.execute(querySql);
    const transformedUsers = ((result as any).rows || []).map((row: any) => ({
      id: row.id,
      name: row.name,
      phoneNumber: row.phone_number,
      isTrusted: row.is_trusted,
      isMusician: row.is_musician,
      email: row.email,
      isActive: row.is_active,
      approvalStatus: row.approval_status,
      createdAt: row.created_at,
      totalReservations: row.total_reservations,
      approvedReservations: row.approved_reservations,
      pendingReservations: row.pending_reservations,
      noShowCount: row.no_show_count || 0,
      services: row.services || [],
    }));
    res.json({ success: true, users: transformedUsers });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] Users fetch error:", err);
  }
});

/**
 * Get detailed profile for a specific church user (Standing, Hard Limits, Timeline)
 */
router.get(
  "/users/:id/profile",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      // 1. User base info + no show count
      const userRes = await db.execute(sql`
        SELECT 
          u.id,
          u.name,
          u.email,
          u.phone_number,
          u.is_trusted,
          u.is_musician,
          u.is_active,
          u.approval_status,
          u.created_at,
          COUNT(CASE WHEN r.is_no_show = true THEN 1 END)::int as no_show_count
        FROM users u
        LEFT JOIN reservations r ON u.id = r.user_id
        WHERE u.id = ${id}
        GROUP BY u.id
        LIMIT 1
      `);

      const userRow = (userRes as any).rows?.[0];
      if (!userRow) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      // 1b. Fetch user assigned services
      const userServicesRes = await db.execute(sql`
        SELECT s.id, s.name, s.is_archived
        FROM user_services us
        JOIN services s ON us.service_id = s.id
        WHERE us.user_id = ${id}
        ORDER BY s.name ASC
      `);
      const userServicesList = (userServicesRes as any).rows || [];

      // 2. Ensure current reservation statuses and fetch current hard limits
      await ensureCurrentReservationStatuses().catch(() => {});
      const limits = await getHardLimits();

      // 2a. Active reservations count (Pending + Approved, series counts as 1)
      const activeRes = await db.execute(sql`
        SELECT COUNT(DISTINCT COALESCE(series_id, id))::int as active_count
        FROM reservations
        WHERE user_id = ${id} AND status IN ('pending', 'approved')
      `);
      const activeCount = Number(
        (activeRes as any).rows?.[0]?.active_count || 0,
      );

      // 2b. Bookings today in Cairo (status in pending, approved, ongoing, completed)
      const todayCairo = getCairoDateString();
      const todayRes = await db.execute(sql`
        SELECT count(*)::int as count
        FROM reservations
        WHERE user_id = ${id}
          AND status IN ('pending', 'approved', 'ongoing', 'completed')
          AND (lower(time_range) AT TIME ZONE 'Africa/Cairo')::date = ${todayCairo}::date
      `);
      const todayCount = Number((todayRes as any).rows?.[0]?.count || 0);

      // 2c. Submissions in the past hour
      const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
      const hourlyRes = await db.execute(sql`
        SELECT count(*)::int as count
        FROM reservations
        WHERE user_id = ${id} AND created_at >= ${oneHourAgo}
      `);
      const hourlyCount = Number((hourlyRes as any).rows?.[0]?.count || 0);

      // 3. User reservations
      const reservationsRes = await db.execute(sql`
        SELECT 
          r.id,
          r.series_id,
          r.user_id,
          r.admin_id,
          r.instrument_id,
          r.service_name,
          r.reservation_type,
          r.fee_snapshot,
          r.status,
          r.rejection_reason,
          r.is_no_show,
          r.no_show_marked_at,
          r.no_show_admin_id,
          lower(r.time_range) as start_time,
          upper(r.time_range) as end_time,
          r.created_at,
          i.name as instrument_name,
          i.type as instrument_type
        FROM reservations r
        JOIN instruments i ON r.instrument_id = i.id
        WHERE r.user_id = ${id}
        ORDER BY r.created_at DESC
      `);
      const userReservations = (reservationsRes as any).rows || [];

      // 4. Admin messages sent to this user across all their reservations
      const messagesRes = await db.execute(sql`
        SELECT 
          m.id,
          m.reservation_id,
          m.sender_role,
          m.sender_name,
          m.content,
          m.created_at,
          r.service_name,
          i.name as instrument_name
        FROM messages m
        JOIN reservations r ON m.reservation_id = r.id
        JOIN instruments i ON r.instrument_id = i.id
        WHERE r.user_id = ${id} AND m.sender_role = 'admin'
        ORDER BY m.created_at DESC
      `);
      const adminMessages = (messagesRes as any).rows || [];

      res.json({
        success: true,
        user: {
          id: userRow.id,
          name: userRow.name,
          email: userRow.email,
          phoneNumber: userRow.phone_number,
          isTrusted: Boolean(userRow.is_trusted),
          isMusician: Boolean(userRow.is_musician),
          isActive: Boolean(userRow.is_active),
          approvalStatus: userRow.approval_status,
          createdAt: userRow.created_at,
          role: userRow.role || "user",
          isSuperAdmin: Boolean(userRow.is_super_admin),
        },
        services: userServicesList.map((s: any) => ({
          id: s.id,
          name: s.name,
          isArchived: Boolean(s.is_archived),
        })),
        standing: {
          noShowCount: userRow.no_show_count || 0,
          activeReservations: {
            current: activeCount,
            max: limits.maxActiveReservations,
          },
          todayReservations: {
            current: todayCount,
            max: limits.maxReservationsPerDay,
          },
          hourlySubmissions: {
            current: hourlyCount,
            max: limits.maxSubmissionsPerHour,
          },
          bypassHardLimits: Boolean(limits.bypassHardLimits),
        },
        reservations: userReservations,
        messages: adminMessages,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] User approval error:", err);
    }
  },
);

router.get(
  "/notification-settings",
  requireSuperAdminAuth,
  async (_req, res) => {
    try {
      const settings = await getNotificationSettings();
      res.json({ success: true, settings });
    } catch (err: any) {
      sendSafeErrorResponse(
        res,
        "[Admin] Notification settings fetch error:",
        err,
      );
    }
  },
);

router.put(
  "/notification-settings",
  requireSuperAdminAuth,
  async (req, res) => {
    try {
      const { muteAccountApprovalEmails, muteReservationRequestEmails } =
        req.body;
      const existing = await getNotificationSettings();
      const [updated] = await db
        .update(notificationSettings)
        .set({
          muteAccountApprovalEmails: Boolean(muteAccountApprovalEmails),
          muteReservationRequestEmails: Boolean(muteReservationRequestEmails),
          updatedAt: new Date(),
        })
        .where(eq(notificationSettings.id, existing.id))
        .returning();
      res.json({ success: true, settings: updated });
    } catch (err: any) {
      sendSafeErrorResponse(
        res,
        "[Admin] Notification settings update error:",
        err,
      );
    }
  },
);

/**
 * Deactivate / Reactivate User Account
 */
router.post(
  "/users/:id/toggle-status",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { isActive } = req.body;
      const nextActive = isActive === true || isActive === "true";

      // 1. Guard against targeting administrator accounts
      const [existingAdmin] = await db
        .select({ id: admins.id })
        .from(admins)
        .where(eq(admins.id, id))
        .limit(1);

      if (existingAdmin) {
        res.status(400).json({
          success: false,
          error:
            "Cannot deactivate an administrator account through member status toggle.",
        });
        return;
      }

      // 2. Perform status change and cancellations in ONE database transaction
      const result = await db.transaction(async (tx) => {
        // Fetch target user to ensure account exists
        const [existingUser] = await tx
          .select()
          .from(users)
          .where(eq(users.id, id))
          .limit(1);

        if (!existingUser) {
          return { notFound: true, updated: null, cancelledCount: 0 };
        }

        if (!nextActive) {
          // --- DEACTIVATION ---
          // a) Set user to inactive; is_trusted flag is retained untouched
          const [updated] = await tx
            .update(users)
            .set({ isActive: false })
            .where(eq(users.id, id))
            .returning();

          // b) Immediately cancel ALL Pending and Approved reservations (future and ongoing),
          // including individual occurrences of recurring series.
          // Past and completed reservations are untouched.
          const activeReservations = await tx
            .select({
              id: reservations.id,
              status: reservations.status,
            })
            .from(reservations)
            .where(
              and(
                eq(reservations.userId, id),
                inArray(reservations.status, [
                  "pending",
                  "approved",
                  "ongoing",
                ]),
                sql`upper(${reservations.timeRange}) > NOW()`,
              ),
            );
          const cancelled = await tx
            .update(reservations)
            .set({
              status: "cancelled",
              cancellationReason: "Account deactivated by administration",
              rejectionReason: "Account deactivated by administration",
            })
            .where(
              and(
                eq(reservations.userId, id),
                inArray(reservations.status, [
                  "pending",
                  "approved",
                  "ongoing",
                ]),
                sql`upper(${reservations.timeRange}) > NOW()`,
              ),
            )
            .returning({
              id: reservations.id,
              seriesId: reservations.seriesId,
              status: reservations.status,
            });
          const actorAdminId =
            (req as any).adminSession?.adminId ||
            (req as any).adminUser?.id ||
            null;
          for (const reservation of cancelled) {
            await recordReservationHistory(tx, {
              reservationId: reservation.id,
              action: "cancelled",
              actorRole: "admin",
              actorAdminId,
              reason: "Account deactivated by administration",
              changes: {
                status: {
                  from: activeReservations.find(
                    (activeReservation) =>
                      activeReservation.id === reservation.id,
                  )?.status,
                  to: "cancelled",
                },
              },
            });
          }

          // c) Delete all push_subscriptions for this user so no device keeps receiving pushes
          await tx
            .delete(pushSubscriptions)
            .where(eq(pushSubscriptions.userId, id));

          return {
            notFound: false,
            updated,
            cancelledCount: cancelled.length,
            cancelledIds: cancelled.map((r) => r.id),
          };
        } else {
          // --- REACTIVATION ---
          // Reactivation restores nothing: no cancelled reservation comes back,
          // no push subscriptions restored. User is simply marked active.
          const [updated] = await tx
            .update(users)
            .set({ isActive: true })
            .where(eq(users.id, id))
            .returning();

          return {
            notFound: false,
            updated,
            cancelledCount: 0,
            cancelledIds: [],
          };
        }
      });

      if (result.notFound || !result.updated) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      res.json({
        success: true,
        user: result.updated,
        cancelledCount: result.cancelledCount,
        message: `User account has been ${result.updated.isActive ? "reactivated" : "deactivated"}.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] User status toggle error:", err);
    }
  },
);

/**
 * Account Approvals List
 * Filter by status ('pending', 'approved', 'rejected', 'all')
 */
router.get("/approvals", async (req: Request, res: Response): Promise<void> => {
  try {
    const rawStatus =
      typeof req.query.status === "string"
        ? req.query.status.toLowerCase().trim()
        : typeof req.query.filter === "string"
          ? req.query.filter.toLowerCase().trim()
          : "pending";
    const status = rawStatus || "pending";
    const search = req.query.search;

    let querySql = sql`
      SELECT 
        u.id,
        u.name,
        u.email,
        u.phone_number,
        u.is_trusted,
        u.is_active,
        u.approval_status,
        u.created_at,
        COUNT(r.id)::int as total_reservations
      FROM users u
      LEFT JOIN reservations r ON u.id = r.user_id
      WHERE 1=1
    `;

    if (status === "pending") {
      querySql = sql`${querySql} AND (u.approval_status = 'pending' OR (u.approval_status IS NULL AND u.is_active = false))`;
    } else if (status === "rejected") {
      querySql = sql`${querySql} AND u.approval_status = 'rejected'`;
    } else if (status === "approved") {
      querySql = sql`${querySql} AND (u.approval_status = 'approved' OR (u.approval_status IS NULL AND u.is_active = true))`;
    }
    // If status === 'all', no approval_status condition is added, returning all records

    if (search && typeof search === "string" && search.trim()) {
      const term = `%${search.trim()}%`;
      querySql = sql`${querySql} AND (u.name ILIKE ${term} OR u.email ILIKE ${term} OR u.phone_number ILIKE ${term})`;
    }

    querySql = sql`${querySql} GROUP BY u.id ORDER BY u.created_at DESC`;

    const result = await db.execute(querySql);
    const transformedUsers = ((result as any).rows || []).map((row: any) => ({
      id: row.id,
      name: row.name,
      phoneNumber: row.phone_number,
      isTrusted: row.is_trusted,
      isActive: row.is_active,
      approvalStatus: row.approval_status,
      createdAt: row.created_at,
      totalReservations: row.total_reservations,
    }));

    // Get breakdown counts
    const countsRes = await db.execute(sql`
      SELECT 
        COUNT(CASE WHEN approval_status = 'pending' OR (approval_status IS NULL AND is_active = false) THEN 1 END)::int as pending,
        COUNT(CASE WHEN approval_status = 'approved' OR (approval_status IS NULL AND is_active = true) THEN 1 END)::int as approved,
        COUNT(CASE WHEN approval_status = 'rejected' THEN 1 END)::int as rejected,
        COUNT(*)::int as total
      FROM users
    `);
    const counts = (countsRes as any).rows?.[0] || {
      pending: 0,
      approved: 0,
      rejected: 0,
      total: 0,
    };

    res.json({
      success: true,
      approvals: transformedUsers,
      users: transformedUsers,
      counts: {
        pending: Number(counts.pending || 0),
        approved: Number(counts.approved || 0),
        rejected: Number(counts.rejected || 0),
        total: Number(counts.total || 0),
      },
      pendingCount: Number(counts.pending || 0),
    });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] User reservations fetch error:", err);
  }
});

/**
 * Approve a pending user account
 */
router.post(
  "/approvals/:id/approve",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const [updated] = await withRetry(
        () =>
          db
            .update(users)
            .set({
              approvalStatus: "approved",
              isActive: true,
            })
            .where(and(eq(users.id, id), eq(users.approvalStatus, "pending")))
            .returning(),
        { label: "Approve user account" },
      );

      if (!updated) {
        const [existing] = await db
          .select()
          .from(users)
          .where(eq(users.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ success: false, error: "User not found." });
          return;
        }
        if (existing.approvalStatus === "approved" && existing.isActive) {
          res.json({
            success: true,
            user: existing,
            alreadyApproved: true,
            message: `Account for ${existing.name} has already been approved.`,
          });
          return;
        }
        res.status(409).json({
          success: false,
          error: "Only pending accounts can be approved.",
        });
        return;
      }

      if (updated.email) {
        sendAccountApprovedEmail({
          email: updated.email,
          name: updated.name,
        }).catch((err) =>
          console.error("Failed to send account approval email:", err),
        );
      }

      safeWaitUntil(
        sendPushToUser(updated.id, {
          titleAr: "تمت الموافقة على حسابك",
          titleEn: "Your Account Was Approved",
          bodyAr: "تمت الموافقة على حسابك. يمكنك الآن تسجيل الدخول.",
          bodyEn: "Your account has been approved. You can now sign in.",
          tag: `account-approved-${updated.id}`,
          url: "/",
          data: { type: "account_approved" },
        }).then(({ failed }) => {
          if (failed > 0) {
            console.warn(
              `Failed to deliver account approval push to user ${updated.id}.`,
            );
          }
        }),
      );

      res.json({
        success: true,
        user: updated,
        message: `Account for ${updated.name} has been approved. They can now log in normally.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] User trusted update error:", err);
    }
  },
);

/**
 * Reject a user account registration
 * Preserves account with approvalStatus = 'rejected' (Option B)
 */
router.post(
  "/approvals/:id/reject",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const [updated] = await withRetry(
        () =>
          db
            .update(users)
            .set({
              approvalStatus: "rejected",
              isActive: false,
            })
            .where(eq(users.id, id))
            .returning(),
        { label: "Reject user account" },
      );

      if (!updated) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      // Terminate any active sessions for this user
      await withRetry(
        () => db.delete(sessions).where(eq(sessions.userId, id)),
        { label: "Terminate rejected user sessions" },
      );

      res.json({
        success: true,
        user: updated,
        message: `Registration for ${updated.name} has been rejected. Record preserved in audit log.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] User musician update error:", err);
    }
  },
);

/**
 * Delete a user account (Cascades or cancels reservations)
 */
router.delete(
  "/users/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const [deleted] = await db
        .delete(users)
        .where(eq(users.id, id))
        .returning();

      if (!deleted) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      res.json({
        success: true,
        message: `Account for ${deleted.name} deleted successfully.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] User delete error:", err);
    }
  },
);

/**
 * Make a reservation ON BEHALF of a user (Always Auto-Approved via Admin Privilege)
 */
router.post(
  ["/users/:userId/book-on-behalf", "/reservations/book-on-behalf"],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const userId =
        req.params.userId || req.body.userId || req.body.targetUserId;
      const {
        instrumentId,
        serviceName,
        musicianName,
        date,
        startTime,
        duration,
        reservationType,
        note,
      } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      if (!userId) {
        res
          .status(400)
          .json({ success: false, error: "Target user ID is required." });
        return;
      }
      if (!serviceName || !serviceName.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Service/Event name is required." });
        return;
      }
      if (!musicianName || !musicianName.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Musician name is required." });
        return;
      }

      const result = await createReservation({
        userId,
        adminId,
        instrumentId,
        serviceName: serviceName.trim(),
        musicianName: musicianName.trim(),
        date,
        startTime,
        duration: Number(duration) || 1,
        reservationType:
          reservationType === "outside_church" ? "outside_church" : "in_church",
        feeAcknowledged: true,
        note: note ? String(note).trim() : undefined,
      });

      // ─────────────────────────────────────────────────────────────
      // SPEC: Admin book-on-behalf is ALWAYS auto-approved,
      // regardless of instrument mode or hard limits.
      // createReservation() applies generic rules, so we force-approve here.
      // The DB exclusion constraint on (instrument_id, time_range)
      // will reject this if the slot is already approved.
      // ─────────────────────────────────────────────────────────────
      if (result.reservation.status !== "approved") {
        try {
          await db.transaction(async (tx) => {
            const occurrenceFilter = result.reservation.seriesId
              ? eq(reservations.seriesId, result.reservation.seriesId)
              : eq(reservations.id, result.reservation.id);
            const previousRows = await tx
              .select({ id: reservations.id, status: reservations.status })
              .from(reservations)
              .where(occurrenceFilter);
            const updatedRows = await tx
              .update(reservations)
              .set({ status: "approved" })
              .where(occurrenceFilter)
              .returning({ id: reservations.id });
            for (const row of updatedRows) {
              const previousStatus = previousRows.find(
                (previous) => previous.id === row.id,
              )?.status;
              if (previousStatus !== "approved") {
                await recordReservationHistory(tx, {
                  reservationId: row.id,
                  action: "approved",
                  actorRole: "admin",
                  actorAdminId: adminId || null,
                  changes: {
                    status: { from: previousStatus, to: "approved" },
                  },
                });
              }
            }
          });
          result.reservation.status = "approved";
        } catch (err: any) {
          // Exclusion constraint violation → slot is already booked
          if (
            String(err.message).includes("exclusion") ||
            String(err.message).includes("conflict") ||
            String(err.code) === "23P01"
          ) {
            // Roll back the just-created pending row so nothing lingers
            await db
              .delete(reservations)
              .where(eq(reservations.id, result.reservation.id));
            res.status(409).json({
              success: false,
              error:
                "This time slot is already reserved by an approved booking. Please choose a different time or instrument.",
            });
            return;
          }
          throw err;
        }

        notifyRoomServantsOfNewApprovedReservation({
          reservationId: result.reservation.id,
          instrumentId,
          serviceName: serviceName.trim(),
          musicianName: musicianName.trim(),
          userId,
          adminId,
          reservationType:
            reservationType === "outside_church" ? "outside_church" : "in_church",
          excludeAdminId: adminId,
        });
      }

      // Notify user of administrative reservation
      try {
        await db.insert(notifications).values({
          userId,
          reservationId: result.reservation.id,
          type: "reservation_approved",
          message: `Church Administration created and approved an instrument reservation for you: "${serviceName}" on ${date} at ${startTime}.`,
        });

        // Push notification: notify member of approval if member != actor
        if (userId && userId !== adminId) {
          safeWaitUntil(
            sendPushToUser(userId, {
              titleAr: "تم حجز الآلة واعتمادها لك",
              titleEn: "Reservation Created & Approved",
              bodyAr: `قامت إدارة الكنيسة بحجز واعتماد الآلة لك لخدمة "${serviceName}" يوم ${date}.`,
              bodyEn: `Church administration has reserved and approved the instrument for you for "${serviceName}" on ${date}.`,
              url: `/?tab=reservations&reservationId=${result.reservation.id}`,
              data: {
                reservationId: result.reservation.id,
                type: "reservation_approved",
              },
            }),
          );
        }
      } catch {
        // non-fatal
      }

      res.status(201).json({
        success: true,
        reservation: result.reservation,
        message: "Reservation created and auto-approved on behalf of user.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Book on behalf error:", err);
    }
  },
);

/**
 * Make a RECURRING SERIES on behalf of a user (Always Auto-Approved via Admin Privilege)
 */
router.post(
  [
    "/users/:userId/book-series-on-behalf",
    "/reservations/book-series-on-behalf",
  ],
  async (req: Request, res: Response): Promise<void> => {
    try {
      const userId =
        req.params.userId || req.body.userId || req.body.targetUserId;
      const {
        instrumentId,
        serviceName,
        serviceLocation,
        musicianName,
        patternType,
        occurrences,
        reservationType,
        note,
      } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      if (!userId) {
        res
          .status(400)
          .json({ success: false, error: "Target user ID is required." });
        return;
      }
      if (!serviceName || !serviceName.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Service/Event name is required." });
        return;
      }
      if (!musicianName || !musicianName.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Musician name is required." });
        return;
      }
      if (!occurrences || occurrences.length === 0) {
        res.status(400).json({
          success: false,
          error: "Series must have at least one occurrence.",
        });
        return;
      }

      const result = await createReservationSeries({
        userId,
        adminId,
        instrumentId,
        serviceName: serviceName.trim(),
        serviceLocation: serviceLocation
          ? String(serviceLocation).trim()
          : undefined,
        musicianName: musicianName.trim(),
        patternType: patternType || "weekly",
        occurrences,
        reservationType:
          reservationType === "outside_church" ? "outside_church" : "in_church",
        feeAcknowledged: true,
        note: note ? String(note).trim() : undefined,
      });

      res.status(201).json({
        success: true,
        series: result.series,
        occurrences: result.occurrences,
        message:
          "Recurring series created and auto-approved on behalf of user.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Admin book-series-on-behalf error:", err, {
        includeConflicts: true,
      });
    }
  },
);

/**
 * Admin bulk edits upcoming occurrences of a recurring series
 */
router.patch(
  "/reservations/series/:seriesId",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { seriesId } = req.params;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      const result = await editReservationSeries(seriesId, req.body, {
        adminId,
        isSuperAdmin: (req as any).adminSession?.role === "super_admin",
      });

      res.json({
        success: true,
        updatedCount: result.updatedCount,
        statusSummary: result.statusSummary,
        ...(result.message ? { message: result.message } : {}),
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Admin series edit error:", err, {
        includeConflicts: true,
      });
    }
  },
);

/* =========================================================================
   5. MESSAGING (Shared: Admin & Super Admin)
   ========================================================================= */

/**
 * 5.1 Get all reservation conversations with latest messages and unread counts
 */
router.get(
  "/conversations",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const search = ((req.query.search as string) || "").trim().toLowerCase();
      const filter = ((req.query.filter as string) || "all").trim().toLowerCase();

      const rows = await db.execute(sql`
        WITH msg_agg AS (
          SELECT
            reservation_id,
            COUNT(*)::int AS total_messages,
            COUNT(*) FILTER (WHERE sender_role = 'user' AND is_read = false)::int AS unread_count,
            MAX(created_at) AS latest_message_at
          FROM messages
          GROUP BY reservation_id
        ),
        latest_msg AS (
          SELECT DISTINCT ON (reservation_id)
            reservation_id,
            id AS latest_message_id,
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
          r.created_at AS reservation_created_at,
          u.id AS user_id,
          u.name AS user_name,
          u.email AS user_email,
          u.phone_number AS user_phone,
          i.id AS instrument_id,
          i.name AS instrument_name,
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
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN instruments i ON r.instrument_id = i.id
        LEFT JOIN msg_agg ma ON r.id = ma.reservation_id
        LEFT JOIN latest_msg lm ON r.id = lm.reservation_id
        ORDER BY
          COALESCE(ma.unread_count, 0) > 0 DESC,
          COALESCE(ma.latest_message_at, r.created_at) DESC
      `);

      let conversations = (rows as any).rows || [];

      if (search) {
        conversations = conversations.filter((c: any) =>
          c.service_name?.toLowerCase().includes(search) ||
          c.user_name?.toLowerCase().includes(search) ||
          c.user_phone?.toLowerCase().includes(search) ||
          c.user_email?.toLowerCase().includes(search) ||
          c.instrument_name?.toLowerCase().includes(search) ||
          c.latest_message_content?.toLowerCase().includes(search)
        );
      }

      if (filter === "unread") {
        conversations = conversations.filter(
          (c: any) => Number(c.unread_count) > 0,
        );
      } else if (filter === "has_messages" || filter === "active") {
        const now = Date.now();
        const GRACE_PERIOD_MS = 48 * 60 * 60 * 1000;
        conversations = conversations.filter((c: any) => {
          const status = c.status;
          if (status === "cancelled" || status === "expired") return false;
          if (status === "completed") {
            const endMs = c.end_time ? new Date(c.end_time).getTime() : 0;
            return !endMs || now - endMs <= GRACE_PERIOD_MS;
          }
          if (status === "rejected" || status === "auto_rejected") {
            const createdMs = c.reservation_created_at ? new Date(c.reservation_created_at).getTime() : 0;
            return !createdMs || now - createdMs <= GRACE_PERIOD_MS;
          }
          return true; // pending, approved, ongoing
        });
      } else if (filter === "closed") {
        const now = Date.now();
        const GRACE_PERIOD_MS = 48 * 60 * 60 * 1000;
        conversations = conversations.filter((c: any) => {
          const status = c.status;
          if (status === "cancelled" || status === "expired") return true;
          if (status === "completed") {
            const endMs = c.end_time ? new Date(c.end_time).getTime() : 0;
            return endMs && now - endMs > GRACE_PERIOD_MS;
          }
          if (status === "rejected" || status === "auto_rejected") {
            const createdMs = c.reservation_created_at ? new Date(c.reservation_created_at).getTime() : 0;
            return createdMs && now - createdMs > GRACE_PERIOD_MS;
          }
          return false;
        });
      }

      res.json({
        success: true,
        conversations,
        totalCount: conversations.length,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Fetch conversations error:", err);
    }
  },
);

/**
 * 5.2 Get overall unread message count across all reservation threads
 */
router.get(
  "/conversations/unread-count",
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await db.execute(sql`
        SELECT COUNT(*)::int AS unread_count 
        FROM messages 
        WHERE sender_role = 'user' AND is_read = false
      `);
      const count = Number((result as any).rows?.[0]?.unread_count || 0);
      res.json({ success: true, unreadCount: count });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Unread count error:", err);
    }
  },
);

/**
 * 5.3 Mark all member messages in a reservation thread as read
 */
router.post(
  "/conversations/:id/mark-read",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const updateRes = await db.execute(sql`
        UPDATE messages
        SET is_read = true
        WHERE reservation_id = ${id}
          AND sender_role = 'user'
          AND is_read = false
        RETURNING id
      `);

      // Also clear any unread notifications for admin regarding this reservation
      await db.execute(sql`
        UPDATE notifications
        SET is_read = true
        WHERE reservation_id = ${id}
          AND admin_id IS NOT NULL
          AND is_read = false
      `).catch(() => {});

      const markedCount = (updateRes as any).rows?.length || 0;
      res.json({ success: true, markedCount });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Mark read error:", err);
    }
  },
);

/**
 * 5.4 Send message scoped to a specific reservation
 */
router.post(
  "/reservations/:id/message",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { content } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";
      const adminName =
        (req as any).adminUser?.name || "Church Administration";

      if (!content || !content.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Message content cannot be empty." });
        return;
      }

      const inserted = await db.execute(sql`
      INSERT INTO messages (reservation_id, admin_id, sender_role, sender_name, content, is_read, created_at)
      VALUES (${id}, ${adminId || null}, 'admin', ${adminName}, ${content.trim()}, false, NOW())
      RETURNING *
    `);

      // Fetch reservation details to notify member
      const resInfo = await db.execute(
        sql`SELECT user_id, service_name FROM reservations WHERE id = ${id}`,
      );
      const userRows = (resInfo as any).rows || [];
      if (userRows.length > 0 && userRows[0].user_id) {
        await db.execute(sql`
        INSERT INTO notifications (user_id, type, message, is_read, reservation_id, created_at)
        VALUES (
          ${userRows[0].user_id}, 
          'admin_message', 
          ${`New message from administration regarding "${userRows[0].service_name || "Reservation"}": "${content.trim()}"`}, 
          false, 
          ${id}, 
          NOW()
        )
      `);

        // Send push notification to user if subscribed
        sendPushToUser(userRows[0].user_id, {
          titleAr: "رسالة جديدة من إدارة الكنيسة",
          titleEn: "New Message from Church Admin",
          bodyAr: `${userRows[0].service_name || "الحجز"}: "${content.trim()}"`,
          bodyEn: `${userRows[0].service_name || "Reservation"}: "${content.trim()}"`,
          tag: `chat-${id}`,
          url: `/?reservationId=${id}&tab=chat`,
          data: { reservationId: id, tab: "chat", type: "chat_message" },
        }).catch((e) =>
          console.warn("[Push chat admin->member error]:", e.message),
        );
      }

      res.json({
        success: true,
        message: (inserted as any).rows[0],
        notice: "Message sent to member.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "Reservations message error:", err);
    }
  },
);

/* =========================================================================
   6. SUPER ADMIN ONLY SECTIONS
   ========================================================================= */

/**
 * 6.0 Role Migration: Promote a member to admin without losing reservation history
 */
router.post(
  "/users/:userId/promote",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { userId } = req.params;
      const { role } = req.body;
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      const resolvedRole: "super_admin" | "admin" | "room_servant" =
        role === "super_admin"
          ? "super_admin"
          : role === "room_servant"
            ? "room_servant"
            : "admin";

      const promotedAdmin = await db.transaction(async (tx) => {
        const [existingAdmin] = await tx
          .select()
          .from(admins)
          .where(sql`lower(${admins.email}) = lower(${user.email})`)
          .limit(1);

        let targetAdmin: typeof admins.$inferSelect;
        if (existingAdmin) {
          const [updatedAdmin] = await tx
            .update(admins)
            .set({
              name: user.name,
              phoneNumber: user.phoneNumber,
              passwordHash: user.passwordHash,
              isSuperAdmin: resolvedRole === "super_admin",
              role: resolvedRole,
              approvalStatus: "approved",
            })
            .where(eq(admins.id, existingAdmin.id))
            .returning();
          targetAdmin = updatedAdmin;
        } else {
          const [insertedAdmin] = await tx
            .insert(admins)
            .values({
              name: user.name,
              email: user.email,
              phoneNumber: user.phoneNumber,
              passwordHash: user.passwordHash,
              isSuperAdmin: resolvedRole === "super_admin",
              role: resolvedRole,
              approvalStatus: "approved",
              createdAt: user.createdAt || new Date(),
            })
            .returning();
          targetAdmin = insertedAdmin;
        }

        await tx
          .update(reservations)
          .set({ adminId: targetAdmin.id, userId: null })
          .where(eq(reservations.userId, user.id));
        await tx
          .update(reservationSeries)
          .set({ adminId: targetAdmin.id, userId: null })
          .where(eq(reservationSeries.userId, user.id));
        await tx
          .update(messages)
          .set({ adminId: targetAdmin.id, userId: null })
          .where(eq(messages.userId, user.id));
        await tx
          .update(pushSubscriptions)
          .set({ adminId: targetAdmin.id, userId: null })
          .where(eq(pushSubscriptions.userId, user.id));
        await tx.delete(sessions).where(eq(sessions.userId, user.id));
        await tx.delete(notifications).where(eq(notifications.userId, user.id));
        await tx.delete(users).where(eq(users.id, user.id));

        return targetAdmin;
      });

      const roleLabel =
        resolvedRole === "super_admin"
          ? "Super Admin"
          : resolvedRole === "room_servant"
            ? "Room Servant"
            : "Administrator";

      res.json({
        success: true,
        admin: promotedAdmin,
        message: `${user.name} was promoted to ${roleLabel} and reservation ownership was reassigned successfully.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Promote user error:", err);
    }
  },
);

/**
 * 6.0 Role Migration: Demote an admin back to a regular church member
 */
router.post(
  "/admins/:adminId/demote",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { adminId } = req.params;
      const { targetRole } = req.body || {};
      const validTargets = [
        "user",
        "musician",
        "room_servant",
        "admin",
        "super_admin",
      ];
      const finalRole:
        | "user"
        | "musician"
        | "room_servant"
        | "admin"
        | "super_admin" = validTargets.includes(targetRole)
        ? targetRole
        : "user";

      const [admin] = await db
        .select()
        .from(admins)
        .where(eq(admins.id, adminId))
        .limit(1);

      if (!admin) {
        res
          .status(404)
          .json({ success: false, error: "Administrator not found." });
        return;
      }

      if (
        admin.email?.toLowerCase() ===
        (process.env.SUPER_ADMIN_EMAIL || "").toLowerCase()
      ) {
        res.status(403).json({
          success: false,
          error: "This account is permanently protected and cannot be demoted.",
        });
        return;
      }

      // Case A: Room Servant ↔ Admin ↔ Super Admin (stay in `admins` table, update role & active sessions)
      if (
        finalRole === "room_servant" ||
        finalRole === "admin" ||
        finalRole === "super_admin"
      ) {
        const [updated] = await db
          .update(admins)
          .set({
            role: finalRole,
            isSuperAdmin: finalRole === "super_admin",
          })
          .where(eq(admins.id, admin.id))
          .returning();

        await db
          .update(sessions)
          .set({ role: finalRole })
          .where(eq(sessions.adminId, admin.id))
          .catch(() => {});

        res.json({
          success: true,
          admin: updated,
          message:
            finalRole === "super_admin"
              ? `${admin.name} was promoted to Super Admin.`
              : finalRole === "room_servant"
                ? `${admin.name} was updated to Room Servant.`
                : `${admin.name} was updated to Admin.`,
        });
        return;
      }

      // Case B: Admin → User or Musician (move row from admins → users)
      const nextIsMusician = finalRole === "musician";

      const targetUser = await db.transaction(async (tx) => {
        const [existingUser] = await tx
          .select()
          .from(users)
          .where(sql`lower(${users.email}) = lower(${admin.email})`)
          .limit(1);

        let resolvedUser: typeof users.$inferSelect;
        if (existingUser) {
          const [updated] = await tx
            .update(users)
            .set({ isMusician: nextIsMusician, isActive: true })
            .where(eq(users.id, existingUser.id))
            .returning();
          resolvedUser = updated;
        } else {
          const [inserted] = await tx
            .insert(users)
            .values({
              name: admin.name,
              email: admin.email,
              phoneNumber: admin.phoneNumber,
              passwordHash: admin.passwordHash,
              isTrusted: false,
              isMusician: nextIsMusician,
              isActive: true,
              approvalStatus: "approved",
              // ✅ Preserve the original join date so they don't appear at the top of the Member Directory
              createdAt: admin.createdAt || new Date(),
            })
            .returning();
          resolvedUser = inserted;
        }

        await tx
          .update(reservations)
          .set({ userId: resolvedUser.id, adminId: null })
          .where(eq(reservations.adminId, admin.id));
        await tx
          .update(reservationSeries)
          .set({ userId: resolvedUser.id, adminId: null })
          .where(eq(reservationSeries.adminId, admin.id));
        await tx
          .update(messages)
          .set({ userId: resolvedUser.id, adminId: null })
          .where(eq(messages.adminId, admin.id));
        await tx
          .update(pushSubscriptions)
          .set({ userId: resolvedUser.id, adminId: null })
          .where(eq(pushSubscriptions.adminId, admin.id));
        await tx.delete(sessions).where(eq(sessions.adminId, admin.id));
        await tx.delete(notifications).where(eq(notifications.adminId, admin.id));
        await tx.delete(admins).where(eq(admins.id, admin.id));

        return resolvedUser;
      });

      // Notify the demoted user
      try {
        await db.insert(notifications).values({
          userId: targetUser.id,
          type: "role_changed",
          message:
            finalRole === "musician"
              ? 'Your account has been updated. You now have the "Musician" role.'
              : "Your account has been updated. You are now a regular member.",
        });
      } catch {
        // non-fatal
      }

      res.json({
        success: true,
        user: targetUser,
        message:
          finalRole === "musician"
            ? `${admin.name} was demoted to Musician and reservation ownership was reassigned.`
            : `${admin.name} was demoted to Member and reservation ownership was reassigned.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Demote admin error:", err);
    }
  },
);

/**
 * 6.1 Admin Account Management: List All Admin Accounts
 */
router.get(
  "/admins",
  requireSuperAdminAuth,
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await db.execute(sql`
        SELECT id, name, email, phone_number, is_super_admin, role, approval_status, created_at
        FROM admins
        ORDER BY created_at ASC, name ASC
      `);

      res.json({
        success: true,
        admins: (result as any).rows || [],
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Payment settings fetch error:", err);
    }
  },
);

/**
 * Get a single admin by ID
 */
router.get(
  "/admins/:id",
  requireAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const result = await db.execute(sql`
        SELECT id, name, email, phone_number, is_super_admin, role, approval_status, created_at 
        FROM admins 
        WHERE id = ${id}
      `);

      const rows = (result as any).rows || [];
      if (rows.length === 0) {
        res.status(404).json({
          success: false,
          error: "Admin not found.",
        });
        return;
      }

      res.json({
        success: true,
        admin: rows[0],
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Admins list error:", err);
    }
  },
);

/**
 * 6.2 Admin Account Management: Create Admin Account
 */
router.post(
  "/admins",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { name, email, phoneNumber, password, isSuperAdmin, role } =
        req.body;

      if (!name || !name.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Administrator name is required." });
        return;
      }
      const normalizedEmail = normalizeEmail(email);
      if (!normalizedEmail || !isValidEmail(normalizedEmail)) {
        res.status(400).json({
          success: false,
          error: "Valid administrator email address is required.",
        });
        return;
      }
      if (!phoneNumber) {
        res
          .status(400)
          .json({ success: false, error: "Phone number is required." });
        return;
      }
      if (!password || password.length < 6) {
        res.status(400).json({
          success: false,
          error: "Password must be at least 6 characters.",
        });
        return;
      }

      const normalized = normalizePhoneNumber(phoneNumber);

      // Check duplicate by email
      const [existing] = await db
        .select({ id: admins.id })
        .from(admins)
        .where(eq(admins.email, normalizedEmail))
        .limit(1);
      if (existing) {
        res.status(409).json({
          success: false,
          error: "An admin account with this email address already exists.",
        });
        return;
      }

      const passwordHash = await bcrypt.hash(password, 10);
      const resolvedRole: "super_admin" | "admin" | "room_servant" =
        role === "super_admin" || isSuperAdmin
          ? "super_admin"
          : role === "room_servant"
            ? "room_servant"
            : "admin";

      const [newAdmin] = await db
        .insert(admins)
        .values({
          name: name.trim(),
          email: normalizedEmail,
          phoneNumber: normalized,
          passwordHash,
          isSuperAdmin: resolvedRole === "super_admin",
          role: resolvedRole,
          approvalStatus: "approved",
        })
        .returning();

      res.status(201).json({
        success: true,
        admin: {
          id: newAdmin.id,
          name: newAdmin.name,
          email: newAdmin.email,
          phoneNumber: newAdmin.phoneNumber,
          isSuperAdmin: newAdmin.isSuperAdmin,
          role: newAdmin.role,
          approvalStatus: newAdmin.approvalStatus,
          createdAt: newAdmin.createdAt,
        },
        message: "Administrator account created successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Create admin error:", err);
    }
  },
);

/**
 * 6.3 Admin Account Management: Remove Admin Account
 */
router.delete(
  "/admins/:id",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const currentAdminId = (req as any).adminSession?.adminId;

      const [target] = await db
        .select()
        .from(admins)
        .where(eq(admins.id, id))
        .limit(1);
      if (!target) {
        res
          .status(404)
          .json({ success: false, error: "Admin account not found." });
        return;
      }

      if (
        target.email?.toLowerCase() ===
        (process.env.SUPER_ADMIN_EMAIL || "").toLowerCase()
      ) {
        res.status(403).json({
          success: false,
          error: "This account is permanently protected and cannot be deleted.",
        });
        return;
      }

      if (id === currentAdminId) {
        res.status(400).json({
          success: false,
          error: "You cannot delete your own account.",
        });
        return;
      }

      const [deleted] = await db
        .delete(admins)
        .where(eq(admins.id, id))
        .returning();

      if (!deleted) {
        res
          .status(404)
          .json({ success: false, error: "Admin account not found." });
        return;
      }

      res.json({ success: true, message: `Admin ${deleted.name} removed.` });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Delete admin error:", err);
    }
  },
);

/**
 * 6.4 Trusted Status Management & Audit Logs (Super Admin Only)
 */
router.post(
  "/users/:userId/trusted-status",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { userId } = req.params;
      const { isTrusted } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      const action = isTrusted ? "granted" : "revoked";

      // Update user
      const [updatedUser] = await db
        .update(users)
        .set({ isTrusted: Boolean(isTrusted) })
        .where(eq(users.id, userId))
        .returning();

      if (!updatedUser) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      // Insert Audit Log entry
      await db.insert(trustedStatusAuditLog).values({
        targetUserId: userId,
        grantedByAdminId: adminId,
        action: action as any,
      });

      // Notify user
      try {
        await db.insert(notifications).values({
          userId,
          type: isTrusted ? "trusted_status_granted" : "trusted_status_revoked",
          message: isTrusted
            ? 'Congratulations! You have been granted "Trusted Member" status by church administration. Your reservations are now automatically approved.'
            : 'Notice: Your "Trusted Member" status has been adjusted by church administration.',
        });
      } catch {
        // non-fatal
      }

      res.json({
        success: true,
        user: updatedUser,
        message: `Trusted status ${action} for ${updatedUser.name}.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Promote user error:", err);
    }
  },
);

/**
 * 6.5 Get Trusted Status Audit Logs (Super Admin Only)
 */
router.get(
  "/trusted-audit-logs",
  requireSuperAdminAuth,
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await db.execute(sql`
      SELECT 
        l.id,
        l.action,
        l.created_at,
        u.name as target_user_name,
        u.phone_number as user_phone,
        a.name as granted_by_admin_name
      FROM trusted_status_audit_log l
      JOIN users u ON l.target_user_id = u.id
      JOIN admins a ON l.granted_by_admin_id = a.id
      ORDER BY l.created_at DESC
      LIMIT 100
    `);

      res.json({ success: true, auditLogs: (result as any).rows || [] });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Admin approvals fetch error:", err);
    }
  },
);

/**
 * 6.4b Musician Status Management & Audit Logs (Super Admin Only)
 */
router.post(
  "/users/:userId/musician-status",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { userId } = req.params;
      const { isMusician } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      const action = isMusician ? "granted" : "revoked";

      const [updatedUser] = await db
        .update(users)
        .set({ isMusician: Boolean(isMusician) })
        .where(eq(users.id, userId))
        .returning();

      if (!updatedUser) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      await db.insert(musicianStatusAuditLog).values({
        targetUserId: userId,
        grantedByAdminId: adminId,
        action: action as any,
      });

      try {
        await db.insert(notifications).values({
          userId,
          type: isMusician
            ? "musician_status_granted"
            : "musician_status_revoked",
          message: isMusician
            ? 'Congratulations! You have been granted the "Musician" role by church administration. You can now view and book musician-level instruments directly.'
            : 'Notice: Your "Musician" role has been updated by church administration. Your existing approved bookings remain valid.',
        });

        sendPushToUser(userId, {
          titleAr: isMusician
            ? "تم تعيينك كعازف 🎵"
            : "تحديث صفة العازف 🎵",
          titleEn: isMusician
            ? "Musician Role Granted 🎵"
            : "Musician Role Updated 🎵",
          bodyAr: isMusician
            ? "يمكنك الآن حجز الآلات المخصصة للعازفين مباشرة."
            : "تم تحديث صفة العازف لحسابك — الحجوزات السابقة سارية.",
          bodyEn: isMusician
            ? "You can now view and book musician-tier instruments directly."
            : "Your musician role has been updated. Existing bookings stay.",
          tag: `musician-role-${userId}`,
          url: "/?view=calendar",
          data: {
            type: "musician_status_change",
            isMusician: Boolean(isMusician),
          },
        }).catch(() => {});
      } catch {
        // non-fatal
      }

      res.json({
        success: true,
        user: updatedUser,
        message: `Musician status ${action} for ${updatedUser.name}.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Admin approval error:", err);
    }
  },
);

/**
 * 6.5b Get Musician Status Audit Logs (Super Admin Only)
 */
router.get(
  "/musician-audit-logs",
  requireSuperAdminAuth,
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await db.execute(sql`
        SELECT 
          l.id,
          l.action,
          l.created_at,
          u.name as target_user_name,
          u.phone_number as user_phone,
          a.name as granted_by_admin_name
        FROM musician_status_audit_log l
        JOIN users u ON l.target_user_id = u.id
        JOIN admins a ON l.granted_by_admin_id = a.id
        ORDER BY l.created_at DESC
        LIMIT 100
      `);

      res.json({ success: true, auditLogs: (result as any).rows || [] });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Services fetch error:", err);
    }
  },
);

/**
 * 6.6 Services Management (Admin & Super Admin)
 */
router.get("/services", async (_req: Request, res: Response): Promise<void> => {
  try {
    const result = await db.execute(sql`
      SELECT 
        s.id,
        s.name,
        s.is_archived,
        s.created_at,
        COUNT(DISTINCT us.user_id)::int as members_count,
        COUNT(DISTINCT i.id)::int as instruments_count
      FROM services s
      LEFT JOIN user_services us ON s.id = us.service_id
      LEFT JOIN instruments i ON s.id = i.service_id AND i.is_removed = false
      GROUP BY s.id
      ORDER BY s.is_archived ASC, s.name ASC
    `);

    const formatted = ((result as any).rows || []).map((row: any) => ({
      id: row.id,
      name: row.name,
      isArchived: Boolean(row.is_archived),
      createdAt: row.created_at,
      membersCount: Number(row.members_count || 0),
      instrumentsCount: Number(row.instruments_count || 0),
    }));

    res.json({ success: true, services: formatted });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] Services fetch error:", err);
  }
});

router.post("/services", async (req: Request, res: Response): Promise<void> => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) {
      res
        .status(400)
        .json({ success: false, error: "Service name is required." });
      return;
    }

    const trimmedName = name.trim();
    const [existing] = await db
      .select({ id: services.id })
      .from(services)
      .where(sql`LOWER(${services.name}) = LOWER(${trimmedName})`)
      .limit(1);

    if (existing) {
      res.status(400).json({
        success: false,
        error: "A service with this name already exists.",
      });
      return;
    }

    const [created] = await db
      .insert(services)
      .values({
        name: trimmedName,
        isArchived: false,
      })
      .returning();

    res.status(201).json({
      success: true,
      service: {
        id: created.id,
        name: created.name,
        isArchived: created.isArchived,
        createdAt: created.createdAt,
        membersCount: 0,
        instrumentsCount: 0,
      },
      message: `Service "${created.name}" created successfully.`,
    });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] Service create error:", err);
  }
});

router.put(
  "/services/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { name } = req.body;

      if (!name || !name.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Service name is required." });
        return;
      }

      const trimmedName = name.trim();
      const [existing] = await db
        .select({ id: services.id })
        .from(services)
        .where(
          and(
            sql`LOWER(${services.name}) = LOWER(${trimmedName})`,
            ne(services.id, id),
          ),
        )
        .limit(1);

      if (existing) {
        res.status(400).json({
          success: false,
          error: "Another service with this name already exists.",
        });
        return;
      }

      const [updated] = await db
        .update(services)
        .set({ name: trimmedName })
        .where(eq(services.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ success: false, error: "Service not found." });
        return;
      }

      res.json({
        success: true,
        service: updated,
        message: `Service renamed to "${updated.name}".`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Service update error:", err);
    }
  },
);

router.post(
  "/services/:id/archive",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const [updated] = await db
        .update(services)
        .set({ isArchived: true })
        .where(eq(services.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ success: false, error: "Service not found." });
        return;
      }

      res.json({
        success: true,
        service: updated,
        message: `Service "${updated.name}" has been archived.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Service archive error:", err);
    }
  },
);

router.post(
  "/services/:id/restore",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const [updated] = await db
        .update(services)
        .set({ isArchived: false })
        .where(eq(services.id, id))
        .returning();

      if (!updated) {
        res.status(404).json({ success: false, error: "Service not found." });
        return;
      }

      res.json({
        success: true,
        service: updated,
        message: `Service "${updated.name}" has been restored.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Service restore error:", err);
    }
  },
);

router.delete(
  "/services/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;

      const countRes = await db.execute(sql`
        SELECT 
          s.name,
          COUNT(DISTINCT us.user_id)::int as members_count,
          COUNT(DISTINCT i.id)::int as instruments_count
        FROM services s
        LEFT JOIN user_services us ON s.id = us.service_id
        LEFT JOIN instruments i ON s.id = i.service_id
        WHERE s.id = ${id}
        GROUP BY s.id, s.name
      `);

      const row = (countRes as any).rows?.[0];
      if (!row) {
        res.status(404).json({ success: false, error: "Service not found." });
        return;
      }

      const membersCount = Number(row.members_count || 0);
      const instrumentsCount = Number(row.instruments_count || 0);

      if (membersCount > 0 || instrumentsCount > 0) {
        res.status(400).json({
          success: false,
          error: `Cannot delete service: ${instrumentsCount} instrument(s) and ${membersCount} member(s) use this service.`,
          membersCount,
          instrumentsCount,
        });
        return;
      }

      await db.delete(services).where(eq(services.id, id));

      res.json({
        success: true,
        message: `Service "${row.name}" was permanently deleted.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Service delete error:", err);
    }
  },
);

/**
 * 6.6b Get all users for a specific service (with assignment status)
 */
router.get(
  "/services/:id/users",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      const { search } = req.query;

      const [srv] = await db
        .select()
        .from(services)
        .where(eq(services.id, id))
        .limit(1);

      if (!srv) {
        res.status(404).json({ success: false, error: "Service not found." });
        return;
      }

      let querySql = sql`
        SELECT 
          u.id,
          u.name,
          u.email,
          u.phone_number,
          u.is_musician,
          u.is_trusted,
          u.is_active,
          u.approval_status,
          CASE WHEN us.service_id IS NOT NULL THEN true ELSE false END as is_assigned
        FROM users u
        LEFT JOIN user_services us ON u.id = us.user_id AND us.service_id = ${id}
        WHERE u.approval_status = 'approved' AND u.is_active = true
      `;

      if (search && typeof search === "string" && search.trim()) {
        const term = `%${search.trim()}%`;
        querySql = sql`${querySql} AND (u.name ILIKE ${term} OR u.email ILIKE ${term} OR u.phone_number ILIKE ${term})`;
      }

      querySql = sql`${querySql} ORDER BY is_assigned DESC, u.name ASC`;

      const usersResult = await db.execute(querySql);

      res.json({
        success: true,
        service: {
          id: srv.id,
          name: srv.name,
          isArchived: Boolean(srv.isArchived),
        },
        users: ((usersResult as any).rows || []).map((row: any) => ({
          id: row.id,
          name: row.name,
          email: row.email,
          phoneNumber: row.phone_number,
          isMusician: Boolean(row.is_musician),
          isTrusted: Boolean(row.is_trusted),
          isActive: Boolean(row.is_active),
          approvalStatus: row.approval_status,
          isAssigned: Boolean(row.is_assigned),
        })),
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Service users fetch error:", err);
    }
  },
);

/**
 * 6.7 User Services Assignment & Revocation (Admin & Super Admin)
 */
router.get(
  "/users/:userId/services",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { userId } = req.params;
      const result = await db.execute(sql`
        SELECT s.id, s.name, s.is_archived
        FROM user_services us
        JOIN services s ON us.service_id = s.id
        WHERE us.user_id = ${userId}
        ORDER BY s.name ASC
      `);

      res.json({
        success: true,
        services: ((result as any).rows || []).map((row: any) => ({
          id: row.id,
          name: row.name,
          isArchived: Boolean(row.is_archived),
        })),
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] User services fetch error:", err);
    }
  },
);

router.post(
  "/users/:userId/services/assign",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { userId } = req.params;
      const { serviceId } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      if (!serviceId) {
        res
          .status(400)
          .json({ success: false, error: "Service ID is required." });
        return;
      }

      const [u] = await db
        .select()
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      if (!u) {
        res.status(404).json({ success: false, error: "User not found." });
        return;
      }

      const [srv] = await db
        .select()
        .from(services)
        .where(eq(services.id, serviceId))
        .limit(1);
      if (!srv) {
        res.status(404).json({ success: false, error: "Service not found." });
        return;
      }
      if (srv.isArchived) {
        res
          .status(400)
          .json({
            success: false,
            error: "Cannot assign an archived service.",
          });
        return;
      }

      // Check if already assigned
      const [existing] = await db
        .select()
        .from(userServices)
        .where(
          and(
            eq(userServices.userId, userId),
            eq(userServices.serviceId, serviceId),
          ),
        )
        .limit(1);

      if (existing) {
        res.json({
          success: true,
          message: `User is already assigned to "${srv.name}".`,
        });
        return;
      }

      await withRetry(
        async () => {
          await db.transaction(async (tx) => {
            await tx.insert(userServices).values({
              userId,
              serviceId,
            });

            await tx.insert(serviceAssignmentAuditLog).values({
              targetUserId: userId,
              serviceId,
              grantedByAdminId: adminId,
              action: "granted",
            });
          });
        },
        { label: "Assign service to user" },
      );

      // Notify user
      try {
        await db.insert(notifications).values({
          userId,
          type: "service_assigned",
          message: `You have been assigned to service "${srv.name}". You can now view and reserve instruments belonging to this service.`,
        });

        sendPushToUser(userId, {
          titleAr: `تمت إضافتك لخدمة: ${srv.name} ⛪`,
          titleEn: `Assigned to Service: ${srv.name} ⛪`,
          bodyAr: `يمكنك الآن حجز الآلات المخصصة لهذه الخدمة.`,
          bodyEn: `You can now book instruments dedicated to this service.`,
          tag: `service-assign-${serviceId}`,
          url: "/?view=calendar",
          data: { type: "service_assigned", serviceId },
        }).catch(() => {});
      } catch {
        // non-fatal
      }

      res.json({
        success: true,
        message: `Assigned "${srv.name}" to ${u.name}.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Grant service error:", err);
    }
  },
);

router.post(
  "/users/:userId/services/revoke",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { userId } = req.params;
      const { serviceId } = req.body;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      if (!serviceId) {
        res
          .status(400)
          .json({ success: false, error: "Service ID is required." });
        return;
      }

      const { cancelledReservations, targetUser, targetService } =
        await withRetry(
          async () => {
            return await db.transaction(async (tx) => {
              const [u] = await tx
                .select()
                .from(users)
                .where(eq(users.id, userId))
                .limit(1);
              const [s] = await tx
                .select()
                .from(services)
                .where(eq(services.id, serviceId))
                .limit(1);
              if (!u || !s) {
                throw new Error("User or Service not found.");
              }

              // Delete membership
              await tx
                .delete(userServices)
                .where(
                  and(
                    eq(userServices.userId, userId),
                    eq(userServices.serviceId, serviceId),
                  ),
                );

              // Find future Pending and Approved reservations on this service's instruments
              const futureBookings = await tx.execute(sql`
            SELECT 
              r.id, 
              r.service_name, 
              r.status,
              lower(r.time_range) as start_time, 
              upper(r.time_range) as end_time, 
              i.name as instrument_name,
              i.type as instrument_type
            FROM reservations r
            JOIN instruments i ON r.instrument_id = i.id
            WHERE r.user_id = ${userId}
              AND i.service_id = ${serviceId}
              AND r.status IN ('pending', 'approved')
              AND upper(r.time_range) > NOW()
          `);

              const cancelledRows = (futureBookings as any).rows || [];

              if (cancelledRows.length > 0) {
                const resIds = cancelledRows.map((r: any) => r.id);
                await tx
                  .update(reservations)
                  .set({
                    status: "cancelled",
                    cancellationReason: "Service access revoked",
                    rejectionReason: "Service access revoked",
                  })
                  .where(inArray(reservations.id, resIds));
                for (const reservation of cancelledRows) {
                  await recordReservationHistory(tx, {
                    reservationId: reservation.id,
                    action: "cancelled",
                    actorRole: "admin",
                    actorAdminId: adminId || null,
                    reason: "Service access revoked",
                    changes: {
                      status: {
                        from: reservation.status,
                        to: "cancelled",
                      },
                    },
                  });
                }
              }

              // Log in audit log
              await tx.insert(serviceAssignmentAuditLog).values({
                targetUserId: userId,
                serviceId,
                grantedByAdminId: adminId,
                action: "revoked",
              });

              return {
                cancelledReservations: cancelledRows,
                targetUser: u,
                targetService: s,
              };
            });
          },
          { label: "Revoke service from user" },
        );

      // Notify user via in-app bell, Web Push, and email
      try {
        const cancelMsg =
          cancelledReservations.length > 0
            ? ` (${cancelledReservations.length} future reservation(s) were cancelled)`
            : "";

        await db.insert(notifications).values({
          userId,
          type: "service_revoked",
          message: `Your access to service "${targetService.name}" was revoked by administration${cancelMsg}. Reason: Service access revoked.`,
        });

        sendPushToUser(userId, {
          titleAr: `تم إلغاء صلاحية الخدمة: ${targetService.name}`,
          titleEn: `Service Access Revoked: ${targetService.name}`,
          bodyAr: `تم إلغاء صلاحية الخدمة${cancelledReservations.length > 0 ? ` وإلغاء ${cancelledReservations.length} حجز مرتبط بها` : ""}.`,
          bodyEn: `Your access to ${targetService.name} has been revoked${cancelledReservations.length > 0 ? ` and ${cancelledReservations.length} future reservation(s) cancelled` : ""}.`,
          tag: `service-revoke-${serviceId}`,
          url: "/?tab=reservations",
          data: { type: "service_revoked", serviceId },
        }).catch(() => {});

        // Send rejection/cancellation email for each cancelled reservation
        if (targetUser.email && cancelledReservations.length > 0) {
          for (const resItem of cancelledReservations) {
            sendReservationRejectedEmail({
              email: targetUser.email,
              name: targetUser.name,
              instrumentName: resItem.instrument_name,
              serviceName: resItem.service_name || targetService.name,
              startTime: resItem.start_time,
              rejectionReason: "Service access revoked",
            }).catch((err) =>
              console.warn(
                "Failed to send service revoke rejection email:",
                err,
              ),
            );
          }
        }
      } catch {
        // non-fatal
      }

      res.json({
        success: true,
        cancelledCount: cancelledReservations.length,
        message: `Revoked "${targetService.name}" from ${targetUser.name}. ${cancelledReservations.length} future booking(s) cancelled.`,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Revoke service error:", err);
    }
  },
);

/**
 * 6.8 Get Service Assignment Audit Logs
 */
router.get(
  ["/service-audit-logs", "/audit-logs/services"],
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const result = await db.execute(sql`
        SELECT 
          l.id,
          l.action,
          l.created_at,
          u.name as target_user_name,
          u.phone_number as user_phone,
          a.name as granted_by_admin_name,
          s.name as service_name
        FROM service_assignment_audit_log l
        JOIN users u ON l.target_user_id = u.id
        JOIN admins a ON l.granted_by_admin_id = a.id
        JOIN services s ON l.service_id = s.id
        ORDER BY l.created_at DESC
        LIMIT 150
      `);

      res.json({ success: true, auditLogs: (result as any).rows || [] });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Audit log fetch error:", err);
    }
  },
);

/**
 * Instrument Type Settings (Settings / Configuration)
 */
router.get("/types", async (_req: Request, res: Response): Promise<void> => {
  try {
    const types = await db
      .select()
      .from(instrumentTypeSettings)
      .orderBy(asc(instrumentTypeSettings.type));
    res.json({ success: true, types });
  } catch (err: any) {
    sendSafeErrorResponse(res, "[Admin] Type settings fetch error:", err);
  }
});

router.put(
  "/types/:type",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { type } = req.params;
      const { canBeRequested, flatFeeOutside } = req.body;

      const updates: any = { updatedAt: new Date() };
      if (canBeRequested !== undefined) {
        updates.canBeRequested = Boolean(canBeRequested);
      }
      if (flatFeeOutside !== undefined) {
        updates.flatFeeOutside = String(parseFloat(flatFeeOutside) || 0);
      }

      const [updated] = await db
        .update(instrumentTypeSettings)
        .set(updates)
        .where(eq(instrumentTypeSettings.type, type))
        .returning();

      if (!updated) {
        res.status(404).json({ success: false, error: "Type not found." });
        return;
      }

      res.json({ success: true, type: updated });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Type settings update error:", err);
    }
  },
);

router.post(
  "/types",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { type, canBeRequested, flatFeeOutside } = req.body;
      if (!type || !type.trim()) {
        res
          .status(400)
          .json({ success: false, error: "Type name is required." });
        return;
      }

      const cleanType = type.trim();
      const fee =
        flatFeeOutside !== undefined
          ? String(parseFloat(flatFeeOutside) || 0)
          : "0.00";

      const [saved] = await db
        .insert(instrumentTypeSettings)
        .values({
          type: cleanType,
          canBeRequested: Boolean(canBeRequested),
          flatFeeOutside: fee,
        })
        .onConflictDoUpdate({
          target: instrumentTypeSettings.type,
          set: {
            canBeRequested: Boolean(canBeRequested),
            flatFeeOutside: fee,
            updatedAt: new Date(),
          },
        })
        .returning();

      res.json({ success: true, type: saved });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Update admin role error:", err);
    }
  },
);

/**
 * 6.6 Hard Limits Editing (Super Admin Only)
 */
router.get(
  "/hard-limits",
  requireSuperAdminAuth,
  async (_req: Request, res: Response): Promise<void> => {
    try {
      res.set(
        "Cache-Control",
        "no-store, no-cache, must-revalidate, proxy-revalidate",
      );
      const limits = await getHardLimits();
      res.json({ success: true, limits });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Hard limits fetch error:", err);
    }
  },
);

router.put(
  "/hard-limits",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const body = req.body || {};
      const rawActive =
        body.maxActiveReservations ?? body.max_active_reservations;
      const rawPerDay =
        body.maxReservationsPerDay ?? body.max_reservations_per_day;
      const rawDuration = body.maxDurationHours ?? body.max_duration_hours;
      const rawConcurrent =
        body.maxConcurrentPerType ?? body.max_concurrent_per_type;
      const rawSeries =
        body.maxSeriesOccurrences ?? body.max_series_occurrences;
      const rawSubmissions =
        body.maxSubmissionsPerHour ?? body.max_submissions_per_hour;
      const rawBypass = body.bypassHardLimits ?? body.bypass_hard_limits;
      const rawShowExplainer =
        body.showPolicyExplainerToUsers ?? body.show_policy_explainer_to_users;

      const existingRows = await db
        .select()
        .from(hardLimits)
        .orderBy(desc(hardLimits.updatedAt));
      const existing = existingRows[0];

      const parseNum = (val: any, fallback: number) => {
        if (val === undefined || val === null || val === "") return fallback;
        const num = parseInt(val, 10);
        return isNaN(num) ? fallback : num;
      };

      const newActive = parseNum(
        rawActive,
        existing?.maxActiveReservations ?? 5,
      );
      const newPerDay = parseNum(
        rawPerDay,
        existing?.maxReservationsPerDay ?? 5,
      );
      const newDuration = parseNum(
        rawDuration,
        existing?.maxDurationHours ?? 5,
      );
      const newConcurrent = parseNum(
        rawConcurrent,
        existing?.maxConcurrentPerType ?? 2,
      );
      const newSeries = parseNum(
        rawSeries,
        existing?.maxSeriesOccurrences ?? 8,
      );
      const newSubmissions = parseNum(
        rawSubmissions,
        existing?.maxSubmissionsPerHour ?? 10,
      );
      const newBypass =
        rawBypass !== undefined
          ? Boolean(rawBypass)
          : (existing?.bypassHardLimits ?? false);
      const newShowExplainer =
        rawShowExplainer !== undefined
          ? Boolean(rawShowExplainer)
          : (existing?.showPolicyExplainerToUsers ?? true);

      let updatedLimits;
      if (existing) {
        [updatedLimits] = await db
          .update(hardLimits)
          .set({
            maxActiveReservations: newActive,
            maxReservationsPerDay: newPerDay,
            maxDurationHours: newDuration,
            maxConcurrentPerType: newConcurrent,
            maxSeriesOccurrences: newSeries,
            maxSubmissionsPerHour: newSubmissions,
            bypassHardLimits: newBypass,
            showPolicyExplainerToUsers: newShowExplainer,
            updatedAt: new Date(),
          })
          .where(eq(hardLimits.id, existing.id))
          .returning();

        if (existingRows.length > 1) {
          await db.delete(hardLimits).where(sql`id != ${existing.id}`);
        }
      } else {
        [updatedLimits] = await db
          .insert(hardLimits)
          .values({
            maxActiveReservations: newActive,
            maxReservationsPerDay: newPerDay,
            maxDurationHours: newDuration,
            maxConcurrentPerType: newConcurrent,
            maxSeriesOccurrences: newSeries,
            maxSubmissionsPerHour: newSubmissions,
            bypassHardLimits: newBypass,
            showPolicyExplainerToUsers: newShowExplainer,
            updatedAt: new Date(),
          })
          .returning();
      }

      const formatted = {
        ...updatedLimits,
        maxActiveReservations: updatedLimits.maxActiveReservations,
        maxReservationsPerDay: updatedLimits.maxReservationsPerDay,
        maxDurationHours: updatedLimits.maxDurationHours,
        maxConcurrentPerType: updatedLimits.maxConcurrentPerType,
        maxSeriesOccurrences: updatedLimits.maxSeriesOccurrences,
        maxSubmissionsPerHour: updatedLimits.maxSubmissionsPerHour,
        bypassHardLimits: updatedLimits.bypassHardLimits,
        showPolicyExplainerToUsers: updatedLimits.showPolicyExplainerToUsers,
        max_active_reservations: updatedLimits.maxActiveReservations,
        max_reservations_per_day: updatedLimits.maxReservationsPerDay,
        max_duration_hours: updatedLimits.maxDurationHours,
        max_concurrent_per_type: updatedLimits.maxConcurrentPerType,
        max_series_occurrences: updatedLimits.maxSeriesOccurrences,
        max_submissions_per_hour: updatedLimits.maxSubmissionsPerHour,
        bypass_hard_limits: updatedLimits.bypassHardLimits,
        show_policy_explainer_to_users:
          updatedLimits.showPolicyExplainerToUsers,
      };

      res.json({
        success: true,
        limits: formatted,
        message: "System reservation hard limits updated successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Trusted status toggle error:", err);
    }
  },
);

/**
 * 6.7 Payment Settings (Instapay number / link) (Super Admin Only)
 */
router.get(
  "/payment-settings",
  requireSuperAdminAuth,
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
      sendSafeErrorResponse(res, "[Admin] Trusted audit fetch error:", err);
    }
  },
);

router.put(
  "/payment-settings",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { instapayNumber, instapayLink } = req.body;

      const result = await db.execute(
        sql`SELECT id FROM payment_settings LIMIT 1`,
      );
      const rows = (result as any).rows || [];

      let updated;
      if (rows.length > 0) {
        const resUpdate = await db.execute(sql`
        UPDATE payment_settings 
        SET instapay_number = ${instapayNumber || null}, 
            instapay_link = ${instapayLink || null}, 
            updated_at = NOW()
        WHERE id = ${rows[0].id}
        RETURNING *
      `);
        updated = (resUpdate as any).rows?.[0];
      } else {
        const resInsert = await db.execute(sql`
        INSERT INTO payment_settings (instapay_number, instapay_link, updated_at)
        VALUES (${instapayNumber || null}, ${instapayLink || null}, NOW())
        RETURNING *
      `);
        updated = (resInsert as any).rows?.[0];
      }

      res.json({
        success: true,
        settings: updated,
        message: "Instapay payment settings updated successfully.",
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Payment settings update error:", err);
    }
  },
);

/* =========================================================================
   7. DOOR PASSCODES (Admin & Super Admin; Room Servants forbidden by requireAdminAuth)
   ========================================================================= */

interface DoorPasscodeUsageStats {
  hasActiveOrUpcoming: boolean;
  latestEndedAt: Date | string | null;
}

export interface LinkedDoorPasscodeReservation {
  id: string;
  serviceName: string;
  musicianName: string;
  ownerName: string | null;
  instrumentName: string;
  status: string;
  reservationDate: string;
  startHhmm: string;
  endHhmm: string;
}

async function getDoorPasscodeRelationsMap(
  passcodeId?: string,
): Promise<{
  statsMap: Map<string, DoorPasscodeUsageStats>;
  linkedMap: Map<string, LinkedDoorPasscodeReservation[]>;
}> {
  const result = passcodeId
    ? await db.execute(sql`
        SELECT
          r.id,
          r.door_passcode_id,
          r.service_name,
          r.musician_name,
          r.status,
          upper(r.time_range) AS end_time,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS reservation_date,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS start_hhmm,
          to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS end_hhmm,
          COALESCE(i.name, r.requested_type, 'Instrument') AS instrument_name,
          COALESCE(u.name, a.name) AS owner_name
        FROM reservations r
        LEFT JOIN instruments i ON r.instrument_id = i.id
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN admins a ON r.admin_id = a.id
        WHERE r.door_passcode_id = ${passcodeId}
        ORDER BY
          CASE WHEN r.status IN ('ongoing', 'approved') THEN 0 ELSE 1 END ASC,
          CASE WHEN r.status IN ('ongoing', 'approved') THEN lower(r.time_range) END ASC NULLS LAST,
          lower(r.time_range) DESC
      `)
    : await db.execute(sql`
        SELECT
          r.id,
          r.door_passcode_id,
          r.service_name,
          r.musician_name,
          r.status,
          upper(r.time_range) AS end_time,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS reservation_date,
          to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS start_hhmm,
          to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS end_hhmm,
          COALESCE(i.name, r.requested_type, 'Instrument') AS instrument_name,
          COALESCE(u.name, a.name) AS owner_name
        FROM reservations r
        LEFT JOIN instruments i ON r.instrument_id = i.id
        LEFT JOIN users u ON r.user_id = u.id
        LEFT JOIN admins a ON r.admin_id = a.id
        WHERE r.door_passcode_id IS NOT NULL
        ORDER BY
          CASE WHEN r.status IN ('ongoing', 'approved') THEN 0 ELSE 1 END ASC,
          CASE WHEN r.status IN ('ongoing', 'approved') THEN lower(r.time_range) END ASC NULLS LAST,
          lower(r.time_range) DESC
      `);

  const statsMap = new Map<string, DoorPasscodeUsageStats>();
  const linkedMap = new Map<string, LinkedDoorPasscodeReservation[]>();
  const rows = (result as any).rows || [];

  for (const r of rows) {
    const dpId = r.door_passcode_id ? String(r.door_passcode_id) : "";
    if (!dpId) continue;

    const list = linkedMap.get(dpId) ?? [];
    list.push({
      id: String(r.id),
      serviceName: String(r.service_name || ""),
      musicianName: String(r.musician_name || ""),
      ownerName: r.owner_name ? String(r.owner_name) : null,
      instrumentName: String(r.instrument_name || "Instrument"),
      status: String(r.status || ""),
      reservationDate: String(r.reservation_date || ""),
      startHhmm: String(r.start_hhmm || ""),
      endHhmm: String(r.end_hhmm || ""),
    });
    linkedMap.set(dpId, list);

    const prevStats = statsMap.get(dpId) ?? {
      hasActiveOrUpcoming: false,
      latestEndedAt: null,
    };
    if (r.status === "approved" || r.status === "ongoing") {
      prevStats.hasActiveOrUpcoming = true;
    }
    if (r.status === "completed" && r.end_time) {
      const endMs = new Date(r.end_time).getTime();
      const prevMs = prevStats.latestEndedAt
        ? new Date(prevStats.latestEndedAt).getTime()
        : -Infinity;
      if (Number.isFinite(endMs) && endMs > prevMs) {
        prevStats.latestEndedAt = r.end_time;
      }
    }
    statsMap.set(dpId, prevStats);
  }

  return { statsMap, linkedMap };
}

function formatDoorPasscodeRow(
  row: {
    id: string;
    slotNumber: number;
    code: string;
    label: string | null;
    confirmedOnLock: boolean;
    createdAt: Date;
  },
  usageStats?: DoorPasscodeUsageStats,
  linkedReservations: LinkedDoorPasscodeReservation[] = [],
) {
  return {
    id: row.id,
    slotNumber: row.slotNumber,
    code: row.code,
    label: row.label,
    confirmedOnLock: row.confirmedOnLock,
    createdAt: row.createdAt,
    isStale: isDoorPasscodeStale({
      createdAt: row.createdAt,
      hasActiveOrUpcomingReservation: Boolean(usageStats?.hasActiveOrUpcoming),
      latestReservationEndedAt: usageStats?.latestEndedAt ?? null,
    }),
    linkedReservations,
  };
}

function getPgConstraintName(err: unknown): string | undefined {
  const e = err as any;
  return e?.constraint || e?.cause?.constraint;
}

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as any;
  return e?.code === "23505" || e?.cause?.code === "23505";
}

router.get(
  "/door-passcodes",
  async (_req: Request, res: Response): Promise<void> => {
    try {
      const [rows, { statsMap, linkedMap }] = await Promise.all([
        db
          .select({
            id: doorPasscodes.id,
            slotNumber: doorPasscodes.slotNumber,
            code: doorPasscodes.code,
            label: doorPasscodes.label,
            confirmedOnLock: doorPasscodes.confirmedOnLock,
            createdAt: doorPasscodes.createdAt,
          })
          .from(doorPasscodes)
          .orderBy(asc(doorPasscodes.slotNumber)),
        getDoorPasscodeRelationsMap(),
      ]);

      res.json({
        success: true,
        passcodes: rows.map((row) =>
          formatDoorPasscodeRow(
            row,
            statsMap.get(row.id),
            linkedMap.get(row.id) ?? [],
          ),
        ),
      });
    } catch (err: any) {
      console.error("[Admin] Door passcodes list error:", err?.code || "unknown");
      res.status(500).json({
        success: false,
        error: "Failed to load door passcodes.",
      });
    }
  },
);

router.post(
  "/door-passcodes",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const body = req.body ?? {};
      const hasCustomCode =
        Object.prototype.hasOwnProperty.call(body, "code") &&
        body.code !== undefined &&
        body.code !== null;

      const validatedCustomFormat = hasCustomCode
        ? validateCustomDoorPasscode(body.code, new Set())
        : null;
      const length = hasCustomCode ? null : parsePasscodeLength(body.length);
      const maxSlotRaceRetries = 5;

      for (let attempt = 0; attempt < maxSlotRaceRetries; attempt++) {
        const existingRows = await db
          .select({
            slotNumber: doorPasscodes.slotNumber,
            code: doorPasscodes.code,
          })
          .from(doorPasscodes);

        const slotNumber = findLowestAvailableSlot(
          existingRows.map((r) => r.slotNumber),
        );
        if (slotNumber === null) {
          res.status(409).json({
            success: false,
            error: "All 10 slots are used. Delete a code to create a new one.",
          });
          return;
        }

        const existingCodes = new Set(existingRows.map((r) => r.code));
        const code = hasCustomCode
          ? validateCustomDoorPasscode(validatedCustomFormat, existingCodes)
          : generateDoorPasscode(length, existingCodes);

        try {
          const [created] = await db
            .insert(doorPasscodes)
            .values({
              slotNumber,
              code,
            })
            .returning({
              id: doorPasscodes.id,
              slotNumber: doorPasscodes.slotNumber,
              code: doorPasscodes.code,
              label: doorPasscodes.label,
              confirmedOnLock: doorPasscodes.confirmedOnLock,
              createdAt: doorPasscodes.createdAt,
            });

          res.status(201).json({
            success: true,
            passcode: formatDoorPasscodeRow(created),
          });
          return;
        } catch (insertErr: any) {
          if (isPgUniqueViolation(insertErr)) {
            if (
              hasCustomCode &&
              getPgConstraintName(insertErr) === "door_passcodes_code_key"
            ) {
              res.status(409).json({
                success: false,
                error: "This passcode already exists in another slot.",
              });
              return;
            }
            continue;
          }
          throw insertErr;
        }
      }

      res.status(409).json({
        success: false,
        error: "Could not allocate a door passcode slot due to a concurrent update. Please try again.",
      });
    } catch (err: any) {
      if (err instanceof DoorPasscodeValidationError) {
        res.status(err.status).json({
          success: false,
          error: err.message,
        });
        return;
      }
      console.error("[Admin] Door passcode create error:", err?.code || "unknown");
      res.status(500).json({
        success: false,
        error: "Failed to create door passcode.",
      });
    }
  },
);

router.put(
  "/door-passcodes/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          error: "Invalid passcode ID.",
        });
        return;
      }

      const body = req.body ?? {};
      const hasLabel = Object.prototype.hasOwnProperty.call(body, "label");
      const hasConfirmed = Object.prototype.hasOwnProperty.call(
        body,
        "confirmedOnLock",
      );

      if (!hasLabel && !hasConfirmed) {
        res.status(400).json({
          success: false,
          error: "Provide label or confirmedOnLock to update.",
        });
        return;
      }

      const updates: {
        label?: string | null;
        confirmedOnLock?: boolean;
      } = {};

      if (hasLabel) {
        updates.label = normalizePasscodeLabel(body.label);
      }

      if (hasConfirmed) {
        if (typeof body.confirmedOnLock !== "boolean") {
          res.status(400).json({
            success: false,
            error: "confirmedOnLock must be a boolean.",
          });
          return;
        }
        updates.confirmedOnLock = body.confirmedOnLock;
      }

      const [updated] = await db
        .update(doorPasscodes)
        .set(updates)
        .where(eq(doorPasscodes.id, id))
        .returning({
          id: doorPasscodes.id,
          slotNumber: doorPasscodes.slotNumber,
          code: doorPasscodes.code,
          label: doorPasscodes.label,
          confirmedOnLock: doorPasscodes.confirmedOnLock,
          createdAt: doorPasscodes.createdAt,
        });

      if (!updated) {
        res.status(404).json({
          success: false,
          error: "Door passcode not found.",
        });
        return;
      }

      const { statsMap, linkedMap } = await getDoorPasscodeRelationsMap(
        updated.id,
      );

      res.json({
        success: true,
        passcode: formatDoorPasscodeRow(
          updated,
          statsMap.get(updated.id),
          linkedMap.get(updated.id) ?? [],
        ),
      });
    } catch (err: any) {
      if (err instanceof DoorPasscodeValidationError) {
        res.status(err.status).json({
          success: false,
          error: err.message,
        });
        return;
      }
      console.error("[Admin] Door passcode update error:", err?.code || "unknown");
      res.status(500).json({
        success: false,
        error: "Failed to update door passcode.",
      });
    }
  },
);

router.delete(
  "/door-passcodes/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          error: "Invalid passcode ID.",
        });
        return;
      }

      const [deleted] = await db
        .delete(doorPasscodes)
        .where(eq(doorPasscodes.id, id))
        .returning({
          id: doorPasscodes.id,
          slotNumber: doorPasscodes.slotNumber,
        });

      if (!deleted) {
        res.status(404).json({
          success: false,
          error: "Door passcode not found.",
        });
        return;
      }

      res.json({
        success: true,
        deletedId: deleted.id,
      });
    } catch (err: any) {
      console.error("[Admin] Door passcode delete error:", err?.code || "unknown");
      res.status(500).json({
        success: false,
        error: "Failed to delete door passcode.",
      });
    }
  },
);

router.put(
  "/reservations/:id/door-access",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          error: "Invalid reservation ID.",
        });
        return;
      }

      const body = req.body ?? {};
      if (!Object.prototype.hasOwnProperty.call(body, "doorPasscodeId")) {
        res.status(400).json({
          success: false,
          error: "doorPasscodeId is required (UUID or null).",
        });
        return;
      }

      const { doorPasscodeId } = body;
      if (doorPasscodeId !== null && typeof doorPasscodeId !== "string") {
        res.status(400).json({
          success: false,
          error: "Invalid doorPasscodeId value.",
        });
        return;
      }

      if (typeof doorPasscodeId === "string" && !isValidUuid(doorPasscodeId)) {
        res.status(400).json({
          success: false,
          error: "Invalid door passcode ID.",
        });
        return;
      }

      await ensureCurrentReservationStatuses().catch(() => {});

      const [existing] = await db
        .select({
          id: reservations.id,
          status: reservations.status,
        })
        .from(reservations)
        .where(eq(reservations.id, id))
        .limit(1);

      if (!existing) {
        res.status(404).json({
          success: false,
          error: "Reservation not found.",
        });
        return;
      }

      if (existing.status !== "approved" && existing.status !== "ongoing") {
        res.status(400).json({
          success: false,
          error:
            existing.status === "completed"
              ? "Completed reservations cannot be edited."
              : "Door access can only be managed on approved or ongoing reservations.",
        });
        return;
      }

      if (doorPasscodeId === null) {
        await db
          .update(reservations)
          .set({
            doorPasscodeId: null,
            doorAccessType: null,
          })
          .where(eq(reservations.id, id));

        res.json({
          success: true,
          reservationId: id,
          doorPasscodeId: null,
          doorAccessType: null,
          doorPasscode: null,
        });
        return;
      }

      const [passcode] = await db
        .select({
          id: doorPasscodes.id,
          slotNumber: doorPasscodes.slotNumber,
          code: doorPasscodes.code,
          label: doorPasscodes.label,
          confirmedOnLock: doorPasscodes.confirmedOnLock,
          createdAt: doorPasscodes.createdAt,
        })
        .from(doorPasscodes)
        .where(eq(doorPasscodes.id, doorPasscodeId))
        .limit(1);

      if (!passcode) {
        res.status(404).json({
          success: false,
          error: "Door passcode not found.",
        });
        return;
      }

      if (!passcode.confirmedOnLock) {
        res.status(400).json({
          success: false,
          error: "Only passcodes confirmed on the lock can be assigned.",
        });
        return;
      }

      await db
        .update(reservations)
        .set({
          doorPasscodeId: passcode.id,
          doorAccessType: "passcode",
        })
        .where(eq(reservations.id, id));

      const { statsMap, linkedMap } = await getDoorPasscodeRelationsMap(
        passcode.id,
      );

      res.json({
        success: true,
        reservationId: id,
        doorPasscodeId: passcode.id,
        doorAccessType: "passcode",
        doorPasscode: formatDoorPasscodeRow(
          passcode,
          statsMap.get(passcode.id),
          linkedMap.get(passcode.id) ?? [],
        ),
      });
    } catch (err: any) {
      console.error(
        "[Admin] Reservation door access update error:",
        err?.code || "unknown",
      );
      res.status(500).json({
        success: false,
        error: "Failed to update reservation door access.",
      });
    }
  },
);

/**
 * 8. Instrument Issue Reports Queue (Admin & Super Admin)
 */
const ALLOWED_REPORT_RESOLUTION_STATUSES = new Set([
  "open",
  "acknowledged",
  "resolved",
  "dismissed",
]);

router.get(
  "/issue-reports",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const rawStatus =
        typeof req.query.status === "string"
          ? req.query.status.trim().toLowerCase()
          : "all";
      const statusFilter = ALLOWED_REPORT_RESOLUTION_STATUSES.has(rawStatus)
        ? rawStatus
        : "all";

      const countsRes = await db.execute(sql`
        SELECT
          COUNT(*) FILTER (WHERE condition_resolution_status = 'open')::int AS open_count,
          COUNT(*) FILTER (WHERE condition_resolution_status = 'acknowledged')::int AS acknowledged_count,
          COUNT(*) FILTER (WHERE condition_resolution_status = 'resolved')::int AS resolved_count,
          COUNT(*) FILTER (WHERE condition_resolution_status = 'dismissed')::int AS dismissed_count,
          COUNT(*)::int AS total_count
        FROM reservations
        WHERE condition_status = 'reported_issues'
      `);
      const countRow = (countsRes as any).rows?.[0] || {};

      const reportsRes =
        statusFilter === "all"
          ? await db.execute(sql`
              SELECT
                r.id,
                r.user_id,
                r.admin_id,
                r.instrument_id,
                r.service_name,
                r.musician_name,
                r.status AS reservation_status,
                r.reservation_type,
                r.condition_status,
                r.condition_tags,
                r.condition_notes,
                r.condition_photo_url,
                r.condition_checked_at,
                r.condition_checked_by,
                r.condition_resolution_status,
                r.condition_admin_notes,
                r.condition_resolved_at,
                r.condition_resolved_by,
                lower(r.time_range) AS start_time,
                upper(r.time_range) AS end_time,
                to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS reservation_date,
                to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS start_hhmm,
                to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS end_hhmm,
                i.name AS instrument_name,
                i.alias AS instrument_alias,
                i.type AS instrument_type,
                i.photo_url AS instrument_photo_url,
                i.is_out_of_service AS instrument_is_out_of_service,
                i.is_removed AS instrument_is_removed,
                COALESCE(u.name, a.name, r.condition_checked_by, r.musician_name, 'Member') AS reporter_name,
                COALESCE(u.phone_number, a.phone_number) AS reporter_phone,
                COALESCE(u.email, a.email) AS reporter_email
              FROM reservations r
              LEFT JOIN instruments i ON r.instrument_id = i.id
              LEFT JOIN users u ON r.user_id = u.id
              LEFT JOIN admins a ON r.admin_id = a.id
              WHERE r.condition_status = 'reported_issues'
              ORDER BY
                CASE r.condition_resolution_status
                  WHEN 'open' THEN 1
                  WHEN 'acknowledged' THEN 2
                  WHEN 'resolved' THEN 3
                  ELSE 4
                END,
                COALESCE(r.condition_checked_at, r.created_at) DESC
            `)
          : await db.execute(sql`
              SELECT
                r.id,
                r.user_id,
                r.admin_id,
                r.instrument_id,
                r.service_name,
                r.musician_name,
                r.status AS reservation_status,
                r.reservation_type,
                r.condition_status,
                r.condition_tags,
                r.condition_notes,
                r.condition_photo_url,
                r.condition_checked_at,
                r.condition_checked_by,
                r.condition_resolution_status,
                r.condition_admin_notes,
                r.condition_resolved_at,
                r.condition_resolved_by,
                lower(r.time_range) AS start_time,
                upper(r.time_range) AS end_time,
                to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'YYYY-MM-DD') AS reservation_date,
                to_char(lower(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS start_hhmm,
                to_char(upper(r.time_range) AT TIME ZONE 'Africa/Cairo', 'HH24:MI') AS end_hhmm,
                i.name AS instrument_name,
                i.alias AS instrument_alias,
                i.type AS instrument_type,
                i.photo_url AS instrument_photo_url,
                i.is_out_of_service AS instrument_is_out_of_service,
                i.is_removed AS instrument_is_removed,
                COALESCE(u.name, a.name, r.condition_checked_by, r.musician_name, 'Member') AS reporter_name,
                COALESCE(u.phone_number, a.phone_number) AS reporter_phone,
                COALESCE(u.email, a.email) AS reporter_email
              FROM reservations r
              LEFT JOIN instruments i ON r.instrument_id = i.id
              LEFT JOIN users u ON r.user_id = u.id
              LEFT JOIN admins a ON r.admin_id = a.id
              WHERE r.condition_status = 'reported_issues'
                AND r.condition_resolution_status = ${statusFilter}
              ORDER BY COALESCE(r.condition_checked_at, r.created_at) DESC
            `);

      res.json({
        success: true,
        reports: (reportsRes as any).rows || [],
        counts: {
          open: Number(countRow.open_count || 0),
          acknowledged: Number(countRow.acknowledged_count || 0),
          resolved: Number(countRow.resolved_count || 0),
          dismissed: Number(countRow.dismissed_count || 0),
          total: Number(countRow.total_count || 0),
        },
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Issue reports fetch error:", err);
    }
  },
);

router.patch(
  "/issue-reports/:id",
  async (req: Request, res: Response): Promise<void> => {
    try {
      const { id } = req.params;
      if (!isValidUuid(id)) {
        res.status(400).json({
          success: false,
          error: "Invalid report ID format.",
        });
        return;
      }

      const { resolutionStatus, adminNotes } = req.body || {};
      const nextStatus =
        typeof resolutionStatus === "string"
          ? resolutionStatus.trim().toLowerCase()
          : "";
      if (!ALLOWED_REPORT_RESOLUTION_STATUSES.has(nextStatus)) {
        res.status(400).json({
          success: false,
          error:
            "resolutionStatus must be open, acknowledged, resolved, or dismissed.",
        });
        return;
      }

      const cleanAdminNotes =
        typeof adminNotes === "string"
          ? adminNotes.trim().slice(0, 1500)
          : undefined;
      const actorName = String(
        (req as any).adminUser?.name ||
          (req as any).adminSession?.user?.name ||
          "Admin",
      )
        .trim()
        .slice(0, 120);

      const isTerminal = nextStatus === "resolved" || nextStatus === "dismissed";

      const updateRes =
        cleanAdminNotes !== undefined
          ? await db.execute(sql`
              UPDATE reservations
              SET condition_resolution_status = ${nextStatus},
                  condition_admin_notes = ${cleanAdminNotes || null},
                  condition_resolved_at = ${isTerminal ? sql`NOW()` : sql`NULL`},
                  condition_resolved_by = ${isTerminal ? actorName : null}
              WHERE id = ${id}::uuid
                AND condition_status = 'reported_issues'
              RETURNING
                id,
                condition_status,
                condition_resolution_status,
                condition_admin_notes,
                condition_resolved_at,
                condition_resolved_by
            `)
          : await db.execute(sql`
              UPDATE reservations
              SET condition_resolution_status = ${nextStatus},
                  condition_resolved_at = ${isTerminal ? sql`NOW()` : sql`NULL`},
                  condition_resolved_by = ${isTerminal ? actorName : null}
              WHERE id = ${id}::uuid
                AND condition_status = 'reported_issues'
              RETURNING
                id,
                condition_status,
                condition_resolution_status,
                condition_admin_notes,
                condition_resolved_at,
                condition_resolved_by
            `);

      const updated = (updateRes as any).rows?.[0];
      if (!updated) {
        res.status(404).json({
          success: false,
          error: "Issue report not found.",
        });
        return;
      }

      res.json({
        success: true,
        report: updated,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Issue report update error:", err);
    }
  },
);

/**
 * Bulk mark/unmark reservations as No-Show
 */
router.post(
  "/reservations/bulk-no-show",
  async (req: Request, res: Response): Promise<void> => {
    try {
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
      const isNoShow = req.body?.isNoShow !== false;
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      let updatedCount = 0;
      const errors: { id: string; error: string }[] = [];
      for (const id of ids) {
        try {
          if (isNoShow) {
            await markReservationNoShow(id, adminId);
          } else {
            await unmarkReservationNoShow(id, adminId);
          }
          updatedCount += 1;
        } catch (err: any) {
          errors.push({
            id,
            error: err?.message || "Failed to update no-show status.",
          });
        }
      }

      res.json({ success: true, updatedCount, errors });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk no-show error:", err);
    }
  },
);

/**
 * Bulk approve pending user accounts
 */
router.post(
  "/approvals/bulk-approve",
  async (req: Request, res: Response): Promise<void> => {
    try {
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
        res.status(400).json({ success: false, error: "No user IDs provided." });
        return;
      }

      let approvedCount = 0;
      const errors: { id: string; error: string }[] = [];
      for (const id of ids) {
        try {
          const [updated] = await db
            .update(users)
            .set({ approvalStatus: "approved", isActive: true })
            .where(and(eq(users.id, id), eq(users.approvalStatus, "pending")))
            .returning();
          if (!updated) {
            errors.push({ id, error: "User is not pending approval." });
            continue;
          }
          approvedCount += 1;
          if (updated.email) {
            sendAccountApprovedEmail({
              email: updated.email,
              name: updated.name,
            }).catch((err) =>
              console.error("Failed to send account approval email:", err),
            );
          }
          safeWaitUntil(
            sendPushToUser(updated.id, {
              titleAr: "تمت الموافقة على حسابك",
              titleEn: "Your Account Was Approved",
              bodyAr: "تمت الموافقة على حسابك. يمكنك الآن تسجيل الدخول.",
              bodyEn: "Your account has been approved. You can now sign in.",
              tag: `account-approved-${updated.id}`,
              url: "/",
              data: { type: "account_approved" },
            }).catch(() => {}),
          );
        } catch (err: any) {
          errors.push({ id, error: classifyError(err).message });
        }
      }

      res.json({ success: true, approvedCount, errors });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk approve users error:", err);
    }
  },
);

/**
 * Bulk reject pending user accounts
 */
router.post(
  "/approvals/bulk-reject",
  async (req: Request, res: Response): Promise<void> => {
    try {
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
        res.status(400).json({ success: false, error: "No user IDs provided." });
        return;
      }

      let rejectedCount = 0;
      const errors: { id: string; error: string }[] = [];
      for (const id of ids) {
        try {
          const [updated] = await db
            .update(users)
            .set({ approvalStatus: "rejected", isActive: false })
            .where(eq(users.id, id))
            .returning();
          if (!updated) {
            errors.push({ id, error: "User not found." });
            continue;
          }
          await db.delete(sessions).where(eq(sessions.userId, id));
          rejectedCount += 1;
        } catch (err: any) {
          errors.push({ id, error: classifyError(err).message });
        }
      }

      res.json({ success: true, rejectedCount, errors });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk reject users error:", err);
    }
  },
);

/**
 * Bulk deactivate / reactivate member accounts
 */
router.post(
  "/users/bulk-status",
  async (req: Request, res: Response): Promise<void> => {
    try {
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
        res.status(400).json({ success: false, error: "No user IDs provided." });
        return;
      }
      const nextActive = req.body?.isActive === true || req.body?.isActive === "true";
      const actorAdminId =
        (req as any).adminSession?.adminId ||
        (req as any).adminUser?.id ||
        null;

      let updatedCount = 0;
      let totalCancelled = 0;
      const errors: { id: string; error: string }[] = [];

      for (const id of ids) {
        try {
          const [existingAdmin] = await db
            .select({ id: admins.id })
            .from(admins)
            .where(eq(admins.id, id))
            .limit(1);
          if (existingAdmin) {
            errors.push({
              id,
              error: "Cannot change administrator account status here.",
            });
            continue;
          }

          const resTx = await db.transaction(async (tx) => {
            const [existingUser] = await tx
              .select({ id: users.id })
              .from(users)
              .where(eq(users.id, id))
              .limit(1);
            if (!existingUser) return { notFound: true, cancelledCount: 0 };

            await tx
              .update(users)
              .set({ isActive: nextActive })
              .where(eq(users.id, id));

            if (!nextActive) {
              const activeRes = await tx
                .select({ id: reservations.id, status: reservations.status })
                .from(reservations)
                .where(
                  and(
                    eq(reservations.userId, id),
                    inArray(reservations.status, [
                      "pending",
                      "approved",
                      "ongoing",
                    ]),
                    sql`upper(${reservations.timeRange}) > NOW()`,
                  ),
                );
              const cancelled = await tx
                .update(reservations)
                .set({
                  status: "cancelled",
                  cancellationReason: "Account deactivated by administration",
                  rejectionReason: "Account deactivated by administration",
                })
                .where(
                  and(
                    eq(reservations.userId, id),
                    inArray(reservations.status, [
                      "pending",
                      "approved",
                      "ongoing",
                    ]),
                    sql`upper(${reservations.timeRange}) > NOW()`,
                  ),
                )
                .returning({ id: reservations.id });

              for (const reservation of cancelled) {
                await recordReservationHistory(tx, {
                  reservationId: reservation.id,
                  action: "cancelled",
                  actorRole: "admin",
                  actorAdminId,
                  reason: "Account deactivated by administration",
                  changes: {
                    status: {
                      from: activeRes.find((r) => r.id === reservation.id)
                        ?.status,
                      to: "cancelled",
                    },
                  },
                });
              }
              return { notFound: false, cancelledCount: cancelled.length };
            }
            return { notFound: false, cancelledCount: 0 };
          });

          if (resTx.notFound) {
            errors.push({ id, error: "User not found." });
            continue;
          }
          updatedCount += 1;
          totalCancelled += resTx.cancelledCount;
        } catch (err: any) {
          errors.push({ id, error: classifyError(err).message });
        }
      }

      res.json({
        success: true,
        updatedCount,
        cancelledReservationsCount: totalCancelled,
        errors,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk user status error:", err);
    }
  },
);

/**
 * Bulk grant/revoke trusted status (Super Admin Only)
 */
router.post(
  "/users/bulk-trusted",
  requireSuperAdminAuth,
  async (req: Request, res: Response): Promise<void> => {
    try {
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
        res.status(400).json({ success: false, error: "No user IDs provided." });
        return;
      }
      const isTrusted = Boolean(req.body?.isTrusted);
      const action = isTrusted ? "granted" : "revoked";
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      let updatedCount = 0;
      const errors: { id: string; error: string }[] = [];

      for (const userId of ids) {
        try {
          const [updatedUser] = await db
            .update(users)
            .set({ isTrusted })
            .where(eq(users.id, userId))
            .returning();
          if (!updatedUser) {
            errors.push({ id: userId, error: "User not found." });
            continue;
          }
          await db.insert(trustedStatusAuditLog).values({
            targetUserId: userId,
            grantedByAdminId: adminId,
            action: action as any,
          });
          await db
            .insert(notifications)
            .values({
              userId,
              type: isTrusted
                ? "trusted_status_granted"
                : "trusted_status_revoked",
              message: isTrusted
                ? 'Congratulations! You have been granted "Trusted Member" status by church administration. Your reservations are now automatically approved.'
                : 'Notice: Your "Trusted Member" status has been adjusted by church administration.',
            })
            .catch(() => {});
          updatedCount += 1;
        } catch (err: any) {
          errors.push({ id: userId, error: classifyError(err).message });
        }
      }

      res.json({ success: true, updatedCount, isTrusted, errors });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk trusted status error:", err);
    }
  },
);

/**
 * Bulk assign a service to multiple users
 */
router.post(
  "/users/bulk-services-assign",
  async (req: Request, res: Response): Promise<void> => {
    try {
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
      const serviceId =
        typeof req.body?.serviceId === "string" ? req.body.serviceId : "";
      const adminId =
        (req as any).adminSession?.adminId || (req as any).adminUser?.id || "";

      if (ids.length === 0) {
        res.status(400).json({ success: false, error: "No user IDs provided." });
        return;
      }
      if (!isValidUuid(serviceId)) {
        res
          .status(400)
          .json({ success: false, error: "Valid Service ID is required." });
        return;
      }

      const [srv] = await db
        .select()
        .from(services)
        .where(eq(services.id, serviceId))
        .limit(1);
      if (!srv) {
        res.status(404).json({ success: false, error: "Service not found." });
        return;
      }
      if (srv.isArchived) {
        res.status(400).json({
          success: false,
          error: "Cannot assign an archived service.",
        });
        return;
      }

      let assignedCount = 0;
      let skippedCount = 0;
      const errors: { id: string; error: string }[] = [];

      for (const userId of ids) {
        try {
          const [existing] = await db
            .select({ userId: userServices.userId })
            .from(userServices)
            .where(
              and(
                eq(userServices.userId, userId),
                eq(userServices.serviceId, serviceId),
              ),
            )
            .limit(1);
          if (existing) {
            skippedCount += 1;
            continue;
          }
          await db.transaction(async (tx) => {
            await tx.insert(userServices).values({ userId, serviceId });
            await tx.insert(serviceAssignmentAuditLog).values({
              targetUserId: userId,
              serviceId,
              grantedByAdminId: adminId,
              action: "granted",
            });
          });
          await db
            .insert(notifications)
            .values({
              userId,
              type: "service_assigned",
              message: `You have been assigned to service "${srv.name}". You can now view and reserve instruments belonging to this service.`,
            })
            .catch(() => {});
          assignedCount += 1;
        } catch (err: any) {
          errors.push({ id: userId, error: classifyError(err).message });
        }
      }

      res.json({
        success: true,
        serviceName: srv.name,
        assignedCount,
        skippedCount,
        errors,
      });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk service assign error:", err);
    }
  },
);

/**
 * Bulk update issue report resolution status
 */
router.post(
  "/issue-reports/bulk-status",
  async (req: Request, res: Response): Promise<void> => {
    try {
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
          .json({ success: false, error: "No report IDs provided." });
        return;
      }

      const nextStatus =
        typeof req.body?.resolutionStatus === "string"
          ? req.body.resolutionStatus.trim().toLowerCase()
          : "";
      if (!ALLOWED_REPORT_RESOLUTION_STATUSES.has(nextStatus)) {
        res.status(400).json({
          success: false,
          error:
            "resolutionStatus must be open, acknowledged, resolved, or dismissed.",
        });
        return;
      }

      const cleanAdminNotes =
        typeof req.body?.adminNotes === "string"
          ? req.body.adminNotes.trim().slice(0, 1500)
          : undefined;
      const actorName = String(
        (req as any).adminUser?.name ||
          (req as any).adminSession?.user?.name ||
          "Admin",
      )
        .trim()
        .slice(0, 120);
      const isTerminal = nextStatus === "resolved" || nextStatus === "dismissed";

      let updatedCount = 0;
      for (const id of ids) {
        const updateRes =
          cleanAdminNotes !== undefined
            ? await db.execute(sql`
                UPDATE reservations
                SET condition_resolution_status = ${nextStatus},
                    condition_admin_notes = ${cleanAdminNotes || null},
                    condition_resolved_at = ${isTerminal ? sql`NOW()` : sql`NULL`},
                    condition_resolved_by = ${isTerminal ? actorName : null}
                WHERE id = ${id}::uuid
                  AND condition_status = 'reported_issues'
                RETURNING id
              `)
            : await db.execute(sql`
                UPDATE reservations
                SET condition_resolution_status = ${nextStatus},
                    condition_resolved_at = ${isTerminal ? sql`NOW()` : sql`NULL`},
                    condition_resolved_by = ${isTerminal ? actorName : null}
                WHERE id = ${id}::uuid
                  AND condition_status = 'reported_issues'
                RETURNING id
              `);
        if ((updateRes as any).rows?.length > 0) updatedCount += 1;
      }

      res.json({ success: true, updatedCount, resolutionStatus: nextStatus });
    } catch (err: any) {
      sendSafeErrorResponse(res, "[Admin] Bulk issue report update error:", err);
    }
  },
);

/**
 * Bulk mark admin conversations as read or unread
 */
router.post(
  "/conversations/bulk-read-state",
  async (req: Request, res: Response): Promise<void> => {
    try {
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
        if (isRead) {
          await db.execute(sql`
            UPDATE messages
            SET is_read = true
            WHERE reservation_id = ${id}::uuid
              AND sender_role = 'user'
              AND is_read = false
          `);
          await db
            .execute(sql`
              UPDATE notifications
              SET is_read = true
              WHERE reservation_id = ${id}::uuid
                AND admin_id IS NOT NULL
                AND is_read = false
            `)
            .catch(() => {});
          affectedCount += 1;
        } else {
          const upd = await db.execute(sql`
            UPDATE messages
            SET is_read = false
            WHERE id = (
              SELECT id FROM messages
              WHERE reservation_id = ${id}::uuid
                AND sender_role = 'user'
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
      sendSafeErrorResponse(
        res,
        "[Admin] Bulk conversation read-state error:",
        err,
      );
    }
  },
);

export default router;
