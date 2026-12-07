import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  REDACTED_LOG_VALUE,
  redactErrorForLog,
  sendSafeErrorResponse,
} from "./error-response.js";

describe("error-response log redaction", () => {
  it("redactErrorForLog redacts code, doorTempCode, doorAccessMessage, doorAccessCode and variants", () => {
    const err = Object.assign(new Error("Door access update failed"), {
      code: "482910",
      doorTempCode: "99887766",
      doorAccessMessage: "Bishoy enrolled on lock",
      doorAccessCode: "55443322",
      details: {
        door_temp_code: "112233",
        door_access_message: "Secret note",
        door_access_code: "776655",
        safeField: "keep-visible",
      },
    });

    const redacted = redactErrorForLog(err) as Record<string, any>;
    assert.equal(redacted.code, REDACTED_LOG_VALUE);
    assert.equal(redacted.doorTempCode, REDACTED_LOG_VALUE);
    assert.equal(redacted.doorAccessMessage, REDACTED_LOG_VALUE);
    assert.equal(redacted.doorAccessCode, REDACTED_LOG_VALUE);
    assert.equal(redacted.details.door_temp_code, REDACTED_LOG_VALUE);
    assert.equal(redacted.details.door_access_message, REDACTED_LOG_VALUE);
    assert.equal(redacted.details.door_access_code, REDACTED_LOG_VALUE);
    assert.equal(redacted.details.safeField, "keep-visible");

    const serialized = JSON.stringify(redacted);
    assert.equal(serialized.includes("482910"), false);
    assert.equal(serialized.includes("99887766"), false);
    assert.equal(serialized.includes("Bishoy enrolled on lock"), false);
    assert.equal(serialized.includes("55443322"), false);
    assert.equal(serialized.includes("112233"), false);
    assert.equal(serialized.includes("Secret note"), false);
    assert.equal(serialized.includes("776655"), false);
  });

  it("sendSafeErrorResponse never prints redacted door-access secrets via console.error", () => {
    const loggedCalls: unknown[][] = [];
    const originalConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      loggedCalls.push(args);
    };

    try {
      let jsonBody: unknown = null;
      let statusCode = 200;
      const mockRes = {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json(payload: unknown) {
          jsonBody = payload;
          return this;
        },
      } as any;

      const err = Object.assign(new Error("Invalid payload"), {
        code: "123987",
        doorTempCode: "654321",
        doorAccessMessage: "Sensitive door access text",
        doorAccessCode: "908070",
      });

      sendSafeErrorResponse(mockRes, "[Test] Error:", err);

      assert.equal(statusCode, 400);
      assert.deepEqual(jsonBody, { success: false, error: "Invalid payload" });
      assert.equal(loggedCalls.length, 1);

      const loggedText = JSON.stringify(loggedCalls[0]);
      assert.equal(loggedText.includes(REDACTED_LOG_VALUE), true);
      assert.equal(loggedText.includes("123987"), false);
      assert.equal(loggedText.includes("654321"), false);
      assert.equal(loggedText.includes("Sensitive door access text"), false);
      assert.equal(loggedText.includes("908070"), false);
    } finally {
      console.error = originalConsoleError;
    }
  });

  it("redactErrorForLog masks door-access keys inside nested causes and arrays while preserving safe metadata", () => {
    const rootCause = Object.assign(new Error("DB constraint failed"), {
      code: "774411229900",
      doorTempCode: "110022",
      doorAccessMessage: "Hidden fingerprint note",
      doorAccessCode: "990011",
    });
    const wrapper = {
      requestId: "req-42",
      doorAccess: {
        code: "123456",
        tempCode: "654321",
        message: "Wrapper secret",
      },
      causes: [rootCause],
    };

    const redacted = redactErrorForLog(wrapper) as Record<string, any>;
    assert.equal(redacted.requestId, "req-42");
    assert.equal(redacted.doorAccess.code, REDACTED_LOG_VALUE);
    assert.equal(redacted.causes[0].code, REDACTED_LOG_VALUE);
    assert.equal(redacted.causes[0].doorTempCode, REDACTED_LOG_VALUE);
    assert.equal(redacted.causes[0].doorAccessMessage, REDACTED_LOG_VALUE);
    assert.equal(redacted.causes[0].doorAccessCode, REDACTED_LOG_VALUE);

    const serialized = JSON.stringify(redacted);
    assert.equal(serialized.includes("774411229900"), false);
    assert.equal(serialized.includes("110022"), false);
    assert.equal(serialized.includes("Hidden fingerprint note"), false);
    assert.equal(serialized.includes("990011"), false);
    assert.equal(serialized.includes("123456"), false);
  });
});
