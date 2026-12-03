import { cairoDateTimeToDate, getCairoDateString } from "./date-utils";
import { FLEXIBLE_MIN_DURATION_MINUTES } from "../constants/reservationTimes";

/**
 * Client-side development-only feature flags.
 * Always returns false in production builds.
 */
export function isFlexibleTimeEnabled(): boolean {
  return Boolean(
    import.meta.env.DEV && import.meta.env.VITE_DEV_FLEXIBLE_TIME === "true",
  );
}

export interface FlexibleTimeValidationResult {
  valid: boolean;
  errorKey?:
    | "reservationForm.errInvalidTimeFormat"
    | "reservationForm.errCrossMidnight"
    | "reservationForm.errEndAfterStart"
    | "reservationForm.errMinDurationMinutes";
  errorParams?: Record<string, number | string>;
  durationMinutes: number;
  durationHours: number;
}

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Validates start and end HH:mm values on a given YYYY-MM-DD Cairo date using cairoDateTimeToDate.
 */
export function validateFlexibleTimeRange(
  dateStr: string,
  startHhmm: string,
  endHhmm: string,
): FlexibleTimeValidationResult {
  if (!dateStr || !HHMM_REGEX.test(startHhmm) || !HHMM_REGEX.test(endHhmm)) {
    return {
      valid: false,
      errorKey: "reservationForm.errInvalidTimeFormat",
      durationMinutes: 0,
      durationHours: 0,
    };
  }

  const startInstant = cairoDateTimeToDate(dateStr, startHhmm);
  const endInstant = cairoDateTimeToDate(dateStr, endHhmm);

  if (
    Number.isNaN(startInstant.getTime()) ||
    Number.isNaN(endInstant.getTime())
  ) {
    return {
      valid: false,
      errorKey: "reservationForm.errInvalidTimeFormat",
      durationMinutes: 0,
      durationHours: 0,
    };
  }

  if (
    getCairoDateString(startInstant) !== dateStr ||
    getCairoDateString(endInstant) !== dateStr
  ) {
    return {
      valid: false,
      errorKey: "reservationForm.errCrossMidnight",
      durationMinutes: 0,
      durationHours: 0,
    };
  }

  if (endInstant <= startInstant) {
    return {
      valid: false,
      errorKey: "reservationForm.errEndAfterStart",
      durationMinutes: 0,
      durationHours: 0,
    };
  }

  const durationMinutes = Math.round(
    (endInstant.getTime() - startInstant.getTime()) / (60 * 1000),
  );
  if (durationMinutes < FLEXIBLE_MIN_DURATION_MINUTES) {
    return {
      valid: false,
      errorKey: "reservationForm.errMinDurationMinutes",
      errorParams: { min: FLEXIBLE_MIN_DURATION_MINUTES },
      durationMinutes,
      durationHours: durationMinutes / 60,
    };
  }

  return {
    valid: true,
    durationMinutes,
    durationHours: durationMinutes / 60,
  };
}

/**
 * Formats a duration in hours into a concise minute-accurate display string (e.g. "7m", "1h 30m").
 */
export function formatFlexibleDuration(
  durationHours: number,
  isAr: boolean,
): string {
  const totalMinutes = Math.max(0, Math.round(durationHours * 60));
  if (totalMinutes <= 0) return isAr ? "0 د" : "0m";
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) {
    return isAr ? `${mins} د` : `${mins}m`;
  }
  if (mins === 0) {
    return isAr ? `${hours} س` : `${hours}h`;
  }
  return isAr ? `${hours} س ${mins} د` : `${hours}h ${mins}m`;
}
