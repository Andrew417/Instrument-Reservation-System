/**
 * Shared search & sorting helpers for reservation lists (single and recurring series).
 */

export type ReservationSortKey =
  | "newest"
  | "oldest"
  | "soonest"
  | "latest_date"
  | "pending_first"
  | "owner_az"
  | "service_az"
  | "instrument_az"
  | "outside_first";

export const DEFAULT_RESERVATION_SORT: ReservationSortKey = "newest";

export interface SortableReservationItem {
  status: string;
  reservationType: string;
  createdAtMs: number;
  startTimeMs: number;
  ownerName: string;
  serviceName: string;
  instrumentName: string;
}

const getTimeMs = (value: unknown): number => {
  if (!value) return 0;
  const ms = new Date(String(value)).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const safeLower = (value: unknown): string =>
  value == null ? "" : String(value).toLowerCase();

/**
 * Checks whether a single reservation row matches a free-text search query
 * across service, requester/owner, musician, instrument, type, location, notes, status, and date.
 */
export function matchesReservationSearch(
  row: any,
  rawQuery: string,
  getOwnerName?: (r: any) => string,
  translateStatus?: (status: string) => string,
): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return true;

  const owner = getOwnerName ? getOwnerName(row) : row.user_name || "";
  const statusRaw = String(row.status || "");
  const statusLabel = translateStatus ? translateStatus(statusRaw) : "";

  let formattedDate = "";
  if (row.start_time) {
    try {
      const d = new Date(row.start_time);
      if (Number.isFinite(d.getTime())) {
        formattedDate = [
          d.toLocaleDateString("en-US", {
            weekday: "short",
            month: "short",
            day: "numeric",
            year: "numeric",
          }),
          d.toLocaleDateString("ar-EG", {
            weekday: "short",
            month: "short",
            day: "numeric",
          }),
          String(row.start_time).slice(0, 10),
        ].join(" ");
      }
    } catch {
      // ignore invalid date formatting
    }
  }

  const haystacks = [
    row.service_name,
    owner,
    row.user_name,
    row.booked_by_admin_name,
    row.musician_name,
    row.instrument_name,
    row.instrument_type,
    row.requested_type,
    row.service_location,
    row.notes,
    row.rejection_reason,
    row.reservation_type === "outside_church" ? "outside church خارج" : "in church داخل",
    row.is_type_request ? "type request حسب النوع" : "",
    statusRaw,
    statusLabel,
    formattedDate,
  ];

  return haystacks.some((field) => safeLower(field).includes(query));
}

/**
 * Extracts sortable metadata from either a single reservation row or a series of occurrences.
 */
export function buildSortableMeta(
  rows: any[],
  effectiveStatus: string,
  getOwnerName?: (r: any) => string,
): SortableReservationItem {
  const primary = rows[0] || {};
  const createdValues = rows.map((r) => getTimeMs(r.created_at));
  const startValues = rows
    .map((r) => getTimeMs(r.start_time))
    .filter((ms) => ms > 0);

  // Prefer the soonest upcoming active occurrence for date-based sorting
  const activeStartValues = rows
    .filter(
      (r) =>
        r.status === "pending" ||
        r.status === "approved" ||
        r.status === "ongoing",
    )
    .map((r) => getTimeMs(r.start_time))
    .filter((ms) => ms > 0);

  const chosenStarts = activeStartValues.length > 0 ? activeStartValues : startValues;

  return {
    status: effectiveStatus || primary.status || "",
    reservationType: primary.reservation_type || "in_church",
    createdAtMs: createdValues.length > 0 ? Math.max(...createdValues) : 0,
    startTimeMs: chosenStarts.length > 0 ? Math.min(...chosenStarts) : 0,
    ownerName: getOwnerName
      ? getOwnerName(primary)
      : String(primary.user_name || ""),
    serviceName: String(primary.service_name || ""),
    instrumentName: String(
      primary.instrument_name || primary.requested_type || "",
    ),
  };
}

/**
 * Comparator for sorting grouped or single reservation items.
 */
export function compareSortableReservations(
  a: SortableReservationItem,
  b: SortableReservationItem,
  sortBy: ReservationSortKey,
  locale: string = "en",
): number {
  switch (sortBy) {
    case "oldest":
      return a.createdAtMs - b.createdAtMs;

    case "soonest": {
      if (a.startTimeMs === b.startTimeMs) {
        return b.createdAtMs - a.createdAtMs;
      }
      if (!a.startTimeMs) return 1;
      if (!b.startTimeMs) return -1;
      return a.startTimeMs - b.startTimeMs;
    }

    case "latest_date":
      return b.startTimeMs - a.startTimeMs;

    case "pending_first": {
      const aPending = a.status === "pending" ? 0 : 1;
      const bPending = b.status === "pending" ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      if (a.startTimeMs !== b.startTimeMs) {
        if (!a.startTimeMs) return 1;
        if (!b.startTimeMs) return -1;
        return a.startTimeMs - b.startTimeMs;
      }
      return b.createdAtMs - a.createdAtMs;
    }

    case "owner_az": {
      const cmp = a.ownerName.localeCompare(b.ownerName, locale, {
        sensitivity: "base",
      });
      return cmp !== 0 ? cmp : b.createdAtMs - a.createdAtMs;
    }

    case "service_az": {
      const cmp = a.serviceName.localeCompare(b.serviceName, locale, {
        sensitivity: "base",
      });
      return cmp !== 0 ? cmp : b.createdAtMs - a.createdAtMs;
    }

    case "instrument_az": {
      const cmp = a.instrumentName.localeCompare(b.instrumentName, locale, {
        sensitivity: "base",
      });
      return cmp !== 0 ? cmp : b.createdAtMs - a.createdAtMs;
    }

    case "outside_first": {
      const aOutside = a.reservationType === "outside_church" ? 0 : 1;
      const bOutside = b.reservationType === "outside_church" ? 0 : 1;
      if (aOutside !== bOutside) return aOutside - bOutside;
      if (a.startTimeMs !== b.startTimeMs) {
        if (!a.startTimeMs) return 1;
        if (!b.startTimeMs) return -1;
        return a.startTimeMs - b.startTimeMs;
      }
      return b.createdAtMs - a.createdAtMs;
    }

    case "newest":
    default:
      return b.createdAtMs - a.createdAtMs;
  }
}
