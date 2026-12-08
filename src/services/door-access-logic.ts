import { and, eq, inArray, sql } from "drizzle-orm";
import { db, type DatabaseExecutor } from "../db/index.js";
import { admins, doorPasscodes, reservations } from "../db/schema.js";
import { getCairoEpochMs } from "../lib/date-utils.js";
import {
  getDoorAccessState,
  stripDoorAccessFields,
  type DoorAccessDetail,
  type DoorAccessFields,
  type DoorAccessType,
} from "../lib/door-access.js";

export const EDITABLE_DOOR_ACCESS_STATUSES = new Set([
  "pending",
  "approved",
  "ongoing",
]);

export const TEMP_CODE_ALLOWED_STATUSES = new Set(["approved", "ongoing"]);
export const OPENER_ALLOWED_STATUSES = new Set(["approved", "ongoing"]);
export const DOOR_DUTY_BLOCKED_STATUSES = new Set([
  "completed",
  "cancelled",
  "rejected",
  "auto_rejected",
  "expired",
]);

export const MAX_FINGERPRINT_MESSAGE_LENGTH = 300;
export const MAX_TEMP_CODE_LENGTH = 32;
export const TEMP_CODE_REGEX = /^[0-9]{1,32}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DoorAccessScope = "single" | "series";
export type DoorDutyRole = "open" | "close";
export type DoorDutyAction = "volunteer" | "release";
export type DoorDutyActorRole = "admin" | "super_admin" | "room_servant";

export interface SetDoorAccessInput {
  type: DoorAccessType | null;
  message?: string | null;
  passcodeId?: string | null;
  tempCode?: string | null;
  scope?: DoorAccessScope;
}

export interface ValidatedDoorAccessPayload {
  type: DoorAccessType | null;
  message: string | null;
  passcodeId: string | null;
  tempCode: string | null;
  scope: DoorAccessScope;
}

export interface SetDoorAccessResult {
  updatedCount: number;
  doorAccess: DoorAccessDetail;
}

export interface ValidatedDoorDutyPayload {
  roles: DoorDutyRole[];
  action: DoorDutyAction;
  scope: DoorAccessScope;
}

export interface UpdateDoorDutyResult {
  updatedCount: number;
  doorAccessType: DoorAccessType | null;
  doorAccessSet: boolean;
  doorOpenerId: string | null;
  doorOpenerName: string | null;
  doorCloserId: string | null;
  doorCloserName: string | null;
}

export class DoorAccessValidationError extends Error {
  public readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "DoorAccessValidationError";
  }
}

export class DoorAccessForbiddenError extends Error {
  public readonly status = 403;
  constructor(message = "You do not have permission to perform this action.") {
    super(message);
    this.name = "DoorAccessForbiddenError";
  }
}

export class DoorAccessNotFoundError extends Error {
  public readonly status = 404;
  constructor(message = "Reservation not found.") {
    super(message);
    this.name = "DoorAccessNotFoundError";
  }
}

export class DoorAccessConflictError extends Error {
  public readonly status = 409;
  constructor(
    message = "Access can no longer be changed for this reservation.",
  ) {
    super(message);
    this.name = "DoorAccessConflictError";
  }
}

