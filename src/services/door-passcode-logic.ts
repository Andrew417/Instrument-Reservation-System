import crypto from "crypto";
import { db, type DatabaseExecutor } from "../db/index.js";
import { doorPasscodes } from "../db/schema.js";
import { getCairoEpochMs } from "../lib/date-utils.js";

export const MAX_DOOR_PASSCODE_SLOTS = 10;
export const MIN_PASSCODE_LENGTH = 6;
export const MAX_PASSCODE_LENGTH = 12;
export const DEFAULT_PASSCODE_LENGTH = 6;
export const PASSCODE_LENGTH = DEFAULT_PASSCODE_LENGTH;
export const STALE_GRACE_MINUTES = 30;
const MAX_GENERATION_ATTEMPTS = 50;
const MAX_TRANSACTION_RETRIES = 3;

const FINISHED_RESERVATION_STATUSES = new Set([
  "completed",
  "cancelled",
  "rejected",
  "auto_rejected",
  "expired",
]);

export class PasscodeValidationError extends Error {
  public readonly status = 400;

  constructor(message: string) {
    super(message);
    this.name = "PasscodeValidationError";
  }
}

export class AllSlotsUsedError extends Error {
  public readonly code = "ALL_SLOTS_USED";
  public readonly status = 409;

  constructor(message = "All 10 passcode slots are already in use.") {
    super(message);
    this.name = "AllSlotsUsedError";
  }
}

export interface StaleCheckReservation {
  status: string;
  endTime: Date | string;
}

export function validatePasscodeLength(rawLength: unknown): number {
  if (rawLength === undefined || rawLength === null || rawLength === "") {
    return DEFAULT_PASSCODE_LENGTH;
  }
  const parsed =
    typeof rawLength === "number"
      ? rawLength
      : typeof rawLength === "string" && /^\d+$/.test(rawLength.trim())
        ? Number(rawLength.trim())
        : NaN;

  if (
    !Number.isInteger(parsed) ||
    parsed < MIN_PASSCODE_LENGTH ||
    parsed > MAX_PASSCODE_LENGTH
  ) {
    throw new PasscodeValidationError(
      `Passcode length must be an integer between ${MIN_PASSCODE_LENGTH} and ${MAX_PASSCODE_LENGTH}.`,
    );
  }
  return parsed;
}

export function generatePasscodeCode(
  length: number = DEFAULT_PASSCODE_LENGTH,
): string {
  const validLength = validatePasscodeLength(length);
  let out = "";
  for (let i = 0; i < validLength; i++) {
    out += String(crypto.randomInt(0, 10));
  }
  return out;
}

export function generateSixDigitCode(): string {
  return generatePasscodeCode(DEFAULT_PASSCODE_LENGTH);
}

export function isWeakCode(code: string, expectedLength?: number): boolean {
  if (typeof code !== "string") {
    return true;
  }
  if (!/^[0-9]{6,12}$/.test(code)) {
    return true;
  }
  if (expectedLength !== undefined && code.length !== expectedLength) {
    return true;
  }

  const digits = Array.from(code, Number);
  if (new Set(digits).size === 1) {
    return true;
  }

  let strictlyAscending = true;
  let strictlyDescending = true;

  for (let i = 1; i < digits.length; i++) {
    const diff = digits[i] - digits[i - 1];
    if (diff !== 1) strictlyAscending = false;
    if (diff !== -1) strictlyDescending = false;
  }

  return strictlyAscending || strictlyDescending;
}

export function getLowestFreeSlot(takenSlots: number[]): number | null {
  const taken = new Set(takenSlots);
  for (let slot = 1; slot <= MAX_DOOR_PASSCODE_SLOTS; slot++) {
    if (!taken.has(slot)) {
      return slot;
    }
  }
  return null;
}

export function isPasscodeStale(
  linkedReservations: ReadonlyArray<StaleCheckReservation>,
  now: Date = new Date(),
): boolean {
  if (linkedReservations.length === 0) {
    return false;
  }

  const nowMs = getCairoEpochMs(now);
  if (nowMs === null) {
    return false;
  }
  const graceMs = STALE_GRACE_MINUTES * 60 * 1000;

  return linkedReservations.every((reservation) => {
    if (FINISHED_RESERVATION_STATUSES.has(reservation.status)) {
      return true;
    }
    const endMs = getCairoEpochMs(reservation.endTime);
    if (endMs === null) {
      return false;
    }
    return nowMs > endMs + graceMs;
  });
}

function isUniqueViolationError(error: unknown): boolean {
  const errObj = error as { code?: string; cause?: { code?: string } } | null;
  return errObj?.code === "23505" || errObj?.cause?.code === "23505";
}

export async function createPasscode(
  executor: DatabaseExecutor = db,
  length: number = DEFAULT_PASSCODE_LENGTH,
) {
  const targetLength = validatePasscodeLength(length);

  for (let attempt = 0; attempt <= MAX_TRANSACTION_RETRIES; attempt++) {
    try {
      return await executor.transaction(async (tx) => {
        const existing = await tx
          .select({
            slotNumber: doorPasscodes.slotNumber,
            code: doorPasscodes.code,
          })
          .from(doorPasscodes);

        const slotNumber = getLowestFreeSlot(
          existing.map((row) => row.slotNumber),
        );
        if (slotNumber === null) {
          throw new AllSlotsUsedError();
        }

        const existingCodes = new Set(existing.map((row) => row.code));
        let generatedCode: string | null = null;

        for (let i = 0; i < MAX_GENERATION_ATTEMPTS; i++) {
          const candidate = generatePasscodeCode(targetLength);
          if (
            !isWeakCode(candidate, targetLength) &&
            !existingCodes.has(candidate)
          ) {
            generatedCode = candidate;
            break;
          }
        }

        if (!generatedCode) {
          throw new Error(
            "Unable to generate a unique non-weak passcode after maximum attempts.",
          );
        }

        const [created] = await tx
          .insert(doorPasscodes)
          .values({
            slotNumber,
            code: generatedCode,
            label: null,
            confirmedOnLock: false,
          })
          .returning();

        return created;
      });
    } catch (error) {
      if (isUniqueViolationError(error) && attempt < MAX_TRANSACTION_RETRIES) {
        continue;
      }
      throw error;
    }
  }

  throw new Error("Failed to create door passcode after retries.");
}
