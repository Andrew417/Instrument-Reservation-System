import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DoorAccessConflictError,
  DoorAccessForbiddenError,
  DoorAccessNotFoundError,
  DoorAccessValidationError,
  isReservationDoorAccessEditable,
  planDoorDutyMutation,
  sanitizeAdminDetailWithDoorAccess,
  setReservationDoorAccess,
  validateDoorAccessInput,
  validateDoorDutyInput,
} from "./door-access-logic.js";

describe("door-access-logic", () => {
  it("validateDoorAccessInput validates all access types, 1-32 digit temp codes, and clears cleanly", () => {
    assert.deepEqual(validateDoorAccessInput({ type: null }), {
      type: null,
      message: null,
      passcodeId: null,
      tempCode: null,
      scope: "single",
    });

    assert.deepEqual(
      validateDoorAccessInput({
        type: "fingerprint",
        message: "  Mina enrolled on door lock  ",
        scope: "series",
      }),
      {
        type: "fingerprint",
        message: "Mina enrolled on door lock",
        passcodeId: null,
        tempCode: null,
        scope: "series",
      },
    );

    assert.deepEqual(
      validateDoorAccessInput({
        type: "passcode",
        passcodeId: "11111111-1111-4111-8111-111111111111",
      }),
      {
        type: "passcode",
        message: null,
        passcodeId: "11111111-1111-4111-8111-111111111111",
        tempCode: null,
        scope: "single",
      },
    );

    assert.deepEqual(
      validateDoorAccessInput({
        type: "temp_code",
        tempCode: " 482910 ",
      }),
      {
        type: "temp_code",
        message: null,
        passcodeId: null,
        tempCode: "482910",
        scope: "single",
      },
    );

    assert.deepEqual(
      validateDoorAccessInput({
        type: "opener",
        scope: "series",
      }),
      {
        type: "opener",
        message: null,
        passcodeId: null,
        tempCode: null,
        scope: "series",
      },
    );

    // 1-digit and 32-digit temp codes allowed
    assert.equal(
      validateDoorAccessInput({ type: "temp_code", tempCode: "7" }).tempCode,
      "7",
    );
    assert.equal(
      validateDoorAccessInput({
        type: "temp_code",
        tempCode: "9".repeat(32),
      }).tempCode,
      "9".repeat(32),
    );
  });

  it("validateDoorAccessInput rejects invalid payloads with DoorAccessValidationError", () => {
    assert.throws(
      () => validateDoorAccessInput({ type: "unknown" }),
      DoorAccessValidationError,
    );
    assert.throws(
      () => validateDoorAccessInput({ type: "fingerprint", message: "   " }),
      DoorAccessValidationError,
    );
    assert.throws(
      () =>
        validateDoorAccessInput({
          type: "fingerprint",
          message: "a".repeat(301),
        }),
      DoorAccessValidationError,
    );
    assert.throws(
      () =>
        validateDoorAccessInput({ type: "passcode", passcodeId: "not-uuid" }),
      DoorAccessValidationError,
    );
    assert.throws(
      () => validateDoorAccessInput({ type: "temp_code", tempCode: "   " }),
      DoorAccessValidationError,
    );
    assert.throws(
      () => validateDoorAccessInput({ type: "temp_code", tempCode: "12ab" }),
      DoorAccessValidationError,
    );
    assert.throws(
      () =>
        validateDoorAccessInput({
          type: "temp_code",
          tempCode: "1".repeat(33),
        }),
      DoorAccessValidationError,
    );
    assert.throws(
      () => validateDoorAccessInput({ type: null, scope: "all" }),
      DoorAccessValidationError,
    );
    assert.throws(
      () =>
        validateDoorAccessInput({
          type: "temp_code",
          tempCode: "123456",
          scope: "series",
        }),
      DoorAccessValidationError,
    );
  });

  it("isReservationDoorAccessEditable permits fingerprint/passcode on pending, approved, ongoing and restricts temp_code/opener to approved/ongoing", () => {
    assert.equal(isReservationDoorAccessEditable("pending"), true);
    assert.equal(
      isReservationDoorAccessEditable("pending", "fingerprint"),
      true,
    );
    assert.equal(
      isReservationDoorAccessEditable("pending", "passcode"),
      true,
    );
    assert.equal(
      isReservationDoorAccessEditable("pending", "temp_code"),
      false,
    );
    assert.equal(
      isReservationDoorAccessEditable("pending", "opener"),
      false,
    );
    assert.equal(isReservationDoorAccessEditable("approved", "temp_code"), true);
    assert.equal(isReservationDoorAccessEditable("ongoing", "temp_code"), true);
    assert.equal(isReservationDoorAccessEditable("approved", "opener"), true);
    assert.equal(isReservationDoorAccessEditable("ongoing", "opener"), true);

    assert.equal(isReservationDoorAccessEditable("completed"), false);
    assert.equal(isReservationDoorAccessEditable("cancelled"), false);
    assert.equal(isReservationDoorAccessEditable("rejected"), false);
    assert.equal(isReservationDoorAccessEditable("auto_rejected"), false);
    assert.equal(isReservationDoorAccessEditable("expired"), false);
  });

  it("setReservationDoorAccess handles pending temp_code block, pending fingerprint edit, completed conflict, and unconfirmed passcodes", async () => {
    const buildFakeExecutor = (
      reservationRow: { id: string; status: string; seriesId: string | null } | null,
      passcodeRow: { id: string; confirmedOnLock: boolean } | null = null,
    ) => {
      let selectCallCount = 0;
      return {
        transaction: async (cb: (tx: any) => Promise<any>) => {
          const fakeTx = {
            select: () => ({
              from: () => ({
                where: () => ({
                  limit: async () => {
                    selectCallCount += 1;
                    if (selectCallCount === 1) {
                      return reservationRow ? [reservationRow] : [];
                    }
                    return passcodeRow ? [passcodeRow] : [];
                  },
                }),
              }),
            }),
            update: () => ({
              set: () => ({
                where: () => ({
                  returning: async () => [{ id: reservationRow?.id ?? "x" }],
                }),
              }),
            }),
          };
          return await cb(fakeTx);
        },
      } as any;
    };

    await assert.rejects(
      () =>
        setReservationDoorAccess(
          "11111111-1111-4111-8111-111111111111",
          validateDoorAccessInput({ type: null }),
          buildFakeExecutor(null),
        ),
      DoorAccessNotFoundError,
    );

    // temp_code on pending must be rejected
    await assert.rejects(
      () =>
        setReservationDoorAccess(
          "11111111-1111-4111-8111-111111111111",
          validateDoorAccessInput({ type: "temp_code", tempCode: "123456" }),
          buildFakeExecutor({
            id: "11111111-1111-4111-8111-111111111111",
            status: "pending",
            seriesId: null,
          }),
        ),
      DoorAccessConflictError,
    );

    // fingerprint on pending is allowed
    const pendingFingerprint = await setReservationDoorAccess(
      "11111111-1111-4111-8111-111111111111",
      validateDoorAccessInput({
        type: "fingerprint",
        message: "Ready on lock",
      }),
      buildFakeExecutor({
        id: "11111111-1111-4111-8111-111111111111",
        status: "pending",
        seriesId: null,
      }),
    );
    assert.equal(pendingFingerprint.doorAccess.type, "fingerprint");

    await assert.rejects(
      () =>
        setReservationDoorAccess(
          "11111111-1111-4111-8111-111111111111",
          validateDoorAccessInput({ type: "temp_code", tempCode: "1234" }),
          buildFakeExecutor({
            id: "11111111-1111-4111-8111-111111111111",
            status: "completed",
            seriesId: null,
          }),
        ),
      DoorAccessConflictError,
    );

    await assert.rejects(
      () =>
        setReservationDoorAccess(
          "11111111-1111-4111-8111-111111111111",
          validateDoorAccessInput({
            type: "passcode",
            passcodeId: "22222222-2222-4222-8222-222222222222",
          }),
          buildFakeExecutor(
            {
              id: "11111111-1111-4111-8111-111111111111",
              status: "approved",
              seriesId: null,
            },
            {
              id: "22222222-2222-4222-8222-222222222222",
              confirmedOnLock: false,
            },
          ),
        ),
      (err: unknown) =>
        err instanceof DoorAccessValidationError &&
        err.message.includes("Confirm this passcode on the door lock"),
    );

    await assert.rejects(
      () =>
        setReservationDoorAccess(
          "11111111-1111-4111-8111-111111111111",
          {
            type: "temp_code",
            message: null,
            passcodeId: null,
            tempCode: "123456",
            scope: "series",
          },
          buildFakeExecutor({
            id: "11111111-1111-4111-8111-111111111111",
            status: "approved",
            seriesId: "33333333-3333-4333-8333-333333333333",
          }),
        ),
      DoorAccessValidationError,
    );

    const seriesResult = await setReservationDoorAccess(
      "11111111-1111-4111-8111-111111111111",
      validateDoorAccessInput({
        type: "fingerprint",
        message: "Ready",
        scope: "series",
      }),
      buildFakeExecutor({
        id: "11111111-1111-4111-8111-111111111111",
        status: "approved",
        seriesId: "33333333-3333-4333-8333-333333333333",
      }),
    );

    assert.deepEqual(seriesResult, {
      updatedCount: 1,
      doorAccess: {
        type: "fingerprint",
        passcodeId: null,
        message: "Ready",
        tempCode: null,
      },
    });
  });

  it("setReservationDoorAccess clears doorOpenerAdminId when switching types without modifying doorCloserAdminId", async () => {
    const capturedUpdates: Record<string, any>[] = [];
    const executor = {
      transaction: async (cb: (tx: any) => Promise<any>) => {
        const fakeTx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "11111111-1111-4111-8111-111111111111",
                    status: "approved",
                    seriesId: null,
                  },
                ],
              }),
            }),
          }),
          update: () => ({
            set: (values: Record<string, any>) => {
              capturedUpdates.push(values);
              return {
                where: () => ({
                  returning: async () => [
                    { id: "11111111-1111-4111-8111-111111111111" },
                  ],
                }),
              };
            },
          }),
        };
        return await cb(fakeTx);
      },
    } as any;

    await setReservationDoorAccess(
      "11111111-1111-4111-8111-111111111111",
      validateDoorAccessInput({ type: "fingerprint", message: "Switch back" }),
      executor,
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    );

    assert.equal(capturedUpdates.length, 1);
    assert.equal(capturedUpdates[0].doorAccessType, "fingerprint");
    assert.equal(capturedUpdates[0].doorOpenerAdminId, null);
    assert.equal("doorCloserAdminId" in capturedUpdates[0], false);
  });

  it("validateDoorDutyInput validates roles, action, and scope and rejects invalid inputs", () => {
    assert.deepEqual(
      validateDoorDutyInput({
        roles: ["open", "close", "open"],
        action: "volunteer",
        scope: "series",
      }),
      { roles: ["open", "close"], action: "volunteer", scope: "series" },
    );

    assert.throws(() => validateDoorDutyInput({ roles: [], action: "volunteer" }), DoorAccessValidationError);
    assert.throws(() => validateDoorDutyInput({ roles: ["other"], action: "volunteer" }), DoorAccessValidationError);
    assert.throws(() => validateDoorDutyInput({ roles: ["open"], action: "assign" }), DoorAccessValidationError);
    assert.throws(() => validateDoorDutyInput({ roles: ["open"], action: "volunteer", scope: "all" }), DoorAccessValidationError);
  });

  it("planDoorDutyMutation allows room servant to volunteer open only when unset, and close only when nobody else is closing", () => {
    const futureEnd = new Date(Date.now() + 3600_000).toISOString();
    const unsetTarget = {
      id: "res-1",
      status: "approved",
      seriesId: "ser-1",
      endTime: futureEnd,
      doorAccessType: null,
      doorPasscodeId: null,
      doorAccessMessage: null,
      doorTempCode: null,
      doorOpenerAdminId: null,
      doorCloserAdminId: null,
    };

    const plan = planDoorDutyMutation({
      target: unsetTarget,
      input: { roles: ["open", "close"], action: "volunteer", scope: "single" },
      actorAdminId: "rs-1",
      actorRole: "room_servant",
    });
    assert.equal(plan.setValues.doorAccessType, "opener");
    assert.equal(plan.setValues.doorOpenerAdminId, "rs-1");
    assert.equal(plan.setValues.doorCloserAdminId, "rs-1");
    assert.equal(plan.nextOpenerId, "rs-1");
    assert.equal(plan.nextCloserId, "rs-1");

    // Room servant blocked on series scope
    assert.throws(
      () =>
        planDoorDutyMutation({
          target: unsetTarget,
          input: { roles: ["open"], action: "volunteer", scope: "series" },
          actorAdminId: "rs-1",
          actorRole: "room_servant",
        }),
      DoorAccessForbiddenError,
    );

    // Room servant blocked from "open" when fingerprint/passcode/temp_code/another opener already set
    assert.throws(
      () =>
        planDoorDutyMutation({
          target: {
            ...unsetTarget,
            doorAccessType: "fingerprint",
            doorAccessMessage: "Enrolled",
          },
          input: { roles: ["open"], action: "volunteer", scope: "single" },
          actorAdminId: "rs-1",
          actorRole: "room_servant",
        }),
      DoorAccessConflictError,
    );

    // Room servant blocked from "close" when someone else already closing
    assert.throws(
      () =>
        planDoorDutyMutation({
          target: {
            ...unsetTarget,
            doorCloserAdminId: "rs-other",
            closerExists: true,
          },
          input: { roles: ["close"], action: "volunteer", scope: "single" },
          actorAdminId: "rs-1",
          actorRole: "room_servant",
        }),
      DoorAccessConflictError,
    );
  });

  it("planDoorDutyMutation enforces untick ownership for room servants and allows admins to untick anyone or replace access", () => {
    const futureEnd = new Date(Date.now() + 3600_000).toISOString();
    const targetWithOther = {
      id: "res-1",
      status: "approved",
      seriesId: "ser-1",
      endTime: futureEnd,
      doorAccessType: "opener",
      doorPasscodeId: null,
      doorAccessMessage: null,
      doorTempCode: null,
      doorOpenerAdminId: "rs-1",
      doorCloserAdminId: "rs-1",
      openerExists: true,
      closerExists: true,
    };

    // Room servant CANNOT untick another person's opener or closer
    assert.throws(
      () =>
        planDoorDutyMutation({
          target: targetWithOther,
          input: { roles: ["open"], action: "release", scope: "single" },
          actorAdminId: "rs-2",
          actorRole: "room_servant",
        }),
      DoorAccessForbiddenError,
    );
    assert.throws(
      () =>
        planDoorDutyMutation({
          target: targetWithOther,
          input: { roles: ["close"], action: "release", scope: "single" },
          actorAdminId: "rs-2",
          actorRole: "room_servant",
        }),
      DoorAccessForbiddenError,
    );

    // Room servant CAN untick their own
    const rsOwnRelease = planDoorDutyMutation({
      target: targetWithOther,
      input: { roles: ["open", "close"], action: "release", scope: "single" },
      actorAdminId: "rs-1",
      actorRole: "room_servant",
    });
    assert.equal(rsOwnRelease.setValues.doorAccessType, null);
    assert.equal(rsOwnRelease.setValues.doorOpenerAdminId, null);
    assert.equal(rsOwnRelease.setValues.doorCloserAdminId, null);

    // Admin CAN untick anyone's opener or closer and return access to null (amber No access set)
    const adminUntickOther = planDoorDutyMutation({
      target: targetWithOther,
      input: { roles: ["open"], action: "release", scope: "single" },
      actorAdminId: "admin-1",
      actorRole: "admin",
    });
    assert.equal(adminUntickOther.setValues.doorAccessType, null);
    assert.equal(adminUntickOther.setValues.doorOpenerAdminId, null);
    assert.equal(adminUntickOther.nextCloserId, "rs-1");

    // Admin choosing "I will open" replaces fingerprint/passcode/temp_code and preserves closer
    const adminReplaceFp = planDoorDutyMutation({
      target: {
        id: "res-2",
        status: "ongoing",
        seriesId: null,
        endTime: futureEnd,
        doorAccessType: "passcode",
        doorPasscodeId: "pc-1",
        doorAccessMessage: null,
        doorTempCode: null,
        doorOpenerAdminId: null,
        doorCloserAdminId: "rs-1",
        closerExists: true,
      },
      input: { roles: ["open"], action: "volunteer", scope: "single" },
      actorAdminId: "super-1",
      actorRole: "super_admin",
    });
    assert.equal(adminReplaceFp.setValues.doorAccessType, "opener");
    assert.equal(adminReplaceFp.setValues.doorOpenerAdminId, "super-1");
    assert.equal(adminReplaceFp.setValues.doorPasscodeId, null);
    assert.equal("doorCloserAdminId" in adminReplaceFp.setValues, false);
    assert.equal(adminReplaceFp.nextCloserId, "rs-1");
  });

  it("planDoorDutyMutation blocks ended and non-active reservations cleanly", () => {
    const futureEnd = new Date(Date.now() + 3600_000).toISOString();
    const pastEnd = new Date(Date.now() - 60_000).toISOString();

    for (const status of [
      "completed",
      "cancelled",
      "rejected",
      "auto_rejected",
      "expired",
    ]) {
      assert.throws(
        () =>
          planDoorDutyMutation({
            target: {
              id: "res-ended",
              status,
              seriesId: null,
              endTime: futureEnd,
              doorAccessType: null,
              doorPasscodeId: null,
              doorAccessMessage: null,
              doorTempCode: null,
              doorOpenerAdminId: null,
              doorCloserAdminId: null,
            },
            input: { roles: ["open"], action: "volunteer", scope: "single" },
            actorAdminId: "admin-1",
            actorRole: "admin",
          }),
        DoorAccessConflictError,
      );
    }

    assert.throws(
      () =>
        planDoorDutyMutation({
          target: {
            id: "res-past-time",
            status: "approved",
            seriesId: null,
            endTime: pastEnd,
            doorAccessType: null,
            doorPasscodeId: null,
            doorAccessMessage: null,
            doorTempCode: null,
            doorOpenerAdminId: null,
            doorCloserAdminId: null,
          },
          input: { roles: ["close"], action: "volunteer", scope: "single" },
          actorAdminId: "admin-1",
          actorRole: "admin",
        }),
      DoorAccessConflictError,
    );
  });

  it("sanitizeAdminDetailWithDoorAccess omits code, tempCode, and message from room_servant detail while preserving summary and opener/closer names", () => {
    const baseRow = {
      id: "res-1",
      status: "approved",
      service_name: "Sunday Service",
    };
    const accessRow = {
      doorAccessType: "temp_code",
      doorPasscodeId: null,
      doorAccessMessage: "Sensitive message",
      doorTempCode: "7744112299",
      doorCloserAdminId: "admin-b",
      doorCloserName: "Mina",
    };

    const adminDetail = sanitizeAdminDetailWithDoorAccess(
      baseRow,
      accessRow,
      false,
    );
    assert.equal(adminDetail.doorAccessType, "temp_code");
    assert.equal(adminDetail.doorAccessSet, true);
    assert.equal(adminDetail.doorCloserId, "admin-b");
    assert.equal(adminDetail.doorCloserName, "Mina");
    assert.deepEqual(adminDetail.doorAccess, {
      type: "temp_code",
      passcodeId: null,
      message: "Sensitive message",
      tempCode: "7744112299",
    });

    const roomServantDetail = sanitizeAdminDetailWithDoorAccess(
      baseRow,
      accessRow,
      true,
    );
    assert.equal(roomServantDetail.doorAccessType, "temp_code");
    assert.equal(roomServantDetail.doorAccessSet, true);
    assert.equal(roomServantDetail.doorCloserName, "Mina");
    assert.equal("doorAccess" in roomServantDetail, false);
    const serialized = JSON.stringify(roomServantDetail);
    assert.equal(serialized.includes("7744112299"), false);
    assert.equal(serialized.includes("Sensitive message"), false);
  });

  it("validateDoorAccessInput explicitly rejects temp_code with scope series", () => {
    assert.throws(
      () =>
        validateDoorAccessInput({
          type: "temp_code",
          tempCode: "558899",
          scope: "series",
        }),
      (err: unknown) =>
        err instanceof DoorAccessValidationError &&
        err.message.includes("single reservation"),
    );
  });

  it("setReservationDoorAccess rejects temp_code with scope series before writing to database", async () => {
    let updateCalled = false;
    const executor = {
      transaction: async (cb: (tx: any) => Promise<any>) => {
        const tx = {
          select: () => ({
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: "44444444-4444-4444-8444-444444444444",
                    status: "approved",
                    seriesId: "55555555-5555-4555-8555-555555555555",
                  },
                ],
              }),
            }),
          }),
          update: () => {
            updateCalled = true;
            return {
              set: () => ({
                where: () => ({
                  returning: async () => [],
                }),
              }),
            };
          },
        };
        return await cb(tx);
      },
    } as any;

    await assert.rejects(
      () =>
        setReservationDoorAccess(
          "44444444-4444-4444-8444-444444444444",
          {
            type: "temp_code",
            message: null,
            passcodeId: null,
            tempCode: "987654",
            scope: "series",
          },
          executor,
        ),
      DoorAccessValidationError,
    );
    assert.equal(updateCalled, false);
  });

  it("room servant detail strips passcode ID, temp code, and fingerprint message across all access types", () => {
    for (const access of [
      {
        doorAccessType: "fingerprint",
        doorPasscodeId: null,
        doorAccessMessage: "Bishoy finger ready",
        doorTempCode: null,
      },
      {
        doorAccessType: "passcode",
        doorPasscodeId: "pc-secret-99",
        doorAccessMessage: null,
        doorTempCode: null,
      },
      {
        doorAccessType: "temp_code",
        doorPasscodeId: null,
        doorAccessMessage: null,
        doorTempCode: "412536",
      },
    ]) {
      const sanitized = sanitizeAdminDetailWithDoorAccess(
        { id: "res-rs-1", status: "approved" },
        access,
        true,
      );
      const serialized = JSON.stringify(sanitized);
      assert.equal("doorAccess" in sanitized, false);
      assert.equal(serialized.includes("Bishoy finger ready"), false);
      assert.equal(serialized.includes("pc-secret-99"), false);
      assert.equal(serialized.includes("412536"), false);
    }
  });
});
