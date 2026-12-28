export const REJECTION_REASON_PRESETS = [
  "Time slot already booked by someone else first",
  "official service priority",
  "Instrument is under maintenance",
  "Exceeds allowed reservation duration / limits",
] as const;

export const REASSIGNMENT_REASON_PRESETS = {
  maintenance: {
    en: "Needs maintenance or repair",
    ar: "تحتاج إلى صيانة أو إصلاح",
  },
  damaged: {
    en: "Damage or a condition issue was reported",
    ar: "تم الإبلاغ عن تلف أو مشكلة في الحالة",
  },
  unavailable: {
    en: "The instrument is unavailable for this reservation",
    ar: "الآلة غير متاحة لهذا الحجز",
  },
  other: {
    en: "Other reason",
    ar: "سبب آخر",
  },
} as const;

export type ReassignmentReason = keyof typeof REASSIGNMENT_REASON_PRESETS;

export function isReassignmentReason(
  reason: unknown,
): reason is ReassignmentReason {
  return (
    typeof reason === "string" &&
    Object.prototype.hasOwnProperty.call(REASSIGNMENT_REASON_PRESETS, reason)
  );
}