export function validateDoorAccessInput(
  rawBody: unknown,
): ValidatedDoorAccessPayload {
  const body =
    rawBody && typeof rawBody === "object"
      ? (rawBody as Record<string, unknown>)
      : {};

  let scope: DoorAccessScope = "single";
  if (body.scope !== undefined && body.scope !== null) {
    if (body.scope !== "single" && body.scope !== "series") {
      throw new DoorAccessValidationError(
        "Scope must be 'single' or 'series'.",
      );
    }
    scope = body.scope;
  }

  const rawType = body.type;
  if (rawType === null) {
    return {
      type: null,
      message: null,
      passcodeId: null,
      tempCode: null,
      scope,
    };
  }

  if (
    rawType !== "fingerprint" &&
    rawType !== "passcode" &&
    rawType !== "temp_code" &&
    rawType !== "opener"
  ) {
    throw new DoorAccessValidationError(
      "Access type must be 'fingerprint', 'passcode', 'temp_code', 'opener', or null.",
    );
  }

  if (rawType === "opener") {
    return {
      type: "opener",
      message: null,
      passcodeId: null,
      tempCode: null,
      scope,
    };
  }

  if (rawType === "fingerprint") {
    if (typeof body.message !== "string") {
      throw new DoorAccessValidationError(
        "Fingerprint access message is required.",
      );
    }
    const trimmed = body.message.trim();
    if (
      trimmed.length < 1 ||
      trimmed.length > MAX_FINGERPRINT_MESSAGE_LENGTH
    ) {
      throw new DoorAccessValidationError(
        `Fingerprint access message must be between 1 and ${MAX_FINGERPRINT_MESSAGE_LENGTH} characters.`,
      );
    }
    return {
      type: "fingerprint",
      message: trimmed,
      passcodeId: null,
      tempCode: null,
      scope,
    };
  }

  if (rawType === "passcode") {
    if (
      typeof body.passcodeId !== "string" ||
      !UUID_REGEX.test(body.passcodeId.trim())
    ) {
      throw new DoorAccessValidationError("A valid passcodeId is required.");
    }
    return {
      type: "passcode",
      message: null,
      passcodeId: body.passcodeId.trim(),
      tempCode: null,
      scope,
    };
  }

  // rawType === "temp_code"
  if (scope === "series") {
    throw new DoorAccessValidationError(
      "Temporary codes apply to a single reservation only and cannot be applied to an entire series.",
    );
  }
  if (typeof body.tempCode !== "string") {
    throw new DoorAccessValidationError("Temporary code is required.");
  }
  const trimmedCode = body.tempCode.trim();
  if (!TEMP_CODE_REGEX.test(trimmedCode)) {
    throw new DoorAccessValidationError(
      `Temporary code must be digits only and at most ${MAX_TEMP_CODE_LENGTH} characters.`,
    );
  }

  return {
    type: "temp_code",
    message: null,
    passcodeId: null,
    tempCode: trimmedCode,
    scope,
  };
}

export function validateDoorDutyInput(
  rawBody: unknown,
): ValidatedDoorDutyPayload {
  const body =
    rawBody && typeof rawBody === "object"
      ? (rawBody as Record<string, unknown>)
      : {};

  if (!Array.isArray(body.roles) || body.roles.length === 0) {
    throw new DoorAccessValidationError(
      "roles must be a non-empty array containing 'open' and/or 'close'.",
    );
  }

  const dedupedRoles: DoorDutyRole[] = [];
  for (const item of body.roles) {
    if (item !== "open" && item !== "close") {
      throw new DoorAccessValidationError(
        "Each role must be 'open' or 'close'.",
      );
    }
    if (!dedupedRoles.includes(item)) {
      dedupedRoles.push(item);
    }
  }

  if (body.action !== "volunteer" && body.action !== "release") {
    throw new DoorAccessValidationError(
      "action must be 'volunteer' or 'release'.",
    );
  }

  let scope: DoorAccessScope = "single";
  if (body.scope !== undefined && body.scope !== null) {
    if (body.scope !== "single" && body.scope !== "series") {
      throw new DoorAccessValidationError(
        "Scope must be 'single' or 'series'.",
      );
    }
    scope = body.scope;
  }

  return {
    roles: dedupedRoles,
    action: body.action,
    scope,
  };
}

export function isReservationDoorAccessEditable(
  status: string,
  accessType?: DoorAccessType | null,
): boolean {
  if (accessType === "temp_code" || accessType === "opener") {
    return TEMP_CODE_ALLOWED_STATUSES.has(status);
  }
  return EDITABLE_DOOR_ACCESS_STATUSES.has(status);
}

