import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const SCROLL_STORAGE_KEY = "church_admin_tab_scroll_v1";

function readScrollMap(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(SCROLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveTabScroll(tabKey: string, y: number): void {
  if (typeof window === "undefined" || !tabKey) return;
  try {
    const map = readScrollMap();
    map[tabKey] = Math.max(0, Math.round(y));
    sessionStorage.setItem(SCROLL_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota / private mode errors
  }
}

export function getTabScroll(tabKey: string): number {
  if (typeof window === "undefined" || !tabKey) return 0;
  const val = readScrollMap()[tabKey];
  return typeof val === "number" && Number.isFinite(val) ? val : 0;
}

/**
 * React useState backed by sessionStorage so filters, sort order, search queries,
 * and sub-tabs persist across tab/screen navigation within the current browser tab.
 */
export function useSessionState<T>(
  storageKey: string,
  initialValue: T | (() => T),
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const fallback =
      typeof initialValue === "function"
        ? (initialValue as () => T)()
        : initialValue;
    if (typeof window === "undefined") return fallback;
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw === null) return fallback;
      const parsed = JSON.parse(raw);
      return parsed !== undefined ? (parsed as T) : fallback;
    } catch {
      return fallback;
    }
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      // ignore quota / private mode errors
    }
  }, [storageKey, value]);

  return [value, setValue];
}
