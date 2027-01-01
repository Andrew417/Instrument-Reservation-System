export type AppView =
  | "calendar"
  | "my_reservations"
  | "chat"
  | "admin_portal"
  | "notifications";

export type ResDetailTab = "details" | "chat" | "history";

export const VALID_APP_VIEWS: readonly AppView[] = [
  "calendar",
  "my_reservations",
  "chat",
  "admin_portal",
  "notifications",
];

export const VALID_ADMIN_TABS = [
  "dashboard",
  "review",
  "approvals",
  "instruments",
  "services",
  "issue_reports",
  "users",
  "analytics",
  "messaging",
  "door_passcodes",
  "admin_accounts",
  "trusted_status",
  "hard_limits",
  "payment_settings",
  "notification_settings",
  "push_notifications",
] as const;

export type NavAdminTab = (typeof VALID_ADMIN_TABS)[number];

export interface NavParams {
  view: AppView | null;
  adminTab: NavAdminTab | null;
  reservationId: string | null;
  resTab: ResDetailTab | null;
  userId: string | null;
  instrumentId: string | null;
  date: string | null;
}

export type NavParamsPatch = Partial<{
  [K in keyof NavParams]: NavParams[K] | null | undefined;
}>;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string | null | undefined): value is string {
  return Boolean(value && ISO_DATE_RE.test(value));
}

export function isValidAppView(value: string | null): value is AppView {
  return Boolean(value && (VALID_APP_VIEWS as readonly string[]).includes(value));
}

export function isValidAdminTab(value: string | null): value is NavAdminTab {
  return Boolean(
    value && (VALID_ADMIN_TABS as readonly string[]).includes(value),
  );
}

export function isValidResTab(value: string | null): value is ResDetailTab {
  return value === "details" || value === "chat" || value === "history";
}

export function readNavParams(): NavParams {
  if (typeof window === "undefined") {
    return {
      view: null,
      adminTab: null,
      reservationId: null,
      resTab: null,
      userId: null,
      instrumentId: null,
      date: null,
    };
  }
  const params = new URLSearchParams(window.location.search);
  const rawView = params.get("view");
  const rawAdminTab = params.get("adminTab");
  const rawResTab = params.get("resTab") || params.get("tab");
  const reservationId = params.get("reservationId");
  const userId = params.get("userId");
  const instrumentId = params.get("instrumentId");
  const rawDate = params.get("date");

  return {
    view: isValidAppView(rawView) ? rawView : null,
    adminTab: isValidAdminTab(rawAdminTab) ? rawAdminTab : null,
    reservationId: reservationId || null,
    resTab: isValidResTab(rawResTab) ? rawResTab : null,
    userId: userId || null,
    instrumentId: instrumentId || null,
    date: isValidIsoDate(rawDate) ? rawDate : null,
  };
}

export function updateNavParams(
  patch: NavParamsPatch,
  mode: "push" | "replace" = "push",
): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  const before = url.search;

  // Normalize legacy `tab` query param into `resTab` when touching reservation state
  if ("resTab" in patch || "reservationId" in patch) {
    url.searchParams.delete("tab");
  }

  for (const key of Object.keys(patch) as (keyof NavParams)[]) {
    const val = patch[key];
    if (val === null || val === undefined || val === "") {
      url.searchParams.delete(key);
    } else if (key === "date" && !isValidIsoDate(val)) {
      url.searchParams.delete(key);
    } else {
      url.searchParams.set(key, val);
    }
  }

  // Keep URLs clean: drop dependent params when parent is absent
  const activeView = url.searchParams.get("view");
  if (activeView && activeView !== "admin_portal") {
    url.searchParams.delete("adminTab");
  }
  if (activeView && activeView !== "calendar" && !("date" in patch && patch.date)) {
    url.searchParams.delete("date");
  }
  if (!url.searchParams.get("reservationId")) {
    url.searchParams.delete("resTab");
  }

  if (url.search === before) return;

  const nextUrl = `${url.pathname}${url.search}${url.hash}`;
  if (mode === "replace") {
    window.history.replaceState(window.history.state, "", nextUrl);
  } else {
    window.history.pushState({}, "", nextUrl);
  }
}

export const AUTO_ADVANCE_STORAGE_KEY = "church_modal_auto_advance_v1";

export function readAutoAdvancePreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(AUTO_ADVANCE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeAutoAdvancePreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(AUTO_ADVANCE_STORAGE_KEY, String(enabled));
  } catch {
    // ignore storage quota errors
  }
}

export const DRAWER_MODE_STORAGE_KEY = "church_res_detail_drawer_mode_v1";

export function readDrawerModePreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(DRAWER_MODE_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function writeDrawerModePreference(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(DRAWER_MODE_STORAGE_KEY, String(enabled));
  } catch {
    // ignore storage quota errors
  }
}

