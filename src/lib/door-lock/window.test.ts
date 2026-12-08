import { test } from "node:test";
import assert from "node:assert/strict";
import { buildAccessWindow, weekdayOf } from "./window";

test("weekday of known dates", () => {
  assert.equal(weekdayOf("2026-12-02"), "Wednesday");
  assert.equal(weekdayOf("2026-12-03"), "Thursday");
  assert.equal(weekdayOf("2024-02-29"), "Thursday");
});

test("normal start: 15 minutes before, until 23:59", () => {
  assert.deepEqual(buildAccessWindow("2026-12-02", "09:00"), {
    weekday: "Wednesday",
    beginTime: "08:45:00",
    endTime: "23:59:00",
    clamped: false,
  });
});

test("start at 22:00 (latest allowed)", () => {
  assert.equal(
    buildAccessWindow("2026-12-02", "22:00:00").beginTime,
    "21:45:00",
  );
});

test("start under 15 minutes after midnight is clamped", () => {
  const result = buildAccessWindow("2026-12-02", "00:10");
  assert.equal(result.beginTime, "00:00:00");
  assert.equal(result.clamped, true);
});

test("exactly 00:15 is not clamped", () => {
  const result = buildAccessWindow("2026-12-02", "00:15");
  assert.equal(result.beginTime, "00:00:00");
  assert.equal(result.clamped, false);
});

test("hour boundary", () => {
  assert.equal(buildAccessWindow("2026-12-02", "10:05").beginTime, "09:50:00");
});

test("rejects bad input", () => {
  assert.throws(() => buildAccessWindow("2026-12-02", "9am"));
  assert.throws(() => buildAccessWindow("12/02/2026", "09:00"));
  assert.throws(() => buildAccessWindow("2026-12-02", "24:00"));
});
