import { and, eq, inArray, sql } from "drizzle-orm";
import { db, type DatabaseExecutor } from "../db/index.js";
import { doorPasscodes, reservations } from "../db/schema.js";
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

export const MAX_FINGERPRINT_MESSAGE_LENGTH = 300;
export const MAX_TEMP_CODE_LENGTH = 32;
export const TEMP_CODE_REGEX = /^[0-9]{1,32}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type DoorAccessScope = "single" | "series";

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

export class DoorAccessValidationError extends Error {
  public readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "DoorAccessValidationError";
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
    rawType !== "temp_code"
  ) {
    throw new DoorAccessValidationError(
      "Access type must be 'fingerprint', 'passcode', 'temp_code', or null.",
    );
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

export function isReservationDoorAccessEditable(
  status: string,
  accessType?: DoorAccessType | null,
): boolean {
  if (accessType === "temp_code") {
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

  if (!isRoomServant) {
    cleaned.doorAccess = {
      type: (accessFields?.doorAccessType ??
        accessFields?.door_access_type ??
        null) as DoorAccessType | null,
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
    } satisfies DoorAccessDetail;
  }

  return cleaned;
}

export async function setReservationDoorAccess(
  reservationId: string,
  validated: ValidatedDoorAccessPayload,
  executor: DatabaseExecutor = db,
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

    const updateValues = {
      doorAccessType: validated.type,
      doorAccessMessage: validated.message,
      doorPasscodeId: validated.passcodeId,
      doorTempCode: validated.tempCode,
    };

    let updatedCount = 0;

    if (validated.scope === "series" && target.seriesId) {
      const seriesEligibleStatuses = ["pending", "approved", "ongoing"];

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
      },
    };
  });
}
