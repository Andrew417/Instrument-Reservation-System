import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Sparkles,
  ShieldCheck,
  Zap,
  Info,
  Music2,
  CalendarDays,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  AlertTriangle,
  LayoutGrid,
  List,
} from "lucide-react";
import { useAuth } from "../contexts/AuthContext.tsx";
import { useTranslation } from "react-i18next";
import { BackToTopButton } from "./shared/BackToTopButton";
import { ScrollFadeStrip } from "./shared/ScrollFadeStrip";
import { useSessionState } from "../hooks/useSessionState";
import { getReservantColorTheme } from "../lib/reservant-colors";
import { QuickRebookCard } from "./QuickRebookCard.tsx";
import {
  formatHhmmTo12Hour,
  getLocalDateString,
  getTodayDateString,
  addDaysToDateString,
  parseLocalDate,
  formatDisplayDate,
  getCairoDateString,
  getCairoTimeString,
} from "../lib/date-utils";
import { getInstrumentDisplayName } from "../lib/instrument-display";
import { fetchJsonWithRetry } from "../lib/safe-fetch";

export interface Instrument {
  id: string;
  name: string;
  alias?: string | null;
  type: string;
  photoUrl: string | null;
  description: string | null;
  outsideFeePerDay: string;
  bookingMode: "manual" | "instant";
  visibilityLevel?: "public" | "musician" | "room_stock" | "service";
  serviceId?: string | null;
  serviceName?: string | null;
  isOutOfService?: boolean;
  isRemoved: boolean;
  createdAt: string;
}

export interface ReservedSlot {
  id: string;
  instrumentId: string;
  status: string;
  reservationType: string;
  userId?: string;
  userName?: string;
  serviceName?: string;
  startTime: string;
  endTime: string;
  startHhmm: string;
  endHhmm: string;
  isFullDay?: boolean;
}

interface AvailabilityCalendarProps {
  onSelectSlot: (
    instrument: Instrument,
    date: string,
    timeHhmm: string,
    durationHours: number,
    initialServiceName?: string,
    initialMusicianName?: string,
  ) => void;
  onSelectInstrument: (instrument: Instrument) => void;
  refreshTrigger?: number;
  onLoadedInstruments?: (instruments: Instrument[]) => void;
  onReservationSuccess?: () => void;
  onOpenReservationDetail?: (reservationId: string) => void;
  initialDate?: string;
  onDateChange?: (date: string) => void;
}

import { TIME_SLOTS } from "../constants/reservationTimes";
import { INSTRUMENT_CATEGORIES } from "../constants/instruments";
import { isFlexibleTimeEnabled } from "../lib/dev-flags";

const MANUAL_TYPE_ORDER = INSTRUMENT_CATEGORIES;
const MANUAL_INSTRUMENT_ORDER_BY_TYPE: Record<string, string[]> = {
  Piano: [
    "Yamaha E-443",
    "Roland E-09",
    "Korg Pa-50",
    "Roland E-A7",
    "Roland GW-8",
  ],
  Drums: ["Tama Swing Star", "Tama Silver Star", "Tama Star Classic"],
  Percussion: ["Conga", "Bongos"],
  Violin: ["Violin 3/4"],
};

const normalizeCategoryName = (value: string): string => value.trim();

const getTypeOrderIndex = (type: string): number => {
  const normalizedType = normalizeCategoryName(type);
  const index = MANUAL_TYPE_ORDER.findIndex(
    (item) => item.toLowerCase() === normalizedType.toLowerCase(),
  );
  return index >= 0 ? index : MANUAL_TYPE_ORDER.length + 1;
};

const getInstrumentOrderIndex = (
  type: string,
  instrumentName: string,
): number => {
  const normalizedType = normalizeCategoryName(type);
  const perTypeOrder =
    MANUAL_INSTRUMENT_ORDER_BY_TYPE[normalizedType] ||
    MANUAL_INSTRUMENT_ORDER_BY_TYPE[normalizedType.toLowerCase()];
  const matchingOrder = perTypeOrder ?? [];
  const nameIndex = matchingOrder.findIndex(
    (item) => item.toLowerCase() === instrumentName.trim().toLowerCase(),
  );
  return nameIndex >= 0 ? nameIndex : matchingOrder.length;
};

const getVisibilityOrderIndex = (instrument: Instrument): number => {
  const visibility =
    instrument.visibilityLevel ||
    (instrument as any).visibility_level ||
    "public";
  if (visibility === "public") return 0;
  if (visibility === "room_stock") return 1;
  if (visibility === "service") return 2;
  return 3;
};

const sortInstrumentsByManualOrder = (items: Instrument[]): Instrument[] => {
  return [...items].sort((a, b) => {
    const typeCompare = getTypeOrderIndex(a.type) - getTypeOrderIndex(b.type);
    if (typeCompare !== 0) return typeCompare;

    const visibilityCompare =
      getVisibilityOrderIndex(a) - getVisibilityOrderIndex(b);
    if (visibilityCompare !== 0) return visibilityCompare;

    if (a.bookingMode !== b.bookingMode) {
      return a.bookingMode === "instant" ? -1 : 1;
    }

    const instrumentCompare =
      getInstrumentOrderIndex(a.type, a.name) -
      getInstrumentOrderIndex(b.type, b.name);
    if (instrumentCompare !== 0) return instrumentCompare;

    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
  });
};

