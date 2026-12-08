import { getCairoEpochMs } from "./date-utils.js";

export type DoorAccessType =
  | "fingerprint"
  | "passcode"
  | "temp_code"
  | "opener";

export type DoorAccessBadgeTone = "green" | "amber";

export interface DoorAccessBadgeDescriptor {
  tone: DoorAccessBadgeTone;
  primaryKey: string;
  primaryParams?: Record<string, string>;
  closerKey?: string;
  closerParams?: Record<string, string>;
  text: string;
}

export interface DoorAccessFields {
  doorAccessType?: string | null;
  doorPasscodeId?: string | null;
  doorAccessMessage?: string | null;
  doorTempCode?: string | null;
  doorOpenerId?: string | null;
  doorOpenerAdminId?: string | null;
  doorOpenerName?: string | null;
  doorOpenerExists?: boolean | null;
  doorCloserId?: string | null;
  doorCloserAdminId?: string | null;
  doorCloserName?: string | null;
  doorCloserExists?: boolean | null;
  door_access_type?: string | null;
  door_passcode_id?: string | null;
  door_access_message?: string | null;
  door_temp_code?: string | null;
  door_opener_id?: string | null;
  door_opener_admin_id?: string | null;
  door_opener_name?: string | null;
  door_opener_exists?: boolean | null;
  door_closer_id?: string | null;
  door_closer_admin_id?: string | null;
  door_closer_name?: string | null;
  door_closer_exists?: boolean | null;
  doorAccess?: {
    type?: string | null;
    passcodeId?: string | null;
    message?: string | null;
    tempCode?: string | null;
    openerId?: string | null;
    openerAdminId?: string | null;
    openerName?: string | null;
  } | null;
}

export interface DoorAccessState {
  isSet: boolean;
  type: DoorAccessType | null;
}

export interface DoorAccessDetail {
  type: DoorAccessType | null;
  passcodeId: string | null;
  message: string | null;
  tempCode: string | null;
  openerId?: string | null;
  openerName?: string | null;
}

export interface MemberDoorAccessDetail {
  type: DoorAccessType;
  message: string | null;
  code: string | null;
  tempCode: string | null;
  openerName?: string | null;
}

export const BADGE_ELIGIBLE_STATUSES = new Set(["approved", "ongoing"]);

export const MEMBER_HIDDEN_ACCESS_STATUSES = new Set([
  "cancelled",
  "rejected",
  "auto_rejected",
  "expired",
]);

