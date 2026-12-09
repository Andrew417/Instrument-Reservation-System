import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  parsePasscodeLength,
  normalizePasscodeLabel,
  isAllSameDigit,
  isStrictlySequential,
  isValidDoorPasscodeCandidate,
  findLowestAvailableSlot,
  generateDoorPasscode,
  validateCustomDoorPasscode,
  DoorPasscodeValidationError,
  STALE_PASSCODE_DAYS,
  isDoorPasscodeStale,
  doesPasscodeLabelMatchReservation,
  sortConfirmedPasscodesForReservation,
} from "../src/services/door-passcode-logic.js";

describe("door-passcode-logic", () => {
  it("accepts length 6 and length 12 and defaults omitted length to 6", () => {
    assert.equal(parsePasscodeLength(undefined), 6);
    assert.equal(parsePasscodeLength(null), 6);
    assert.equal(parsePasscodeLength(6), 6);
    assert.equal(parsePasscodeLength(12), 12);

    const code6 = generateDoorPasscode(6, new Set());
    assert.match(code6, /^\d{6}$/);

    const code12 = generateDoorPasscode(12, new Set());
    assert.match(code12, /^\d{12}$/);
  });

  it("rejects length 5 and length 13", () => {
    assert.throws(
      () => parsePasscodeLength(5),
      (err: unknown) =>
        err instanceof DoorPasscodeValidationError && err.status === 400,
    );
    assert.throws(
      () => parsePasscodeLength(13),
      (err: unknown) =>
        err instanceof DoorPasscodeValidationError && err.status === 400,
    );
    assert.throws(
      () => generateDoorPasscode(5, new Set()),
      DoorPasscodeValidationError,
    );
    assert.throws(
      () => generateDoorPasscode(13, new Set()),
      DoorPasscodeValidationError,
    );
  });

  it("rejects repeated-digit, ascending, and descending sequences", () => {
    assert.equal(isAllSameDigit("777777"), true);
    assert.equal(isAllSameDigit("000000000000"), true);
    assert.equal(isAllSameDigit("777778"), false);

    assert.equal(isStrictlySequential("123456"), true);
    assert.equal(isStrictlySequential("012345"), true);
    assert.equal(isStrictlySequential("654321"), true);
    assert.equal(isStrictlySequential("987654321"), true);
    assert.equal(isStrictlySequential("135792"), false);

    assert.equal(isValidDoorPasscodeCandidate("444444", new Set()), false);
    assert.equal(isValidDoorPasscodeCandidate("123456", new Set()), false);
    assert.equal(isValidDoorPasscodeCandidate("654321", new Set()), false);

    const sequence = ["111111", "123456", "654321", "482917"];
    let idx = 0;
    const picked = generateDoorPasscode(6, new Set(), () => sequence[idx++]);
    assert.equal(picked, "482917");
    assert.equal(idx, 4);
  });

  it("rejects duplicate codes already in the table and fails after 20 exhausted attempts", () => {
    const existing = new Set(["482917", "903152"]);
    assert.equal(isValidDoorPasscodeCandidate("482917", existing), false);
    assert.equal(isValidDoorPasscodeCandidate("519204", existing), true);

    let attempts = 0;
    assert.throws(
      () =>
        generateDoorPasscode(6, existing, () => {
          attempts++;
          return "482917";
        }),
      (err: unknown) =>
        err instanceof DoorPasscodeValidationError && err.status === 500,
    );
    assert.equal(attempts, 20);
  });

  it("picks the lowest missing slot number from 1 to 10", () => {
    assert.equal(findLowestAvailableSlot([]), 1);
    assert.equal(findLowestAvailableSlot([1, 2, 4, 5]), 3);
    assert.equal(findLowestAvailableSlot([2, 3, 4, 5, 6, 7, 8, 9, 10]), 1);
    assert.equal(findLowestAvailableSlot([1, 2, 3, 4, 5, 6, 7, 8, 9]), 10);
  });

  it("returns null when all 10 slots are taken", () => {
    assert.equal(
      findLowestAvailableSlot([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]),
      null,
    );
  });

  it("normalizes and validates labels up to 80 characters", () => {
    assert.equal(normalizePasscodeLabel(undefined), null);
    assert.equal(normalizePasscodeLabel(null), null);
    assert.equal(normalizePasscodeLabel("   "), null);
    assert.equal(normalizePasscodeLabel("  John Doe  "), "John Doe");
    assert.equal(normalizePasscodeLabel("a".repeat(80)), "a".repeat(80));
    assert.throws(
      () => normalizePasscodeLabel("a".repeat(81)),
      DoorPasscodeValidationError,
    );
  });

  it("accepts valid 6 to 12 digit custom codes and trims whitespace", () => {
    assert.equal(validateCustomDoorPasscode("246810", new Set()), "246810");
    assert.equal(
      validateCustomDoorPasscode("  123456789012  ", new Set()),
      "123456789012",
    );
  });

  it("rejects invalid or duplicate custom codes", () => {
    for (const bad of ["", "12345", "1234567890123", "12345a", "12 3456"]) {
      assert.throws(
        () => validateCustomDoorPasscode(bad, new Set()),
        (err: unknown) =>
          err instanceof DoorPasscodeValidationError && err.status === 400,
      );
    }

    assert.throws(
      () => validateCustomDoorPasscode(123456, new Set()),
      (err: unknown) =>
        err instanceof DoorPasscodeValidationError && err.status === 400,
    );

    assert.throws(
      () => validateCustomDoorPasscode("246810", new Set(["246810"])),
      (err: unknown) =>
        err instanceof DoorPasscodeValidationError && err.status === 409,
    );
  });

  it("evaluates passcode staleness based on active reservations and 30-day inactivity", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const msPerDay = 24 * 60 * 60 * 1000;
    const oldCreated = new Date(now.getTime() - (STALE_PASSCODE_DAYS + 5) * msPerDay);
    const recentCreated = new Date(now.getTime() - 10 * msPerDay);
    const recentEnded = new Date(now.getTime() - 5 * msPerDay);
    const oldEnded = new Date(now.getTime() - (STALE_PASSCODE_DAYS + 2) * msPerDay);

    assert.equal(
      isDoorPasscodeStale(
        { createdAt: oldCreated, hasActiveOrUpcomingReservation: true },
        now,
      ),
      false,
    );
    assert.equal(
      isDoorPasscodeStale(
        { createdAt: recentCreated, hasActiveOrUpcomingReservation: false },
        now,
      ),
      false,
    );
    assert.equal(
      isDoorPasscodeStale(
        {
          createdAt: oldCreated,
          hasActiveOrUpcomingReservation: false,
          latestReservationEndedAt: recentEnded,
        },
        now,
      ),
      false,
    );
    assert.equal(
      isDoorPasscodeStale(
        {
          createdAt: oldCreated,
          hasActiveOrUpcomingReservation: false,
          latestReservationEndedAt: oldEnded,
        },
        now,
      ),
      true,
    );
    assert.equal(
      isDoorPasscodeStale(
        { createdAt: oldCreated, hasActiveOrUpcomingReservation: false },
        now,
      ),
      true,
    );
  });

  it("matches passcode labels case-insensitively and exactly against owner or musician name", () => {
    assert.equal(
      doesPasscodeLabelMatchReservation("  Vero Magdy ", "vero magdy", "John"),
      true,
    );
    assert.equal(
      doesPasscodeLabelMatchReservation("john smith", "Mina", "John Smith"),
      true,
    );
    assert.equal(
      doesPasscodeLabelMatchReservation("Vero", "Vero Magdy", "John"),
      false,
    );
    assert.equal(
      doesPasscodeLabelMatchReservation(null, "Vero Magdy", "John"),
      false,
    );
  });

  it("filters to confirmed codes and sorts exact owner/musician matches first by slotNumber", () => {
    const sorted = sortConfirmedPasscodesForReservation(
      [
        { id: "1", slotNumber: 1, label: "Alice", confirmedOnLock: true },
        { id: "2", slotNumber: 2, label: "Vero Magdy", confirmedOnLock: false },
        { id: "3", slotNumber: 4, label: "John Doe", confirmedOnLock: true },
        { id: "4", slotNumber: 3, label: "vero magdy", confirmedOnLock: true },
        { id: "5", slotNumber: 2, label: "Bob", confirmedOnLock: true },
      ],
      "Vero Magdy",
      "John Doe",
    );

    assert.deepEqual(
      sorted.map((s) => ({
        slotNumber: s.slotNumber,
        isNameMatch: s.isNameMatch,
      })),
      [
        { slotNumber: 3, isNameMatch: true },
        { slotNumber: 4, isNameMatch: true },
        { slotNumber: 1, isNameMatch: false },
        { slotNumber: 2, isNameMatch: false },
      ],
    );
  });
});

