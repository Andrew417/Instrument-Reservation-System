import i18n from "./i18n.js";

/**
 * Date and Time utilities for consistent date/time handling across the app.
 */

export const APP_TIME_ZONE = "Africa/Cairo";
export const NO_SHOW_WINDOW_HOURS = 48;

export function isConditionCheckWindowOpen(
  reservation: {
    status?: string | null;
    start_time?: string | null;
    startTime?: string | null;
  } | null | undefined,
  now = Date.now(),
): boolean {
  if (
    !reservation ||
    (reservation.status !== "approved" && reservation.status !== "ongoing")
  ) {
    return false;
  }

  const startTime = new Date(
    reservation.start_time || reservation.startTime || "",
  ).getTime();
  return (
    Number.isFinite(startTime) &&
    now < startTime + 30 * 60 * 1000
  );
}

export function isNoShowWindowOpen(
  reservation: {
    status?: string | null;
    end_time?: string | null;
    endTime?: string | null;
  } | null | undefined,
  now = Date.now(),
): boolean {
  if (!reservation || reservation.status !== "completed") {
    return false;
  }

  const endTime = new Date(
    reservation.end_time || reservation.endTime || "",
  ).getTime();
  return (
    Number.isFinite(endTime) &&
    now <= endTime + NO_SHOW_WINDOW_HOURS * 60 * 60 * 1000
  );
}

export function getCairoParts(dateInput: Date | string | number | null | undefined = new Date()) {
  let date: Date;
  if (dateInput instanceof Date) {
    date = dateInput;
  } else if (typeof dateInput === "string" || typeof dateInput === "number") {
    const str = String(dateInput).trim();
    const normalized = str.includes(" ") && !str.includes("T")
      ? str.replace(" ", "T")
      : str;
    date = new Date(normalized);
    if (isNaN(date.getTime())) {
      date = new Date(dateInput);
    }
  } else {
    date = new Date();
  }

  if (isNaN(date.getTime())) {
    return { year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0 };
  }

  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter(({ type }) => type !== "literal")
      .map(({ type, value }) => [type, Number(value)]),
  );
  return {
    year: values.year,
    month: values.month,
    day: values.day,
    hour: values.hour,
    minute: values.minute,
    second: values.second,
  };
}

export function getCairoDateString(date: Date | string | number | null | undefined = new Date()): string {
  const parts = getCairoParts(date);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function getCairoTimeString(date: Date | string | number | null | undefined = new Date()): string {
  const parts = getCairoParts(date);
  return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

export function formatCairoDateTime(date: Date | string | number | null | undefined): string {
  if (!date) return "";
  return `${getCairoDateString(date)} ${getCairoTimeString(date)}`;
}

/** Convert a Cairo wall-clock date/time into an instant. */
export function cairoDateTimeToDate(dateStr: string, timeStr: string): Date {
  const [year, month, day] = dateStr.split("-").map(Number);
  const [hour, minute] = timeStr.split(":").map(Number);
  const wallClock = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let instant = new Date(wallClock);

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = getCairoParts(instant);
    const cairoWallClock = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    instant = new Date(wallClock - (cairoWallClock - instant.getTime()));
  }

  return instant;
}

/**
 * Returns YYYY-MM-DD in the user's local timezone
 */
export function getLocalDateString(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Returns today's date string (YYYY-MM-DD) in local time
 */
export function getTodayDateString(): string {
  return getCairoDateString();
}

/**
 * Safely parse a YYYY-MM-DD string into a local Date object anchored at midday (12:00:00)
 * to prevent Daylight Saving Time (DST) midnight rollback/roll-forward issues.
 */
export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

/**
 * Safely add or subtract days from a YYYY-MM-DD date string using pure UTC calendar arithmetic
 * completely immune to local timezone and DST boundary shifts.
 */
export function addDaysToDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d + days, 12, 0, 0, 0));
  const resYear = utcDate.getUTCFullYear();
  const resMonth = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
  const resDay = String(utcDate.getUTCDate()).padStart(2, "0");
  return `${resYear}-${resMonth}-${resDay}`;
}

/**
 * Format a YYYY-MM-DD string into human-readable display (e.g. "Monday, Aug 31, 2026")
 * Always ensures Western digits (0-9) are used.
 */
