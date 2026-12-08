import type { Weekday } from "./types";

const WEEKDAYS: Weekday[] = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const LEAD_MINUTES = 15;
export const WINDOW_END = "23:59:00";

export interface AccessWindow {
  weekday: Weekday;
  beginTime: string; // "HH:mm:ss", Cairo local time
  endTime: string; // "HH:mm:ss"
  /** True when start minus lead fell on the previous day and was clamped to 00:00:00. */
  clamped: boolean;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Weekday of a calendar date. Pure calendar maths, independent of time zone and DST. */
export function weekdayOf(date: string): Weekday {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error(`Invalid date "${date}", expected YYYY-MM-DD`);
  const [, y, m, d] = match;
  return WEEKDAYS[
    new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDay()
  ];
}

/**
 * Door-code window for a reservation:
 * valid from (start - 15 min) until 23:59:00 on the reservation date (Cairo local time).
 * `startTime` is the reservation's Cairo local start, "HH:mm" or "HH:mm:ss".
 */
export function buildAccessWindow(
  date: string,
  startTime: string,
): AccessWindow {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(startTime);
  if (!match)
    throw new Error(`Invalid time "${startTime}", expected HH:mm or HH:mm:ss`);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59)
    throw new Error(`Invalid time "${startTime}"`);

  const startTotal = hours * 60 + minutes;
  const beginTotal = startTotal - LEAD_MINUTES;
  const clamped = beginTotal < 0;
  const begin = clamped ? 0 : beginTotal;

  return {
    weekday: weekdayOf(date),
    beginTime: `${pad(Math.floor(begin / 60))}:${pad(begin % 60)}:00`,
    endTime: WINDOW_END,
    clamped,
  };
}
