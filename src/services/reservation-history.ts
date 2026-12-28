import type { DatabaseExecutor } from "../db/index.js";
import { reservationHistory } from "../db/schema.js";

export type ReservationHistoryAction =
  | "created"
  | "approved"
  | "rejected"
  | "cancelled"
  | "reassigned"
  | "edited"
  | "auto_rejected"
  | "status_changed";

export type ReservationHistoryActorRole =
  | "user"
  | "admin"
  | "room_servant"
  | "system";

export interface ReservationHistoryChange {
  from?: string | null;
  to?: string | null;
}

export function getReservationHistoryActor(input: {
  userId?: string | null;
  adminId?: string | null;
  isAdminPrivilege?: boolean;
}): {
  actorRole: ReservationHistoryActorRole;
  actorUserId: string | null;
  actorAdminId: string | null;
} {
  if (input.isAdminPrivilege && input.adminId) {
    return {
      actorRole: "admin",
      actorUserId: null,
      actorAdminId: input.adminId,
    };
  }
  if (input.adminId) {
    return {
      actorRole: "room_servant",
      actorUserId: null,
      actorAdminId: input.adminId,
    };
  }
  if (input.userId) {
    return {
      actorRole: "user",
      actorUserId: input.userId,
      actorAdminId: null,
    };
  }
  return { actorRole: "system", actorUserId: null, actorAdminId: null };
}

export async function recordReservationHistory(
  executor: DatabaseExecutor,
  event: {
    reservationId: string;
    action: ReservationHistoryAction;
    actorRole: ReservationHistoryActorRole;
    actorUserId?: string | null;
    actorAdminId?: string | null;
    reason?: string | null;
    changes?: Record<string, ReservationHistoryChange>;
  },
): Promise<void> {
  await executor.insert(reservationHistory).values({
    reservationId: event.reservationId,
    action: event.action,
    actorRole: event.actorRole,
    actorUserId: event.actorUserId || null,
    actorAdminId: event.actorAdminId || null,
    reason: event.reason?.trim() || null,
    changes: event.changes || {},
  });
}