export function sanitizeAdminDetailWithDoorAccess<T extends Record<string, any>>(
  baseRow: T,
  accessFields: DoorAccessFields | null | undefined,
  isRoomServant: boolean,
): Record<string, any> {
  const state = getDoorAccessState(accessFields);
  const cleaned: Record<string, any> = stripDoorAccessFields(baseRow);
  cleaned.doorAccessType = state.type;
  cleaned.doorAccessSet = state.isSet;

  const rawOpenerId =
    accessFields?.doorOpenerAdminId ??
    accessFields?.door_opener_admin_id ??
    accessFields?.doorOpenerId ??
    accessFields?.door_opener_id ??
    null;
  const rawOpenerName =
    accessFields?.doorOpenerName ?? accessFields?.door_opener_name ?? null;
  const openerExists =
    state.type === "opener" &&
    state.isSet &&
    typeof rawOpenerId === "string" &&
    rawOpenerId.trim().length > 0 &&
    (!("doorOpenerName" in (accessFields ?? {}) ||
      "door_opener_name" in (accessFields ?? {})) ||
      (typeof rawOpenerName === "string" && rawOpenerName.trim().length > 0));

  const rawCloserId =
    accessFields?.doorCloserAdminId ??
    accessFields?.door_closer_admin_id ??
    accessFields?.doorCloserId ??
    accessFields?.door_closer_id ??
    null;
  const rawCloserName =
    accessFields?.doorCloserName ?? accessFields?.door_closer_name ?? null;
  const closerExists =
    typeof rawCloserId === "string" &&
    rawCloserId.trim().length > 0 &&
    accessFields?.doorCloserExists !== false &&
    accessFields?.door_closer_exists !== false &&
    (!("doorCloserName" in (accessFields ?? {}) ||
      "door_closer_name" in (accessFields ?? {})) ||
      (typeof rawCloserName === "string" && rawCloserName.trim().length > 0));

  cleaned.doorOpenerId = openerExists ? rawOpenerId.trim() : null;
  cleaned.doorOpenerName =
    openerExists && typeof rawOpenerName === "string"
      ? rawOpenerName.trim()
      : null;
  cleaned.doorCloserId = closerExists ? rawCloserId.trim() : null;
  cleaned.doorCloserName =
    closerExists && typeof rawCloserName === "string"
      ? rawCloserName.trim()
      : null;

  if (!isRoomServant) {
    const rawType = (accessFields?.doorAccessType ??
      accessFields?.door_access_type ??
      null) as DoorAccessType | null;
    cleaned.doorAccess = {
      type: rawType,
      passcodeId:
        accessFields?.doorPasscodeId ??
        accessFields?.door_passcode_id ??
        null,
      message:
        accessFields?.doorAccessMessage ??
        accessFields?.door_access_message ??
        null,
      tempCode:
        accessFields?.doorTempCode ?? accessFields?.door_temp_code ?? null,
      ...(rawType === "opener"
        ? {
            openerId: cleaned.doorOpenerId,
            openerName: cleaned.doorOpenerName,
          }
        : {}),
    } satisfies DoorAccessDetail;
  }

  return cleaned;
}

export async function setReservationDoorAccess(
  reservationId: string,
  validated: ValidatedDoorAccessPayload,
  executor: DatabaseExecutor = db,
  actingAdminId?: string | null,
): Promise<SetDoorAccessResult> {
  return await executor.transaction(async (tx) => {
    const [target] = await tx
      .select({
        id: reservations.id,
        status: reservations.status,
        seriesId: reservations.seriesId,
      })
      .from(reservations)
      .where(eq(reservations.id, reservationId))
      .limit(1);

    if (!target) {
      throw new DoorAccessNotFoundError();
    }

    if (!EDITABLE_DOOR_ACCESS_STATUSES.has(target.status)) {
      throw new DoorAccessConflictError();
    }

    if (
      validated.type === "temp_code" &&
      !TEMP_CODE_ALLOWED_STATUSES.has(target.status)
    ) {
      throw new DoorAccessConflictError(
        "Temporary codes can only be set when the reservation is approved or ongoing.",
      );
    }

    if (
      validated.type === "opener" &&
      !OPENER_ALLOWED_STATUSES.has(target.status)
    ) {
      throw new DoorAccessConflictError(
        "An opener can only be set when the reservation is approved or ongoing.",
      );
    }

    if (validated.type === "temp_code" && validated.scope === "series") {
      throw new DoorAccessValidationError(
        "Temporary codes apply to a single reservation only and cannot be applied to an entire series.",
      );
    }

    if (validated.scope === "series" && !target.seriesId) {
      throw new DoorAccessValidationError(
        "This reservation is not part of a recurring series.",
      );
    }

    let resolvedOpenerId: string | null = null;
    let resolvedOpenerName: string | null = null;
    if (validated.type === "opener") {
      const cleanActorId =
        typeof actingAdminId === "string" ? actingAdminId.trim() : "";
      if (!UUID_REGEX.test(cleanActorId)) {
        throw new DoorAccessValidationError(
          "A valid staff session is required to volunteer as opener.",
        );
      }
      resolvedOpenerId = cleanActorId;
      // Optionally resolve opener name if admins query is present on tx
      try {
        const [openerRow] = await tx
          .select({ id: admins.id, name: admins.name })
          .from(admins)
          .where(eq(admins.id, cleanActorId))
          .limit(1);
        resolvedOpenerName = openerRow?.name ?? null;
      } catch {
        resolvedOpenerName = null;
      }
    }

    if (validated.type === "passcode" && validated.passcodeId) {
      const [passcodeRow] = await tx
        .select({
          id: doorPasscodes.id,
          confirmedOnLock: doorPasscodes.confirmedOnLock,
        })
        .from(doorPasscodes)
        .where(eq(doorPasscodes.id, validated.passcodeId))
        .limit(1);

      if (!passcodeRow) {
        throw new DoorAccessValidationError(
          "Selected door passcode was not found.",
        );
      }

      if (!passcodeRow.confirmedOnLock) {
        throw new DoorAccessValidationError(
          "Confirm this passcode on the door lock before assigning it.",
        );
      }
    }

    // Never touch doorCloserAdminId here — closing duty is independent of access type.
    const updateValues = {
      doorAccessType: validated.type,
      doorAccessMessage: validated.message,
      doorPasscodeId: validated.passcodeId,
      doorTempCode: validated.tempCode,
      doorOpenerAdminId: validated.type === "opener" ? resolvedOpenerId : null,
    };

    let updatedCount = 0;

    if (validated.scope === "series" && target.seriesId) {
      const seriesEligibleStatuses =
        validated.type === "opener"
          ? ["approved", "ongoing"]
          : ["pending", "approved", "ongoing"];

      const updatedRows = await tx
        .update(reservations)
        .set(updateValues)
        .where(
          and(
            eq(reservations.seriesId, target.seriesId),
            inArray(reservations.status, seriesEligibleStatuses),
            sql`upper(${reservations.timeRange}) > NOW()`,
          ),
        )
        .returning({ id: reservations.id });

      updatedCount = updatedRows.length;
    } else {
      const updatedRows = await tx
        .update(reservations)
        .set(updateValues)
        .where(eq(reservations.id, reservationId))
        .returning({ id: reservations.id });

      updatedCount = updatedRows.length;
    }

    return {
      updatedCount,
      doorAccess: {
        type: validated.type,
        passcodeId: validated.passcodeId,
        message: validated.message,
        tempCode: validated.tempCode,
        ...(validated.type === "opener"
          ? { openerId: resolvedOpenerId, openerName: resolvedOpenerName }
          : {}),
      },
    };
  });
}

