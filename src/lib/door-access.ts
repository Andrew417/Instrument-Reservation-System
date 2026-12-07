import { getCairoEpochMs } from "./date-utils.js";

export type DoorAccessType = "fingerprint" | "passcode" | "temp_code";

export type DoorAccessBadgeLabel =
  | "Access: Fingerprint"
  | "Access: Code"
  | "Access: Temp code"
  | "No access set";

export interface DoorAccessFields {
  doorAccessType?: string | null;
  doorPasscodeId?: string | null;
  doorAccessMessage?: string | null;
  doorTempCode?: string | null;
  door_access_type?: string | null;
  door_passcode_id?: string | null;
  door_access_message?: string | null;
  door_temp_code?: string | null;
  doorAccess?: {
    type?: string | null;
    passcodeId?: string | null;
    message?: string | null;
    tempCode?: string | null;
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
}

export interface MemberDoorAccessDetail {
  type: DoorAccessType;
  message: string | null;
  code: string | null;
  tempCode: string | null;
}

export const BADGE_ELIGIBLE_STATUSES = new Set(["approved", "ongoing"]);

export const MEMBER_HIDDEN_ACCESS_STATUSES = new Set([
  "cancelled",
  "rejected",
  "auto_rejected",
  "expired",
]);

function readDoorAccessTuple(fields: DoorAccessFields | null | undefined): {
  type: string | null;
  passcodeId: string | null;
  message: string | null;
  tempCode: string | null;
} {
  if (!fields) {
    return { type: null, passcodeId: null, message: null, tempCode: null };
  }
  const nested = fields.doorAccess;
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
  };
}

export function getDoorAccessState(
  fields: DoorAccessFields | null | undefined,
): DoorAccessState {
  if (!fields) {
    return { isSet: false, type: null };
  }

  const { type: rawType, message, passcodeId, tempCode } =
    readDoorAccessTuple(fields);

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

  return { isSet: false, type: null };
}

export function isAccessSet(
  reservation: DoorAccessFields | null | undefined,
): boolean {
  return getDoorAccessState(reservation).isSet;
}

export function getDoorAccessBadgeLabel(
  reservation:
    | (DoorAccessFields & { status?: string | null })
    | null
    | undefined,
): DoorAccessBadgeLabel | null {
  if (!reservation || !reservation.status) {
    return null;
  }
  if (!BADGE_ELIGIBLE_STATUSES.has(reservation.status)) {
    return null;
  }

  const state = getDoorAccessState(reservation);
  if (!state.isSet) {
    return "No access set";
  }
  if (state.type === "fingerprint") {
    return "Access: Fingerprint";
  }
  if (state.type === "passcode") {
    return "Access: Code";
  }
  if (state.type === "temp_code") {
    return "Access: Temp code";
  }
  return "No access set";
}

export function shouldHideMemberDoorAccess(
  status: string | null | undefined,
): boolean {
  if (!status) return false;
  return MEMBER_HIDDEN_ACCESS_STATUSES.has(status);
}

const DOOR_ACCESS_KEYS = [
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

export function stripDoorAccessFields<T>(row: T): T {
  if (!row || typeof row !== "object") {
    return row;
  }
  const copy: Record<string, unknown> = {
    ...(row as Record<string, unknown>),
  };
  for (const key of DOOR_ACCESS_KEYS) {
    if (key in copy) {
      delete copy[key];
    }
  }
  return copy as T;
}

export function sanitizeListRowWithDoorAccess<T extends Record<string, any>>(
  row: T,
  includeSummary: boolean,
): Record<string, any> {
  const accessState = getDoorAccessState(row);
  const cleaned: Record<string, any> = stripDoorAccessFields(row);
  if (includeSummary) {
    cleaned.doorAccessType = accessState.type;
    cleaned.doorAccessSet = accessState.isSet;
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
  const cleaned: Record<string, any> = stripDoorAccessFields(row);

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

    cleaned.doorAccess = {
      type: state.type,
      message: state.type === "fingerprint" ? (tuple.message?.trim() ?? null) : null,
      code: state.type === "passcode" ? resolvedPasscode : null,
      tempCode: state.type === "temp_code" ? (tuple.tempCode?.trim() ?? null) : null,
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
