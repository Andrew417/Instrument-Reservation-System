import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  countMissingAccessReservations,
  getDoorAccessBadgeLabel,
  getDoorAccessState,
  isAccessSet,
  sanitizeListRowWithDoorAccess,
  sanitizeMemberDetailWithDoorAccess,
  stripDoorAccessFields,
} from "./door-access.js";

describe("door-access helper", () => {
  it("returns unset when all fields are null or undefined", () => {
    assert.deepEqual(getDoorAccessState(null), { isSet: false, type: null });
    assert.deepEqual(getDoorAccessState(undefined), {
      isSet: false,
      type: null,
    });
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: null,
        doorPasscodeId: null,
        doorAccessMessage: null,
        doorTempCode: null,
      }),
      { isSet: false, type: null },
    );
    assert.equal(isAccessSet(null), false);
  });

  it("handles fingerprint completeness", () => {
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "fingerprint",
        doorAccessMessage: "  Mina has fingerprint on door  ",
      }),
      { isSet: true, type: "fingerprint" },
    );
    assert.equal(
      isAccessSet({
        doorAccessType: "fingerprint",
        doorAccessMessage: "  Mina has fingerprint on door  ",
      }),
      true,
    );
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "fingerprint",
        doorAccessMessage: "   ",
      }),
      { isSet: false, type: null },
    );
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "fingerprint",
        doorAccessMessage: null,
      }),
      { isSet: false, type: null },
    );
  });

  it("handles passcode completeness including deleted passcode (null doorPasscodeId)", () => {
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "passcode",
        doorPasscodeId: "11111111-1111-1111-1111-111111111111",
      }),
      { isSet: true, type: "passcode" },
    );
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "passcode",
        doorPasscodeId: null,
      }),
      { isSet: false, type: null },
    );
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "passcode",
        doorPasscodeId: "  ",
      }),
      { isSet: false, type: null },
    );
  });

  it("handles temp_code completeness", () => {
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "temp_code",
        doorTempCode: "482910",
      }),
      { isSet: true, type: "temp_code" },
    );
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "temp_code",
        doorTempCode: "",
      }),
      { isSet: false, type: null },
    );
  });

  it("returns unset for unknown types", () => {
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "badge",
        doorAccessMessage: "test",
      }),
      { isSet: false, type: null },
    );
  });

  it("getDoorAccessBadgeLabel applies only to approved and ongoing reservations", () => {
    assert.equal(
      getDoorAccessBadgeLabel({
        status: "approved",
        doorAccessType: "fingerprint",
        doorAccessMessage: "Mina",
      }),
      "Access: Fingerprint",
    );
    assert.equal(
      getDoorAccessBadgeLabel({
        status: "ongoing",
        doorAccessType: "passcode",
        doorPasscodeId: "11111111-1111-1111-1111-111111111111",
      }),
      "Access: Code",
    );
    assert.equal(
      getDoorAccessBadgeLabel({
        status: "approved",
        doorAccessType: "temp_code",
        doorTempCode: "994411",
      }),
      "Access: Temp code",
    );
    assert.equal(
      getDoorAccessBadgeLabel({
        status: "approved",
        doorAccessType: "passcode",
        doorPasscodeId: null,
      }),
      "No access set",
    );

    for (const nonBadgeStatus of [
      "pending",
      "completed",
      "cancelled",
      "rejected",
      "auto_rejected",
      "expired",
    ]) {
      assert.equal(
        getDoorAccessBadgeLabel({
          status: nonBadgeStatus,
          doorAccessType: "temp_code",
          doorTempCode: "994411",
        }),
        null,
      );
    }
  });

  it("stripDoorAccessFields removes all camelCase and snake_case door access keys", () => {
    const cleaned = stripDoorAccessFields({
      id: "res-1",
      status: "approved",
      doorAccessType: "temp_code",
      doorPasscodeId: "pc-1",
      doorAccessMessage: "hi",
      doorTempCode: "1234",
      doorAccessCode: "5678",
      door_access_type: "temp_code",
      door_passcode_id: "pc-1",
      door_access_message: "hi",
      door_temp_code: "1234",
      door_access_code: "5678",
      doorPasscodeCode: "9012",
      door_passcode_code: "9012",
      doorAccess: { type: "temp_code" },
      doorAccessSet: true,
      doorAccessState: "ready",
    });

    assert.deepEqual(cleaned, { id: "res-1", status: "approved" });
  });

  it("sanitizeListRowWithDoorAccess never exposes code, temp code, or message on member or room servant lists", () => {
    const rawRow = {
      id: "res-1",
      status: "approved",
      door_access_type: "passcode",
      door_passcode_id: "pc-1",
      door_access_message: "Secret fingerprint text",
      door_temp_code: "839201",
      door_passcode_code: "482910",
    };

    const authorizedListRow = sanitizeListRowWithDoorAccess(rawRow, true);
    assert.equal(authorizedListRow.doorAccessType, "passcode");
    assert.equal(authorizedListRow.doorAccessSet, true);
    const serializedAuth = JSON.stringify(authorizedListRow);
    assert.equal(serializedAuth.includes("482910"), false);
    assert.equal(serializedAuth.includes("839201"), false);
    assert.equal(serializedAuth.includes("Secret fingerprint text"), false);
    assert.equal(serializedAuth.includes("pc-1"), false);
    assert.equal("doorAccess" in authorizedListRow, false);

    const publicListRow = sanitizeListRowWithDoorAccess(rawRow, false);
    assert.equal("doorAccessType" in publicListRow, false);
    assert.equal("doorAccessSet" in publicListRow, false);
    const serializedPublic = JSON.stringify(publicListRow);
    assert.equal(serializedPublic.includes("482910"), false);
    assert.equal(serializedPublic.includes("839201"), false);
    assert.equal(serializedPublic.includes("Secret fingerprint text"), false);
  });

  it("sanitizeMemberDetailWithDoorAccess hides secrets from non-owners and enforces owner visibility rules", () => {
    const passcodeRow = {
      id: "res-1",
      status: "approved",
      door_access_type: "passcode",
      door_passcode_id: "pc-1",
      door_passcode_code: "48291077",
      door_access_message: null,
      door_temp_code: null,
    };

    // Non-owner member cannot read another member's code
    const nonOwnerView = sanitizeMemberDetailWithDoorAccess(passcodeRow, false);
    assert.equal("doorAccess" in nonOwnerView, false);
    assert.equal("doorAccessType" in nonOwnerView, false);
    assert.equal("doorAccessSet" in nonOwnerView, false);
    assert.equal("doorAccessState" in nonOwnerView, false);
    assert.equal(JSON.stringify(nonOwnerView).includes("48291077"), false);

    // Owner on approved sees code
    const ownerApprovedView = sanitizeMemberDetailWithDoorAccess(passcodeRow, true);
    assert.deepEqual(ownerApprovedView.doorAccess, {
      type: "passcode",
      message: null,
      code: "48291077",
      tempCode: null,
    });
    assert.equal(ownerApprovedView.doorAccessState, "ready");
    assert.equal(ownerApprovedView.doorAccessSet, true);

    // Owner after edit returning approved reservation to pending keeps already assigned code visible
    const ownerPendingWithCode = sanitizeMemberDetailWithDoorAccess(
      { ...passcodeRow, status: "pending" },
      true,
    );
    assert.equal(ownerPendingWithCode.doorAccess?.code, "48291077");

    // Owner sees hidden access on cancelled, rejected, auto_rejected, expired
    for (const hiddenStatus of [
      "cancelled",
      "rejected",
      "auto_rejected",
      "expired",
    ]) {
      const hiddenView = sanitizeMemberDetailWithDoorAccess(
        { ...passcodeRow, status: hiddenStatus },
        true,
      );
      assert.equal("doorAccess" in hiddenView, false);
      assert.equal("doorAccessState" in hiddenView, false);
      assert.equal(JSON.stringify(hiddenView).includes("48291077"), false);
    }

    // Approved / ongoing with no access set (or deleted passcode) -> doorAccessState: "preparing" with no code
    const preparingView = sanitizeMemberDetailWithDoorAccess(
      {
        id: "res-2",
        status: "approved",
        door_access_type: "passcode",
        door_passcode_id: null,
        door_passcode_code: null,
      },
      true,
    );
    assert.equal(preparingView.doorAccessState, "preparing");
    assert.equal(preparingView.doorAccessSet, false);
    assert.equal(preparingView.doorAccessType, null);
    assert.equal("doorAccess" in preparingView, false);
  });

  it("enforces EN/AR locale parity for all door-access UI and notification keys", () => {
    const flatten = (
      obj: Record<string, unknown>,
      prefix = "",
    ): Record<string, string> => {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? `${prefix}.${k}` : k;
        if (v && typeof v === "object" && !Array.isArray(v)) {
          Object.assign(out, flatten(v as Record<string, unknown>, key));
        } else {
          out[key] = String(v ?? "");
        }
      }
      return out;
    };

    const enPath = path.resolve(process.cwd(), "src/locales/en.json");
    const arPath = path.resolve(process.cwd(), "src/locales/ar.json");
    const enFlat = flatten(JSON.parse(fs.readFileSync(enPath, "utf8")));
    const arFlat = flatten(JSON.parse(fs.readFileSync(arPath, "utf8")));

    const doorNotifKeys = [
      "notifications.typeInstantApproved",
      "notifications.msgInstantReservationAdmin",
      "notifications.msgInstantSeriesAdmin",
      "notifications.msgReservationCreatedAutoApprovedReady",
      "notifications.msgReservationCreatedAutoApprovedAccess",
      "notifications.msgSeriesCreatedAutoApprovedReady",
      "notifications.msgSeriesCreatedAutoApprovedAccess",
      "notifications.msgAutoApprovedAdmin",
      "notifications.msgAutoApprovedSeriesAdmin",
      "notifications.msgReservationApprovedReady",
      "notifications.msgReservationApprovedPreparing",
      "notifications.msgAdminBookedSeriesPreparing",
      "notifications.msgSeriesSubmittedUserPreparing",
      "notifications.msgReservationReallocatedReady",
      "notifications.msgReservationReallocatedPreparing",
      "notifications.msgReservationApprovedSingleReady",
      "notifications.msgReservationApprovedSinglePreparing",
      "notifications.msgReservationFullDayReady",
      "notifications.msgReservationFullDayPreparing",
      "notifications.msgTypeRequestAssignedReady",
      "notifications.msgTypeRequestAssignedPreparing",
      "notifications.msgSeriesAssignedAllReady",
      "notifications.msgSeriesAssignedAllPreparing",
      "notifications.msgSeriesAssignedPartialReady",
      "notifications.msgSeriesAssignedPartialPreparing",
      "notifications.msgSeriesAssignedNone",
    ];

    const featurePrefixes = [
      "roomAccess.",
      "admin.doorPasscodes.",
      "adminPush.autoApproved",
      "admin.missingAccess",
      "admin.dashboard.filters.accessMissing",
      "admin.dashboard.filters.removeAccessMissing",
    ];

    const enFeatureKeys = Object.keys(enFlat).filter(
      (k) =>
        featurePrefixes.some((p) => k.startsWith(p)) ||
        doorNotifKeys.includes(k),
    );
    const arFeatureKeys = Object.keys(arFlat).filter(
      (k) =>
        featurePrefixes.some((p) => k.startsWith(p)) ||
        doorNotifKeys.includes(k),
    );

    assert.equal(enFeatureKeys.length, arFeatureKeys.length);
    for (const k of enFeatureKeys) {
      assert.ok(k in arFlat, `Missing AR translation for ${k}`);
      assert.ok(enFlat[k].trim().length > 0, `Empty EN translation for ${k}`);
      assert.ok(arFlat[k].trim().length > 0, `Empty AR translation for ${k}`);
      const enVars = [...enFlat[k].matchAll(/\{\{(\w+)\}\}/g)]
        .map((m) => m[1])
        .sort();
      const arVars = [...arFlat[k].matchAll(/\{\{(\w+)\}\}/g)]
        .map((m) => m[1])
        .sort();
      assert.deepEqual(enVars, arVars, `Placeholder mismatch for ${k}`);
    }

    // Verify fingerprint default template supports {{name}} in both EN and AR
    assert.ok(enFlat["roomAccess.fingerprintMessage"].includes("{{name}}"));
    assert.ok(arFlat["roomAccess.fingerprintMessage"].includes("{{name}}"));
    assert.match(arFlat["roomAccess.fingerprintMessage"], /[\u0600-\u06FF]/);
    // Verify Arabic notification strings actually contain Arabic script
    for (const k of doorNotifKeys) {
      assert.match(arFlat[k], /[\u0600-\u06FF]/, `Expected Arabic text for ${k}`);
    }
  });

  it("list endpoints strip code, doorTempCode, and fingerprint message across authorized and public lists", () => {
    const rowWithSecrets = {
      id: "res-list-1",
      status: "approved",
      door_access_type: "temp_code",
      door_passcode_id: "pc-list-1",
      door_passcode_code: "918273",
      door_access_message: "List fingerprint secret",
      door_temp_code: "55443322",
    };

    const adminList = sanitizeListRowWithDoorAccess(rowWithSecrets, true);
    const memberList = sanitizeListRowWithDoorAccess(rowWithSecrets, false);

    for (const entry of [adminList, memberList]) {
      const json = JSON.stringify(entry);
      assert.equal(json.includes("918273"), false);
      assert.equal(json.includes("55443322"), false);
      assert.equal(json.includes("List fingerprint secret"), false);
      assert.equal("doorTempCode" in entry, false);
      assert.equal("doorAccessMessage" in entry, false);
      assert.equal("doorAccess" in entry, false);
    }
  });

  it("other member detail never contains code, doorTempCode, or fingerprint message", () => {
    for (const sample of [
      {
        id: "res-other-1",
        status: "approved",
        door_access_type: "passcode",
        door_passcode_id: "pc-1",
        door_passcode_code: "739182",
      },
      {
        id: "res-other-2",
        status: "ongoing",
        door_access_type: "temp_code",
        door_temp_code: "61920488",
      },
      {
        id: "res-other-3",
        status: "approved",
        door_access_type: "fingerprint",
        door_access_message: "Musician enrolled at front lock",
      },
    ]) {
      const detail = sanitizeMemberDetailWithDoorAccess(sample, false);
      assert.equal("doorAccess" in detail, false);
      assert.equal("doorAccessState" in detail, false);
      assert.equal("doorAccessType" in detail, false);
      const serialized = JSON.stringify(detail);
      assert.equal(serialized.includes("739182"), false);
      assert.equal(serialized.includes("61920488"), false);
      assert.equal(serialized.includes("Musician enrolled at front lock"), false);
    }
  });

  it("member visibility hides access on cancelled, rejected, auto_rejected, and expired reservations", () => {
    for (const status of ["cancelled", "rejected", "auto_rejected", "expired"]) {
      const detail = sanitizeMemberDetailWithDoorAccess(
        {
          id: `res-hidden-${status}`,
          status,
          door_access_type: "temp_code",
          door_temp_code: "314159",
        },
        true,
      );
      assert.equal("doorAccess" in detail, false);
      assert.equal("doorAccessState" in detail, false);
      assert.equal(JSON.stringify(detail).includes("314159"), false);
    }
  });

  it("member visibility returns preparing on approved and ongoing reservations without access", () => {
    for (const status of ["approved", "ongoing"]) {
      const detail = sanitizeMemberDetailWithDoorAccess(
        {
          id: `res-prep-${status}`,
          status,
          door_access_type: null,
          door_passcode_id: null,
          door_access_message: null,
          door_temp_code: null,
        },
        true,
      );
      assert.equal(detail.doorAccessState, "preparing");
      assert.equal(detail.doorAccessSet, false);
      assert.equal("doorAccess" in detail, false);
    }
  });

  it("member visibility keeps an already assigned code visible on pending reservations", () => {
    const detail = sanitizeMemberDetailWithDoorAccess(
      {
        id: "res-pending-code",
        status: "pending",
        door_access_type: "passcode",
        door_passcode_id: "pc-pending-1",
        door_passcode_code: "802461",
      },
      true,
    );
    assert.equal(detail.doorAccessState, "ready");
    assert.equal(detail.doorAccess?.type, "passcode");
    assert.equal(detail.doorAccess?.code, "802461");
  });

  it("countMissingAccessReservations counts approved/ongoing without access and excludes with-access, ended, and pending", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const count = countMissingAccessReservations(
      [
        // Approved, future, no access -> COUNTS (1)
        {
          status: "approved",
          endTime: "2026-12-06T15:00:00.000Z",
          doorAccessType: null,
        },
        // Ongoing, future, no access -> COUNTS (2)
        {
          status: "ongoing",
          endTime: "2026-12-06T13:00:00.000Z",
          doorAccessType: "passcode",
          doorPasscodeId: null,
        },
        // Approved, future, WITH access -> does NOT count
        {
          status: "approved",
          endTime: "2026-12-06T15:00:00.000Z",
          doorAccessType: "fingerprint",
          doorAccessMessage: "Enrolled",
        },
        // Approved, ALREADY ENDED -> does NOT count
        {
          status: "approved",
          endTime: "2026-12-06T11:30:00.000Z",
          doorAccessType: null,
        },
        // Pending, future, no access -> does NOT count
        {
          status: "pending",
          endTime: "2026-12-06T15:00:00.000Z",
          doorAccessType: null,
        },
      ],
      now,
    );

    assert.equal(count, 2);
  });
});

