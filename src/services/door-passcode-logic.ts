import crypto from "node:crypto";

export const MIN_DOOR_PASSCODE_LENGTH = 6;
export const MAX_DOOR_PASSCODE_LENGTH = 12;
export const DEFAULT_DOOR_PASSCODE_LENGTH = 6;
export const MAX_DOOR_PASSCODE_SLOTS = 10;
export const MAX_DOOR_PASSCODE_LABEL_LENGTH = 80;
export const MAX_GENERATION_ATTEMPTS = 20;

export class DoorPasscodeValidationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "DoorPasscodeValidationError";
    this.status = status;
  }
}

export function parsePasscodeLength(rawLength: unknown): number {
  if (rawLength === undefined || rawLength === null || rawLength === "") {
    return DEFAULT_DOOR_PASSCODE_LENGTH;
  }
  const num =
    typeof rawLength === "number"
      ? rawLength
      : typeof rawLength === "string" && rawLength.trim() !== ""
        ? Number(rawLength)
        : NaN;

  if (
    !Number.isInteger(num) ||
    num < MIN_DOOR_PASSCODE_LENGTH ||
    num > MAX_DOOR_PASSCODE_LENGTH
  ) {
    throw new DoorPasscodeValidationError(
      `Passcode length must be an integer between ${MIN_DOOR_PASSCODE_LENGTH} and ${MAX_DOOR_PASSCODE_LENGTH}.`,
      400,
    );
  }
  return num;
}

export function normalizePasscodeLabel(rawLabel: unknown): string | null {
  if (rawLabel === undefined || rawLabel === null) {
    return null;
  }
  if (typeof rawLabel !== "string") {
    throw new DoorPasscodeValidationError("Label must be text.", 400);
  }
  const trimmed = rawLabel.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > MAX_DOOR_PASSCODE_LABEL_LENGTH) {
    throw new DoorPasscodeValidationError(
      `Label must be ${MAX_DOOR_PASSCODE_LABEL_LENGTH} characters or fewer.`,
      400,
    );
  }
  return trimmed;
}

export function isAllSameDigit(code: string): boolean {
  if (code.length === 0) return false;
  const first = code[0];
  for (let i = 1; i < code.length; i++) {
    if (code[i] !== first) return false;
  }
  return true;
}

export function isStrictlySequential(code: string): boolean {
  if (code.length < 2) return false;
  let ascending = true;
  let descending = true;
  for (let i = 1; i < code.length; i++) {
    const diff = Number(code[i]) - Number(code[i - 1]);
    if (diff !== 1) ascending = false;
    if (diff !== -1) descending = false;
    if (!ascending && !descending) return false;
  }
  return ascending || descending;
}

export function isValidDoorPasscodeCandidate(
  code: string,
  existingCodes: ReadonlySet<string>,
): boolean {
  if (!/^\d{6,12}$/.test(code)) return false;
  if (isAllSameDigit(code)) return false;
  if (isStrictlySequential(code)) return false;
  if (existingCodes.has(code)) return false;
  return true;
}

export function findLowestAvailableSlot(
  usedSlots: Iterable<number>,
): number | null {
  const taken = new Set<number>();
  for (const s of usedSlots) {
    taken.add(s);
  }
  for (let slot = 1; slot <= MAX_DOOR_PASSCODE_SLOTS; slot++) {
    if (!taken.has(slot)) {
      return slot;
    }
  }
  return null;
}

export function validateCustomDoorPasscode(
  rawCode: unknown,
  existingCodes: ReadonlySet<string>,
): string {
  if (typeof rawCode !== "string") {
    throw new DoorPasscodeValidationError(
      `Passcode must be ${MIN_DOOR_PASSCODE_LENGTH} to ${MAX_DOOR_PASSCODE_LENGTH} digits.`,
      400,
    );
  }
  const trimmed = rawCode.trim();
  if (!/^\d{6,12}$/.test(trimmed)) {
    throw new DoorPasscodeValidationError(
      `Passcode must be ${MIN_DOOR_PASSCODE_LENGTH} to ${MAX_DOOR_PASSCODE_LENGTH} digits only.`,
      400,
    );
  }
  if (existingCodes.has(trimmed)) {
    throw new DoorPasscodeValidationError(
      "This passcode already exists in another slot.",
      409,
    );
  }
  return trimmed;
}

export function generateDoorPasscode(
  rawLength: unknown,
  existingCodes: ReadonlySet<string>,
  generateCandidate?: (length: number) => string,
  maxAttempts: number = MAX_GENERATION_ATTEMPTS,
): string {
  const length = parsePasscodeLength(rawLength);
  const makeCandidate =
    generateCandidate ||
    ((len: number) => {
      let result = "";
      for (let i = 0; i < len; i++) {
        result += String(crypto.randomInt(0, 10));
      }
      return result;
    });

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = makeCandidate(length);
    if (isValidDoorPasscodeCandidate(candidate, existingCodes)) {
      return candidate;
    }
  }

  throw new DoorPasscodeValidationError(
    `Could not generate an eligible unique passcode after ${maxAttempts} attempts. Please try again.`,
    500,
  );
}

export const STALE_PASSCODE_DAYS = 30;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface DoorPasscodeStalenessInput {
  createdAt: Date | string;
  hasActiveOrUpcomingReservation: boolean;
  latestReservationEndedAt?: Date | string | null;
}

export function isDoorPasscodeStale(
  input: DoorPasscodeStalenessInput,
  now: Date = new Date(),
): boolean {
  if (input.hasActiveOrUpcomingReservation) {
    return false;
  }

  const createdMs = new Date(input.createdAt).getTime();
  if (!Number.isFinite(createdMs)) {
    return false;
  }

  let lastActivityMs = createdMs;
  if (input.latestReservationEndedAt) {
    const endedMs = new Date(input.latestReservationEndedAt).getTime();
    if (Number.isFinite(endedMs) && endedMs > lastActivityMs) {
      lastActivityMs = endedMs;
    }
  }

  return now.getTime() - lastActivityMs > STALE_PASSCODE_DAYS * MS_PER_DAY;
}

export {
  doesPasscodeLabelMatchReservation,
  sortConfirmedPasscodesForReservation,
  type SortableDoorPasscode,
} from "../lib/door-passcode-helpers.js";