export interface DoorDutyReservationRow {
  id: string;
  status: string;
  seriesId: string | null;
  endTime: Date | string | null;
  doorAccessType: string | null;
  doorPasscodeId: string | null;
  doorAccessMessage: string | null;
  doorTempCode: string | null;
  doorOpenerAdminId: string | null;
  doorCloserAdminId: string | null;
  openerExists?: boolean;
  closerExists?: boolean;
}

export interface DoorDutyPlan {
  setValues: Record<string, any>;
  nextOpenerId: string | null;
  nextCloserId: string | null;
  nextAccessType: DoorAccessType | null;
  preserveNonOpenerAccessOnSeriesRelease: boolean;
}

export function planDoorDutyMutation(params: {
  target: DoorDutyReservationRow;
  input: ValidatedDoorDutyPayload;
  actorAdminId: string;
  actorRole: DoorDutyActorRole;
  now?: Date | number;
}): DoorDutyPlan {
  const { target, input, actorAdminId, actorRole } = params;
  const nowValue = params.now ?? new Date();

  if (actorRole === "room_servant" && input.scope === "series") {
    throw new DoorAccessForbiddenError(
      "Room servants can only update door duty for a single reservation.",
    );
  }

  if (DOOR_DUTY_BLOCKED_STATUSES.has(target.status)) {
    throw new DoorAccessConflictError(
      "Door duty can no longer be changed for this reservation.",
    );
  }

  const endMs = getCairoEpochMs(target.endTime);
  const nowMs = getCairoEpochMs(nowValue);
  if (endMs !== null && nowMs !== null && endMs <= nowMs) {
    throw new DoorAccessConflictError(
      "Door duty cannot be changed after a reservation has ended.",
    );
  }

  const isApprovedOrOngoing = OPENER_ALLOWED_STATUSES.has(target.status);
  if (actorRole === "room_servant" && !isApprovedOrOngoing) {
    throw new DoorAccessConflictError(
      "Door duty can only be changed on approved or ongoing reservations.",
    );
  }

  if (input.action === "volunteer" && !isApprovedOrOngoing) {
    throw new DoorAccessConflictError(
      "Door duty can only be assigned on approved or ongoing reservations.",
    );
  }

  if (
    input.action === "release" &&
    !isApprovedOrOngoing &&
    target.status !== "pending"
  ) {
    throw new DoorAccessConflictError(
      "Door duty can no longer be changed for this reservation.",
    );
  }

  if (input.scope === "series" && !target.seriesId) {
    throw new DoorAccessValidationError(
      "This reservation is not part of a recurring series.",
    );
  }

  const openerExists =
    Boolean(target.doorOpenerAdminId) && target.openerExists !== false;
  const closerExists =
    Boolean(target.doorCloserAdminId) && target.closerExists !== false;

  const currentAccessState = getDoorAccessState({
    doorAccessType: target.doorAccessType,
    doorPasscodeId: target.doorPasscodeId,
    doorAccessMessage: target.doorAccessMessage,
    doorTempCode: target.doorTempCode,
    doorOpenerAdminId: target.doorOpenerAdminId,
    doorOpenerExists: openerExists,
  });

  const setValues: Record<string, any> = {};
  let nextOpenerId = openerExists ? target.doorOpenerAdminId : null;
  let nextCloserId = closerExists ? target.doorCloserAdminId : null;
  let nextAccessType = currentAccessState.type;
  let preserveNonOpenerAccessOnSeriesRelease = false;

  if (input.roles.includes("open")) {
    if (input.action === "volunteer") {
      if (actorRole === "room_servant") {
        if (currentAccessState.isSet) {
          throw new DoorAccessConflictError(
            "Door access is already set for this reservation.",
          );
        }
      }
      setValues.doorAccessType = "opener";
      setValues.doorOpenerAdminId = actorAdminId;
      setValues.doorAccessMessage = null;
      setValues.doorPasscodeId = null;
      setValues.doorTempCode = null;
      nextOpenerId = actorAdminId;
      nextAccessType = "opener";
    } else {
      // release "open"
      if (actorRole === "room_servant") {
        const hasOpenerAssigned =
          target.doorAccessType === "opener" &&
          openerExists &&
          Boolean(target.doorOpenerAdminId);
        if (!hasOpenerAssigned) {
          throw new DoorAccessConflictError(
            "You are not assigned to open for this reservation.",
          );
        }
        if (target.doorOpenerAdminId !== actorAdminId) {
          throw new DoorAccessForbiddenError(
            "You can only untick your own opening duty.",
          );
        }
      }

      setValues.doorOpenerAdminId = null;
      nextOpenerId = null;
      if (input.scope === "series") {
        preserveNonOpenerAccessOnSeriesRelease = true;
      }
      if (target.doorAccessType === "opener") {
        setValues.doorAccessType = null;
        setValues.doorAccessMessage = null;
        setValues.doorPasscodeId = null;
        setValues.doorTempCode = null;
        nextAccessType = null;
      }
    }
  }

  if (input.roles.includes("close")) {
    if (input.action === "volunteer") {
      if (actorRole === "room_servant") {
        if (closerExists) {
          throw new DoorAccessConflictError(
            "Someone is already assigned to close for this reservation.",
          );
        }
      }
      setValues.doorCloserAdminId = actorAdminId;
      nextCloserId = actorAdminId;
    } else {
      // release "close"
      if (actorRole === "room_servant") {
        if (!closerExists || !target.doorCloserAdminId) {
          throw new DoorAccessConflictError(
            "You are not assigned to close for this reservation.",
          );
        }
        if (target.doorCloserAdminId !== actorAdminId) {
          throw new DoorAccessForbiddenError(
            "You can only untick your own closing duty.",
          );
        }
      }
      setValues.doorCloserAdminId = null;
      nextCloserId = null;
    }
  }

  return {
    setValues,
    nextOpenerId,
    nextCloserId,
    nextAccessType,
    preserveNonOpenerAccessOnSeriesRelease,
  };
}