export const AvailabilityCalendar: React.FC<AvailabilityCalendarProps> = ({
  onSelectSlot,
  onSelectInstrument,
  refreshTrigger,
  onLoadedInstruments,
  onReservationSuccess,
  onOpenReservationDetail,
  initialDate,
  onDateChange,
}) => {
  const { profile, sessionToken } = useAuth();
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === "ar";
  const isAdminOrSuperAdmin =
    profile?.role === "admin" ||
    profile?.role === "super_admin" ||
    Boolean(profile?.isSuperAdmin);
  const isRoomServant = profile?.role === "room_servant";
  const canViewCalendarDetails = isAdminOrSuperAdmin || isRoomServant;

  const isValidDate = (d?: string | null): d is string =>
    Boolean(d && /^\d{4}-\d{2}-\d{2}$/.test(d));

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return isValidDate(initialDate) ? initialDate : getTodayDateString();
  });
  const lastReportedDateRef = useRef<string>(selectedDate);

  useEffect(() => {
    if (isValidDate(initialDate) && initialDate !== selectedDate) {
      lastReportedDateRef.current = initialDate;
      setSelectedDate(initialDate);
    }
  }, [initialDate]);

  useEffect(() => {
    if (selectedDate !== lastReportedDateRef.current) {
      lastReportedDateRef.current = selectedDate;
      onDateChange?.(selectedDate);
    }
  }, [selectedDate, onDateChange]);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [reservations, setReservations] = useState<ReservedSlot[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [checkedTypes, setCheckedTypes] = useState<string[]>([]);
  const [checkedInstrumentIds, setCheckedInstrumentIds] = useState<Set<string>>(
    new Set(),
  );
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const filtersInitialized = useRef(false);
  const [modeNotice, setModeNotice] = useState<string | null>(null);
  const [updatingModeId, setUpdatingModeId] = useState<string | null>(null);
  const [showHelperText, setShowHelperText] = useState(false);
  const [calendarViewMode, setCalendarViewMode] = useSessionState<
    "grid" | "agenda"
  >("calendar.viewMode", "grid");
  const [currentTime, setCurrentTime] = useState(() => new Date());
  const dateStripRef = useRef<HTMLDivElement>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);
  const autoScrolledNowKeyRef = useRef<string | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });
  const [hoveredRowSlot, setHoveredRowSlot] = useState<string | null>(null);
  const [hoveredColInstId, setHoveredColInstId] = useState<string | null>(null);
  const [hoverPreview, setHoverPreview] = useState<{
    x: number;
    y: number;
    inst: Instrument;
    slotHhmm: string;
    reservation?: ReservedSlot;
    isOutOfService?: boolean;
    isRestricted?: boolean;
  } | null>(null);
  const finePointerRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(hover: hover) and (pointer: fine)");
    const sync = () => {
      finePointerRef.current = mq.matches;
      if (!mq.matches) {
        setHoverPreview(null);
        setHoveredRowSlot(null);
        setHoveredColInstId(null);
      }
    };
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  const clearHoverState = () => {
    setHoveredRowSlot(null);
    setHoveredColInstId(null);
    setHoverPreview(null);
  };

  const handleCellEnter = (
    e: React.MouseEvent<HTMLElement>,
    inst: Instrument,
    slotHhmm: string,
    opts?: {
      reservation?: ReservedSlot;
      isOutOfService?: boolean;
      isRestricted?: boolean;
    },
  ) => {
    if (!finePointerRef.current) return;
    setHoveredRowSlot(slotHhmm);
    setHoveredColInstId(inst.id);
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverPreview({
      x: rect.left + rect.width / 2,
      y: rect.top,
      inst,
      slotHhmm,
      reservation: opts?.reservation,
      isOutOfService: opts?.isOutOfService,
      isRestricted: opts?.isRestricted,
    });
  };

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Keep the selected date chip centered in the horizontal strip without scrolling the page vertically
  useEffect(() => {
    const strip = dateStripRef.current;
    if (!strip) return;
    const chipEl = document.getElementById(`date-chip-${selectedDate}`);
    if (!chipEl) return;
    const stripRect = strip.getBoundingClientRect();
    const chipRect = chipEl.getBoundingClientRect();
    const nextScrollLeft =
      chipRect.left -
      stripRect.left +
      strip.scrollLeft -
      (strip.clientWidth - chipRect.width) / 2;
    strip.scrollTo({ left: nextScrollLeft, behavior: "smooth" });
  }, [selectedDate]);

  useEffect(() => {
    if (instruments.length === 0) return;

    // Show all available instrument types by default so musicians see the entire inventory
    const allTypes = Array.from(new Set(instruments.map((i) => i.type))).sort(
      (a, b) => getTypeOrderIndex(a) - getTypeOrderIndex(b),
    );
    const allIds = new Set(instruments.map((i) => i.id));

    if (!filtersInitialized.current) {
      setCheckedTypes(allTypes);
      setCheckedInstrumentIds(allIds);
      filtersInitialized.current = true;
    } else {
      // Auto-include any newly discovered instruments or types from backend
      setCheckedInstrumentIds((prev) => {
        const next = new Set(prev);
        let changed = false;
        instruments.forEach((inst) => {
          if (!prev.has(inst.id)) {
            next.add(inst.id);
            changed = true;
          }
        });
        return changed ? next : prev;
      });
      setCheckedTypes((prev) => {
        const set = new Set(prev);
        let changed = false;
        allTypes.forEach((t) => {
          if (!set.has(t)) {
            set.add(t);
            changed = true;
          }
        });
        return changed
          ? Array.from(set).sort(
              (a, b) => getTypeOrderIndex(a) - getTypeOrderIndex(b),
            )
          : prev;
      });
    }
  }, [instruments]);

  useEffect(() => {
    if (!isFilterPanelOpen) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (
        filterPanelRef.current &&
        !filterPanelRef.current.contains(e.target as Node)
      ) {
        setIsFilterPanelOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setIsFilterPanelOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isFilterPanelOpen]);

  const handleToggleType = (type: string) => {
    const isChecked = checkedTypes.includes(type);
    if (isChecked) {
      setCheckedTypes((prev) => prev.filter((t) => t !== type));
      setCheckedInstrumentIds((prev) => {
        const next = new Set(prev);
        instruments
          .filter((i) => i.type === type)
          .forEach((i) => next.delete(i.id));
        return next;
      });
    } else {
      setCheckedTypes((prev) => [...prev, type]);
      setCheckedInstrumentIds((prev) => {
        const next = new Set(prev);
        instruments
          .filter((i) => i.type === type)
          .forEach((i) => next.add(i.id));
        return next;
      });
    }
  };

  const handleToggleInstrument = (instrumentId: string) => {
    setCheckedInstrumentIds((prev) => {
      const next = new Set(prev);
      if (next.has(instrumentId)) next.delete(instrumentId);
      else next.add(instrumentId);
      return next;
    });
  };

  // Admin: Toggle instrument booking mode directly from calendar view
  const handleToggleBookingMode = async (inst: Instrument) => {
    if (!isAdminOrSuperAdmin || updatingModeId) return;
    const nextMode: "manual" | "instant" =
      inst.bookingMode === "instant" ? "manual" : "instant";
    const nextLabel =
      nextMode === "instant" ? "Instant Booking" : "Manual Approval";

    setUpdatingModeId(inst.id);

    // Optimistic UI update in calendar
    setInstruments((prev) =>
      prev.map((i) => (i.id === inst.id ? { ...i, bookingMode: nextMode } : i)),
    );

    try {
      const token =
        sessionToken || localStorage.getItem("church_session_token_v1");
      let res = await fetch(`/api/instruments/${inst.id}/mode`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: token ? `Bearer ${token}` : "",
        },
        body: JSON.stringify({ bookingMode: nextMode }),
      });

      if (!res.ok) {
        // Fallback to admin route
        res = await fetch(`/api/admin/instruments/${inst.id}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: token ? `Bearer ${token}` : "",
          },
          body: JSON.stringify({ bookingMode: nextMode }),
        });
      }

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update booking mode");
      }

      setModeNotice(`${inst.name} booking mode switched to ${nextLabel}`);
      setTimeout(() => setModeNotice(null), 3500);

      if (onLoadedInstruments) {
        onLoadedInstruments(
          instruments.map((i) =>
            i.id === inst.id ? { ...i, bookingMode: nextMode } : i,
          ),
        );
      }
    } catch (err: any) {
      console.error("Failed to toggle instrument booking mode:", err);
      // Revert optimistic update
      setInstruments((prev) =>
        prev.map((i) =>
          i.id === inst.id ? { ...i, bookingMode: inst.bookingMode } : i,
        ),
      );
      setModeNotice(`Error updating mode: ${err.message}`);
      setTimeout(() => setModeNotice(null), 4000);
    } finally {
      setUpdatingModeId(null);
    }
  };

  // Generate a 30-day window for the horizontal date strip
  const dateChips = useMemo(() => {
    const chips: {
      dateStr: string;
      dayName: string;
      dayNum: number;
      monthName: string;
      isToday: boolean;
    }[] = [];
    const todayStr = getTodayDateString();

    for (let i = 0; i < 30; i++) {
      const dateStr = addDaysToDateString(todayStr, i);
      const d = parseLocalDate(dateStr);
      chips.push({
        dateStr,
        dayName: d.toLocaleDateString(isAr ? "ar-u-nu-latn" : "en-US", {
          weekday: "short",
        }),
        dayNum: d.getDate(),
        monthName: d.toLocaleDateString(isAr ? "ar-u-nu-latn" : "en-US", {
          month: "short",
        }),
        isToday: dateStr === todayStr,
      });
    }
    return chips;
  }, [isAr]);

  const availabilityAbortRef = useRef<AbortController | null>(null);

  // Fetch availability for selected date
  const fetchAvailability = async (date: string) => {
    const safeDate = isValidDate(date) ? date : getTodayDateString();
    availabilityAbortRef.current?.abort();
    const controller = new AbortController();
    availabilityAbortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const token =
        sessionToken || localStorage.getItem("church_session_token_v1");
      const { ok, status, data, isNonJson } = await fetchJsonWithRetry<{
        success?: boolean;
        instruments?: Instrument[];
        reservations?: ReservedSlot[];
        error?: string;
      }>(
        `/api/instruments/availability/date?date=${encodeURIComponent(safeDate)}`,
        {
          headers: {
            Accept: "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          signal: controller.signal,
          retries: 2,
          retryDelayMs: 700,
        },
      );
      if (controller.signal.aborted) return;

      if (!ok || !data) {
        if (isNonJson) {
          throw new Error(
            "Server returned an unexpected format while loading schedule. Please refresh in a moment.",
          );
        }
        const errorMsg =
          data?.error ||
          (status
            ? `Failed to fetch instrument availability (HTTP ${status})`
            : "Failed to fetch instrument availability");
        throw new Error(errorMsg);
      }

      const insts = data.instruments || [];
      setInstruments(insts);
      setReservations(data.reservations || []);
      if (onLoadedInstruments) {
        onLoadedInstruments(insts);
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || controller.signal.aborted) return;
      console.error("Error fetching calendar data:", err);
      setError(err.message || "Unable to load schedule.");
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    fetchAvailability(selectedDate);
    return () => {
      availabilityAbortRef.current?.abort();
    };
  }, [selectedDate, refreshTrigger, sessionToken, profile?.role]);

  // Group instruments by type
  const groupedInstruments: Record<string, Instrument[]> = useMemo(() => {
    const groups: Record<string, Instrument[]> = {};
    const effectiveCheckedIds =
      !filtersInitialized.current || checkedInstrumentIds.size === 0
        ? new Set(instruments.map((i) => i.id))
        : checkedInstrumentIds;

    const availableTypes = Array.from(new Set(instruments.map((i) => i.type)));
    const effectiveCheckedTypes =
      !filtersInitialized.current || checkedTypes.length === 0
        ? availableTypes
        : checkedTypes;

    Array.from(new Set(effectiveCheckedTypes))
      .sort((a, b) => getTypeOrderIndex(a) - getTypeOrderIndex(b))
      .forEach((type) => {
        const typeInstruments = sortInstrumentsByManualOrder(
          instruments.filter(
            (inst) => inst.type === type && effectiveCheckedIds.has(inst.id),
          ),
        );
        if (typeInstruments.length > 0) groups[type] = typeInstruments;
      });

    return groups;
  }, [instruments, checkedTypes, checkedInstrumentIds]);

  const allInstrumentTypes = useMemo(() => {
    const types = new Set<string>();
    instruments.forEach((inst) => types.add(inst.type));
    return Array.from(types).sort(
      (a, b) => getTypeOrderIndex(a) - getTypeOrderIndex(b),
    );
  }, [instruments]);

  const flexibleTime = isFlexibleTimeEnabled();

  const calendarSlots = useMemo(() => {
    const baseSlots = TIME_SLOTS.slice(0, -1);
    if (!flexibleTime || reservations.length === 0) return baseSlots;

    const slotSet = new Set<string>(baseSlots);
    for (const res of reservations) {
      const startMins = hhmmToMinutes(res.startHhmm);
      const endMins = hhmmToMinutes(res.endHhmm);
      if (
        !Number.isFinite(startMins) ||
        !Number.isFinite(endMins) ||
        endMins <= startMins
      ) {
        continue;
      }
      const firstBucket = Math.floor(startMins / 30) * 30;
      const lastBucket = Math.floor((endMins - 1) / 30) * 30;
      for (let b = firstBucket; b <= lastBucket; b += 30) {
        if (b < 0 || b >= 24 * 60) continue;
        const h = Math.floor(b / 60);
        const m = b % 60;
        slotSet.add(
          `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`,
        );
      }
    }
    return Array.from(slotSet).sort(
      (a, b) => hhmmToMinutes(a) - hhmmToMinutes(b),
    );
  }, [flexibleTime, reservations]);

  const slotMatchesReservation = (
    res: ReservedSlot,
    slotMins: number,
  ): boolean => {
    const startMins = hhmmToMinutes(res.startHhmm);
    const endMins = hhmmToMinutes(res.endHhmm);
    if (flexibleTime) {
      return slotMins < endMins && slotMins + 30 > startMins;
    }
    return slotMins >= startMins && slotMins < endMins;
  };

  // Check if a specific instrument slot is booked
  const isSlotBooked = (instrumentId: string, slotHhmm: string) => {
    const slotMins = hhmmToMinutes(slotHhmm);
    return reservations.some(
      (res) =>
        res.instrumentId === instrumentId &&
        slotMatchesReservation(res, slotMins),
    );
  };

  // Retrieve reservation details for a booked slot
  const getSlotReservation = (
    instrumentId: string,
    slotHhmm: string,
  ): ReservedSlot | undefined => {
    const slotMins = hhmmToMinutes(slotHhmm);
    return reservations.find(
      (res) =>
        res.instrumentId === instrumentId &&
        slotMatchesReservation(res, slotMins),
    );
  };

  const isUserOwnBooking = (instrumentId: string, slotHhmm: string) => {
    if (!profile) return false;
    const slotMins = hhmmToMinutes(slotHhmm);
    return reservations.some(
      (res) =>
        res.instrumentId === instrumentId &&
        res.userId === profile.id &&
        slotMatchesReservation(res, slotMins),
    );
  };

  function hhmmToMinutes(hhmm: string): number {
    if (!hhmm) return 0;
    const [h, m] = hhmm.split(":").map((x) => parseInt(x, 10));
    return h * 60 + (m || 0);
  }

  const currentDateCairo = getCairoDateString(currentTime);
  const currentTimeHhmm = getCairoTimeString(currentTime);
  const [currentHour, currentMinute] = currentTimeHhmm.split(":").map(Number);
  const currentMinutesCairo = currentHour * 60 + currentMinute;
  const currentSlotStartMinutes = Math.floor(currentMinutesCairo / 30) * 30;
  const currentTimeOffset = (currentMinutesCairo % 30) / 30;
  const candidateCurrentSlot = `${String(Math.floor(currentSlotStartMinutes / 60)).padStart(2, "0")}:${String(currentSlotStartMinutes % 60).padStart(2, "0")}`;
  const currentSlotHhmm =
    (currentMinutesCairo >= 9 * 60 && currentMinutesCairo < 22 * 60) ||
    (flexibleTime && calendarSlots.includes(candidateCurrentSlot))
      ? candidateCurrentSlot
      : null;

  const navigateDate = (direction: "prev" | "next") => {
    setSelectedDate((prev) =>
      addDaysToDateString(prev, direction === "next" ? 1 : -1),
    );
  };

  const jumpToToday = () => {
    setSelectedDate(getTodayDateString());
  };

  const scrollToNowRow = () => {
    const el = document.getElementById("calendar-now-anchor");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const jumpToNow = () => {
    const today = getTodayDateString();
    if (selectedDate !== today) {
      autoScrolledNowKeyRef.current = null;
      setSelectedDate(today);
      window.setTimeout(scrollToNowRow, 220);
      return;
    }
    scrollToNowRow();
  };

  useEffect(() => {
    if (loading || !currentSlotHhmm || selectedDate !== currentDateCairo) return;
    const key = `${selectedDate}:${calendarViewMode}`;
    if (autoScrolledNowKeyRef.current === key) return;
    autoScrolledNowKeyRef.current = key;
    const timer = window.setTimeout(() => {
      scrollToNowRow();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loading, selectedDate, currentDateCairo, currentSlotHhmm, calendarViewMode]);

  return (
    <div
      id="availability-calendar-container"
      className="space-y-3 sm:space-y-4 pb-[env(safe-area-inset-bottom)]"
    >
      {/* Admin Mode Switch Notification */}
      {modeNotice && (
        <div
          id="calendar-mode-update-notice"
          className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-3 sm:px-4 py-3 rounded-2xl flex items-start justify-between gap-2 text-xs font-semibold shadow-xs animate-in fade-in slide-in-from-top-2 duration-200"
        >
          <div className="flex items-start gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse mt-1 shrink-0" />
            <span className="break-words min-w-0">{modeNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setModeNotice(null)}
            className="text-emerald-700 hover:text-emerald-900 cursor-pointer font-bold px-2 py-1 -mr-1 shrink-0 touch-manipulation"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      {/* 1-Tap Quick Re-Book Card (The WhatsApp Killer) */}
      <QuickRebookCard
        instruments={instruments}
        onSelectDate={(date) => setSelectedDate(date)}
        onOpenCustomize={(prefill) => {
          onSelectSlot(
            prefill.instrument,
            prefill.date,
            prefill.startTime,
            prefill.duration,
            prefill.serviceName,
            prefill.musicianName,
          );
        }}
        onReservationSuccess={() => {
          fetchAvailability(selectedDate);
          if (onReservationSuccess) onReservationSuccess();
        }}
        refreshTrigger={refreshTrigger}
      />

      {/* 1. Header Controls & Date Navigator */}
      <div
        id="calendar-top-anchor"
        className="scroll-mt-20 relative z-20 bg-white rounded-3xl border border-stone-200 px-3.5 py-2.5 sm:px-5 sm:py-3.5 shadow-xs space-y-2 sm:space-y-2.5"
      >
        {/* Title row */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex items-baseline gap-2 flex-wrap">
            <h1 className="text-lg sm:text-xl font-bold text-stone-900 tracking-tight leading-tight">
              {t("calendar.title")}
            </h1>
          </div>

          {/* Right-side corner actions: View toggle + Jump to Now + Refresh + Help */}
          <div className="shrink-0 flex items-center gap-1">
            {currentSlotHhmm && (
              <button
                id="btn-jump-now"
                type="button"
                onClick={jumpToNow}
                className="inline-flex items-center gap-1 h-[30px] px-2 rounded-xl bg-stone-900 hover:bg-stone-800 active:scale-95 text-white transition text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer touch-manipulation"
                title={t("calendar.jumpToNow", { defaultValue: "Jump to current time" })}
              >
                <Clock className="w-3 h-3 shrink-0" />
                <span>{t("calendar.jumpToNow", { defaultValue: "Now" })}</span>
              </button>
            )}

            <div
              role="group"
              aria-label={t("calendar.title")}
              className="inline-flex items-center p-0.5 rounded-xl bg-stone-100 border border-stone-200 shrink-0"
            >
              <button
                id="btn-calendar-view-grid"
                type="button"
                onClick={() => setCalendarViewMode("grid")}
                aria-pressed={calendarViewMode === "grid"}
                title={t("calendar.gridView", { defaultValue: "Grid" })}
                className={`h-[26px] px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer touch-manipulation ${
                  calendarViewMode === "grid"
                    ? "bg-white text-stone-900 shadow-2xs"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  {t("calendar.gridView", { defaultValue: "Grid" })}
                </span>
              </button>
              <button
                id="btn-calendar-view-agenda"
                type="button"
                onClick={() => setCalendarViewMode("agenda")}
                aria-pressed={calendarViewMode === "agenda"}
                title={t("calendar.agendaView", { defaultValue: "Agenda" })}
                className={`h-[26px] px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer touch-manipulation ${
                  calendarViewMode === "agenda"
                    ? "bg-white text-stone-900 shadow-2xs"
                    : "text-stone-500 hover:text-stone-800"
                }`}
              >
                <List className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  {t("calendar.agendaView", { defaultValue: "Agenda" })}
                </span>
              </button>
            </div>

            <button
              id="btn-refresh-calendar"
              type="button"
              onClick={() => fetchAvailability(selectedDate)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 min-h-[30px] px-2 py-1 rounded-xl text-stone-500 hover:text-stone-900 hover:bg-stone-100 active:bg-stone-200 transition text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer touch-manipulation disabled:opacity-60"
              title={t("common.refresh")}
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? "animate-spin text-amber-700" : ""}`}
              />
              <span className="hidden sm:inline">{t("common.refresh")}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowHelperText(!showHelperText)}
              className={`inline-flex items-center gap-1.5 min-h-[30px] px-2 py-1 rounded-xl transition text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer touch-manipulation ${
                showHelperText
                  ? "bg-amber-50 text-amber-900"
                  : "text-stone-500 hover:text-stone-900 hover:bg-stone-100 active:bg-stone-200"
              }`}
              title="Toggle timeline help and reference info"
            >
              <Info className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {t("calendar.howThisWorks")}
              </span>
            </button>
          </div>
        </div>

        {/* Controls row — single compact row on mobile and desktop */}
        <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2">
          <div className="relative shrink-0" ref={filterPanelRef}>
            <button
              id="btn-open-instrument-filter"
              onClick={() => setIsFilterPanelOpen((o) => !o)}
              className={`flex items-center gap-1 sm:gap-1.5 h-[34px] border rounded-xl px-2.5 sm:px-3 py-1 text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 touch-manipulation ${
                isFilterPanelOpen
                  ? "bg-amber-50 border-amber-300 text-amber-900"
                  : "bg-stone-50 border-stone-200 text-stone-700 hover:bg-stone-100 active:bg-stone-200"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-stone-500 shrink-0" />
              <span>{t("common.filter")}</span>
              <span className="text-[10px] font-bold text-stone-600 bg-stone-200/90 rounded-lg px-1.5 py-0.5 leading-none tabular-nums shrink-0">
                {checkedInstrumentIds.size}
              </span>
            </button>

            {isFilterPanelOpen && (
              <div
                id="instrument-filter-panel"
                className="glass-modal absolute top-full mt-2 start-0 w-[min(17rem,calc(100vw-2.5rem))] max-h-[70vh] overflow-y-auto overscroll-contain border rounded-2xl shadow-xl z-30 p-3.5"
              >
                {allInstrumentTypes.map((type, idx) => {
                  const isTypeChecked = checkedTypes.includes(type);
                  const typeInstruments = sortInstrumentsByManualOrder(
                    instruments.filter((inst) => inst.type === type),
                  );
                  return (
                    <div
                      key={type}
                      className={
                        idx > 0 ? "border-t border-stone-100 mt-1.5 pt-1.5" : ""
                      }
                    >
                      <label className="flex items-center gap-2 text-xs font-bold text-stone-800 cursor-pointer py-1.5 px-1.5 rounded-lg hover:bg-stone-100/70 transition-colors min-h-[30px] touch-manipulation">
                        <input
                          type="checkbox"
                          checked={isTypeChecked}
                          onChange={() => handleToggleType(type)}
                          className="w-3.5 h-3.5 accent-amber-800 cursor-pointer shrink-0 rounded"
                        />
                        <span className="truncate flex-1 leading-none">
                          {type}
                        </span>
                        <span className="text-[10px] font-semibold text-stone-400 shrink-0 tabular-nums leading-none">
                          {typeInstruments.length}
                        </span>
                      </label>

                      {isTypeChecked && (
                        <div className="ps-5 pb-1 space-y-0.5">
                          {typeInstruments.map((inst) => (
                            <label
                              key={inst.id}
                              className="flex items-center gap-2 text-[11px] text-stone-600 cursor-pointer py-1 min-h-[26px] touch-manipulation hover:bg-stone-100/70 hover:text-stone-900 rounded-lg px-1.5 transition-colors"
                            >
                              <input
                                type="checkbox"
                                checked={checkedInstrumentIds.has(inst.id)}
                                onChange={() => handleToggleInstrument(inst.id)}
                                className="w-3 h-3 accent-amber-700 cursor-pointer shrink-0 rounded"
                              />
                              <span className="truncate leading-none">
                                {getInstrumentDisplayName(
                                  inst,
                                  isAdminOrSuperAdmin,
                                )}
                              </span>
                              {isAdminOrSuperAdmin && inst.alias && (
                                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-md bg-violet-50 text-violet-800 border border-violet-200/80 shrink-0">
                                  {inst.alias}
                                </span>
                              )}
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <button
            id="btn-jump-today"
            onClick={jumpToToday}
            className="h-[34px] px-2.5 sm:px-3.5 py-1 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 active:bg-stone-200 text-xs font-semibold text-stone-800 transition cursor-pointer whitespace-nowrap shrink-0 touch-manipulation"
          >
            {t("common.today")}
          </button>

          {/* Date input — flexible width, fills remaining space on the same row */}
          <div className="relative flex items-center flex-1 min-w-0">
            <input
              id="jump-to-date-input"
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className={`w-full min-w-0 h-[34px] py-1 text-xs font-semibold bg-stone-50 border border-stone-200 rounded-xl text-stone-800 tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-amber-600/30 transition cursor-pointer ${
                isAr ? "pr-7 pl-2 sm:pr-8 sm:pl-3" : "pl-7 pr-2 sm:pl-8 sm:pr-3"
              }`}
            />
            <CalendarIcon
              className={`w-3.5 h-3.5 text-stone-500 absolute pointer-events-none ${
                isAr ? "right-2 sm:right-2.5" : "left-2 sm:left-2.5"
              }`}
            />
          </div>
        </div>

        {showHelperText && (
          <div className="rounded-2xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 space-y-2 text-[11px] text-stone-600">
            <p className="text-stone-700 font-medium">
              {t("calendar.selectOpenSlot")}
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-1.5">
                <span className="w-3.5 h-3.5 rounded-md bg-white border border-stone-300 inline-block" />
                <span>{t("common.available")}</span>
              </div>
              {canViewCalendarDetails ? (
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-md bg-indigo-950 border border-indigo-600 inline-block" />
                  <span>{t("calendar.assignedColor")}</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <span className="w-3.5 h-3.5 rounded-md bg-stone-900 inline-block" />
                  <span>{t("common.booked")}</span>
                </div>
              )}
              <div className="text-stone-500">{t("calendar.hoursRange")}</div>
            </div>
          </div>
        )}

        {/* Date navigation row — supports swipe left/right between days */}
        <div
          className="flex items-center gap-2 touch-pan-y select-none"
          onTouchStart={(e) => {
            const touch = e.touches[0];
            if (!touch) return;
            swipeStartRef.current = {
              x: touch.clientX,
              y: touch.clientY,
              active: true,
            };
          }}
          onTouchEnd={(e) => {
            if (!swipeStartRef.current.active) return;
            swipeStartRef.current.active = false;
            const touch = e.changedTouches[0];
            if (!touch) return;
            const dx = touch.clientX - swipeStartRef.current.x;
            const dy = touch.clientY - swipeStartRef.current.y;
            if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
              const goNext = isAr ? dx > 0 : dx < 0;
              navigateDate(goNext ? "next" : "prev");
            }
          }}
        >
          <button
            id="btn-date-prev"
            onClick={() => navigateDate("prev")}
            className="w-8 h-8 flex items-center justify-center rounded-xl border border-stone-200 bg-stone-50/70 text-stone-600 hover:bg-stone-100 hover:text-stone-900 active:bg-stone-200 shrink-0 transition cursor-pointer touch-manipulation"
            title={t("calendar.prevDay")}
          >
            <ChevronLeft className="w-4 h-4 rtl:rotate-180" />
          </button>

          <div className="flex-1 min-w-0 text-center text-xs sm:text-sm font-bold text-stone-800 tracking-wide truncate tabular-nums">
            {parseLocalDate(selectedDate).toLocaleDateString(
              isAr ? "ar-u-nu-latn" : "en-US",
              {
                month: "long",
                year: "numeric",
              },
            )}
          </div>

          <button
            id="btn-date-next"
            onClick={() => navigateDate("next")}
            className="w-8 h-8 flex items-center justify-center rounded-xl border border-stone-200 bg-stone-50/70 text-stone-600 hover:bg-stone-100 hover:text-stone-900 active:bg-stone-200 shrink-0 transition cursor-pointer touch-manipulation"
            title={t("calendar.nextDay")}
          >
            <ChevronRight className="w-4 h-4 rtl:rotate-180" />
          </button>
        </div>

        {/* Date chip strip — centered on the selected date with subtle scroll-edge fades */}
        <ScrollFadeStrip
          id="date-chip-strip"
          innerRef={dateStripRef}
          className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none pt-0.5 scroll-smooth -mx-1 px-1"
        >
          {dateChips.map((chip) => {
            const isSelected = chip.dateStr === selectedDate;
            return (
              <button
                key={chip.dateStr}
                id={`date-chip-${chip.dateStr}`}
                onClick={() => setSelectedDate(chip.dateStr)}
                className={`flex-shrink-0 flex flex-col items-center justify-center w-[50px] sm:w-[58px] h-[46px] sm:h-[48px] rounded-2xl border transition-all cursor-pointer touch-manipulation active:scale-95 tabular-nums ${
                  isSelected
                    ? "bg-amber-800 text-white border-amber-900 shadow-sm font-bold"
                    : chip.isToday
                      ? "bg-amber-50 text-amber-900 border-amber-300 font-semibold hover:bg-amber-100/80"
                      : "bg-stone-50 text-stone-700 border-stone-200 hover:bg-stone-100 hover:border-stone-300"
                }`}
              >
                <span className="text-[10px] font-semibold leading-none opacity-85">
                  {chip.dayName}
                </span>
                <span className="text-sm sm:text-[15px] font-bold leading-none mt-1">
                  {chip.dayNum}
                </span>
              </button>
            );
          })}
        </ScrollFadeStrip>
      </div>

      {/* 3. Resource Timeline Grid */}
      <div
        id="resource-timeline-wrapper"
        className="relative z-10 bg-white rounded-3xl border border-stone-200 shadow-xs"
      >
        {loading && instruments.length === 0 ? (
          <div className="p-16 flex flex-col items-center justify-center gap-3">
            <div className="w-8 h-8 border-3 border-amber-800/20 border-t-amber-800 rounded-full animate-spin" />
            <span className="text-xs text-stone-500 font-medium">
              {t("calendar.loadingSchedule")}
            </span>
          </div>
        ) : error ? (
          <div className="p-12 text-center text-red-700 bg-red-50 text-xs space-y-3 rounded-3xl">
            <p className="font-semibold">{t("calendar.errorLoading")}</p>
            <p className="break-words">{error}</p>
            <button
              onClick={() => fetchAvailability(selectedDate)}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white rounded-xl text-xs font-semibold cursor-pointer touch-manipulation"
            >
              {t("calendar.tryAgain")}
            </button>
          </div>
        ) : Object.keys(groupedInstruments).length === 0 ? (
          <div className="p-16 text-center text-stone-500 text-xs">
            <Music2 className="w-8 h-8 mx-auto mb-2 text-stone-400" />
            <p className="font-semibold text-stone-700 text-sm">
              {t("calendar.noInstrumentsFound")}
            </p>
            <p className="mt-1">{t("calendar.noInstrumentsMatchFilter")}</p>
          </div>
        ) : calendarViewMode === "agenda" ? (
          <div className="divide-y divide-stone-200/80">
            {calendarSlots.map((slotHhmm) => {
              const isHourStart = slotHhmm.endsWith(":00");
              const isCurrentSlot =
                selectedDate === currentDateCairo &&
                slotHhmm === currentSlotHhmm;
              const flatInstruments = Object.values(groupedInstruments).flat();
              const slotBookedCount = flatInstruments.filter(
                (inst) =>
                  !(inst.isOutOfService || (inst as any).is_out_of_service) &&
                  isSlotBooked(inst.id, slotHhmm),
              ).length;
              const slotOpenCount = flatInstruments.filter((inst) => {
                const oos =
                  inst.isOutOfService || (inst as any).is_out_of_service;
                if (oos || isSlotBooked(inst.id, slotHhmm)) return false;
                const vis =
                  inst.visibilityLevel ||
                  (inst as any).visibility_level ||
                  "public";
                return !(
                  isRoomServant &&
                  (vis === "room_stock" ||
                    vis === "service" ||
                    vis === "musician")
                );
              }).length;

              return (
                <section
                  key={slotHhmm}
                  id={isCurrentSlot ? "calendar-now-anchor" : undefined}
                  className={`scroll-mt-24 px-3 py-2.5 sm:px-4 space-y-2 border-s-[3px] ${
                    isCurrentSlot
                      ? "border-s-amber-600 bg-amber-50/45"
                      : isHourStart
                        ? "border-s-stone-300 bg-stone-900/[0.02]"
                        : "border-s-transparent bg-transparent"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isCurrentSlot
                            ? "font-extrabold text-stone-900"
                            : isHourStart
                              ? "font-bold text-stone-900"
                              : "font-semibold text-stone-700"
                        }`}
                      >
                        {formatHhmmTo12Hour(slotHhmm, isAr ? "ar" : "en")}
                      </span>
                      {isCurrentSlot && (
                        <span className="calendar-now-badge rounded-md px-1.5 py-0.5 text-[9px] font-bold leading-none whitespace-nowrap shadow-2xs">
                          {t("common.now")}{" "}
                          {formatHhmmTo12Hour(
                            currentTimeHhmm,
                            isAr ? "ar" : "en",
                          )}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-[10px] font-bold tabular-nums shrink-0">
                      {slotBookedCount > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-stone-900/10 text-stone-700">
                          {t("calendar.bookedCount", {
                            count: slotBookedCount,
                            defaultValue: `${slotBookedCount} booked`,
                          })}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                          {t("calendar.allOpen", { defaultValue: "All open" })}
                        </span>
                      )}
                      {slotBookedCount > 0 && slotOpenCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200/80">
                          {t("calendar.openCount", {
                            count: slotOpenCount,
                            defaultValue: `${slotOpenCount} open`,
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                    {flatInstruments.map((inst) => {
                      const isOutOfService =
                        inst.isOutOfService ||
                        (inst as any).is_out_of_service;
                      const displayName = getInstrumentDisplayName(
                        inst,
                        isAdminOrSuperAdmin,
                      );

                      if (isOutOfService) {
                        return (
                          <div
                            key={`${inst.id}-${slotHhmm}`}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-stone-200 bg-stone-100/70 text-stone-500 text-xs"
                          >
                            <span className="font-semibold truncate">
                              {displayName}
                            </span>
                            <span className="text-[10px] font-bold shrink-0">
                              {t("calendar.outOfServiceShort", {
                                defaultValue: "Unavailable",
                              })}
                            </span>
                          </div>
                        );
                      }

                      if (isSlotBooked(inst.id, slotHhmm)) {
                        const slotRes = getSlotReservation(inst.id, slotHhmm);
                        if (canViewCalendarDetails) {
                          const reservantKey =
                            slotRes?.userId ||
                            slotRes?.userName ||
                            slotRes?.id ||
                            "admin-booking";
                          const colorTheme =
                            getReservantColorTheme(reservantKey);
                          return (
                            <button
                              key={`${inst.id}-${slotHhmm}`}
                              type="button"
                              onClick={() => {
                                if (slotRes?.id) {
                                  onOpenReservationDetail?.(slotRes.id);
                                }
                              }}
                              disabled={!(slotRes?.id && onOpenReservationDetail)}
                              style={{
                                backgroundColor: colorTheme.bgHex,
                                borderColor: colorTheme.borderHex,
                              }}
                              className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-start text-xs shadow-2xs transition cursor-pointer disabled:cursor-default active:scale-[0.99] touch-manipulation min-w-0"
                            >
                              <div className="min-w-0">
                                <div
                                  className="font-bold truncate leading-tight"
                                  style={{ color: colorTheme.nameHex }}
                                >
                                  {displayName}
                                </div>
                                <div
                                  className="text-[10px] truncate opacity-90"
                                  style={{ color: colorTheme.serviceHex }}
                                >
                                  {slotRes?.userName || "Reservant"} ·{" "}
                                  {slotRes?.serviceName || "Reserved Service"}
                                </div>
                              </div>
                            </button>
                          );
                        }

                        return (
                          <div
                            key={`${inst.id}-${slotHhmm}`}
                            className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-stone-900 text-white border border-stone-800 text-xs"
                          >
                            <span className="font-semibold truncate">
                              {displayName}
                            </span>
                            <span className="text-[10px] font-bold text-stone-300 shrink-0">
                              {t("common.booked")}
                            </span>
                          </div>
                        );
                      }

                      const vis =
                        inst.visibilityLevel ||
                        (inst as any).visibility_level ||
                        "public";
                      const restricted =
                        isRoomServant &&
                        (vis === "room_stock" ||
                          vis === "service" ||
                          vis === "musician");
                      if (restricted) return null;

                      return (
                        <button
                          key={`${inst.id}-${slotHhmm}`}
                          type="button"
                          onClick={() =>
                            onSelectSlot(inst, selectedDate, slotHhmm, 1)
                          }
                          className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-stone-200 bg-white hover:border-amber-400 hover:bg-amber-50/70 active:scale-[0.99] text-start text-xs transition cursor-pointer touch-manipulation min-w-0"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-stone-900 truncate leading-tight">
                              {displayName}
                            </div>
                            <div className="text-[10px] text-stone-500 truncate">
                              {inst.type}
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-0.5 px-2 py-1 rounded-lg bg-amber-100 text-amber-900 text-[10px] font-bold shrink-0">
                            <Plus className="w-3 h-3 shrink-0" />
                            <span>{t("calendar.reserveSlot")}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div
            className="overflow-auto overscroll-contain scrollbar-thin rounded-3xl max-h-[calc(100dvh-10.5rem)] lg:max-h-[calc(100dvh-6.75rem)]"
            onScroll={() => {
              if (hoverPreview) setHoverPreview(null);
            }}
            onMouseLeave={clearHoverState}
          >
            <table
              className={`w-full border-collapse min-w-[760px] ${isAr ? "text-right" : "text-left"}`}
            >
              {/* STICKY TOP HEADERS: Instrument Group + Individual Instrument Details */}
              <thead className="sticky top-0 z-30 shadow-xs">
                <tr className="calendar-sticky-group-row border-b border-stone-300/70">
                  {/* Sticky Corner Time column */}
                  <th
                    scope="col"
                    className={`sticky ${
                      isAr
                        ? "right-0 border-l rounded-tr-3xl"
                        : "left-0 border-r rounded-tl-3xl"
                    } z-40 calendar-sticky-corner w-px px-2 py-3 text-[11px] font-bold text-stone-800 border-stone-300/80 tracking-wide text-center whitespace-nowrap`}
                  >
                    {t("common.time")}
                  </th>
                  {Object.entries(groupedInstruments).map(
                    ([typeName, typeInsts]) => (
                      <th
                        key={typeName}
                        colSpan={typeInsts.length}
                        className={`px-3 py-2.5 text-center text-xs font-bold text-stone-900 ${
                          isAr
                            ? "border-l last:border-l-0 last:rounded-tl-3xl"
                            : "border-r last:border-r-0 last:rounded-tr-3xl"
                        } border-stone-300/60 bg-transparent tracking-wide`}
                      >
                        <div className="flex items-center justify-center gap-1.5 whitespace-nowrap">
                          <Music2 className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                          <span>{typeName}</span>
                          <span className="text-[11px] font-medium text-stone-600 tabular-nums">
                            · {typeInsts.length}
                          </span>
                        </div>
                      </th>
                    ),
                  )}
                </tr>

                {/* INDIVIDUAL COLUMN HEADERS: Instrument Details */}
                <tr className="calendar-sticky-inst-row border-b border-stone-300/80">
                  <th
                    scope="col"
                    className={`sticky ${
                      isAr ? "right-0 border-l" : "left-0 border-r"
                    } z-40 calendar-sticky-corner w-px px-2 py-3 text-[10px] font-semibold text-stone-700 border-stone-300/80 text-center whitespace-nowrap`}
                  >
                    {t("calendar.slot30m")}
                  </th>
                  {Object.values(groupedInstruments).flatMap((typeInsts) =>
                    typeInsts.map((inst) => (
                        <th
                          key={inst.id}
                          id={`instrument-col-header-${inst.id}`}
                          onClick={() => onSelectInstrument(inst)}
                          onMouseEnter={() => {
                            if (finePointerRef.current) {
                              setHoveredColInstId(inst.id);
                            }
                          }}
                          className={`p-3 w-48 min-w-[180px] max-w-[220px] ${
                            isAr
                              ? "border-l last:border-l-0"
                              : "border-r last:border-r-0"
                          } ${
                            hoveredColInstId === inst.id
                              ? "calendar-crosshair-header"
                              : ""
                          } border-stone-200 align-top hover:bg-amber-50/75 active:bg-amber-100/80 transition-colors cursor-pointer group select-none touch-manipulation`}
                          title={
                            t("calendar.tapToViewProfile") ||
                            "Tap to view instrument profile & full schedule"
                          }
                        >
                          <div className="flex flex-col gap-2">
                            {/* Header row: photo + name + chevron */}
                            <div className="flex items-center gap-2.5">
                              <div className="w-9 h-9 rounded-xl bg-stone-100 border border-stone-200 text-stone-700 flex items-center justify-center shrink-0 overflow-hidden shadow-2xs group-hover:bg-amber-100 group-hover:border-amber-300 transition">
                                {inst.photoUrl ? (
                                  <img
                                    src={inst.photoUrl}
                                    alt={inst.name}
                                    referrerPolicy="no-referrer"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Music2 className="w-4 h-4 text-stone-400 group-hover:text-amber-700 transition" />
                                )}
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-bold text-stone-900 group-hover:text-amber-900 transition truncate underline decoration-dotted decoration-amber-400/70 underline-offset-2">
                                    {inst.name}
                                  </span>
                                  <ChevronRight className="w-3.5 h-3.5 text-amber-600 group-hover:text-amber-800 group-hover:translate-x-0.5 shrink-0 transition-all rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
                                </div>
                                {inst.alias && (
                                  <div className="mt-0.5 flex items-center">
                                    <span
                                      className="inline-block max-w-full truncate text-[10px] font-semibold px-1.5 py-0.5 bg-violet-50 text-violet-800 border border-violet-200/90 rounded-md shadow-2xs leading-tight"
                                      title={inst.alias}
                                    >
                                      {inst.alias}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>

                              {/* Booking Mode + Fee chips */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              {/* Booking Mode Chip */}
                              {isAdminOrSuperAdmin ? (
                                <button
                                  type="button"
                                  id={`calendar-toggle-mode-btn-${inst.id}`}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleBookingMode(inst);
                                  }}
                                  disabled={updatingModeId === inst.id}
                                  title={`Admin Quick-Toggle: Click to switch to ${
                                    inst.bookingMode === "instant"
                                      ? "Manual Approval"
                                      : "Instant Booking"
                                  }`}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition shadow-2xs hover:scale-105 active:scale-95 touch-manipulation ${
                                    inst.bookingMode === "instant"
                                      ? "bg-emerald-100 hover:bg-emerald-200 text-emerald-800 border border-emerald-300"
                                      : "bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300"
                                  } ${updatingModeId === inst.id ? "opacity-50 cursor-wait" : ""}`}
                                >
                                  {inst.bookingMode === "instant" ? (
                                    <>
                                      <Zap className="w-2.5 h-2.5" />
                                      <span>{t("common.instant")}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Clock className="w-2.5 h-2.5" />
                                      <span>{t("common.manual")}</span>
                                    </>
                                  )}
                                </button>
                              ) : (
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                    inst.bookingMode === "instant"
                                      ? "bg-emerald-100 text-emerald-800 border border-emerald-200"
                                      : "bg-amber-100 text-amber-900 border border-amber-200"
                                  }`}
                                >
                                  {inst.bookingMode === "instant" ? (
                                    <>
                                      <Zap className="w-2.5 h-2.5" />
                                      <span>{t("common.instant")}</span>
                                    </>
                                  ) : (
                                    <>
                                      <Clock className="w-2.5 h-2.5" />
                                      <span>{t("common.manual")}</span>
                                    </>
                                  )}
                                </span>
                              )}

                              {/* Out of Service Chip */}
                              {(inst.isOutOfService || (inst as any).is_out_of_service) && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                                  <AlertTriangle className="w-2.5 h-2.5 text-rose-600" />
                                  <span>{t("common.outOfService")}</span>
                                </span>
                              )}

                              {/* Visibility Level Chip (if musician or room_stock or service) */}
                              {inst.visibilityLevel === "musician" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  <span>{t("common.musicians")}</span>
                                </span>
                              )}
                              {inst.visibilityLevel === "room_stock" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                                  <span>{t("common.roomStock")}</span>
                                </span>
                              )}
                              {inst.visibilityLevel === "service" && (
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                                  <span>{inst.serviceName || t("common.service")}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </th>
                      ))
                  )}
                </tr>
              </thead>

              {/* TIMELINE BODY (30-minute rows) */}
              <tbody>
                {calendarSlots.map((slotHhmm, rowIdx) => {
                  const isHourStart = slotHhmm.endsWith(":00");
                  const isLastRow = rowIdx === calendarSlots.length - 1;
                  const isCurrentSlot =
                    selectedDate === currentDateCairo &&
                    slotHhmm === currentSlotHhmm;
                  const isRowHovered = hoveredRowSlot === slotHhmm;
                  return (
                    <tr
                      key={slotHhmm}
                      id={isCurrentSlot ? "calendar-now-anchor" : undefined}
                      style={
                        {
                          "--calendar-now-offset": `${currentTimeOffset * 100}%`,
                        } as React.CSSProperties
                      }
                      className={`scroll-mt-28 transition-colors ${
                        isHourStart
                          ? "bg-stone-900/[0.025] border-t border-stone-200/80"
                          : "bg-transparent border-t border-stone-100"
                      } ${isCurrentSlot ? "calendar-now-row" : ""} ${
                        isRowHovered ? "calendar-crosshair-row" : ""
                      } first:border-t-0`}
                    >
                      {/* Sticky Time Label Column */}
                      <td
                        onMouseEnter={() => {
                          if (finePointerRef.current) {
                            setHoveredRowSlot(slotHhmm);
                            setHoverPreview(null);
                          }
                        }}
                        className={`sticky ${
                          isAr
                            ? `right-0 border-l ${isLastRow ? "rounded-br-3xl" : ""}`
                            : `left-0 border-r ${isLastRow ? "rounded-bl-3xl" : ""}`
                        } z-10 w-px px-2 py-2 text-center text-[11px] font-mono tabular-nums whitespace-nowrap border-stone-300/80 select-none backdrop-blur-md transition-colors ${
                          isRowHovered
                            ? "calendar-crosshair-time font-bold"
                            : isHourStart
                              ? "font-bold text-stone-900 bg-stone-200/75"
                              : "text-stone-700 bg-stone-100/65 font-medium"
                        }`}
                      >
                        {isCurrentSlot && (
                          <span
                            aria-hidden="true"
                            className={`calendar-now-dot pointer-events-none absolute h-2 w-2 rounded-full -translate-y-1/2 z-20 ${
                              isAr
                                ? "left-0 -translate-x-1/2"
                                : "right-0 translate-x-1/2"
                            }`}
                            style={{ top: `${currentTimeOffset * 100}%` }}
                          />
                        )}
                        <div className="flex flex-col items-center gap-0.5">
                          {isCurrentSlot && (
                            <span className="calendar-now-badge rounded-md px-1.5 py-0.5 text-[9px] font-bold leading-none whitespace-nowrap shadow-2xs">
                              {t("common.now")}{" "}
                              {formatHhmmTo12Hour(
                                currentTimeHhmm,
                                isAr ? "ar" : "en",
                              )}
                            </span>
                          )}
                          <span
                            className={
                              isCurrentSlot
                                ? "calendar-now-time-label"
                                : undefined
                            }
                          >
                            {formatHhmmTo12Hour(slotHhmm, isAr ? "ar" : "en")}
                          </span>
                        </div>
                      </td>

                      {/* Instrument Slot Cells */}
                      {Object.values(groupedInstruments).flatMap((typeInsts) =>
                        typeInsts.map((inst) => {
                          const isOutOfService =
                            inst.isOutOfService ||
                            (inst as any).is_out_of_service;

                          const isColHovered = hoveredColInstId === inst.id;
                          const crosshairColClass = isColHovered
                            ? "calendar-crosshair-col"
                            : "";

                          if (isOutOfService) {
                            return (
                              <td
                                key={`${inst.id}-${slotHhmm}`}
                                id={`slot-disabled-${inst.id}-${slotHhmm}`}
                                onMouseEnter={(e) =>
                                  handleCellEnter(e, inst, slotHhmm, {
                                    isOutOfService: true,
                                  })
                                }
                                className={`p-1.5 ${
                                  isAr
                                    ? "border-l last:border-l-0"
                                    : "border-r last:border-r-0"
                                } ${crosshairColClass} border-stone-200 text-center select-none bg-transparent transition-colors`}
                              >
                                <div
                                  className="w-full min-h-[36px] py-1.5 px-2 rounded-xl flex items-center justify-center text-[10px] font-semibold bg-stone-900/[0.05] text-stone-500 border border-stone-900/10 cursor-not-allowed select-none"
                                  title="Instrument is out of service"
                                >
                                  <span className="text-[10px] tracking-wide">
                                    Unavailable
                                  </span>
                                </div>
                              </td>
                            );
                          }

                          const booked = isSlotBooked(inst.id, slotHhmm);
                          const userOwn = isUserOwnBooking(inst.id, slotHhmm);

                          if (booked) {
                            const slotRes = getSlotReservation(
                              inst.id,
                              slotHhmm,
                            );
                            const isOffGridFlexible =
                              flexibleTime &&
                              Boolean(slotRes?.startHhmm && slotRes?.endHhmm) &&
                              ((!slotRes!.startHhmm.endsWith(":00") &&
                                !slotRes!.startHhmm.endsWith(":30")) ||
                                (!slotRes!.endHhmm.endsWith(":00") &&
                                  !slotRes!.endHhmm.endsWith(":30")) ||
                                hhmmToMinutes(slotRes!.startHhmm) < 9 * 60 ||
                                hhmmToMinutes(slotRes!.endHhmm) > 22 * 60);
                            const exactRangeLabel =
                              isOffGridFlexible && slotRes
                                ? `${formatHhmmTo12Hour(slotRes.startHhmm, isAr ? "ar" : "en")} – ${formatHhmmTo12Hour(slotRes.endHhmm, isAr ? "ar" : "en")}`
                                : null;

                            if (canViewCalendarDetails) {
                              const reservantKey =
                                slotRes?.userId ||
                                slotRes?.userName ||
                                slotRes?.id ||
                                "admin-booking";
                              const colorTheme =
                                getReservantColorTheme(reservantKey);
                              const reservantName =
                                slotRes?.userName || "Reservant";
                              const serviceName =
                                slotRes?.serviceName || "Reserved Service";

                              return (
                                <td
                                  key={`${inst.id}-${slotHhmm}`}
                                  id={`slot-booked-${inst.id}-${slotHhmm}`}
                                  onMouseEnter={(e) =>
                                    handleCellEnter(e, inst, slotHhmm, {
                                      reservation: slotRes,
                                    })
                                  }
                                  className={`p-1.5 ${
                                    isAr
                                      ? "border-l last:border-l-0"
                                      : "border-r last:border-r-0"
                                  } ${crosshairColClass} border-stone-200 text-center select-none transition-colors`}
                                >
                                  <div
                                    role={
                                      slotRes?.id && onOpenReservationDetail
                                        ? "button"
                                        : undefined
                                    }
                                    tabIndex={
                                      slotRes?.id && onOpenReservationDetail
                                        ? 0
                                        : undefined
                                    }
                                    onClick={() => {
                                      if (slotRes?.id) {
                                        onOpenReservationDetail?.(slotRes.id);
                                      }
                                    }}
                                    onKeyDown={(event) => {
                                      if (
                                        slotRes?.id &&
                                        (event.key === "Enter" ||
                                          event.key === " ")
                                      ) {
                                        event.preventDefault();
                                        onOpenReservationDetail?.(slotRes.id);
                                      }
                                    }}
                                    className={`w-full min-h-[36px] py-1.5 px-2 rounded-xl flex flex-col items-center justify-center text-[10px] font-medium shadow-2xs transition-all border overflow-hidden ${
                                      slotRes?.id && onOpenReservationDetail
                                        ? "cursor-pointer hover:brightness-95 hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-amber-500/60"
                                        : ""
                                    }`}
                                    style={{
                                      backgroundColor: colorTheme.bgHex,
                                      borderColor: colorTheme.borderHex,
                                    }}
                                    title={`Reserved by: ${reservantName} | Service: ${serviceName} (${exactRangeLabel || formatHhmmTo12Hour(slotHhmm, isAr ? "ar" : "en")})`}
                                  >
                                    <div className="flex flex-col items-center justify-center leading-tight w-full overflow-hidden text-center">
                                      <span
                                        className="font-bold truncate max-w-full text-[10px]"
                                        style={{ color: colorTheme.nameHex }}
                                        title={reservantName}
                                      >
                                        <span className="truncate">
                                          {reservantName}
                                        </span>
                                      </span>
                                      <span
                                        className="text-[9px] truncate max-w-full opacity-90"
                                        style={{ color: colorTheme.serviceHex }}
                                        title={serviceName}
                                      >
                                        {exactRangeLabel
                                          ? `${serviceName} · ${exactRangeLabel}`
                                          : serviceName}
                                      </span>
                                    </div>
                                  </div>
                                </td>
                              );
                            }

                            // Regular users: single "Booked" label for every booked slot
                            return (
                              <td
                                key={`${inst.id}-${slotHhmm}`}
                                id={`slot-booked-${inst.id}-${slotHhmm}`}
                                onMouseEnter={(e) =>
                                  handleCellEnter(e, inst, slotHhmm, {
                                    reservation: slotRes,
                                  })
                                }
                                className={`p-1.5 ${
                                  isAr
                                    ? "border-l last:border-l-0"
                                    : "border-r last:border-r-0"
                                } ${crosshairColClass} border-stone-200 text-center select-none transition-colors`}
                              >
                                <div
                                  className="w-full min-h-[36px] py-1.5 px-2 rounded-xl flex flex-col items-center justify-center text-[10px] font-bold shadow-2xs bg-stone-900 text-white border border-stone-800 select-none"
                                  title={
                                    exactRangeLabel
                                      ? `${t("common.booked")} (${exactRangeLabel})`
                                      : t("common.booked")
                                  }
                                >
                                  <span className="tracking-wide text-[10px] font-semibold text-white">
                                    {t("common.booked")}
                                  </span>
                                  {exactRangeLabel && (
                                    <span className="text-[8px] font-medium text-stone-300 truncate max-w-full tabular-nums">
                                      {exactRangeLabel}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          }

                          const instVisibility =
                            inst.visibilityLevel ||
                            (inst as any).visibility_level ||
                            "public";
                          const isRestrictedForRoomServant =
                            isRoomServant &&
                            (instVisibility === "room_stock" ||
                              instVisibility === "service" ||
                              instVisibility === "musician");

                          if (isRestrictedForRoomServant) {
                            return (
                              <td
                                key={`${inst.id}-${slotHhmm}`}
                                id={`slot-free-${inst.id}-${slotHhmm}`}
                                onMouseEnter={(e) =>
                                  handleCellEnter(e, inst, slotHhmm, {
                                    isRestricted: true,
                                  })
                                }
                                className={`p-1.5 ${
                                  isAr
                                    ? "border-l last:border-l-0"
                                    : "border-r last:border-r-0"
                                } ${crosshairColClass} border-stone-200 select-none transition-colors`}
                              >
                                <div className="w-full min-h-[36px] rounded-xl bg-stone-900/[0.025]" />
                              </td>
                            );
                          }

                          // Free Slot -> Tappable
                          return (
                            <td
                              key={`${inst.id}-${slotHhmm}`}
                              id={`slot-free-${inst.id}-${slotHhmm}`}
                              onMouseEnter={(e) =>
                                handleCellEnter(e, inst, slotHhmm)
                              }
                              onClick={() =>
                                onSelectSlot(inst, selectedDate, slotHhmm, 1)
                              }
                              className={`p-1.5 ${
                                isAr
                                  ? "border-l last:border-l-0"
                                  : "border-r last:border-r-0"
                              } ${crosshairColClass} border-stone-200 cursor-pointer group/cell touch-manipulation transition-colors`}
                              title={`Tap to reserve ${inst.name} at ${formatHhmmTo12Hour(slotHhmm, isAr ? "ar" : "en")}`}
                            >
                              <div className="w-full min-h-[36px] rounded-xl bg-transparent border border-transparent group-hover/cell:border-amber-400/70 group-hover/cell:bg-amber-50/80 text-transparent group-hover/cell:text-amber-900 flex items-center justify-center text-xs font-semibold transition-all">
                                <Plus
                                  className={`w-3.5 h-3.5 ${isAr ? "ml-1" : "mr-1"}`}
                                />
                                <span className="text-[11px]">
                                  {t("calendar.reserveSlot")}
                                </span>
                              </div>
                            </td>
                          );
                        }),
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {/* Lightweight desktop hover preview tooltip */}
      {hoverPreview && typeof window !== "undefined" && (() => {
        const { x, y, inst, slotHhmm, reservation, isOutOfService, isRestricted } =
          hoverPreview;
        const previewWidth = 248;
        const margin = 12;
        const clampedLeft = Math.max(
          margin,
          Math.min(x - previewWidth / 2, window.innerWidth - previewWidth - margin),
        );
        const showBelow = y < 140;
        const endMins = hhmmToMinutes(slotHhmm) + 30;
        const slotEndHhmm = `${String(Math.floor(endMins / 60)).padStart(2, "0")}:${String(endMins % 60).padStart(2, "0")}`;
        const timeSpanLabel = reservation?.startHhmm && reservation?.endHhmm
          ? `${formatHhmmTo12Hour(reservation.startHhmm, isAr ? "ar" : "en")} – ${formatHhmmTo12Hour(reservation.endHhmm, isAr ? "ar" : "en")}`
          : `${formatHhmmTo12Hour(slotHhmm, isAr ? "ar" : "en")} – ${formatHhmmTo12Hour(slotEndHhmm, isAr ? "ar" : "en")}`;
        const displayName = getInstrumentDisplayName(inst, isAdminOrSuperAdmin);
        const statusText = isOutOfService
          ? t("common.outOfService")
          : reservation
            ? canViewCalendarDetails
              ? t(`common.${reservation.status}`, reservation.status)
              : t("common.booked")
            : isRestricted
              ? t("common.unavailable", { defaultValue: "Restricted" })
              : t("common.available");
        const statusClass = isOutOfService
          ? "bg-rose-100 text-rose-800 border-rose-200"
          : reservation
            ? reservation.status === "pending"
              ? "bg-amber-100 text-amber-900 border-amber-200"
              : reservation.status === "approved" || reservation.status === "ongoing"
                ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                : "bg-stone-900 text-white border-stone-800"
            : isRestricted
              ? "bg-stone-100 text-stone-600 border-stone-200"
              : "bg-emerald-50 text-emerald-800 border-emerald-200";

        return (
          <div
            role="tooltip"
            dir={isAr ? "rtl" : "ltr"}
            style={{
              left: `${clampedLeft}px`,
              top: showBelow ? `${y + 58}px` : `${y - 8}px`,
              transform: showBelow ? "none" : "translateY(-100%)",
              width: `${previewWidth}px`,
            }}
            className="hidden lg:block calendar-hover-preview pointer-events-none fixed z-[90] rounded-2xl border p-2.5 shadow-xl text-xs space-y-1.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-stone-900 truncate leading-tight">
                  {displayName}
                </div>
                <div className="text-[10px] text-stone-500 truncate">
                  {inst.type}
                  {isAdminOrSuperAdmin && inst.alias ? ` · ${inst.alias}` : ""}
                </div>
              </div>
              <span
                className={`shrink-0 px-1.5 py-0.5 rounded-md border text-[9px] font-bold uppercase tracking-wide whitespace-nowrap ${statusClass}`}
              >
                {statusText}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-stone-700">
              <Clock className="w-3 h-3 text-amber-700 shrink-0" />
              <span className="truncate">{timeSpanLabel}</span>
            </div>

            {reservation && canViewCalendarDetails && (
              <div className="border-t border-stone-200/80 pt-1.5 space-y-0.5">
                <div className="text-[11px] font-semibold text-stone-900 truncate">
                  {reservation.serviceName || t("common.service")}
                </div>
                <div className="text-[10px] text-stone-600 truncate">
                  {reservation.userName || t("common.member")}
                </div>
              </div>
            )}

            {!isOutOfService && !isRestricted && (
              <div className="text-[10px] font-medium text-amber-800/90 pt-0.5">
                {reservation
                  ? canViewCalendarDetails && onOpenReservationDetail
                    ? t("calendar.hoverOpenDetails", {
                        defaultValue: "Click to view booking details",
                      })
                    : null
                  : t("calendar.hoverQuickReserve", {
                      defaultValue:
                        inst.bookingMode === "instant"
                          ? "Instant booking · Click to reserve"
                          : "Manual review · Click to reserve",
                    })}
              </div>
            )}
          </div>
        );
      })()}
      <BackToTopButton
        targetId="calendar-top-anchor"
        positionClass="bottom-[calc(var(--mobile-bottom-nav-height,0px)+4.5rem)] lg:bottom-6 end-4"
      />
    </div>
  );
};