export function formatDisplayDate(dateStr: string, locale?: string): string {
  if (!dateStr) return "";
  const date = parseLocalDate(dateStr);
  const activeLang = locale || i18n.language;
  const isAr = activeLang === "ar";
  return date.toLocaleDateString(isAr ? "ar-u-nu-latn" : "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Formats HH:mm string (24-hour) to 12-hour format (e.g. "09:00" -> "9:00 AM", "14:30" -> "2:30 PM")
 * Always preserves Western digits (0-9). In Arabic mode, uses "ص" and "م".
 */
export function formatHhmmTo12Hour(hhmm: string, locale?: string): string {
  if (!hhmm) return "";
  const [hStr, mStr] = hhmm.split(":");
  let h = parseInt(hStr, 10);
  const isPM = h >= 12;
  if (h === 0) h = 12;
  else if (h > 12) h -= 12;

  const activeLang = locale || i18n.language;
  const isAr = activeLang === "ar";
  const ampm = isAr ? (isPM ? "م" : "ص") : isPM ? "PM" : "AM";
  return `${h}:${mStr} ${ampm}`;
}

/**
 * Moves a YYYY-MM-DD date to the nearest target weekday on or after its current date.
 * targetWeekday: 0 for Sunday, 1 for Monday, ..., 6 for Saturday.
 * Pure UTC calendar arithmetic, DST-safe and Cairo-safe.
 */
export function shiftDateToWeekday(dateStr: string, targetWeekday: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0, 0));
  const currentWeekday = utcDate.getUTCDay();
  const diff = (targetWeekday - currentWeekday + 7) % 7;
  if (diff === 0) return dateStr;
  return addDaysToDateString(dateStr, diff);
}

/**
 * Checks if a reservation covers the full operating day (09:00 - 22:00 Cairo time).
 */
export function isFullDayReservation(
  r: { start_hhmm?: string | null; end_hhmm?: string | null; startHhmm?: string | null; endHhmm?: string | null } | null | undefined,
): boolean {
  if (!r) return false;
  const start = r.start_hhmm ?? r.startHhmm;
  const end = r.end_hhmm ?? r.endHhmm;
  return start === "09:00" && end === "22:00";
}

/**
 * Formats a reservation timestamp into localized date in Cairo time.
 */
export function formatReservationDate(
  dateInput: Date | string | number | null | undefined,
  locale?: string,
): string {
  if (!dateInput) return "";
  const parts = getCairoParts(dateInput);
  const d = new Date(parts.year, parts.month - 1, parts.day);
  const activeLang = locale || i18n.language;
  const isAr = activeLang === "ar";
  return d.toLocaleDateString(isAr ? "ar-u-nu-latn" : "en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * Formats start and end times into localized Cairo time range (e.g. "09:00 AM – 11:30 AM").
 */
export function formatReservationTimeRange(
  startInput: Date | string | number | null | undefined,
  endInput: Date | string | number | null | undefined,
  locale?: string,
): string {
  if (!startInput) return "";
  const sParts = getCairoParts(startInput);
  const sTime = formatHhmmTo12Hour(
    `${String(sParts.hour).padStart(2, "0")}:${String(sParts.minute).padStart(2, "0")}`,
    locale,
  );
  if (!endInput) return sTime;
  const eParts = getCairoParts(endInput);
  const eTime = formatHhmmTo12Hour(
    `${String(eParts.hour).padStart(2, "0")}:${String(eParts.minute).padStart(2, "0")}`,
    locale,
  );
  return `${sTime} – ${eTime}`;
}

/**
 * Converts a Date, timestamp, ISO string, or naive Cairo wall-clock datetime
 * into UTC epoch milliseconds via Africa/Cairo calendar conversion.
 */
export function getCairoEpochMs(
  dateInput: Date | string | number | null | undefined,
): number | null {
  if (dateInput === null || dateInput === undefined || dateInput === "") {
    return null;
  }

  if (typeof dateInput === "string") {
    const trimmed = dateInput.trim();
    if (!trimmed) return null;

    // Naive wall-clock datetime (no Z or numeric offset) is interpreted as Africa/Cairo
    const naiveMatch = trimmed.match(
      /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::(\d{2})(?:\.\d+)?)?$/,
    );
    if (naiveMatch) {
      const [, dateStr, timeStr, secStr] = naiveMatch;
      const base = cairoDateTimeToDate(dateStr, timeStr).getTime();
      const sec = secStr ? Number(secStr) : 0;
      return Number.isFinite(base) ? base + sec * 1000 : null;
    }

    const parsed = new Date(trimmed);
    if (!Number.isFinite(parsed.getTime())) {
      return null;
    }
    const parts = getCairoParts(parsed);
    const dateStr = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
    const timeStr = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
    return cairoDateTimeToDate(dateStr, timeStr).getTime() + parts.second * 1000;
  }

  const parsed = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (!Number.isFinite(parsed.getTime())) {
    return null;
  }
  const parts = getCairoParts(parsed);
  const dateStr = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  const timeStr = `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
  return cairoDateTimeToDate(dateStr, timeStr).getTime() + parts.second * 1000;
}