export async function updateReservationDoorDuty(params: {
  reservationId: string;
  input: ValidatedDoorDutyPayload;
  actorAdminId: string;
  actorRole: DoorDutyActorRole;
  executor?: DatabaseExecutor;
  now?: Date;
}): Promise<UpdateDoorDutyResult> {
  const {
    reservationId,
    input,
    actorAdminId,
    actorRole,
    executor = db,
    now = new Date(),
  } = params;

  if (!UUID_REGEX.test(actorAdminId)) {
    throw new DoorAccessForbiddenError("Valid staff session is required.");
  }

  if (actorRole === "room_servant" && input.scope === "series") {
    throw new DoorAccessForbiddenError(
      "Room servants can only update door duty for a single reservation.",
    );
  }

  return await executor.transaction(async (tx) => {
    const [target] = await tx
      .select({
        id: reservations.id,
        status: reservations.status,
        seriesId: reservations.seriesId,
        endTime: sql<Date>`upper(${reservations.timeRange})`,
        doorAccessType: reservations.doorAccessType,
        doorPasscodeId: reservations.doorPasscodeId,
        doorAccessMessage: reservations.doorAccessMessage,
        doorTempCode: reservations.doorTempCode,
        doorOpenerAdminId: reservations.doorOpenerAdminId,
        doorCloserAdminId: reservations.doorCloserAdminId,
      })
      .from(reservations)
      .where(eq(reservations.id, reservationId))
      .limit(1);

    if (!target) {
      throw new DoorAccessNotFoundError();
    }

    const adminIdsToCheck = Array.from(
      new Set(
        [target.doorOpenerAdminId, target.doorCloserAdminId, actorAdminId].filter(
          (v): v is string => typeof v === "string" && v.length > 0,
        ),
      ),
    );

    const adminNameMap = new Map<string, string>();
    if (adminIdsToCheck.length > 0) {
      const adminRows = await tx
        .select({ id: admins.id, name: admins.name })
        .from(admins)
        .where(inArray(admins.id, adminIdsToCheck));
      for (const row of adminRows) {
        adminNameMap.set(row.id, row.name);
      }
    }

    const openerExists = Boolean(
      target.doorOpenerAdminId && adminNameMap.has(target.doorOpenerAdminId),
    );
    const closerExists = Boolean(
      target.doorCloserAdminId && adminNameMap.has(target.doorCloserAdminId),
    );

    const plan = planDoorDutyMutation({
      target: {
        ...target,
        openerExists,
        closerExists,
      },
      input,
      actorAdminId,
      actorRole,
      now,
    });

    let updatedCount = 0;

    if (input.scope === "series" && target.seriesId) {
      const seriesEligibleStatuses =
        input.action === "volunteer"
          ? ["approved", "ongoing"]
          : ["pending", "approved", "ongoing"];

      const seriesSetValues: Record<string, any> = { ...plan.setValues };
      if (plan.preserveNonOpenerAccessOnSeriesRelease) {
        seriesSetValues.doorAccessType = sql`CASE WHEN ${reservations.doorAccessType} = 'opener' THEN NULL ELSE ${reservations.doorAccessType} END`;
        seriesSetValues.doorOpenerAdminId = null;
        delete seriesSetValues.doorAccessMessage;
        delete seriesSetValues.doorPasscodeId;
        delete seriesSetValues.doorTempCode;
      }

      const updatedRows = await tx
        .update(reservations)
        .set(seriesSetValues)
        .where(
          and(
            eq(reservations.seriesId, target.seriesId),
            inArray(reservations.status, seriesEligibleStatuses),
            sql`upper(${reservations.timeRange}) > NOW()`,
          ),
        )
        .returning({ id: reservations.id });

      updatedCount = updatedRows.length;
    } else {
      const updatedRows = await tx
        .update(reservations)
        .set(plan.setValues)
        .where(eq(reservations.id, reservationId))
        .returning({ id: reservations.id });

      updatedCount = updatedRows.length;
    }

    const nextOpenerName = plan.nextOpenerId
      ? (adminNameMap.get(plan.nextOpenerId) ?? null)
      : null;
    const nextCloserName = plan.nextCloserId
      ? (adminNameMap.get(plan.nextCloserId) ?? null)
      : null;

    const finalAccessState = getDoorAccessState({
      doorAccessType: plan.nextAccessType,
      doorPasscodeId:
        plan.nextAccessType === "passcode" ? target.doorPasscodeId : null,
      doorAccessMessage:
        plan.nextAccessType === "fingerprint" ? target.doorAccessMessage : null,
      doorTempCode:
        plan.nextAccessType === "temp_code" ? target.doorTempCode : null,
      doorOpenerAdminId: plan.nextOpenerId,
      doorOpenerExists: Boolean(plan.nextOpenerId),
    });

    return {
      updatedCount,
      doorAccessType: finalAccessState.type,
      doorAccessSet: finalAccessState.isSet,
      doorOpenerId: plan.nextAccessType === "opener" ? plan.nextOpenerId : null,
      doorOpenerName:
        plan.nextAccessType === "opener" ? nextOpenerName : null,
      doorCloserId: plan.nextCloserId,
      doorCloserName: nextCloserName,
    };
  });
}