function trimOrNull(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function resolveOpenerAndCloser(fields: DoorAccessFields | null | undefined): {
  openerId: string | null;
  openerName: string | null;
  openerExists: boolean;
  closerId: string | null;
  closerName: string | null;
} {
  if (!fields || typeof fields !== "object") {
    return {
      openerId: null,
      openerName: null,
      openerExists: false,
      closerId: null,
      closerName: null,
    };
  }
  const nested = fields.doorAccess;
  const rawOpenerId = trimOrNull(
    fields.doorOpenerAdminId ??
      fields.door_opener_admin_id ??
      fields.doorOpenerId ??
      fields.door_opener_id ??
      nested?.openerAdminId ??
      nested?.openerId ??
      null,
  );
  const rawOpenerName = trimOrNull(
    fields.doorOpenerName ??
      fields.door_opener_name ??
      nested?.openerName ??
      null,
  );
  const hasExplicitOpenerNameKey =
    "doorOpenerName" in fields ||
    "door_opener_name" in fields ||
    (nested != null && "openerName" in nested);
  const openerExistsFlag =
    fields.doorOpenerExists ?? fields.door_opener_exists;

  const openerExists =
    Boolean(rawOpenerId) &&
    openerExistsFlag !== false &&
    (!hasExplicitOpenerNameKey || Boolean(rawOpenerName));

  const rawCloserId = trimOrNull(
    fields.doorCloserAdminId ??
      fields.door_closer_admin_id ??
      fields.doorCloserId ??
      fields.door_closer_id ??
      null,
  );
  const rawCloserName = trimOrNull(
    fields.doorCloserName ?? fields.door_closer_name ?? null,
  );
  const hasExplicitCloserNameKey =
    "doorCloserName" in fields || "door_closer_name" in fields;
  const closerExistsFlag =
    fields.doorCloserExists ?? fields.door_closer_exists;

  const closerExists =
    Boolean(rawCloserId) &&
    closerExistsFlag !== false &&
    (!hasExplicitCloserNameKey || Boolean(rawCloserName));

  return {
    openerId: openerExists ? rawOpenerId : null,
    openerName: openerExists ? rawOpenerName : null,
    openerExists,
    closerId: closerExists ? rawCloserId : null,
    closerName: closerExists ? rawCloserName : null,
  };
}

function readDoorAccessTuple(fields: DoorAccessFields | null | undefined): {
  type: string | null;
  passcodeId: string | null;
  message: string | null;
  tempCode: string | null;
  openerId: string | null;
  openerName: string | null;
  openerExists: boolean;
  closerId: string | null;
  closerName: string | null;
} {
  if (!fields) {
    return {
      type: null,
      passcodeId: null,
      message: null,
      tempCode: null,
      openerId: null,
      openerName: null,
      openerExists: false,
      closerId: null,
      closerName: null,
    };
  }
  const nested = fields.doorAccess;
  const duty = resolveOpenerAndCloser(fields);
  return {
    type:
      fields.doorAccessType ??
      fields.door_access_type ??
      nested?.type ??
      null,
    passcodeId:
      fields.doorPasscodeId ??
      fields.door_passcode_id ??
      nested?.passcodeId ??
      null,
    message:
      fields.doorAccessMessage ??
      fields.door_access_message ??
      nested?.message ??
      null,
    tempCode:
      fields.doorTempCode ??
      fields.door_temp_code ??
      nested?.tempCode ??
      null,
    ...duty,
  };
}

export function getDoorAccessState(
  fields: DoorAccessFields | null | undefined,
): DoorAccessState {
  if (!fields) {
    return { isSet: false, type: null };
  }

  const {
    type: rawType,
    message,
    passcodeId,
    tempCode,
    openerId,
    openerExists,
  } = readDoorAccessTuple(fields);

  if (rawType === "fingerprint") {
    const msg = typeof message === "string" ? message.trim() : "";
    return msg.length > 0
      ? { isSet: true, type: "fingerprint" }
      : { isSet: false, type: null };
  }

  if (rawType === "passcode") {
    const id = typeof passcodeId === "string" ? passcodeId.trim() : "";
    return id.length > 0
      ? { isSet: true, type: "passcode" }
      : { isSet: false, type: null };
  }

  if (rawType === "temp_code") {
    const code = typeof tempCode === "string" ? tempCode.trim() : "";
    return code.length > 0
      ? { isSet: true, type: "temp_code" }
      : { isSet: false, type: null };
  }

  if (rawType === "opener") {
    return openerId && openerExists
      ? { isSet: true, type: "opener" }
      : { isSet: false, type: null };
  }

  return { isSet: false, type: null };
}

export function isAccessSet(
  reservation: DoorAccessFields | null | undefined,
): boolean {
  return getDoorAccessState(reservation).isSet;
}

export function getDoorAccessBadgeDescriptor(
  reservation:
    | (DoorAccessFields & {
        status?: string | null;
        doorAccessSet?: boolean | null;
      })
    | null
    | undefined,
): DoorAccessBadgeDescriptor | null {
  if (!reservation || !reservation.status) {
    return null;
  }
  if (!BADGE_ELIGIBLE_STATUSES.has(reservation.status)) {
    return null;
  }

  const rawType =
    reservation.doorAccessType ?? reservation.door_access_type ?? null;
  const state: DoorAccessState =
    typeof reservation.doorAccessSet === "boolean"
      ? reservation.doorAccessSet &&
        (rawType === "fingerprint" ||
          rawType === "passcode" ||
          rawType === "temp_code" ||
          rawType === "opener")
        ? { isSet: true, type: rawType }
        : { isSet: false, type: null }
      : getDoorAccessState(reservation);

  const { openerId, openerName, closerId, closerName } =
    resolveOpenerAndCloser(reservation);

  if (state.isSet && state.type === "opener") {
    const resolvedOpener = openerName || "";
    if (closerName) {
      const isSamePerson = Boolean(
        (openerId && closerId && openerId === closerId) ||
          (!openerId && !closerId && resolvedOpener && resolvedOpener === closerName),
      );
      if (isSamePerson) {
        return {
          tone: "green",
          primaryKey: "roomAccess.badge.opensAndCloses",
          primaryParams: { name: resolvedOpener || closerName },
          text: `Opens and closes: ${resolvedOpener || closerName}`,
        };
      }
      return {
        tone: "green",
        primaryKey: "roomAccess.badge.opensAndClosesDifferent",
        primaryParams: { opener: resolvedOpener, closer: closerName },
        text: `Opens: ${resolvedOpener} · Closes: ${closerName}`,
      };
    }
    return {
      tone: "green",
      primaryKey: "roomAccess.badge.opensOnly",
      primaryParams: { name: resolvedOpener },
      text: `Opens: ${resolvedOpener}`,
    };
  }

  const closerSuffixKey = closerName ? "roomAccess.badge.closesOnly" : undefined;
  const closerSuffixParams = closerName ? { name: closerName } : undefined;
  const closerText = closerName ? `Closes: ${closerName}` : null;

  if (!state.isSet) {
    return {
      tone: "amber",
      primaryKey: "roomAccess.badge.unset",
      closerKey: closerSuffixKey,
      closerParams: closerSuffixParams,
      text: closerText ? `No access set · ${closerText}` : "No access set",
    };
  }

  if (state.type === "fingerprint") {
    return {
      tone: "green",
      primaryKey: "roomAccess.badge.fingerprint",
      closerKey: closerSuffixKey,
      closerParams: closerSuffixParams,
      text: closerText
        ? `Access: Fingerprint · ${closerText}`
        : "Access: Fingerprint",
    };
  }

  if (state.type === "passcode") {
    return {
      tone: "green",
      primaryKey: "roomAccess.badge.passcode",
      closerKey: closerSuffixKey,
      closerParams: closerSuffixParams,
      text: closerText ? `Access: Code · ${closerText}` : "Access: Code",
    };
  }

  if (state.type === "temp_code") {
    return {
      tone: "green",
      primaryKey: "roomAccess.badge.tempCode",
      closerKey: closerSuffixKey,
      closerParams: closerSuffixParams,
      text: closerText
        ? `Access: Temp code · ${closerText}`
        : "Access: Temp code",
    };
  }

  return {
    tone: "amber",
    primaryKey: "roomAccess.badge.unset",
    closerKey: closerSuffixKey,
    closerParams: closerSuffixParams,
    text: closerText ? `No access set · ${closerText}` : "No access set",
  };
}

export function getDoorAccessBadgeLabel(
  reservation:
    | (DoorAccessFields & { status?: string | null })
    | null
    | undefined,
): string | null {
  return getDoorAccessBadgeDescriptor(reservation)?.text ?? null;
}

export function shouldHideMemberDoorAccess(
  status: string | null | undefined,
): boolean {
  if (!status) return false;
  return MEMBER_HIDDEN_ACCESS_STATUSES.has(status);
}

const DOOR_ACCESS_SECRET_KEYS = [
  "doorAccessType",
  "doorPasscodeId",
  "doorAccessMessage",
  "doorTempCode",
  "doorAccessCode",
  "door_access_type",
  "door_passcode_id",
  "door_access_message",
  "door_temp_code",
  "door_access_code",
  "doorPasscodeCode",
  "door_passcode_code",
  "doorAccess",
  "doorAccessSet",
  "door_access_set",
  "doorAccessState",
  "door_access_state",
] as const;

const DOOR_DUTY_KEYS = [
  "doorOpenerId",
  "doorOpenerAdminId",
  "doorOpenerName",
  "doorOpenerExists",
  "doorCloserId",
  "doorCloserAdminId",
  "doorCloserName",
  "doorCloserExists",
  "door_opener_id",
  "door_opener_admin_id",
  "door_opener_name",
  "door_opener_exists",
  "door_closer_id",
  "door_closer_admin_id",
  "door_closer_name",
  "door_closer_exists",
] as const;

/**
 * Strips sensitive/secret door-access fields (passcode ID, passcode numbers,
 * temp codes, fingerprint instructions, and summary wrappers).
 * Opener and closer IDs/names are NOT secret and are preserved here.
 */
export function stripDoorAccessFields<T>(row: T): T {
  if (!row || typeof row !== "object") {
    return row;
  }
  const copy: Record<string, unknown> = {
    ...(row as Record<string, unknown>),
  };
  for (const key of DOOR_ACCESS_SECRET_KEYS) {
    if (key in copy) {
      delete copy[key];
    }
  }
  return copy as T;
}

export function stripDoorDutyFields<T>(row: T): T {
  if (!row || typeof row !== "object") {
    return row;
  }
  const copy: Record<string, unknown> = {
    ...(row as Record<string, unknown>),
  };
  for (const key of DOOR_DUTY_KEYS) {
    if (key in copy) {
      delete copy[key];
    }
  }
  return copy as T;
}

export function sanitizeListRowWithDoorAccess<T extends Record<string, any>>(
  row: T,
  includeSummary: boolean,
  options?: { includeDutyPeople?: boolean },
): Record<string, any> {
  const accessState = getDoorAccessState(row);
  const duty = resolveOpenerAndCloser(row);
  const base = stripDoorAccessFields(row);
  const cleaned: Record<string, any> = stripDoorDutyFields(base);

  if (includeSummary) {
    cleaned.doorAccessType = accessState.type;
    cleaned.doorAccessSet = accessState.isSet;
  }

  if (options?.includeDutyPeople) {
    cleaned.doorOpenerId = duty.openerId;
    cleaned.doorOpenerName = duty.openerName;
    cleaned.doorCloserId = duty.closerId;
    cleaned.doorCloserName = duty.closerName;
  }

  return cleaned;
}

export interface MemberDetailRowInput extends DoorAccessFields {
  status?: string | null;
  doorPasscodeCode?: string | null;
  door_passcode_code?: string | null;
}

export function sanitizeMemberDetailWithDoorAccess<
  T extends MemberDetailRowInput & Record<string, any>,
>(row: T, isOwner: boolean): Record<string, any> {
  const cleaned: Record<string, any> = stripDoorDutyFields(
    stripDoorAccessFields(row),
  );

  if (!isOwner) {
    return cleaned;
  }

  const status = row.status ?? "";
  if (shouldHideMemberDoorAccess(status)) {
    return cleaned;
  }

  const tuple = readDoorAccessTuple(row);
  const state = getDoorAccessState(row);

  if (state.isSet && state.type) {
    const resolvedPasscode =
      row.doorPasscodeCode ?? row.door_passcode_code ?? null;

    if (state.type === "passcode" && !resolvedPasscode) {
      if (BADGE_ELIGIBLE_STATUSES.has(status)) {
        cleaned.doorAccessState = "preparing";
        cleaned.doorAccessType = null;
        cleaned.doorAccessSet = false;
      }
      return cleaned;
    }

    if (state.type === "opener" && !tuple.openerName) {
      if (BADGE_ELIGIBLE_STATUSES.has(status)) {
        cleaned.doorAccessState = "preparing";
        cleaned.doorAccessType = null;
        cleaned.doorAccessSet = false;
      }
      return cleaned;
    }

    cleaned.doorAccess = {
      type: state.type,
      message:
        state.type === "fingerprint" ? (tuple.message?.trim() ?? null) : null,
      code: state.type === "passcode" ? resolvedPasscode : null,
      tempCode:
        state.type === "temp_code" ? (tuple.tempCode?.trim() ?? null) : null,
      ...(state.type === "opener" ? { openerName: tuple.openerName } : {}),
    } satisfies MemberDoorAccessDetail;
    cleaned.doorAccessType = state.type;
    cleaned.doorAccessSet = true;
    cleaned.doorAccessState = "ready";
    return cleaned;
  }

  if (BADGE_ELIGIBLE_STATUSES.has(status)) {
    cleaned.doorAccessState = "preparing";
    cleaned.doorAccessType = null;
    cleaned.doorAccessSet = false;
  }

  return cleaned;
}

export interface MissingAccessReservationRow extends DoorAccessFields {
  status?: string | null;
  endTime?: Date | string | null;
  end_time?: Date | string | null;
  doorAccessSet?: boolean | null;
}

export function countsTowardMissingAccess(
  reservation: MissingAccessReservationRow | null | undefined,
  now: Date | number = new Date(),
): boolean {
  if (!reservation || !reservation.status) {
    return false;
  }
  if (!BADGE_ELIGIBLE_STATUSES.has(reservation.status)) {
    return false;
  }

  const endInput = reservation.endTime ?? reservation.end_time;
  const endMs = getCairoEpochMs(endInput);
  const nowMs = getCairoEpochMs(now);
  if (endMs === null || nowMs === null || endMs <= nowMs) {
    return false;
  }

  const accessConfigured =
    typeof reservation.doorAccessSet === "boolean"
      ? reservation.doorAccessSet
      : isAccessSet(reservation);

  return !accessConfigured;
}

export function countMissingAccessReservations(
  reservations: ReadonlyArray<MissingAccessReservationRow>,
  now: Date | number = new Date(),
): number {
  let count = 0;
  for (const row of reservations) {
    if (countsTowardMissingAccess(row, now)) {
      count += 1;
    }
  }
  return count;
}

export function isRoomServantAdminRouteAllowed(
  method: string,
  reqPath: string,
): boolean {
  const upperMethod = method.toUpperCase();
  if (upperMethod === "GET") {
    return (
      reqPath === "/reservations" ||
      (/^\/reservations\/[^/]+$/.test(reqPath) &&
        reqPath !== "/reservations/handover-sheet")
    );
  }
  if (upperMethod === "PUT") {
    return /^\/reservations\/[^/]+\/door-duty$/.test(reqPath);
  }
  return false;
}
