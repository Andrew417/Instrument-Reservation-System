export type ReservationFilterState = {
  users: string[];
  musician: string;
  instruments: string[];
  categories: string[];
  instrumentStatuses: string[];
  visibilities: string[];
  bookingModes: string[];
  weekdays: string[]; // "Sunday", ... (legacy, kept for compatibility)
  statuses: string[];
  accessMissing: boolean;
  dateMode: "any" | "day" | "range" | "weekday";
  dateSingle: string; // YYYY-MM-DD
  dateFrom: string; // YYYY-MM-DD
  dateTo: string; // YYYY-MM-DD
};

export const EMPTY_FILTER_STATE: ReservationFilterState = {
  users: [],
  musician: "",
  instruments: [],
  categories: [],
  instrumentStatuses: [],
  visibilities: [],
  bookingModes: [],
  weekdays: [],
  statuses: [],
  accessMissing: false,
  dateMode: "any",
  dateSingle: "",
  dateFrom: "",
  dateTo: "",
};

export const countActiveFilters = (f: ReservationFilterState): number => {
  let n = 0;
  if (f.users.length) n++;
  if (f.musician.trim()) n++;
  if (f.instruments.length) n++;
  if (f.categories.length) n++;
  if (f.statuses.length) n++;
  if (f.instrumentStatuses?.length) n++;
  if (f.visibilities?.length) n++;
  if (f.bookingModes?.length) n++;
  if (f.accessMissing) n++;
  if (f.dateMode !== "any") n++;
  if (f.weekdays.length && f.dateMode === "any") n++;
  return n;
};

export const hasActiveFilters = (f: ReservationFilterState): boolean =>
  countActiveFilters(f) > 0;

/** Shared matcher. Works for both Dashboard and Review lists. */
export const matchesFilters = (
  row: any,
  f: ReservationFilterState,
  getOwnerName: (r: any) => string,
): boolean => {
  if (f.users.length) {
    const owner = getOwnerName(row);
    if (!f.users.includes(owner)) return false;
  }
  if (f.musician.trim()) {
    const m = String(row.musician_name || row.musicianName || "");
    if (!m.toLowerCase().includes(f.musician.trim().toLowerCase())) {
      return false;
    }
  }
  if (f.instruments.length && !f.instruments.includes(row.instrument_name)) {
    return false;
  }
  if (f.categories.length && !f.categories.includes(row.instrument_type)) {
    return false;
  }
  if (f.statuses.length && !f.statuses.includes(row.status)) {
    return false;
  }
  if (f.accessMissing) {
    const isApprovedOrOngoing =
      row.status === "approved" || row.status === "ongoing";
    if (!isApprovedOrOngoing || Boolean(row.doorAccessSet)) {
      return false;
    }
  }

  const startISO = row.reservation_date
    ? String(row.reservation_date)
    : row.start_time
      ? String(row.start_time)
      : null;

  const weekdayOf = () => {
    try {
      const d = new Date(row.start_time || row.startTime);
      return new Intl.DateTimeFormat("en-US", {
        weekday: "long",
        timeZone: "Africa/Cairo",
      }).format(d);
    } catch {
      return "";
    }
  };

  if (f.dateMode === "weekday" && f.weekdays.length) {
    const wd = weekdayOf();
    if (!f.weekdays.includes(wd)) return false;
  }

  if (f.dateMode === "day" && f.dateSingle) {
    const rowDate = startISO ? startISO.substring(0, 10) : "";
    if (rowDate !== f.dateSingle) return false;
  }

  if (f.dateMode === "range" && (f.dateFrom || f.dateTo)) {
    const rowDate = startISO ? startISO.substring(0, 10) : "";
    if (f.dateFrom && rowDate < f.dateFrom) return false;
    if (f.dateTo && rowDate > f.dateTo) return false;
  }

  if (f.dateMode === "any" && f.weekdays.length) {
    const wd = weekdayOf();
    if (!f.weekdays.includes(wd)) return false;
  }

  return true;
};
