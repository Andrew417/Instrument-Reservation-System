import React, { useState, useEffect, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext.tsx";
import { Instrument } from "./AvailabilityCalendar.tsx";
import {
  formatDisplayDate,
  formatHhmmTo12Hour,
  getLocalDateString,
  getCairoDateString,
  getCairoTimeString,
  isConditionCheckWindowOpen,
} from "../lib/date-utils";
import { getReservationInstrumentDisplayName } from "../lib/instrument-display";
import { useWindowExpiryTimer } from "../hooks/useWindowExpiryTimer";
import {
  Calendar,
  Clock,
  Music2,
  DollarSign,
  Shield,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  X,
  Repeat,
  Sparkles,
  ArrowRight,
  Info,
  CalendarRange,
  Layers,
  ChevronDown,
  ChevronUp,
  Edit,
  Trash2,
  Plus,
  Sun,
  ShieldCheck,
  Church,
  CheckSquare,
  Eye,
  CalendarDays,
} from "lucide-react";
import { getStatusColor } from "../lib/status-colors.ts";
import { SearchInput } from "./shared/SearchInput";
import { SortPopover } from "./shared/SortPopover";
import { useReservationSortOptions } from "../hooks/useReservationSortOptions";
import {
  type ReservationSortKey,
  buildSortableMeta,
  compareSortableReservations,
  matchesReservationSearch,
} from "../lib/reservation-sort";
import { useSessionState } from "../hooks/useSessionState";
import { BackToTopButton } from "./shared/BackToTopButton";
import { useLongPressMultiSelect } from "../hooks/useLongPressMultiSelect";
import {
  UniversalBulkBar,
  type UniversalBulkAction,
} from "./shared/UniversalBulkBar";
import { BulkActionModal } from "./shared/BulkActionModal";

const MY_RESERVATIONS_SORT_KEYS: ReservationSortKey[] = [
  "soonest",
  "latest_date",
  "newest",
  "oldest",
  "service_az",
  "instrument_az",
  "outside_first",
];

const STATUS_LABEL_KEYS: Record<string, string> = {
  pending: "common.pending",
  approved: "common.approved",
  rejected: "common.rejected",
  cancelled: "common.cancelled",
  ongoing: "common.ongoing",
  completed: "common.completed",
  expired: "common.expired",
};

const getReservationStripeClass = (status: string) => {
  if (status === "pending") return "border-s-amber-500";
  if (status === "approved" || status === "ongoing")
    return "border-s-emerald-600";
  if (status === "rejected" || status === "cancelled")
    return "border-s-rose-400";
  return "border-s-stone-300";
};

export interface MyReservationsProps {
  allInstruments: Instrument[];
  onOpenNewReservation: () => void;
  onOpenMinistryProfile?: () => void;
  onOpenConditionCheck?: (reservation: any) => void;
  onSelectReservationDetail: (
    reservationId: string,
    orderedIds?: string[],
  ) => void;
  onEditReservation: (reservation: any) => void;
  onViewInCalendar?: (date: string) => void;
  refreshTrigger?: number;
}

interface GroupedSeries {
  seriesId: string;
  instrumentName: string;
  instrumentType: string;
  bookingMode: string;
  serviceName: string;
  serviceLocation?: string;
  patternType: string;
  reservationType: string;
  feeSnapshot: string | null;
  occurrences: any[];
  earliestStart: Date;
  latestEnd: Date;
}

export const MyReservations: React.FC<MyReservationsProps> = ({
  allInstruments,
  onOpenNewReservation,
  onOpenMinistryProfile,
  onOpenConditionCheck,
  onSelectReservationDetail,
  onEditReservation,
  onViewInCalendar,
  refreshTrigger = 0,
}) => {
  const { profile, sessionToken } = useAuth();
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === "ar";
  const isAdmin = Boolean(
    profile?.role === "admin" ||
    profile?.role === "super_admin" ||
    profile?.isSuperAdmin,
  );

  const [activeTab, setActiveTab] = useSessionState<
    "upcoming" | "pending" | "past"
  >("member.state.myReservationsTab", "upcoming");
  const [searchQuery, setSearchQuery] = useSessionState(
    "member.state.myReservationsSearch",
    "",
  );
  const [sortBy, setSortBy] = useSessionState<ReservationSortKey>(
    "member.state.myReservationsSort",
    "soonest",
  );
  const [showSortPopover, setShowSortPopover] = useState(false);
  const sortOptions = useReservationSortOptions(MY_RESERVATIONS_SORT_KEYS);

  const [expandedSeries, setExpandedSeries] = useState<Record<string, boolean>>(
    {},
  );
  const [expandedMetaIds, setExpandedMetaIds] = useState<
    Record<string, boolean>
  >({});
  const toggleMetaExpanded = (id: string) => {
    setExpandedMetaIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const [cancellingItem, setCancellingItem] = useState<{
    id: string;
    mode: "single" | "series" | "batch";
    title: string;
    batchIds?: string[];
    seriesId?: string;
  } | null>(null);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [reservations, setReservations] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const conditionWindowNow = useWindowExpiryTimer(30_000);

  const fetchMyReservations = async () => {
    if (!profile) return;
    setLoading(true);
    setFetchError(null);
    try {
      const res = await fetch(
        `/api/reservations?userId=${encodeURIComponent(profile.id)}`,
        {
          headers: {
            Authorization: `Bearer ${sessionToken || ""}`,
          },
        },
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFetchError(data.error || t("myReservations.fetchError"));
        setLoading(false);
        return;
      }
      setReservations(data.reservations || []);
    } catch (err: any) {
      setFetchError(err.message || t("myReservations.networkError"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMyReservations();
  }, [profile?.id, refreshTrigger, sessionToken]);


  const [selectedOccurrencesBySeries, setSelectedOccurrencesBySeries] =
    useState<Record<string, string[]>>({});
  const [seriesSelectMode, setSeriesSelectMode] = useState<
    Record<string, boolean>
  >({});

  const toggleSeriesSelectMode = (seriesId: string) => {
    setSeriesSelectMode((prev) => {
      const nextVal = !prev[seriesId];
      if (!nextVal) {
        clearOccurrenceSelectionInSeries(seriesId);
      }
      return { ...prev, [seriesId]: nextVal };
    });
  };

  const toggleOccurrenceSelection = (seriesId: string, occId: string) => {
    setSelectedOccurrencesBySeries((prev) => {
      const current = prev[seriesId] || [];
      const next = current.includes(occId)
        ? current.filter((id) => id !== occId)
        : [...current, occId];
      return { ...prev, [seriesId]: next };
    });
  };

  const selectAllOccurrencesInSeries = (seriesId: string, occIds: string[]) => {
    setSelectedOccurrencesBySeries((prev) => ({
      ...prev,
      [seriesId]: occIds,
    }));
  };

  const clearOccurrenceSelectionInSeries = (seriesId: string) => {
    setSelectedOccurrencesBySeries((prev) => {
      const copy = { ...prev };
      delete copy[seriesId];
      return copy;
    });
  };

  const toggleSeriesExpansion = (seriesId: string) => {
    setExpandedSeries((prev) => ({
      ...prev,
      [seriesId]: !prev[seriesId],
    }));
  };

  const executeCancellation = async () => {
    if (!cancellingItem || !profile) return;
    setIsCancelling(true);
    setCancelError(null);
    try {
      if (cancellingItem.mode === "batch") {
        const ids = cancellingItem.batchIds || [];
        for (const singleId of ids) {
          const res = await fetch(`/api/reservations/${singleId}/cancel`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({
              userId:
                profile.role === "admin" || profile.role === "super_admin"
                  ? null
                  : profile.id,
              adminId:
                profile.role === "admin" || profile.role === "super_admin"
                  ? profile.id
                  : null,
              cancelMode: "single",
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            setCancelError(data.error || t("myReservations.cancelFailed"));
            setIsCancelling(false);
            return;
          }
        }
        if (cancellingItem.seriesId) {
          clearOccurrenceSelectionInSeries(cancellingItem.seriesId);
        }
        setIsCancelling(false);
        setCancellingItem(null);
        fetchMyReservations();
        return;
      }

      const res = await fetch(`/api/reservations/${cancellingItem.id}/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          userId:
            profile.role === "admin" || profile.role === "super_admin"
              ? null
              : profile.id,
          adminId:
            profile.role === "admin" || profile.role === "super_admin"
              ? profile.id
              : null,
          cancelMode: cancellingItem.mode,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setCancelError(data.error || t("myReservations.cancelFailed"));
        setIsCancelling(false);
        return;
      }

      setIsCancelling(false);
      setCancellingItem(null);
      fetchMyReservations();
    } catch (err: any) {
      setCancelError(err.message || t("myReservations.cancelProcessError"));
      setIsCancelling(false);
    }
  };

  const categorizedData = useMemo(() => {
    const now = new Date();

    const upcomingList: any[] = [];
    const pendingList: any[] = [];
    const pastList: any[] = [];

    const seriesMap: Record<string, any[]> = {};
    const standaloneList: any[] = [];

    reservations.forEach((r) => {
      if (r.series_id) {
        if (!seriesMap[r.series_id]) {
          seriesMap[r.series_id] = [];
        }
        seriesMap[r.series_id].push(r);
      } else {
        standaloneList.push(r);
      }
    });

    const seriesGroups: GroupedSeries[] = Object.entries(seriesMap).map(
      ([seriesId, occs]) => {
        const sorted = [...occs].sort(
          (a, b) =>
            new Date(a.start_time).getTime() - new Date(b.start_time).getTime(),
        );
        const first = sorted[0];
        const last = sorted[sorted.length - 1];

        return {
          seriesId,
          instrumentName:
            first.is_type_request && !first.instrument_id
              ? `${t("reservations.awaitingAssignment", { defaultValue: "Awaiting assignment" })} (${first.requested_type || "Type Request"})`
              : getReservationInstrumentDisplayName(first, isAdmin),
          instrumentType: first.requested_type || first.instrument_type || "General",
          bookingMode: first.booking_mode || "manual",
          serviceName:
            first.service_name || t("myReservations.churchServiceFallback"),
          serviceLocation:
            first.service_location || first.serviceLocation || "",
          patternType: first.series_pattern_type || "weekly",
          reservationType: first.reservation_type || "in_church",
          feeSnapshot: first.fee_snapshot,
          occurrences: sorted,
          earliestStart: new Date(first.start_time),
          latestEnd: new Date(last.end_time),
        };
      },
    );

    standaloneList.forEach((r) => {
      const start = new Date(r.start_time);
      const end = new Date(r.end_time);

      if (r.status === "pending") {
        pendingList.push({ type: "single", data: r, time: start });
      } else if (r.status === "approved" || r.status === "ongoing") {
        if (end > now) {
          upcomingList.push({ type: "single", data: r, time: start });
        } else {
          pastList.push({ type: "single", data: r, time: start });
        }
      } else {
        pastList.push({ type: "single", data: r, time: start });
      }
    });

    seriesGroups.forEach((sg) => {
      const hasPending = sg.occurrences.some((o) => o.status === "pending");
      const hasUpcomingApproved = sg.occurrences.some(
        (o) =>
          (o.status === "approved" || o.status === "ongoing") &&
          new Date(o.end_time) > now,
      );
      const allPastOrInactive = sg.occurrences.every(
        (o) =>
          new Date(o.end_time) <= now ||
          o.status === "cancelled" ||
          o.status === "rejected" ||
          o.status === "completed",
      );

      if (hasPending) {
        pendingList.push({ type: "series", data: sg, time: sg.earliestStart });
      } else if (hasUpcomingApproved) {
        upcomingList.push({ type: "series", data: sg, time: sg.earliestStart });
      } else if (allPastOrInactive) {
        pastList.push({ type: "series", data: sg, time: sg.earliestStart });
      } else {
        upcomingList.push({ type: "series", data: sg, time: sg.earliestStart });
      }
    });

    upcomingList.sort((a, b) => a.time.getTime() - b.time.getTime());
    pendingList.sort((a, b) => a.time.getTime() - b.time.getTime());
    pastList.sort((a, b) => b.time.getTime() - a.time.getTime());

    return { upcomingList, pendingList, pastList };
  }, [reservations, t]);

  const currentList =
    activeTab === "upcoming"
      ? categorizedData.upcomingList
      : activeTab === "pending"
        ? categorizedData.pendingList
        : categorizedData.pastList;

  const visibleList = useMemo(() => {
    const trimmed = searchQuery.trim();
    const translateStatus = (status: string) =>
      t(STATUS_LABEL_KEYS[status] || `common.${status}`, {
        defaultValue: status,
      });

    const filtered = trimmed
      ? currentList.filter((item) => {
          const rows =
            item.type === "series" ? item.data.occurrences : [item.data];
          return rows.some((r: any) =>
            matchesReservationSearch(r, trimmed, undefined, translateStatus),
          );
        })
      : currentList;

    const effectiveSort: ReservationSortKey =
      activeTab === "past" && sortBy === "soonest" && !trimmed
        ? "latest_date"
        : sortBy;
    const locale = isRTL ? "ar" : "en";

    return [...filtered].sort((a, b) => {
      const aRows = a.type === "series" ? a.data.occurrences : [a.data];
      const bRows = b.type === "series" ? b.data.occurrences : [b.data];
      const aStatus =
        a.type === "series"
          ? a.data.occurrences[0]?.status || ""
          : a.data.status || "";
      const bStatus =
        b.type === "series"
          ? b.data.occurrences[0]?.status || ""
          : b.data.status || "";
      return compareSortableReservations(
        buildSortableMeta(aRows, aStatus),
        buildSortableMeta(bRows, bStatus),
        effectiveSort,
        locale,
      );
    });
  }, [currentList, searchQuery, sortBy, activeTab, isRTL, t]);

  const visibleReservationIds = useMemo(
    () =>
      visibleList.flatMap((item) =>
        item.type === "series"
          ? item.data.occurrences.map((o: any) => o.id)
          : [item.data.id],
      ),
    [visibleList],
  );

  const cancellableVisibleIds = useMemo(() => {
    const now = new Date();
    return visibleList.flatMap((item) => {
      const rows =
        item.type === "series" ? item.data.occurrences : [item.data];
      return rows
        .filter((r: any) => {
          const end = new Date(r.end_time || r.endTime);
          return (
            end >= now &&
            r.status !== "cancelled" &&
            r.status !== "rejected"
          );
        })
        .map((r: any) => String(r.id));
    });
  }, [visibleList]);

  const [bulkCancelOpen, setBulkCancelOpen] = useState(false);
  const [bulkCancelling, setBulkCancelling] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);

  const bulkLongPress = useLongPressMultiSelect({
    orderedIds: cancellableVisibleIds,
    disableEscape: bulkCancelOpen,
  });

  const handleConfirmBulkCancel = async (reason: string) => {
    const ids = bulkLongPress.selectedIds;
    if (ids.length === 0) {
      setBulkCancelOpen(false);
      return;
    }
    setBulkCancelling(true);
    try {
      const res = await fetch("/api/reservations/bulk-cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken || ""}`,
        },
        body: JSON.stringify({
          ids,
          cancellationReason: reason || undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setBulkNotice(
          t("bulkSelect.cancelledBookingsDone", {
            count: data.cancelledCount || 0,
            defaultValue: `Cancelled ${data.cancelledCount || 0} reservation(s).`,
          }),
        );
        window.setTimeout(() => setBulkNotice(null), 4000);
        setBulkCancelOpen(false);
        bulkLongPress.exitSelection();
        fetchMyReservations();
      } else {
        setBulkNotice(data.error || "Failed to cancel selected reservations.");
      }
    } catch {
      setBulkNotice("Failed to cancel selected reservations.");
    } finally {
      setBulkCancelling(false);
    }
  };

  const bulkActions = useMemo<UniversalBulkAction[]>(
    () => [
      {
        id: "btn-myres-bulk-cancel",
        label: t("bulkSelect.cancelSelected", {
          defaultValue: "Cancel Selected",
        }),
        icon: <Trash2 className="w-3.5 h-3.5" />,
        variant: "danger",
        disabled: bulkLongPress.selectedCount === 0,
        loading: bulkCancelling,
        onClick: () => setBulkCancelOpen(true),
      },
    ],
    [bulkCancelling, bulkLongPress.selectedCount, t],
  );

  return (
    <div
      id="screen-5-my-reservations"
      className="space-y-4 sm:space-y-6 pb-[env(safe-area-inset-bottom)]"
    >
      {/* Top Banner / Header */}
      <div className="bg-white rounded-3xl p-3.5 sm:p-5 border border-stone-200 shadow-xs">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-800 text-white flex items-center justify-center font-bold shadow-xs shrink-0">
              <Calendar className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-stone-900 leading-tight truncate">
                {t("myReservations.title")}
              </h1>
              <p className="text-xs text-stone-500 truncate">
                {t("myReservations.subtitle")}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenNewReservation}
            className="w-full sm:w-auto shrink-0 h-8 sm:h-9 px-3 rounded-xl bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>
              {t("myReservations.newReservation")}
            </span>
          </button>
        </div>
      </div>

      {/* Tabs Bar */}
      <div className="w-full rounded-2xl border border-stone-200 bg-stone-100 p-1 shadow-2xs overflow-x-auto scrollbar-none">
        <div className="flex items-center gap-1 min-w-[340px] sm:min-w-full">
          <button
            type="button"
            id="tab-upcoming-reservations"
            onClick={() => setActiveTab("upcoming")}
            className={`flex-1 min-w-[74px] sm:min-w-0 h-9 rounded-xl px-2 text-center transition-all cursor-pointer flex items-center justify-center gap-1 sm:gap-1.5 touch-manipulation whitespace-nowrap ${
              activeTab === "upcoming"
                ? "bg-white text-stone-900 shadow-2xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <CheckCircle2
              className={`w-3.5 h-3.5 shrink-0 ${
                activeTab === "upcoming"
                  ? "text-emerald-600"
                  : "text-emerald-600/70"
              }`}
            />
 <span className="text-xs font-bold truncate">
              {t("myReservations.upcomingTab")}
            </span>
            <span
 className={`min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 tabular-nums ${
                activeTab === "upcoming"
                  ? "bg-amber-100 text-amber-900"
                  : "bg-stone-200 text-stone-600"
              }`}
            >
              {categorizedData.upcomingList.length}
            </span>
          </button>

          <button
            type="button"
            id="tab-pending-reservations"
            onClick={() => setActiveTab("pending")}
            className={`flex-1 h-9 rounded-xl px-2 text-center transition-all cursor-pointer flex items-center justify-center gap-1.5 touch-manipulation whitespace-nowrap ${
              activeTab === "pending"
                ? "bg-white text-amber-950 shadow-2xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <Clock
              className={`w-3.5 h-3.5 shrink-0 ${
                activeTab === "pending" ? "text-amber-600" : "text-amber-600/70"
              }`}
            />
 <span className="text-xs font-bold truncate">
              {t("common.pending")}
            </span>
            <span
 className={`min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 ${
                activeTab === "pending"
                  ? "bg-amber-100 text-amber-900"
                  : "bg-stone-200 text-stone-600"
              }`}
            >
              {categorizedData.pendingList.length}
            </span>
          </button>

          <button
            type="button"
            id="tab-past-reservations"
            onClick={() => setActiveTab("past")}
            className={`flex-1 h-9 rounded-xl px-2 text-center transition-all cursor-pointer flex items-center justify-center gap-1.5 touch-manipulation whitespace-nowrap ${
              activeTab === "past"
                ? "bg-white text-amber-950 shadow-2xs"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <CalendarRange
              className={`w-3.5 h-3.5 shrink-0 ${
                activeTab === "past" ? "text-stone-500" : "text-stone-400"
              }`}
            />
 <span className="text-xs font-bold truncate">
              {t("myReservations.pastTab")}
            </span>
            <span
 className={`min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 ${
                activeTab === "past"
                  ? "bg-amber-100 text-amber-900"
                  : "bg-stone-200 text-stone-600"
              }`}
            >
              {categorizedData.pastList.length}
            </span>
          </button>
        </div>
      </div>

      {/* Compact Search & Sort Bar */}
      <div className="flex items-center gap-2">
        <SearchInput
          id="my-reservations-search-input"
          value={searchQuery}
          onChange={setSearchQuery}
          className="flex-1 min-w-0"
          placeholder={t("admin.listSort.myReservationsSearch", {
            defaultValue: "Search service, instrument, hall, status, or date...",
          })}
          clearLabel={t("admin.review.clearSearch", {
            defaultValue: "Clear search",
          })}
          trailing={
            !loading && currentList.length > 0 ? (
 <span className="px-1.5 py-0.5 rounded-md bg-stone-200/70 text-stone-600 text-xs font-bold tabular-nums whitespace-nowrap pointer-events-none">
                {searchQuery.trim()
                  ? t("admin.review.resultsCount", {
                      shown: visibleList.length,
                      total: currentList.length,
                      defaultValue: `${visibleList.length} of ${currentList.length}`,
                    })
                  : visibleList.length}
              </span>
            ) : null
          }
        />
        <SortPopover<ReservationSortKey>
          id="my-reservations-sort-btn"
          value={sortBy}
          defaultValue="soonest"
          options={sortOptions}
          onChange={(next) => setSortBy(next)}
          open={showSortPopover}
          onToggle={() => setShowSortPopover((open) => !open)}
          onClose={() => setShowSortPopover(false)}
          label={t("admin.review.sort.button", { defaultValue: "Sort" })}
          title={t("admin.review.sort.title", {
            defaultValue: "Sort Requests",
          })}
          resetLabel={t("admin.review.sort.reset", { defaultValue: "Reset" })}
          isAr={isRTL}
        />
      </div>

      {/* Cancellation Modal Confirmation Overlay */}
      {cancellingItem && (
        <div className="fixed inset-0 z-50 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full border border-stone-200 shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
            <div className="flex items-center gap-3 text-red-900">
              <div className="w-10 h-10 rounded-2xl bg-red-100 flex items-center justify-center text-red-700 font-bold shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="font-bold text-sm text-stone-900">
                  {cancellingItem.mode === "series"
                    ? t("myReservations.cancelSeriesTitle")
                    : cancellingItem.mode === "batch"
                      ? t("myReservations.cancelSelectedTitle", {
                          count: cancellingItem.batchIds?.length || 0,
                        })
                      : t("myReservations.cancelSingleTitle")}
                </h3>
                <p className="text-xs text-stone-500 break-words">
                  {cancellingItem.title}
                </p>
              </div>
            </div>

            {cancelError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-900 break-words">
                {cancelError}
              </div>
            )}

            <p className="text-xs text-stone-600 leading-relaxed">
              {cancellingItem.mode === "series"
                ? t("myReservations.cancelSeriesDesc")
                : cancellingItem.mode === "batch"
                  ? t("myReservations.cancelSelectedDesc", {
                      count: cancellingItem.batchIds?.length || 0,
                    })
                  : t("myReservations.cancelSingleDesc")}
            </p>

            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCancellingItem(null);
                  setCancelError(null);
                }}
                disabled={isCancelling}
                className="flex-1 py-2.5 bg-stone-100 hover:bg-stone-200 active:bg-stone-300 text-stone-800 text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50 touch-manipulation"
              >
                {t("myReservations.keepBooking")}
              </button>

              <button
                type="button"
                disabled={isCancelling}
                onClick={executeCancellation}
                className="flex-1 py-2.5 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-xs font-bold rounded-xl transition cursor-pointer shadow-xs disabled:opacity-50 touch-manipulation"
              >
                {isCancelling
                  ? t("myReservations.cancelling")
                  : t("myReservations.yesCancel")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main List Rendering */}
      <div key={activeTab} className="tab-panel-transition space-y-3">
        {loading ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-stone-200 shadow-2xs space-y-3">
          <div className="w-8 h-8 border-3 border-amber-800 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-bold text-stone-600">
            {t("common.loading")}
          </p>
        </div>
      ) : fetchError ? (
        <div className="bg-red-50 border border-red-200 rounded-3xl p-6 text-red-900 space-y-2">
          <div className="font-bold text-sm">{t("common.error")}</div>
          <p className="text-xs break-words">{fetchError}</p>
          <button
            onClick={fetchMyReservations}
            className="px-4 py-2 bg-red-800 text-white rounded-xl text-xs font-bold cursor-pointer touch-manipulation"
          >
            {t("calendar.tryAgain")}
          </button>
        </div>
      ) : visibleList.length === 0 ? (
        <div className="bg-white rounded-3xl p-12 text-center border border-stone-200 shadow-2xs space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto">
            <Calendar className="w-6 h-6" />
          </div>
          <div className="text-sm font-bold text-stone-800">
            {searchQuery.trim()
              ? t("admin.review.empty", {
                  defaultValue: "No reservations match your search.",
                })
              : t("myReservations.noReservations")}
          </div>
          {!searchQuery.trim() && (
            <p className="text-xs text-stone-500 max-w-sm mx-auto">
              {activeTab === "upcoming"
                ? t("myReservations.noUpcomingDesc")
                : activeTab === "pending"
                  ? t("myReservations.noPendingDesc")
                  : t("myReservations.noPastDesc")}
            </p>
          )}
          <div className="pt-2 flex items-center justify-center gap-2">
            {searchQuery.trim() ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="px-4 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold rounded-xl transition cursor-pointer"
              >
                {t("admin.review.clearSearch", {
                  defaultValue: "Clear search",
                })}
              </button>
            ) : (
              activeTab !== "past" && (
                <button
                  type="button"
                  onClick={onOpenNewReservation}
                  className="px-4 py-1.5 bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white text-xs font-bold rounded-xl transition cursor-pointer touch-manipulation"
                >
                  {t("myReservations.newReservation")}
                </button>
              )
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visibleList.map((item) => {
            if (item.type === "single") {
              const res = item.data;
              const startUtc = new Date(res.start_time || res.startTime);
              const endUtc = new Date(res.end_time || res.endTime);
              const dateRaw =
                res.reservation_date ||
                (res.start_time
                  ? String(res.start_time).substring(0, 10)
                  : getCairoDateString(startUtc));
              const dateStr = formatDisplayDate(dateRaw);
              const timeStr =
                res.start_hhmm && res.end_hhmm
                  ? `${formatHhmmTo12Hour(res.start_hhmm)} – ${formatHhmmTo12Hour(res.end_hhmm)}`
                  : `${formatHhmmTo12Hour(getCairoTimeString(startUtc))} – ${formatHhmmTo12Hour(getCairoTimeString(endUtc))}`;
              const isApproved =
                res.status === "approved" || res.status === "ongoing";
              const isPast = endUtc < new Date();
              const isCancelled =
                res.status === "cancelled" || res.status === "rejected";
              const isAdminBooked = Boolean(
                res.booked_by_admin || res.bookedByAdmin,
              );
              const isFullDayItem = Boolean(
                res.is_full_day ||
                (res.start_hhmm === "09:00" && res.end_hhmm === "22:00") ||
                (res.startTime &&
                  res.endTime &&
                  new Date(res.endTime).getTime() -
                    new Date(res.startTime).getTime() >=
                    13 * 3600 * 1000),
              );
              const instrumentLabel =
                res.is_type_request && !res.instrument_id
                  ? `${t("reservations.awaitingAssignment", { defaultValue: "Awaiting assignment" })} (${res.requested_type || res.instrument_type || "Type Request"})`
                  : getReservationInstrumentDisplayName(res, isAdmin);
              const serviceLabel =
                res.service_name ||
                res.serviceName ||
                t("myReservations.churchServiceFallback");
              const locationLabel =
                res.service_location || res.serviceLocation || "";
              const canPay =
                isApproved &&
                !isPast &&
                !isCancelled &&
                res.reservation_type === "outside_church" &&
                Number(
                  res.fee_snapshot ||
                    res.outside_fee_per_day ||
                    res.outsideFeePerDay ||
                    0,
                ) > 0;
              const canReport = Boolean(
                onOpenConditionCheck &&
                  isConditionCheckWindowOpen(res, conditionWindowNow),
              );

              const isCancellable = !isPast && !isCancelled;
              const isBulkSel = bulkLongPress.selectedSet.has(String(res.id));
              return (
                <div
                  key={res.id}
                  {...(isCancellable
                    ? bulkLongPress.getPressHandlers(String(res.id))
                    : {})}
                  className={`bg-white rounded-2xl border border-s-[3px] select-none sm:select-auto ${getReservationStripeClass(
                    res.status,
                  )} ${
                    isBulkSel
                      ? "border-amber-400 bg-amber-50/40 ring-1 ring-amber-400/40"
                      : "border-stone-200/90 hover:border-amber-300 hover:shadow-xs"
                  } transition overflow-hidden`}
                >
                  <div className="p-2.5 sm:p-3 md:flex md:items-center md:justify-between md:gap-3">
                    {/* Clickable body */}
                    <div
                      onClick={(e) => {
                        if (
                          isCancellable &&
                          bulkLongPress.interceptCardClick(String(res.id), e)
                        ) {
                          return;
                        }
                        if (bulkLongPress.isSelectionMode) return;
                        onSelectReservationDetail(res.id, visibleReservationIds);
                      }}
                      className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer group touch-manipulation"
                    >
                      {bulkLongPress.isSelectionMode && isCancellable ? (
                        <div className="w-8 h-8 flex items-center justify-center shrink-0 mt-0.5">
                          <input
                            type="checkbox"
                            checked={isBulkSel}
                            onChange={() =>
                              bulkLongPress.toggleItem(String(res.id))
                            }
                            onClick={(e) => e.stopPropagation()}
                            className="w-4 h-4 rounded accent-amber-800 border-stone-300 cursor-pointer"
                            aria-label={`Select ${serviceLabel}`}
                          />
                        </div>
                      ) : (
                        <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 flex items-center justify-center shrink-0 group-hover:bg-amber-100 transition mt-0.5">
                          <Music2 className="w-4 h-4" />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-1">
                        {/* Line 1: Service + status (+ urgent flags only) */}
                        <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                          <span
                            className="font-semibold text-stone-900 text-[13.5px] leading-snug group-hover:text-amber-900 transition truncate max-w-full"
                            title={serviceLabel}
                          >
                            {serviceLabel}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap leading-snug shrink-0 ${getStatusColor(
                              res.status,
                            )}`}
                          >
                            {STATUS_LABEL_KEYS[res.status]
                              ? String(t(STATUS_LABEL_KEYS[res.status] as any))
                              : res.status}
                          </span>
                          {res.is_no_show && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-200 leading-snug shrink-0">
                              {t("common.noShow")}
                            </span>
                          )}
                          {res.condition_status === "reported_issues" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 leading-snug shrink-0">
                              <AlertTriangle className="w-2.5 h-2.5 text-amber-600" />
                              <span>
                                {isRTL ? "مشكلة مُبلّغ عنها" : "Problem Reported"}
                              </span>
                            </span>
                          )}
                        </div>

                        {/* Line 2: Instrument · date/time */}
                        <div className="text-xs text-stone-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-relaxed">
                          <span className="font-medium text-stone-800 truncate max-w-full">
                            {instrumentLabel}
                          </span>
                          <span className="text-stone-300">·</span>
                          <span className="text-stone-500 whitespace-nowrap tabular-nums">
                            {dateStr} ({timeStr})
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Primary action + More details toggle */}
                    <div className="flex items-center flex-wrap md:flex-nowrap gap-1.5 pt-2 mt-2 border-t border-stone-100 md:pt-0 md:mt-0 md:border-t-0 md:shrink-0">
                      {canPay ? (
                        <button
                          type="button"
                          onClick={() => onSelectReservationDetail(res.id, visibleReservationIds)}
                          title={t("reservationDetail.payNow") || "Pay"}
                          className="flex-1 md:flex-initial h-8 md:h-7 px-2.5 bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white text-xs font-semibold rounded-lg transition flex items-center justify-center gap-1 cursor-pointer shrink-0 touch-manipulation shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30"
                        >
                          <DollarSign className="w-3 h-3 shrink-0" />
                          <span>{t("reservationDetail.pay") || "Pay"}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectReservationDetail(res.id, visibleReservationIds)}
                          className="flex-1 md:flex-initial h-8 md:h-7 px-2.5 bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-white text-xs font-semibold rounded-lg transition cursor-pointer whitespace-nowrap touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
                        >
                          {t("myReservations.viewDetails")}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMetaExpanded(String(res.id));
                        }}
                        aria-expanded={Boolean(expandedMetaIds[String(res.id)])}
                        title={
                          expandedMetaIds[String(res.id)]
                            ? t("common.lessDetails")
                            : t("common.moreDetails")
                        }
                        className={`h-8 md:h-7 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap ${
                          expandedMetaIds[String(res.id)]
                            ? "bg-amber-50 border-amber-300 text-amber-900"
                            : "bg-white hover:bg-stone-100 border-stone-200 text-stone-600"
                        }`}
                      >
                        <span className="hidden sm:inline">
                          {expandedMetaIds[String(res.id)]
                            ? t("common.lessDetails")
                            : t("common.more")}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            expandedMetaIds[String(res.id)] ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Expanded secondary details & actions */}
                  {expandedMetaIds[String(res.id)] && (
                    <div className="px-3 py-2.5 border-t border-stone-100 bg-stone-50/70 space-y-2 text-xs">
                      <div className="flex items-center flex-wrap gap-1.5">
                        {isFullDayItem && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-semibold leading-snug">
                            <Sun className="w-3 h-3 shrink-0" />
                            <span>{t("common.fullDay")}</span>
                          </span>
                        )}
                        {res.reservation_type === "outside_church" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-purple-100 text-purple-900 border border-purple-200 leading-snug">
                            <DollarSign className="w-2.5 h-2.5 shrink-0" />
                            {t("common.outsideChurch")}
                          </span>
                        )}
                        {Boolean(res.is_type_request) && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-purple-50 text-purple-900 border border-purple-200 leading-snug">
                            <Sparkles className="w-2.5 h-2.5 text-purple-700 shrink-0" />
                            {res.instrument_id
                              ? t("reservations.assignedTypeRequest", {
                                  defaultValue: "Type Request (Assigned)",
                                })
                              : t("reservations.typeRequestPending", {
                                  defaultValue: "Type Request",
                                })}
                          </span>
                        )}
                        {res.condition_status === "pristine" && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-stone-100 text-stone-700 border border-stone-200 leading-snug">
                            <ShieldCheck className="w-2.5 h-2.5 text-stone-500 shrink-0" />
                            <span>{isRTL ? "لا توجد بلاغات" : "No problems"}</span>
                          </span>
                        )}
                        {isAdmin &&
                          (res.instrument_alias || res.instrumentAlias) && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-violet-50 text-violet-800 border border-violet-200 leading-snug">
                              {res.instrument_alias || res.instrumentAlias}
                            </span>
                          )}
                        {locationLabel && (
                          <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                            <Church className="w-3 h-3 text-amber-700 shrink-0" />
                            <span>{locationLabel}</span>
                          </span>
                        )}
                        {isAdminBooked && (
                          <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                            <Shield className="w-3 h-3 shrink-0" />
                            <span>{t("common.adminBooked")}</span>
                          </span>
                        )}
                      </div>

                      {res.note && (
                        <p className="text-xs text-stone-600 leading-relaxed">
                          {res.note}
                        </p>
                      )}

                      <div className="flex items-center flex-wrap justify-between gap-2 pt-1.5 border-t border-stone-200/50">
                        <span className="text-xs text-stone-500 font-mono tabular-nums">
                          ID: {String(res.id).slice(0, 8)}
                        </span>
                        <div className="flex items-center flex-wrap gap-1.5">
                          {onViewInCalendar && (() => {
                            const rawIso =
                              res.reservation_date && /^\d{4}-\d{2}-\d{2}$/.test(res.reservation_date)
                                ? res.reservation_date
                                : (() => {
                                    const d = new Date(res.start_time || res.startTime);
                                    return isNaN(d.getTime()) ? null : getCairoDateString(d);
                                  })();
                            if (!rawIso) return null;
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onViewInCalendar(rawIso);
                                }}
                                className="h-7 px-2 bg-white hover:bg-amber-50 text-amber-800 border border-stone-200 hover:border-amber-300 rounded-lg text-xs font-medium transition flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                                <span>{t("common.viewInCalendar", { defaultValue: "View in Calendar" })}</span>
                              </button>
                            );
                          })()}
                          {!isPast && !isCancelled && (
                            <button
                              type="button"
                              onClick={() => onEditReservation(res)}
                              className="h-7 px-2.5 bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold rounded-lg transition flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <Edit className="w-3 h-3 text-stone-500 shrink-0" />
                              <span>{t("common.edit")}</span>
                            </button>
                          )}
                          {canReport && onOpenConditionCheck && (
                            <button
                              type="button"
                              onClick={() => onOpenConditionCheck(res)}
                              className="h-7 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs font-semibold rounded-lg transition flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" />
                              <span>
                                {res.condition_status &&
                                res.condition_status !== "uninspected"
                                  ? isRTL
                                    ? "تعديل البلاغ"
                                    : "Edit Report"
                                  : isRTL
                                    ? "بلاغ"
                                    : "Report"}
                              </span>
                            </button>
                          )}
                          {canPay && (
                            <button
                              type="button"
                              onClick={() => onSelectReservationDetail(res.id, visibleReservationIds)}
                              className="h-7 px-2.5 bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold rounded-lg transition cursor-pointer shrink-0"
                            >
                              {t("myReservations.viewDetails")}
                            </button>
                          )}
                          {!isPast && !isCancelled && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setCancellingItem({
                                  id: res.id,
                                  mode: "single",
                                  title: t("myReservations.cancelSingleItemTitle", {
                                    instrument: getReservationInstrumentDisplayName(
                                      res,
                                      isAdmin,
                                    ),
                                    date: dateStr,
                                  }),
                                });
                              }}
                              title={t("common.cancel")}
                              aria-label={t("common.cancel")}
                              className="h-7 px-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-semibold flex items-center gap-1 transition cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{t("common.cancel")}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            }

            // ─────────────────────────────────────────────
            // RECURRING SERIES — mirrors single-card layout
            // ─────────────────────────────────────────────
            const sg: GroupedSeries = item.data;
            const isExpanded = Boolean(expandedSeries[sg.seriesId]);
            const approvedCount = sg.occurrences.filter(
              (o) => o.status === "approved",
            ).length;
            const pendingCount = sg.occurrences.filter(
              (o) => o.status === "pending",
            ).length;
            const firstOcc = sg.occurrences[0];

            const firstStartUtc = new Date(
              firstOcc.start_time || firstOcc.startTime,
            );
            const firstEndUtc = new Date(firstOcc.end_time || firstOcc.endTime);
            const firstDateRaw =
              firstOcc.reservation_date ||
              (firstOcc.start_time
                ? String(firstOcc.start_time).substring(0, 10)
                : getCairoDateString(firstStartUtc));
            const firstDateStr = formatDisplayDate(firstDateRaw);
            const firstTimeStr =
              firstOcc.start_hhmm && firstOcc.end_hhmm
                ? `${formatHhmmTo12Hour(firstOcc.start_hhmm)} – ${formatHhmmTo12Hour(firstOcc.end_hhmm)}`
                : `${formatHhmmTo12Hour(getCairoTimeString(firstStartUtc))} – ${formatHhmmTo12Hour(getCairoTimeString(firstEndUtc))}`;

            const hasActionableOcc = sg.occurrences.some(
              (occ) =>
                !["cancelled", "rejected", "completed", "expired"].includes(
                  occ.status,
                ),
            );
            const seriesStripeClass =
              pendingCount > 0
                ? "border-s-amber-500"
                : approvedCount > 0
                  ? "border-s-emerald-600"
                  : sg.occurrences.every(
                        (o) =>
                          o.status === "cancelled" || o.status === "rejected",
                      )
                    ? "border-s-rose-400"
                    : "border-s-stone-300";

            return (
              <div
                key={sg.seriesId}
                className={`bg-white rounded-2xl border border-stone-200/90 border-s-[3px] ${seriesStripeClass} hover:border-amber-300 hover:shadow-xs transition overflow-hidden`}
              >
                <div className="p-2.5 sm:p-3 md:flex md:items-center md:justify-between md:gap-3">
                  {/* Clickable body */}
                  <div
                    onClick={() => onSelectReservationDetail(firstOcc.id, visibleReservationIds)}
                    className="flex items-start gap-2.5 flex-1 min-w-0 cursor-pointer group touch-manipulation"
                  >
                    <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-900 flex items-center justify-center shrink-0 group-hover:bg-amber-100 transition mt-0.5">
                      <Repeat className="w-4 h-4" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      {/* Line 1: Service + single status/series pill */}
                      <div className="flex items-center flex-wrap gap-1.5 min-w-0">
                        <span
                          className="font-semibold text-stone-900 text-[13.5px] leading-snug group-hover:text-amber-900 transition truncate max-w-full"
                          title={sg.serviceName}
                        >
                          {sg.serviceName}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold leading-snug shrink-0 ${
                            pendingCount > 0
                              ? "bg-amber-100 text-amber-900 border border-amber-300"
                              : approvedCount > 0
                                ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                                : "bg-stone-100 text-stone-600 border border-stone-200"
                          }`}
                        >
                          {t("myReservations.approvedPendingCount", {
                            approved: approvedCount,
                            pending: pendingCount,
                          })}
                        </span>
                      </div>

                      {/* Line 2: Instrument · first date/time */}
                      <div className="text-xs text-stone-600 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 leading-relaxed">
                        <span className="font-medium text-stone-800 truncate max-w-full">
                          {sg.instrumentName}
                        </span>
                        <span className="text-stone-300">·</span>
                        <span className="text-stone-500 whitespace-nowrap tabular-nums">
                          {firstDateStr} ({firstTimeStr})
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Primary action + More details toggle */}
                  <div className="flex items-center gap-1.5 pt-2 mt-2 border-t border-stone-100 md:pt-0 md:mt-0 md:border-t-0 md:shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectReservationDetail(firstOcc.id, visibleReservationIds)}
                      className="flex-1 md:flex-initial h-8 md:h-7 px-2.5 bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-white text-xs font-semibold rounded-lg transition cursor-pointer whitespace-nowrap touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
                    >
                      {t("myReservations.viewDetails")}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleMetaExpanded(`series:${sg.seriesId}`);
                      }}
                      aria-expanded={Boolean(
                        expandedMetaIds[`series:${sg.seriesId}`],
                      )}
                      title={
                        expandedMetaIds[`series:${sg.seriesId}`]
                          ? t("common.lessDetails")
                          : t("common.moreDetails")
                      }
                      className={`h-8 md:h-7 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap ${
                        expandedMetaIds[`series:${sg.seriesId}`]
                          ? "bg-amber-50 border-amber-300 text-amber-900"
                          : "bg-white hover:bg-stone-100 border-stone-200 text-stone-600"
                      }`}
                    >
                      <span className="hidden sm:inline">
                        {expandedMetaIds[`series:${sg.seriesId}`]
                          ? t("common.lessDetails")
                          : t("common.more")}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          expandedMetaIds[`series:${sg.seriesId}`]
                            ? "rotate-180"
                            : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {/* Expanded secondary details & actions for series */}
                {expandedMetaIds[`series:${sg.seriesId}`] && (
                  <div className="px-3 py-2.5 border-t border-stone-100 bg-stone-50/70 space-y-2 text-xs">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold capitalize leading-snug ${
                          String(sg.patternType).toLowerCase() === "weekly"
                            ? "bg-amber-100 text-amber-900 border border-amber-300"
                            : "bg-stone-100 text-stone-700 border border-stone-200"
                        }`}
                      >
                        {t("myReservations.patternSuffix", {
                          pattern: sg.patternType,
                        })}
                      </span>
                      {sg.reservationType === "outside_church" && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-purple-100 text-purple-900 border border-purple-200 leading-snug">
                          <DollarSign className="w-2.5 h-2.5 shrink-0" />
                          {t("common.outsideChurch")}
                        </span>
                      )}
                      {isAdmin &&
                        (firstOcc?.instrument_alias ||
                          firstOcc?.instrumentAlias) && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-violet-50 text-violet-800 border border-violet-200 leading-snug">
                            {firstOcc.instrument_alias ||
                              firstOcc.instrumentAlias}
                          </span>
                        )}
                      {sg.serviceLocation && (
                        <span className="inline-flex items-center gap-1 text-amber-800 font-medium">
                          <Church className="w-3 h-3 text-amber-700 shrink-0" />
                          <span>{sg.serviceLocation}</span>
                        </span>
                      )}
                      {sg.occurrences.some(
                        (occ) => occ.booked_by_admin || occ.bookedByAdmin,
                      ) && (
                        <span className="inline-flex items-center gap-1 text-amber-800 font-semibold">
                          <Shield className="w-3 h-3 shrink-0" />
                          <span>{t("common.adminBooked")}</span>
                        </span>
                      )}
                    </div>

                    <div className="flex items-center flex-wrap justify-between gap-2 pt-1.5 border-t border-stone-200/50">
                      <span className="text-xs text-stone-500 font-mono tabular-nums">
                        ID: {String(sg.seriesId).slice(0, 8)}
                      </span>
                      <div className="flex items-center flex-wrap gap-1.5">
                        {onViewInCalendar && (() => {
                          const rawIso =
                            firstOcc?.reservation_date && /^\d{4}-\d{2}-\d{2}$/.test(firstOcc.reservation_date)
                              ? firstOcc.reservation_date
                              : (() => {
                                  const d = new Date(firstOcc?.start_time || firstOcc?.startTime);
                                  return isNaN(d.getTime()) ? null : getCairoDateString(d);
                                })();
                          if (!rawIso) return null;
                          return (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onViewInCalendar(rawIso);
                              }}
                              className="h-7 px-2 bg-white hover:bg-amber-50 text-amber-800 border border-stone-200 hover:border-amber-300 rounded-lg text-xs font-medium transition flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <CalendarDays className="w-3.5 h-3.5 shrink-0" />
                              <span>{t("common.viewInCalendar", { defaultValue: "View in Calendar" })}</span>
                            </button>
                          );
                        })()}
                        {hasActionableOcc && (
                          <button
                            type="button"
                            onClick={() =>
                              onEditReservation({
                                ...firstOcc,
                                _initialScope: "series",
                              })
                            }
                            className="h-7 px-2.5 bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold rounded-lg transition flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            <Edit className="w-3 h-3 text-stone-500 shrink-0" />
                            <span>{t("common.edit")}</span>
                          </button>
                        )}
                        {hasActionableOcc && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setCancellingItem({
                                id: sg.occurrences[0].id,
                                mode: "series",
                                title: t("myReservations.cancelSeriesTitle", {
                                  service: sg.serviceName,
                                }),
                              });
                            }}
                            title={t("myReservations.cancelEntireSeries")}
                            className="h-7 px-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-semibold flex items-center gap-1 transition cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>{t("common.cancel")}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Compact full-width expand/collapse control */}
                <button
                  type="button"
                  onClick={() => toggleSeriesExpansion(sg.seriesId)}
 className="w-full h-8 px-3 bg-stone-50 hover:bg-stone-100 active:bg-stone-200 text-stone-700 text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer touch-manipulation border-t border-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-600/25"
                >
                  <span className="inline-flex items-center gap-1.5 flex-wrap justify-center">
                    <span>
                      {isExpanded
                        ? t("myReservations.collapse")
                        : `${t("myReservations.viewOccurrences")} (${sg.occurrences.length})`}
                    </span>
 <span className="text-xs font-semibold text-stone-500 normal-case">
                      {t("myReservations.approvedPendingCount", {
                        approved: approvedCount,
                        pending: pendingCount,
                      })}
                    </span>
                  </span>
                  {isExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>

                {/* ── Expandable individual occurrences ── */}
                {isExpanded &&
                  (() => {
                    const selectedForSeries =
                      selectedOccurrencesBySeries[sg.seriesId] || [];
                    const hasSelected = selectedForSeries.length > 0;
                    const isSeriesSelectActive = Boolean(
                      seriesSelectMode[sg.seriesId] || hasSelected,
                    );
                    const actionableOccurrences = sg.occurrences.filter(
                      (o) =>
                        ![
                          "cancelled",
                          "rejected",
                          "completed",
                          "expired",
                        ].includes(o.status) &&
                        new Date(o.end_time || o.endTime) >= new Date(),
                    );

                    return (
                      <div className="border-t border-stone-200 bg-stone-50/50 p-4 space-y-3 animate-in fade-in duration-150">
 <div className="text-xs font-bold text-stone-600 px-1 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span>
                              {t("myReservations.individualSessionsTitle")}
                            </span>
                            {actionableOccurrences.length > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  toggleSeriesSelectMode(sg.seriesId)
                                }
 className={`px-2 py-0.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center gap-1 ${
                                  isSeriesSelectActive
                                    ? "bg-amber-800 text-white shadow-2xs"
                                    : "bg-stone-200/80 hover:bg-stone-300 text-stone-700"
                                }`}
                              >
                                <CheckSquare className="w-3 h-3" />
                                <span>
                                  {isSeriesSelectActive
                                    ? t("common.done", {
                                        defaultValue: "Done",
                                      })
                                    : t("common.select", {
                                        defaultValue: "Select",
                                      })}
                                </span>
                              </button>
                            )}
                          </div>
                          <span className="text-stone-400 hidden sm:inline">
                            {t("myReservations.selectSessionNote")}
                          </span>
                        </div>

                        {hasSelected && (
                          <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2 animate-in fade-in">
                            <span className="text-xs font-bold text-amber-950">
                              {t("myReservations.batchSelectedCount", {
                                count: selectedForSeries.length,
                              })}
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  onEditReservation({
                                    ...firstOcc,
                                    _initialScope: "series",
                                    _selectedOccurrenceIds: selectedForSeries,
                                  })
                                }
                                className="px-2.5 py-1 bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white text-xs font-bold rounded-lg transition flex items-center gap-1 cursor-pointer touch-manipulation"
                              >
                                <Edit className="w-3 h-3" />
                                <span>{t("common.edit")}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setCancellingItem({
                                    id: selectedForSeries[0],
                                    mode: "batch",
                                    batchIds: selectedForSeries,
                                    seriesId: sg.seriesId,
                                    title: t(
                                      "myReservations.cancelSelectedTitle",
                                      {
                                        count: selectedForSeries.length,
                                      },
                                    ),
                                  });
                                }}
                                className="px-2.5 py-1 bg-red-100 hover:bg-red-200 active:bg-red-300 text-red-800 border border-red-300 text-xs font-bold rounded-lg transition flex items-center gap-1 cursor-pointer touch-manipulation"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>{t("common.cancel")}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="border border-stone-300/60 rounded-2xl overflow-hidden divide-y divide-stone-200/60 bg-stone-900/[0.025]">
                          {sg.occurrences.map((occ, occIdx) => {
                            const occStart = new Date(
                              occ.start_time || occ.startTime,
                            );
                            const occEnd = new Date(
                              occ.end_time || occ.endTime,
                            );
                            const occRawDate =
                              occ.reservation_date ||
                              (occ.start_time
                                ? String(occ.start_time).substring(0, 10)
                                : getCairoDateString(occStart));
                            const occDateStr = formatDisplayDate(occRawDate);
                            const occTimeStr =
                              occ.start_hhmm && occ.end_hhmm
                                ? `${formatHhmmTo12Hour(occ.start_hhmm)} – ${formatHhmmTo12Hour(occ.end_hhmm)}`
                                : `${formatHhmmTo12Hour(getCairoTimeString(occStart))} – ${formatHhmmTo12Hour(getCairoTimeString(occEnd))}`;
                            const isOccPast = occEnd < new Date();
                            const isOccCancelled =
                              occ.status === "cancelled" ||
                              occ.status === "rejected";

                            const isOccCancellable =
                              !isOccPast && !isOccCancelled;
                            const isOccBulkSel = bulkLongPress.selectedSet.has(
                              String(occ.id),
                            );
                            return (
                              <div
                                key={occ.id}
                                {...(isOccCancellable
                                  ? bulkLongPress.getPressHandlers(
                                      String(occ.id),
                                    )
                                  : {})}
                                className={`p-2 sm:p-2.5 text-xs flex items-center justify-between gap-1.5 sm:gap-2 transition select-none sm:select-auto ${
                                  isOccBulkSel
                                    ? "bg-amber-50/70"
                                    : "hover:bg-stone-50/80"
                                }`}
                              >
                                <div className="flex items-center gap-1.5 sm:gap-2 flex-1 min-w-0">
                                  {isOccCancellable &&
                                  bulkLongPress.isSelectionMode ? (
                                    <input
                                      type="checkbox"
                                      checked={isOccBulkSel}
                                      onChange={() =>
                                        bulkLongPress.toggleItem(String(occ.id))
                                      }
                                      onClick={(e) => e.stopPropagation()}
                                      aria-label={`Select session ${occIdx + 1}`}
                                      className="w-4 h-4 rounded accent-amber-800 border-stone-300 cursor-pointer shrink-0"
                                    />
                                  ) : (
                                    isOccCancellable &&
                                    isSeriesSelectActive && (
                                      <input
                                        type="checkbox"
                                        checked={selectedForSeries.includes(
                                          occ.id,
                                        )}
                                        onChange={() =>
                                          toggleOccurrenceSelection(
                                            sg.seriesId,
                                            occ.id,
                                          )
                                        }
                                        aria-label={`Select session ${occIdx + 1}`}
                                        className="w-4 h-4 rounded text-amber-800 border-stone-300 focus:ring-amber-800 cursor-pointer shrink-0"
                                      />
                                    )
                                  )}

                                  <div
                                    onClick={(e) => {
                                      if (
                                        isOccCancellable &&
                                        bulkLongPress.interceptCardClick(
                                          String(occ.id),
                                          e,
                                        )
                                      ) {
                                        return;
                                      }
                                      if (bulkLongPress.isSelectionMode) return;
                                      onSelectReservationDetail(
                                        occ.id,
                                        visibleReservationIds,
                                      );
                                    }}
                                    className="flex items-center gap-1.5 sm:gap-2 cursor-pointer flex-1 min-w-0 touch-manipulation group"
                                  >
 <span className="w-5 h-5 rounded-md bg-stone-100 text-stone-700 font-bold flex items-center justify-center text-xs shrink-0">
                                      #{occIdx + 1}
                                    </span>
                                    <div className="flex flex-col min-w-0 flex-1">
 <span className="font-bold text-stone-900 group-hover:text-amber-900 truncate text-xs">
                                        {occDateStr}
                                      </span>
 <span className="text-xs text-stone-500 truncate">
                                        {occTimeStr}
                                      </span>
                                    </div>
                                  </div>

                                  <span
 className={`px-1.5 py-0.2 rounded-md text-xs font-bold whitespace-nowrap shrink-0 ${getStatusColor(
                                      occ.status,
                                    )}`}
                                  >
                                    {STATUS_LABEL_KEYS[occ.status]
                                      ? String(
                                          t(
                                            STATUS_LABEL_KEYS[
                                              occ.status
                                            ] as any,
                                          ),
                                        )
                                      : occ.status}
                                  </span>
                                </div>

                                {/* Inline actions — Details first, then Cancel */}
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectReservationDetail(occ.id, visibleReservationIds)
                                    }
 className="h-7 px-2 sm:px-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer whitespace-nowrap touch-manipulation shadow-2xs"
                                    title={t("common.details")}
                                  >
                                    <Eye className="w-3.5 h-3.5 shrink-0" />
                                    <span className="hidden md:inline">
                                      {t("common.details")}
                                    </span>
                                  </button>

                                  {!isOccPast && !isOccCancelled && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCancellingItem({
                                          id: occ.id,
                                          mode: "single",
                                          title: t(
                                            "myReservations.cancelOccurrenceTitle",
                                            {
                                              index: occIdx + 1,
                                              date: occDateStr,
                                            },
                                          ),
                                        })
                                      }
 className="h-7 px-2 sm:px-2.5 rounded-lg bg-red-50 hover:bg-red-100 active:bg-red-200 text-red-700 border border-red-200 text-xs font-bold transition flex items-center gap-1 cursor-pointer whitespace-nowrap touch-manipulation shadow-2xs"
                                      title={t("myReservations.cancelSlot")}
                                    >
                                      <Trash2 className="w-3 h-3 shrink-0" />
                                      <span className="hidden sm:inline">
                                        {t("myReservations.cancelSlot")}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
              </div>
            );
          })}
        </div>
      )}
      </div>
      {bulkNotice && (
        <div className="fixed bottom-[calc(var(--mobile-bottom-nav-height,0px)+1rem)] start-1/2 -translate-x-1/2 rtl:translate-x-1/2 z-[90] px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-bold shadow-xl">
          {bulkNotice}
        </div>
      )}
      <UniversalBulkBar
        id="myres-bulk-bar"
        isOpen={bulkLongPress.isSelectionMode}
        selectedCount={bulkLongPress.selectedCount}
        totalCount={cancellableVisibleIds.length}
        allSelected={bulkLongPress.allVisibleSelected}
        someSelected={bulkLongPress.someVisibleSelected}
        onToggleSelectAll={bulkLongPress.toggleSelectAll}
        onExit={bulkLongPress.exitSelection}
        actions={bulkActions}
        ariaLabel={t("myReservations.title", { defaultValue: "My Reservations" })}
      />
      <BulkActionModal
        isOpen={bulkCancelOpen}
        title={t("bulkSelect.cancelBookingsTitle", {
          count: bulkLongPress.selectedCount,
          defaultValue: `Cancel ${bulkLongPress.selectedCount} reservation(s)?`,
        })}
        description={t("bulkSelect.cancelBookingsDesc", {
          defaultValue:
            "All selected upcoming bookings will be cancelled individually.",
        })}
        confirmLabel={t("bulkSelect.cancelSelected", {
          defaultValue: "Cancel Selected",
        })}
        confirmVariant="danger"
        loading={bulkCancelling}
        showReasonField
        reasonLabel={t("bulkSelect.optionalNote", {
          defaultValue: "Reason / note",
        })}
        onConfirm={({ reason }) => handleConfirmBulkCancel(reason)}
        onClose={() => setBulkCancelOpen(false)}
      />
      <BackToTopButton targetId="screen-5-my-reservations" />
    </div>
  );
};
