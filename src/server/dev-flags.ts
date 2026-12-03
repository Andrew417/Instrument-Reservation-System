/**
 * Server-side development-only feature flags.
 * Always returns false when NODE_ENV === "production".
 */
export function isFlexibleTimeEnabled(): boolean {
  return (
    process.env.NODE_ENV !== "production" &&
    process.env.DEV_FLEXIBLE_TIME === "true"
  );
}
