import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  countMissingAccessReservations,
  getDoorAccessBadgeDescriptor,
  getDoorAccessBadgeLabel,
  getDoorAccessState,
  isAccessSet,
  isRoomServantAdminRouteAllowed,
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

  it("handles opener completeness and treats deleted opener admin as unset", () => {
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "opener",
        doorOpenerAdminId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        doorOpenerName: "Mamdouh",
      }),
      { isSet: true, type: "opener" },
    );
    assert.equal(
      isAccessSet({
        doorAccessType: "opener",
        doorOpenerAdminId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        doorOpenerName: "Mamdouh",
      }),
      true,
    );
    // Deleted admin (FK became null or LEFT JOIN produced empty/null name or doorOpenerExists=false)
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "opener",
        doorOpenerAdminId: null,
      }),
      { isSet: false, type: null },
    );
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "opener",
        doorOpenerAdminId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        doorOpenerExists: false,
      }),
      { isSet: false, type: null },
    );
    assert.deepEqual(
      getDoorAccessState({
        doorAccessType: "opener",
        doorOpenerAdminId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        doorOpenerName: null,
      }),
      { isSet: false, type: null },
    );
  });

  it("doorCloserAdminId alone does NOT count as access set", () => {
    const closerOnly = {
      doorAccessType: null,
      doorCloserAdminId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      doorCloserName: "Mina",
    };
    assert.deepEqual(getDoorAccessState(closerOnly), {
      isSet: false,
      type: null,
    });
    assert.equal(isAccessSet(closerOnly), false);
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
          doorOpenerAdminId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          doorOpenerName: "Mamdouh",
          doorCloserAdminId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          doorCloserName: "Kirollos",
        }),
        null,
      );
    }
  });

  it("getDoorAccessBadgeLabel and descriptor format all opener/closer combinations", () => {
    // 1. Opener only -> green "Opens: {name}"
    const openerOnly = getDoorAccessBadgeDescriptor({
      status: "approved",
      doorAccessType: "opener",
      doorOpenerAdminId: "admin-a",
      doorOpenerName: "Mamdouh",
    });
    assert.equal(openerOnly?.tone, "green");
    assert.equal(openerOnly?.primaryKey, "roomAccess.badge.opensOnly");
    assert.equal(openerOnly?.text, "Opens: Mamdouh");

    // 2. Closer only -> amber "No access set" + "Closes: {name}"
    const closerOnly = getDoorAccessBadgeDescriptor({
      status: "ongoing",
      doorAccessType: null,
      doorCloserAdminId: "admin-b",
      doorCloserName: "Mina",
    });
    assert.equal(closerOnly?.tone, "amber");
    assert.equal(closerOnly?.primaryKey, "roomAccess.badge.unset");
    assert.equal(closerOnly?.closerKey, "roomAccess.badge.closesOnly");
    assert.equal(closerOnly?.text, "No access set · Closes: Mina");

    // 3. Same person ticked both -> green "Opens and closes: {name}"
    const samePerson = getDoorAccessBadgeDescriptor({
      status: "approved",
      doorAccessType: "opener",
      doorOpenerAdminId: "admin-a",
      doorOpenerName: "Mamdouh",
      doorCloserAdminId: "admin-a",
      doorCloserName: "Mamdouh",
    });
    assert.equal(samePerson?.tone, "green");
    assert.equal(samePerson?.primaryKey, "roomAccess.badge.opensAndCloses");
    assert.equal(samePerson?.closerKey, undefined);
    assert.equal(samePerson?.text, "Opens and closes: Mamdouh");

    // 4. Different people -> green "Opens: {A} · Closes: {B}"
    const differentPeople = getDoorAccessBadgeDescriptor({
      status: "approved",
      doorAccessType: "opener",
      doorOpenerAdminId: "admin-a",
      doorOpenerName: "Mamdouh",
      doorCloserAdminId: "admin-b",
      doorCloserName: "Mina",
    });
    assert.equal(differentPeople?.tone, "green");
    assert.equal(
      differentPeople?.primaryKey,
      "roomAccess.badge.opensAndClosesDifferent",
    );
    assert.equal(differentPeople?.text, "Opens: Mamdouh · Closes: Mina");

    // 5. Fingerprint + closer -> green "Access: Fingerprint" + "Closes: {name}"
    const fpWithCloser = getDoorAccessBadgeDescriptor({
      status: "approved",
      doorAccessType: "fingerprint",
      doorAccessMessage: "Enrolled",
      doorCloserAdminId: "admin-b",
      doorCloserName: "Mina",
    });
    assert.equal(fpWithCloser?.tone, "green");
    assert.equal(fpWithCloser?.primaryKey, "roomAccess.badge.fingerprint");
    assert.equal(fpWithCloser?.closerKey, "roomAccess.badge.closesOnly");
    assert.equal(fpWithCloser?.text, "Access: Fingerprint · Closes: Mina");

    // 6. Sanitized list rows (secrets stripped, doorAccessSet summary boolean provided)
    for (const [sample, expected] of [
      [
        {
          id: "list-fp",
          status: "approved",
          door_access_type: "fingerprint",
          door_access_message: "Secret fp note",
        },
        "Access: Fingerprint",
      ],
      [
        {
          id: "list-pc",
          status: "approved",
          door_access_type: "passcode",
          door_passcode_id: "pc-1",
          door_closer_admin_id: "admin-b",
          door_closer_name: "Mina",
        },
        "Access: Code · Closes: Mina",
      ],
      [
        {
          id: "list-tc",
          status: "ongoing",
          door_access_type: "temp_code",
          door_temp_code: "998877",
        },
        "Access: Temp code",
      ],
      [
        {
          id: "list-op",
          status: "approved",
          door_access_type: "opener",
          door_opener_admin_id: "admin-a",
          door_opener_name: "Mamdouh",
          door_closer_admin_id: "admin-b",
          door_closer_name: "Mina",
        },
        "Opens: Mamdouh · Closes: Mina",
      ],
    ] as const) {
      const sanitized = sanitizeListRowWithDoorAccess(sample, true, {
        includeDutyPeople: true,
      });
      const desc = getDoorAccessBadgeDescriptor(sanitized);
      assert.equal(desc?.tone, "green");
      assert.equal(desc?.text, expected);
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

  it("sanitizeListRowWithDoorAccess strips secrets for staff and strips opener/closer names from member lists", () => {
    const rawRow = {
      id: "res-1",
      status: "approved",
      door_access_type: "passcode",
      door_passcode_id: "pc-1",
      door_access_message: "Secret fingerprint text",
      door_temp_code: "839201",
      door_passcode_code: "482910",
      door_opener_admin_id: "admin-a",
      door_opener_name: "Mamdouh",
      door_closer_admin_id: "admin-b",
      door_closer_name: "Kirollos",
    };

    const staffListRow = sanitizeListRowWithDoorAccess(rawRow, true, {
      includeDutyPeople: true,
    });
    assert.equal(staffListRow.doorAccessType, "passcode");
    assert.equal(staffListRow.doorAccessSet, true);
    assert.equal(staffListRow.doorCloserId, "admin-b");
    assert.equal(staffListRow.doorCloserName, "Kirollos");
    const serializedStaff = JSON.stringify(staffListRow);
    assert.equal(serializedStaff.includes("482910"), false);
    assert.equal(serializedStaff.includes("839201"), false);
    assert.equal(serializedStaff.includes("Secret fingerprint text"), false);
    assert.equal(serializedStaff.includes("pc-1"), false);
    assert.equal("doorAccess" in staffListRow, false);

    // Member list does NOT pass includeDutyPeople -> opener/closer IDs and names stripped
    const memberListRow = sanitizeListRowWithDoorAccess(rawRow, false);
    assert.equal("doorAccessType" in memberListRow, false);
    assert.equal("doorAccessSet" in memberListRow, false);
    assert.equal("doorOpenerId" in memberListRow, false);
    assert.equal("doorOpenerName" in memberListRow, false);
    assert.equal("doorCloserId" in memberListRow, false);
    assert.equal("doorCloserName" in memberListRow, false);
    const serializedMember = JSON.stringify(memberListRow);
    assert.equal(serializedMember.includes("482910"), false);
    assert.equal(serializedMember.includes("839201"), false);
    assert.equal(serializedMember.includes("Secret fingerprint text"), false);
    assert.equal(serializedMember.includes("Mamdouh"), false);
    assert.equal(serializedMember.includes("Kirollos"), false);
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

  it("sanitizeMemberDetailWithDoorAccess exposes openerName only to owner, never exposes closerName or ids, and hides opener when cancelled", () => {
    const openerRow = {
      id: "res-opener-1",
      status: "approved",
      door_access_type: "opener",
      door_opener_admin_id: "admin-opener-uuid",
      door_opener_name: "Mamdouh",
      door_closer_admin_id: "admin-closer-uuid",
      door_closer_name: "Kirollos",
    };

    const ownerView = sanitizeMemberDetailWithDoorAccess(openerRow, true);
    assert.deepEqual(ownerView.doorAccess, {
      type: "opener",
      message: null,
      code: null,
      tempCode: null,
      openerName: "Mamdouh",
    });
    assert.equal(JSON.stringify(ownerView).includes("Kirollos"), false);
    assert.equal(JSON.stringify(ownerView).includes("admin-opener-uuid"), false);
    assert.equal(JSON.stringify(ownerView).includes("admin-closer-uuid"), false);
    assert.equal("doorCloserName" in ownerView, false);
    assert.equal("doorOpenerId" in ownerView, false);

    // Owner on pending keeps already set opener visible
    const pendingOwner = sanitizeMemberDetailWithDoorAccess(
      { ...openerRow, status: "pending" },
      true,
    );
    assert.equal(pendingOwner.doorAccess?.openerName, "Mamdouh");

    // Non-owner sees nothing (no opener or closer)
    const otherMemberView = sanitizeMemberDetailWithDoorAccess(openerRow, false);
    assert.equal("doorAccess" in otherMemberView, false);
    assert.equal(JSON.stringify(otherMemberView).includes("Mamdouh"), false);
    assert.equal(JSON.stringify(otherMemberView).includes("Kirollos"), false);

    // Cancelled/rejected/auto_rejected/expired hides opener too
    const cancelledOwnerView = sanitizeMemberDetailWithDoorAccess(
      { ...openerRow, status: "cancelled" },
      true,
    );
    assert.equal("doorAccess" in cancelledOwnerView, false);
    assert.equal(JSON.stringify(cancelledOwnerView).includes("Mamdouh"), false);

    // Closer-only on approved -> owner sees "preparing", never closer name
    const closerOnlyOwnerView = sanitizeMemberDetailWithDoorAccess(
      {
        id: "res-closer-only",
        status: "approved",
        door_access_type: null,
        door_closer_admin_id: "admin-closer-uuid",
        door_closer_name: "Kirollos",
      },
      true,
    );
    assert.equal(closerOnlyOwnerView.doorAccessState, "preparing");
    assert.equal(
      JSON.stringify(closerOnlyOwnerView).includes("Kirollos"),
      false,
    );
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

    // Verify Stage 9 opener/closer/badge keys are present in both locales
    for (const stage9Key of [
      "roomAccess.types.opener",
      "roomAccess.status.opener",
      "roomAccess.duty.willOpen",
      "roomAccess.duty.willClose",
      "roomAccess.member.openerNotice",
      "roomAccess.badge.opensOnly",
      "roomAccess.badge.closesOnly",
      "roomAccess.badge.opensAndCloses",
      "roomAccess.badge.opensAndClosesDifferent",
    ]) {
      assert.ok(stage9Key in enFlat, `Missing EN Stage 9 key: ${stage9Key}`);
      assert.ok(stage9Key in arFlat, `Missing AR Stage 9 key: ${stage9Key}`);
      assert.match(
        arFlat[stage9Key],
        /[\u0600-\u06FF]/,
        `Expected Arabic text for ${stage9Key}`,
      );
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

  it("countMissingAccessReservations counts approved/ongoing without access and excludes with-access, ended, and pending, while ignoring closer", () => {
    const now = new Date("2026-12-06T12:00:00.000Z");
    const count = countMissingAccessReservations(
      [
        // Approved, future, no access -> COUNTS (1)
        {
          status: "approved",
          endTime: "2026-12-06T15:00:00.000Z",
          doorAccessType: null,
        },
        // Approved, future, ONLY closer -> still missing -> COUNTS (2)
        {
          status: "approved",
          endTime: "2026-12-06T15:00:00.000Z",
          doorAccessType: null,
          doorCloserAdminId: "admin-b",
          doorCloserName: "Mina",
        },
        // Approved, future, orphaned opener (deleted admin) -> COUNTS (3)
        {
          status: "approved",
          endTime: "2026-12-06T15:00:00.000Z",
          doorAccessType: "opener",
          doorOpenerAdminId: "deleted-admin",
          doorOpenerExists: false,
        },
        // Ongoing, future, no access -> COUNTS (4)
        {
          status: "ongoing",
          endTime: "2026-12-06T13:00:00.000Z",
          doorAccessType: "passcode",
          doorPasscodeId: null,
        },
        // Approved, future, WITH opener (exists) -> does NOT count
        {
          status: "approved",
          endTime: "2026-12-06T15:00:00.000Z",
          doorAccessType: "opener",
          doorOpenerAdminId: "admin-a",
          doorOpenerName: "Mamdouh",
        },
        // Approved, future, WITH fingerprint -> does NOT count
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

    assert.equal(count, 4);
  });

  it("isRoomServantAdminRouteAllowed restricts room servant to GET /reservations, GET /reservations/:id, and PUT /reservations/:id/door-duty only", () => {
    // Allowed routes
    assert.equal(isRoomServantAdminRouteAllowed("GET", "/reservations"), true);
    assert.equal(
      isRoomServantAdminRouteAllowed(
        "GET",
        "/reservations/11111111-1111-4111-8111-111111111111",
      ),
      true,
    );
    assert.equal(
      isRoomServantAdminRouteAllowed(
        "PUT",
        "/reservations/11111111-1111-4111-8111-111111111111/door-duty",
      ),
      true,
    );

    // Blocked routes for room servant
    for (const [method, reqPath] of [
      ["PUT", "/reservations/11111111-1111-4111-8111-111111111111/door-access"],
      ["GET", "/door-passcodes"],
      ["POST", "/door-passcodes"],
      ["PUT", "/door-passcodes/11111111-1111-4111-8111-111111111111"],
      ["DELETE", "/door-passcodes/11111111-1111-4111-8111-111111111111"],
      ["GET", "/dashboard-stats"],
      ["GET", "/reservations/handover-sheet"],
      ["POST", "/reservations/11111111-1111-4111-8111-111111111111/approve"],
    ]) {
      assert.equal(
        isRoomServantAdminRouteAllowed(method, reqPath),
        false,
        `Expected ${method} ${reqPath} to be blocked for room_servant`,
      );
    }
  });
});

