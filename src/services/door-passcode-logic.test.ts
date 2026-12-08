import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import {
  AllSlotsUsedError,
  createPasscode,
  generatePasscodeCode,
  generateSixDigitCode,
  getLowestFreeSlot,
  isPasscodeStale,
  isWeakCode,
  PasscodeValidationError,
  validatePasscodeLength,
} from "./door-passcode-logic.js";

describe("door-passcode-logic", () => {
  it("validatePasscodeLength defaults to 6 and accepts 6..12 integers only", () => {
    assert.equal(validatePasscodeLength(undefined), 6);
    assert.equal(validatePasscodeLength(null), 6);
    assert.equal(validatePasscodeLength(""), 6);
    assert.equal(validatePasscodeLength(6), 6);
    assert.equal(validatePasscodeLength(12), 12);
    assert.equal(validatePasscodeLength("9"), 9);

    for (const invalid of [5, 13, 6.5, "abc", "-6"]) {
      assert.throws(
        () => validatePasscodeLength(invalid),
        PasscodeValidationError,
      );
    }
  });

  it("generatePasscodeCode produces digit strings for lengths 6 through 12", () => {
    for (let len = 6; len <= 12; len++) {
      const code = generatePasscodeCode(len);
      assert.equal(code.length, len);
      assert.match(code, /^[0-9]+$/);
    }

    for (let i = 0; i < 20; i++) {
      const code = generateSixDigitCode();
      assert.match(code, /^[0-9]{6}$/);
    }
  });

  it("isWeakCode rejects repeated digits and strictly ascending/descending sequences across 6..12 digits", () => {
    assert.equal(isWeakCode("111111"), true);
    assert.equal(isWeakCode("000000"), true);
    assert.equal(isWeakCode("999999999999"), true);

    assert.equal(isWeakCode("012345"), true);
    assert.equal(isWeakCode("123456"), true);
    assert.equal(isWeakCode("0123456789"), true);

    assert.equal(isWeakCode("654321"), true);
    assert.equal(isWeakCode("9876543210"), true);
    assert.equal(isWeakCode("543210"), true);

    assert.equal(isWeakCode("12345"), true);
    assert.equal(isWeakCode("1234567890123"), true);
    assert.equal(isWeakCode("12345a"), true);
    assert.equal(isWeakCode("482910", 8), true);

    assert.equal(isWeakCode("482910"), false);
    assert.equal(isWeakCode("112233"), false);
    assert.equal(isWeakCode("04928173", 8), false);
    assert.equal(isWeakCode("482910384712", 12), false);
  });

  it("getLowestFreeSlot finds lowest gap or null when full", () => {
    assert.equal(getLowestFreeSlot([]), 1);
    assert.equal(getLowestFreeSlot([1, 2, 4, 5]), 3);
    assert.equal(getLowestFreeSlot([2, 3, 4]), 1);
    assert.equal(getLowestFreeSlot([1, 2, 3, 4, 5, 6, 7, 8, 9]), 10);
    assert.equal(getLowestFreeSlot([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), null);
  });

  it("isPasscodeStale handles zero linked, mixed, finished statuses, and Cairo end+30m boundary", () => {
    // 2026-12-04T12:00:00.000Z === 2026-12-04 14:00:00 Africa/Cairo (UTC+2)
    const now = new Date("2026-12-04T12:00:00.000Z");

    // Zero linked reservations -> free, not stale
    assert.equal(isPasscodeStale([], now), false);

    // All finished by status -> stale
    assert.equal(
      isPasscodeStale(
        [
          { status: "completed", endTime: "2026-12-05T14:00:00.000Z" },
          { status: "cancelled", endTime: "2026-12-06T14:00:00.000Z" },
          { status: "rejected", endTime: "2026-12-07T14:00:00.000Z" },
          { status: "auto_rejected", endTime: "2026-12-08T14:00:00.000Z" },
          { status: "expired", endTime: "2026-12-09T14:00:00.000Z" },
        ],
        now,
      ),
      true,
    );

    // Mixed: one finished, one approved in future -> in use, not stale
    assert.equal(
      isPasscodeStale(
        [
          { status: "completed", endTime: "2026-12-01T10:00:00.000Z" },
          { status: "approved", endTime: "2026-12-04T15:00:00.000Z" },
        ],
        now,
      ),
      false,
    );

    // Exact Cairo boundary: 13:30:00 Cairo + 30m === 14:00:00 Cairo === now -> not stale yet
    assert.equal(
      isPasscodeStale(
        [{ status: "pending", endTime: "2026-12-04 13:30:00" }],
        now,
      ),
      false,
    );
    assert.equal(
      isPasscodeStale(
        [{ status: "ongoing", endTime: "2026-12-04T11:30:00.000Z" }],
        now,
      ),
      false,
    );

    // 1 second past Cairo end + 30m boundary: 13:29:59 Cairo + 30m = 13:59:59 Cairo < 14:00:00 -> stale
    assert.equal(
      isPasscodeStale(
        [{ status: "approved", endTime: "2026-12-04 13:29:59" }],
        now,
      ),
      true,
    );
    assert.equal(
      isPasscodeStale(
        [{ status: "approved", endTime: "2026-12-04T11:29:59.000Z" }],
        now,
      ),
      true,
    );
  });

  it("isPasscodeStale treats last reservation ended >30m ago as stale and ended 29m ago as not stale in Cairo time", () => {
    // 2026-12-06 16:00:00 Africa/Cairo (UTC+2) -> 14:00:00Z
    const now = new Date("2026-12-06T14:00:00.000Z");

    // Ended 29 minutes ago (15:31 Cairo) -> within 30m grace, not stale
    assert.equal(
      isPasscodeStale(
        [{ status: "approved", endTime: "2026-12-06 15:31:00" }],
        now,
      ),
      false,
    );

    // Ended exactly 30 minutes ago (15:30 Cairo) -> still active at boundary, not stale
    assert.equal(
      isPasscodeStale(
        [{ status: "approved", endTime: "2026-12-06 15:30:00" }],
        now,
      ),
      false,
    );

    // Ended 30m 01s / 31m ago (15:29 Cairo) -> stale
    assert.equal(
      isPasscodeStale(
        [{ status: "approved", endTime: "2026-12-06 15:29:00" }],
        now,
      ),
      true,
    );
  });

  it("isPasscodeStale treats passcode with zero linked reservations as free (not stale)", () => {
    assert.equal(isPasscodeStale([], new Date("2026-12-06T14:00:00.000Z")), false);
  });

  it("isPasscodeStale treats passcode with one upcoming linked reservation as in use (not stale)", () => {
    const now = new Date("2026-12-06T14:00:00.000Z");
    assert.equal(
      isPasscodeStale(
        [{ status: "approved", endTime: "2026-12-06 18:00:00" }],
        now,
      ),
      false,
    );
  });

  it("createPasscode generates length 6 and length 12 codes and assigns lowest missing slot", async () => {
    const buildMockDb = (existingRows: Array<{ slotNumber: number; code: string }>) =>
      ({
        transaction: async (cb: (tx: any) => Promise<any>) => {
          const tx = {
            select: () => ({
              from: async () => existingRows,
            }),
            insert: () => ({
              values: (vals: any) => ({
                returning: async () => [{ id: "pc-new", ...vals }],
              }),
            }),
          };
          return await cb(tx);
        },
      }) as any;

    const created6 = await createPasscode(
      buildMockDb([
        { slotNumber: 1, code: "294810" },
        { slotNumber: 3, code: "738291" },
      ]),
      6,
    );
    assert.equal(created6.slotNumber, 2);
    assert.equal(created6.code.length, 6);
    assert.equal(isWeakCode(created6.code, 6), false);

    const created12 = await createPasscode(
      buildMockDb([
        { slotNumber: 1, code: "294810" },
        { slotNumber: 2, code: "738291" },
      ]),
      12,
    );
    assert.equal(created12.slotNumber, 3);
    assert.equal(created12.code.length, 12);
    assert.equal(isWeakCode(created12.code, 12), false);
  });

  it("createPasscode skips repeated digits, ascending, descending, and duplicate codes", async () => {
    // Feed digit stream:
    // 1) "777777" (repeated)
    // 2) "123456" (ascending)
    // 3) "654321" (descending)
    // 4) "839201" (already in existing)
    // 5) "492817" (valid non-weak unique)
    const sequence = [
      7, 7, 7, 7, 7, 7,
      1, 2, 3, 4, 5, 6,
      6, 5, 4, 3, 2, 1,
      8, 3, 9, 2, 0, 1,
      4, 9, 2, 8, 1, 7,
    ];
    let idx = 0;
    const randomMock = mock.method(crypto, "randomInt", () => {
      const val = sequence[idx] ?? 0;
      idx += 1;
      return val;
    });

    try {
      const mockDb = {
        transaction: async (cb: (tx: any) => Promise<any>) => {
          const tx = {
            select: () => ({
              from: async () => [{ slotNumber: 1, code: "839201" }],
            }),
            insert: () => ({
              values: (vals: any) => ({
                returning: async () => [{ id: "pc-safe", ...vals }],
              }),
            }),
          };
          return await cb(tx);
        },
      } as any;

      const created = await createPasscode(mockDb, 6);
      assert.equal(created.slotNumber, 2);
      assert.equal(created.code, "492817");
    } finally {
      randomMock.mock.restore();
    }
  });

  it("createPasscode throws AllSlotsUsedError with clear message when all 10 slots exist", async () => {
    const fullSlots = Array.from({ length: 10 }, (_, idx) => ({
      slotNumber: idx + 1,
      code: String(482910 + idx),
    }));
    const mockDb = {
      transaction: async (cb: (tx: any) => Promise<any>) => {
        const tx = {
          select: () => ({
            from: async () => fullSlots,
          }),
        };
        return await cb(tx);
      },
    } as any;

    await assert.rejects(
      () => createPasscode(mockDb, 6),
      (err: unknown) =>
        err instanceof AllSlotsUsedError &&
        err.status === 409 &&
        err.message.includes("All 10 passcode slots"),
    );
  });
});
