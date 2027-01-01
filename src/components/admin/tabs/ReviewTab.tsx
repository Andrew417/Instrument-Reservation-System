import React from "react";
import { useTranslation } from "react-i18next";
import {
  CheckSquare,
  RefreshCw,
  XCircle,
  Trash2,
  ExternalLink,
  Shield,
  CalendarDays,
  Church,
  Sun,
  DollarSign,
  Repeat,
  AlertTriangle,
  Check,
  X,
  UserCheck,
  UserX,
  ChevronDown,
  Sparkles,
  FileText,
  PanelRight,
  Download,
  CheckCheck,
} from "lucide-react";
import {
  getStatusColor,
  getReservationTypeColor,
} from "../../../lib/status-colors";
import {
  ReservationFiltersPopover,
  ActiveFiltersBar,
  type ReservationFilterState,
} from "../../ReservationFiltersPopover";
import { SearchInput } from "../../shared/SearchInput";
import { SortPopover } from "../../shared/SortPopover";
import { useReservationSortOptions } from "../../../hooks/useReservationSortOptions";
import {
  DEFAULT_RESERVATION_SORT,
  type ReservationSortKey,
  buildSortableMeta,
  compareSortableReservations,
  matchesReservationSearch,
} from "../../../lib/reservation-sort";
import { getCairoDateString, isNoShowWindowOpen } from "../../../lib/date-utils";
import { useSessionState } from "../../../hooks/useSessionState";
import { ScrollFadeStrip } from "../../shared/ScrollFadeStrip";
import { useLongPressMultiSelect } from "../../../hooks/useLongPressMultiSelect";
import {
  UniversalBulkBar,
  type UniversalBulkAction,
} from "../../shared/UniversalBulkBar";
import { BulkActionModal } from "../../shared/BulkActionModal";
import { adminFetch } from "../../../lib/auth-helpers";

export interface ReviewTabProps {
  reservations: any[];
  loadingReservations: boolean;
  filterQuickTab: "all" | "today" | "pending";
  setFilterQuickTab: (tab: "all" | "today" | "pending") => void;
  reviewFilters: ReservationFilterState;
  setReviewFilters: React.Dispatch<
    React.SetStateAction<ReservationFilterState>
  >;
  showReviewFilters: boolean;
  setShowReviewFilters: React.Dispatch<React.SetStateAction<boolean>>;
  reviewFilterOptions: any;
  getRowOwnerName: (r: any) => string;
  isAr: boolean;
  stats: any;
  isSelectionMode: boolean;
  enterSelectionMode: () => void;
  exitSelectionMode: () => void;
  selectedReservationIds: string[];
  setSelectedReservationIds: React.Dispatch<React.SetStateAction<string[]>>;
  handleTriggerBulkCancel: () => void;
  handleTriggerBulkDelete: () => void;
  isSuperAdmin: boolean;
  translateStatus: (status: string) => string;
  openUserProfile: (id: string) => void;
  onOpenReservationDetail?: (
    id: string,
    initialTab?: "details" | "chat",
    orderedIds?: string[],
  ) => void;
  onViewInCalendar?: (date: string) => void;
  handleApprove: (id: string) => void;
  handleApproveSeries: (seriesId: string) => void;
  openRejectModal: (r: any, isSeries?: boolean, count?: number) => void;
  handleMarkNoShow: (id: string) => void;
  handleUnmarkNoShow: (id: string) => void;
  noShowWindowNow: number;
  isReservationAdminBooked: (r: any) => boolean;
  getAdminDisplayName?: (r: any) => string;
  openCancelModal?: (r: any) => void;
  openAssignModal?: (r: any, isSeries?: boolean, isReassign?: boolean) => void;
  expandedSeriesIds?: any;
  setExpandedSeriesIds?: any;
  triageDrawerMode?: boolean;
  onToggleTriageDrawerMode?: () => void;
  onRefreshAfterBulk?: () => void;
  onShowNotice?: (msg: string, type?: "success" | "error") => void;
}

type ReviewItem =
  | {
      type: "series";
      seriesId: string;
      primary: any;
      occurrences: any[];
      pendingCount: number;
      totalCount: number;
    }
  | { type: "single"; reservation: any };

const SHORT_TIME: Intl.DateTimeFormatOptions = {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
};

const formatCompactOccurrenceDate = (start: string, end: string): string => {
  const startDate = new Date(start);
  const day = startDate.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const from = startDate.toLocaleTimeString([], SHORT_TIME);
  const to = new Date(end).toLocaleTimeString([], SHORT_TIME);
  return `${day} • ${from} – ${to}`;
};

const groupReservations = (reservations: any[]): ReviewItem[] => {
  const items: ReviewItem[] = [];
  const seriesIndex = new Map<
    string,
    Extract<ReviewItem, { type: "series" }>
  >();

  for (const reservation of reservations) {
    if (!reservation.series_id) {
      items.push({ type: "single", reservation });
      continue;
    }
    let group = seriesIndex.get(reservation.series_id);
    if (!group) {
      group = {
        type: "series",
        seriesId: reservation.series_id,
        primary: reservation,
        occurrences: [],
        pendingCount: 0,
        totalCount: 0,
      };
      seriesIndex.set(reservation.series_id, group);
      items.push(group);
    }
    group.occurrences.push(reservation);
  }

  const newestCreated = (rows: any[]) =>
    Math.max(...rows.map((r) => new Date(r.created_at).getTime() || 0));

  items.sort((a, b) => {
    const rowsOf = (i: ReviewItem) =>
      i.type === "series" ? i.occurrences : [i.reservation];
    return newestCreated(rowsOf(b)) - newestCreated(rowsOf(a));
  });

  seriesIndex.forEach((group) => {
    group.occurrences.sort(
      (a, b) =>
        new Date(a.start_time).getTime() - new Date(b.start_time).getTime(),
    );
    group.primary = group.occurrences[0];
    group.totalCount = group.occurrences.length;
    group.pendingCount = group.occurrences.filter(
      (o) => o.status === "pending",
    ).length;

    // ✅ Compute the ACTIVE status of the series (ignoring past/terminal occurrences).
    // Rule:
    //   - If any occurrence is pending → series is "pending"
    //   - Else if any occurrence is approved → series is "approved"
    //   - Else → fall back to the primary's status
    const nonTerminal = group.occurrences.filter(
      (o) =>
        o.status === "pending" ||
        o.status === "approved" ||
        o.status === "ongoing",
    );
    const activeStatus =
      nonTerminal.length > 0
        ? nonTerminal.some((o) => o.status === "pending")
          ? "pending"
          : nonTerminal.some((o) => o.status === "approved")
            ? "approved"
            : nonTerminal[0].status
        : group.primary.status;

    // Attach for the renderer to use
    (group as any).activeStatus = activeStatus;
    (group as any).hasActiveOccurrence = nonTerminal.length > 0;
  });

  return items;
};

export const ReviewTab: React.FC<ReviewTabProps> = ({
  reservations,
  loadingReservations,
  filterQuickTab,
  setFilterQuickTab,
  reviewFilters,
  setReviewFilters,
  showReviewFilters,
  setShowReviewFilters,
  reviewFilterOptions,
  getRowOwnerName,
  isAr,
  stats,
  isSelectionMode,
  enterSelectionMode,
  exitSelectionMode,
  selectedReservationIds,
  setSelectedReservationIds,
  handleTriggerBulkCancel,
  handleTriggerBulkDelete,
  isSuperAdmin,
  translateStatus,
  openUserProfile,
  onOpenReservationDetail,
  onViewInCalendar,
  handleApprove,
  handleApproveSeries,
  openRejectModal,
  handleMarkNoShow,
  handleUnmarkNoShow,
  noShowWindowNow,
  isReservationAdminBooked,
  getAdminDisplayName,
  openAssignModal,
  triageDrawerMode = false,
  onToggleTriageDrawerMode,
  onRefreshAfterBulk,
  onShowNotice,
}) => {
  const { t } = useTranslation();
  const [expandedSeriesIds, setExpandedSeriesIds] = React.useState<Set<string>>(
    new Set(),
  );
  const [expandedMetaIds, setExpandedMetaIds] = React.useState<Set<string>>(
    new Set(),
  );
  const toggleMetaExpanded = (id: string) => {
    setExpandedMetaIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const [searchQuery, setSearchQuery] = useSessionState(
    "admin.state.reviewSearch",
    "",
  );
  const [sortBy, setSortBy] = useSessionState<ReservationSortKey>(
    "admin.state.reviewSort",
    DEFAULT_RESERVATION_SORT,
  );
  const [showSortPopover, setShowSortPopover] = React.useState(false);

  const sortOptions = useReservationSortOptions();

  const groupedReservationItems = React.useMemo(
    () => groupReservations(reservations),
    [reservations],
  );

  const visibleReservationItems = React.useMemo(() => {
    const trimmed = searchQuery.trim();
    const filtered = trimmed
      ? groupedReservationItems.filter((item) => {
          const rows =
            item.type === "series" ? item.occurrences : [item.reservation];
          return rows.some((r) =>
            matchesReservationSearch(r, trimmed, getRowOwnerName, translateStatus),
          );
        })
      : groupedReservationItems;

    const locale = isAr ? "ar" : "en";
    return [...filtered].sort((a, b) => {
      const aRows = a.type === "series" ? a.occurrences : [a.reservation];
      const bRows = b.type === "series" ? b.occurrences : [b.reservation];
      const aStatus =
        a.type === "series"
          ? (a as any).activeStatus || a.primary.status
          : a.reservation.status;
      const bStatus =
        b.type === "series"
          ? (b as any).activeStatus || b.primary.status
          : b.reservation.status;
      return compareSortableReservations(
        buildSortableMeta(aRows, aStatus, getRowOwnerName),
        buildSortableMeta(bRows, bStatus, getRowOwnerName),
        sortBy,
        locale,
      );
    });
  }, [
    groupedReservationItems,
    searchQuery,
    sortBy,
    getRowOwnerName,
    translateStatus,
    isAr,
  ]);

  const allVisibleIds = React.useMemo(
    () =>
      visibleReservationItems.flatMap((item) =>
        item.type === "series"
          ? item.occurrences.map((o) => o.id)
          : [item.reservation.id],
      ),
    [visibleReservationItems],
  );
  const allSelected =
    allVisibleIds.length > 0 &&
    allVisibleIds.every((id) => selectedReservationIds.includes(id));
  const someSelected =
    allVisibleIds.some((id) => selectedReservationIds.includes(id)) &&
    !allSelected;

  const [bulkModal, setBulkModal] = React.useState<
    null | "approve" | "reject"
  >(null);
  const [bulkBusy, setBulkBusy] = React.useState<string | null>(null);

  const longPress = useLongPressMultiSelect({
    orderedIds: allVisibleIds,
    selectedIds: selectedReservationIds,
    onSelectedIdsChange: setSelectedReservationIds,
    isSelectionMode,
    onSelectionModeChange: (active) => {
      if (active) enterSelectionMode();
      else exitSelectionMode();
    },
    disableEscape: Boolean(bulkModal),
  });

  const selectedReservations = React.useMemo(() => {
    const idSet = new Set(selectedReservationIds);
    return reservations.filter((r) => idSet.has(r.id));
  }, [reservations, selectedReservationIds]);

  const selectedPending = React.useMemo(
    () => selectedReservations.filter((r) => r.status === "pending"),
    [selectedReservations],
  );
  const selectedCompleted = React.useMemo(
    () =>
      selectedReservations.filter(
        (r) => r.status === "completed" && !r.is_no_show,
      ),
    [selectedReservations],
  );
  const selectedUnassignedCount = React.useMemo(
    () =>
      selectedPending.filter((r) => r.is_type_request && !r.instrument_id)
        .length,
    [selectedPending],
  );
  const selectedOutsideCount = React.useMemo(
    () =>
      selectedPending.filter((r) => r.reservation_type === "outside_church")
        .length,
    [selectedPending],
  );
  const selectedLimitsCount = React.useMemo(
    () =>
      selectedPending.filter((r) => {
        try {
          const arr = Array.isArray(r.exceeded_limits)
            ? r.exceeded_limits
            : typeof r.exceeded_limits === "string"
              ? JSON.parse(r.exceeded_limits)
              : [];
          return arr.length > 0;
        } catch {
          return false;
        }
      }).length,
    [selectedPending],
  );

  const toggleSeriesExpanded = (seriesId: string) => {
    setExpandedSeriesIds((prev) => {
      const next = new Set(prev);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });
  };

  const handleToggleSelectReservation = (id: string) => {
    longPress.toggleItem(id, { keepModeWhenEmpty: true });
  };

  const handleToggleSelectSeries = (occurrences: any[]) => {
    const ids = occurrences.map((o) => o.id);
    setSelectedReservationIds((prev) => {
      const everySelected = ids.every((id) => prev.includes(id));
      if (everySelected) return prev.filter((id) => !ids.includes(id));
      return Array.from(new Set([...prev, ...ids]));
    });
    if (!isSelectionMode) enterSelectionMode();
  };

  const seriesHoldTimerRef = React.useRef<number | null>(null);
  const seriesHoldStartRef = React.useRef<{ x: number; y: number } | null>(
    null,
  );
  const seriesSuppressClickRef = React.useRef(0);
  const clearSeriesHold = () => {
    if (seriesHoldTimerRef.current !== null) {
      window.clearTimeout(seriesHoldTimerRef.current);
      seriesHoldTimerRef.current = null;
    }
    seriesHoldStartRef.current = null;
  };
  const getSeriesPressHandlers = (occurrences: any[]) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target !== e.currentTarget &&
        target.closest("button, a, input, select, textarea, [data-no-long-press='true']")
      ) {
        return;
      }
      clearSeriesHold();
      seriesHoldStartRef.current = { x: e.clientX, y: e.clientY };
      seriesHoldTimerRef.current = window.setTimeout(() => {
        seriesHoldTimerRef.current = null;
        seriesHoldStartRef.current = null;
        try {
          navigator.vibrate?.(15);
        } catch {
          // ignore
        }
        seriesSuppressClickRef.current = Date.now() + 650;
        enterSelectionMode();
        const ids = occurrences.map((o) => o.id);
        setSelectedReservationIds((prev) =>
          Array.from(new Set([...prev, ...ids])),
        );
      }, 400);
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      if (!seriesHoldStartRef.current || seriesHoldTimerRef.current === null)
        return;
      if (
        Math.hypot(
          e.clientX - seriesHoldStartRef.current.x,
          e.clientY - seriesHoldStartRef.current.y,
        ) > 9
      ) {
        clearSeriesHold();
      }
    },
    onPointerUp: clearSeriesHold,
    onPointerCancel: clearSeriesHold,
    onPointerLeave: clearSeriesHold,
  });

  const handleToggleSelectAllReservations = () => {
    setSelectedReservationIds(allSelected ? [] : allVisibleIds);
  };

  const handleConfirmBulkApprove = async () => {
    const idsToApprove = selectedPending
      .filter((r) => !(r.is_type_request && !r.instrument_id))
      .map((r) => r.id);
    if (idsToApprove.length === 0) {
      onShowNotice?.(
        t("bulkSelect.noEligiblePending", {
          defaultValue: "No eligible pending reservations to approve.",
        }),
        "error",
      );
      setBulkModal(null);
      return;
    }
    setBulkBusy("approve");
    try {
      const res = await adminFetch("/reservations/bulk-approve", {
        method: "POST",
        body: JSON.stringify({ ids: idsToApprove }),
      });
      const data = await res.json();
      if (data.success) {
        const count =
          data.approvedCount ?? data.approved?.length ?? idsToApprove.length;
        onShowNotice?.(
          t("bulkSelect.bulkApproveDone", {
            count,
            defaultValue: `Approved ${count} reservation(s).`,
          }),
        );
        setBulkModal(null);
        exitSelectionMode();
        onRefreshAfterBulk?.();
      } else {
        onShowNotice?.(data.error || "Bulk approve failed.", "error");
      }
    } catch {
      onShowNotice?.("Bulk approve failed.", "error");
    } finally {
      setBulkBusy(null);
    }
  };

  const handleConfirmBulkReject = async (reason: string) => {
    const idsToReject = selectedPending.map((r) => r.id);
    if (idsToReject.length === 0) {
      setBulkModal(null);
      return;
    }
    setBulkBusy("reject");
    try {
      const res = await adminFetch("/reservations/bulk-reject", {
        method: "POST",
        body: JSON.stringify({
          ids: idsToReject,
          reason:
            reason ||
            (isAr ? "تم الرفض الجماعي من الإدارة." : "Bulk rejected by administration."),
        }),
      });
      const data = await res.json();
      if (data.success) {
        const count =
          data.rejectedCount ?? data.rejected?.length ?? idsToReject.length;
        onShowNotice?.(
          t("bulkSelect.bulkRejectDone", {
            count,
            defaultValue: `Rejected ${count} reservation(s).`,
          }),
        );
        setBulkModal(null);
        exitSelectionMode();
        onRefreshAfterBulk?.();
      } else {
        onShowNotice?.(data.error || "Bulk reject failed.", "error");
      }
    } catch {
      onShowNotice?.("Bulk reject failed.", "error");
    } finally {
      setBulkBusy(null);
    }
  };

  const handleBulkMarkNoShow = async () => {
    const ids = selectedCompleted.map((r) => r.id);
    if (ids.length === 0) return;
    setBulkBusy("no-show");
    try {
      const res = await adminFetch("/reservations/bulk-no-show", {
        method: "POST",
        body: JSON.stringify({ ids, isNoShow: true }),
      });
      const data = await res.json();
      if (data.success) {
        onShowNotice?.(
          t("bulkSelect.bulkNoShowDone", {
            count: data.updatedCount || 0,
            defaultValue: `Marked ${data.updatedCount || 0} booking(s) as No-Show.`,
          }),
        );
        exitSelectionMode();
        onRefreshAfterBulk?.();
      } else {
        onShowNotice?.(data.error || "Failed to update no-show status.", "error");
      }
    } catch {
      onShowNotice?.("Failed to update no-show status.", "error");
    } finally {
      setBulkBusy(null);
    }
  };

  const handleExportSelectedCsv = () => {
    if (selectedReservations.length === 0) return;
    const esc = (v: unknown) => {
      const s = String(v ?? "").replace(/"/g, '""');
      return `"${s}"`;
    };
    const header = [
      "ID",
      "Status",
      "Type",
      "Service",
      "Instrument",
      "Owner",
      "Musician",
      "Start",
      "End",
      "Location",
      "No-Show",
    ];
    const rows = selectedReservations.map((r) => [
      r.id,
      r.status,
      r.reservation_type || "in_church",
      r.service_name || "",
      r.instrument_name || r.requested_type || "",
      getRowOwnerName(r),
      r.musician_name || "",
      r.start_time || "",
      r.end_time || "",
      r.service_location || "",
      r.is_no_show ? "Yes" : "No",
    ]);
    const csv =
      "\uFEFF" + [header, ...rows].map((row) => row.map(esc).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `reservations-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onShowNotice?.(
      t("bulkSelect.exportedCsv", {
        count: selectedReservations.length,
        defaultValue: `Exported ${selectedReservations.length} booking(s) to CSV.`,
      }),
    );
  };

  const bulkActions = React.useMemo<UniversalBulkAction[]>(() => {
    const approvableCount = selectedPending.length - selectedUnassignedCount;
    const list: UniversalBulkAction[] = [
      {
        id: "btn-bulk-approve-selected",
        label:
          approvableCount > 0
            ? `${t("admin.review.approveBtn")} (${approvableCount})`
            : t("admin.review.approveBtn"),
        icon: <CheckCheck className="w-3.5 h-3.5" />,
        variant: "success",
        disabled: selectedPending.length === 0 || approvableCount === 0,
        loading: bulkBusy === "approve",
        onClick: () => setBulkModal("approve"),
      },
      {
        id: "btn-bulk-reject-selected",
        label:
          selectedPending.length > 0
            ? `${t("admin.review.rejectBtn")} (${selectedPending.length})`
            : t("admin.review.rejectBtn"),
        icon: <X className="w-3.5 h-3.5" />,
        variant: "warning",
        disabled: selectedPending.length === 0,
        loading: bulkBusy === "reject",
        onClick: () => setBulkModal("reject"),
      },
      {
        id: "btn-bulk-noshow-selected",
        label: t("common.markNoShow", { defaultValue: "No-Show" }),
        icon: <UserX className="w-3.5 h-3.5" />,
        disabled: selectedCompleted.length === 0,
        loading: bulkBusy === "no-show",
        onClick: handleBulkMarkNoShow,
      },
      {
        id: "btn-bulk-export-csv",
        label: t("bulkSelect.exportCsv", { defaultValue: "CSV" }),
        icon: <Download className="w-3.5 h-3.5" />,
        disabled: selectedReservations.length === 0,
        onClick: handleExportSelectedCsv,
      },
      {
        id: "btn-bulk-cancel-selected",
        label: t("admin.review.cancelSelected"),
        icon: <XCircle className="w-3.5 h-3.5" />,
        variant: "primary",
        disabled: selectedReservationIds.length === 0,
        onClick: handleTriggerBulkCancel,
      },
    ];
    if (isSuperAdmin) {
      list.push({
        id: "btn-bulk-delete-selected",
        label: t("admin.review.deleteSelected"),
        icon: <Trash2 className="w-3.5 h-3.5" />,
        variant: "danger",
        disabled: selectedReservationIds.length === 0,
        onClick: handleTriggerBulkDelete,
      });
    }
    return list;
  }, [
    bulkBusy,
    handleTriggerBulkCancel,
    handleTriggerBulkDelete,
    isSuperAdmin,
    selectedCompleted.length,
    selectedPending.length,
    selectedReservationIds.length,
    selectedReservations.length,
    selectedUnassignedCount,
    t,
  ]);

  const renderOwner = (r: any, onSelectionClick: () => void) => {
    if (isReservationAdminBooked(r)) {
      return (
        <span className="text-xs font-bold text-amber-800 inline-flex items-center gap-1 min-w-0 max-w-full">
          <Shield className="w-3 h-3 text-amber-700 shrink-0" />
          <span className="truncate">{getAdminDisplayName(r)}</span>
        </span>
      );
    }
    if (r.user_id) {
      return (
        <button
          type="button"
          onClick={(e) => {
            if (isSelectionMode) {
              e.stopPropagation();
              onSelectionClick();
              return;
            }
            openUserProfile(r.user_id);
          }}
          className={`text-xs font-medium inline-flex items-center gap-0.5 group min-w-0 max-w-full leading-tight ${
            isSelectionMode
              ? "text-stone-600 cursor-pointer"
              : "text-stone-600 hover:text-amber-900 hover:underline cursor-pointer"
          }`}
        >
          <span className="font-semibold text-stone-700 truncate">
            {r.user_name || "Member"}
          </span>
          {!isSelectionMode && (
            <ExternalLink className="w-2.5 h-2.5 text-stone-400 group-hover:text-amber-800 transition shrink-0" />
          )}
        </button>
      );
    }
    return (
      <span className="text-xs font-semibold text-stone-700 truncate">
        {r.user_name || "Member"}
      </span>
    );
  };

  const renderTypeBadge = (r: any) => (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-bold whitespace-nowrap leading-snug ${getReservationTypeColor(
        r.reservation_type || "in_church",
      )}`}
    >
      {r.reservation_type === "outside_church" && (
        <DollarSign className="w-2.5 h-2.5 shrink-0" />
      )}
      {r.reservation_type === "outside_church"
        ? t("admin.review.outsideBadge")
        : t("admin.review.inChurchBadge")}
    </span>
  );

  const renderLocationBadge = (r: any) =>
    r.service_location && (
      <span className="inline-flex items-center gap-1 font-medium text-amber-900 text-xs min-w-0 max-w-[180px]">
        <Church className="w-3 h-3 text-amber-700 shrink-0" />
        <span className="truncate">{r.service_location}</span>
      </span>
    );

  const renderMusician = (r: any) =>
    r.musician_name && (
      <span className="inline-flex items-center gap-1 text-xs text-stone-600 min-w-0 max-w-[180px]">
        <span className="text-stone-400 text-xs shrink-0">
          {t("admin.review.colMusicianName")}:
        </span>
        <span className="font-medium text-stone-700 truncate">
          {r.musician_name}
        </span>
      </span>
    );

  const getStatusStripeClass = (status: string, isSelected: boolean) => {
    if (isSelected) return "border-s-amber-500";
    if (status === "pending") return "border-s-amber-500";
    if (status === "approved" || status === "ongoing")
      return "border-s-emerald-600";
    if (status === "rejected" || status === "cancelled")
      return "border-s-rose-400";
    return "border-s-stone-300";
  };

  const renderCalendarButton = (r: any) => {
    if (isSelectionMode || !onViewInCalendar || !r) return null;
    const rawIso =
      r.reservation_date && /^\d{4}-\d{2}-\d{2}$/.test(r.reservation_date)
        ? r.reservation_date
        : (() => {
            const d = new Date(r.start_time || r.startTime);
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
        className="h-8 w-8 md:h-7 md:w-7 rounded-lg bg-white hover:bg-amber-50 active:bg-amber-100 text-amber-800 border border-stone-200 hover:border-amber-300 transition flex items-center justify-center cursor-pointer shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
        title={t("common.viewInCalendar", { defaultValue: "View in Calendar" })}
        aria-label={t("common.viewInCalendar", { defaultValue: "View in Calendar" })}
      >
        <CalendarDays className="w-3.5 h-3.5 shrink-0" />
      </button>
    );
  };

  const renderDetailsButton = (id: string, title: string) =>
    !isSelectionMode &&
    onOpenReservationDetail && (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenReservationDetail(id, "details", allVisibleIds);
        }}
        className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-white transition-all duration-150 cursor-pointer text-xs font-bold flex items-center justify-center gap-1 shadow-2xs touch-manipulation active:scale-[0.98] whitespace-nowrap"
        title={title}
      >
        <FileText className="w-3 h-3 shrink-0" />
        <span className="truncate">{t("admin.review.detailsChatBtn")}</span>
      </button>
    );

  const renderSeriesCard = (item: Extract<ReviewItem, { type: "series" }>) => {
    const { seriesId, primary, occurrences, pendingCount, totalCount } = item;
    const isExpanded = expandedSeriesIds.has(seriesId);
    const hasPending = pendingCount > 0;
    // ✅ Prefer the computed active status; fall back to primary for safety.
    const activeStatus =
      (item as any).activeStatus || (item as any).hasActiveOccurrence
        ? (item as any).activeStatus || primary.status
        : primary.status;
    const occIds = occurrences.map((o) => o.id);
    const allOccsSelected = occIds.every((id) =>
      selectedReservationIds.includes(id),
    );
    const someOccsSelected = occIds.some((id) =>
      selectedReservationIds.includes(id),
    );

    const firstOcc = occurrences[0];
    const lastOcc = occurrences[occurrences.length - 1];
    const sDate = new Date(firstOcc.start_time);
    const eDate = new Date(lastOcc.start_time);
    const startMonthDay = sDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
    const endMonthDay = eDate.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    const timeFormatted = `${sDate.toLocaleTimeString([], SHORT_TIME)} – ${new Date(
      firstOcc.end_time,
    ).toLocaleTimeString([], SHORT_TIME)}`;
    const dateSpanText =
      occurrences.length === 1
        ? `${startMonthDay}, ${sDate.getFullYear()}`
        : `${startMonthDay} – ${endMonthDay}`;

    return (
      <div
        key={`series-${seriesId}`}
        {...getSeriesPressHandlers(occurrences)}
        className={`rounded-xl border border-s-[3px] transition-all duration-150 overflow-hidden select-none sm:select-auto ${getStatusStripeClass(
          activeStatus,
          allOccsSelected,
        )} ${isSelectionMode ? "cursor-pointer" : ""} ${
          allOccsSelected
            ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-400/40 shadow-2xs"
            : hasPending
              ? "border-amber-200/90 bg-amber-50/25 hover:border-amber-300"
              : "border-stone-200/90 bg-stone-50/40 hover:bg-stone-50/80 hover:border-stone-300"
        }`}
        onClick={(e) => {
          if (Date.now() <= seriesSuppressClickRef.current) {
            seriesSuppressClickRef.current = 0;
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          if (isSelectionMode) {
            handleToggleSelectSeries(occurrences);
          }
        }}
      >
        <div className="px-2.5 py-2 sm:px-3 sm:py-2 flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-3">
          {/* Left: Checkbox + compact 2-line info */}
          <div className="flex items-start md:items-center gap-2 min-w-0 flex-1">
            {isSelectionMode && (
              <span
                onClick={(e) => e.stopPropagation()}
                className="p-1 flex items-center justify-center shrink-0"
              >
                <input
                  id={`select-series-${seriesId}`}
                  type="checkbox"
                  aria-label={`Select recurring series for ${primary.instrument_name || "Instrument"}`}
                  checked={allOccsSelected}
                  ref={(el) => {
                    if (el)
                      el.indeterminate = someOccsSelected && !allOccsSelected;
                  }}
                  onChange={() => handleToggleSelectSeries(occurrences)}
                  className="w-4 h-4 rounded text-amber-800 border-stone-300 focus:ring-amber-700/20 cursor-pointer"
                />
              </span>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              {/* Row 1: Title · Owner · Status */}
              <div className="flex items-start md:items-center justify-between md:justify-start gap-x-2 gap-y-1 flex-wrap min-w-0">
                <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap min-w-0 flex-1 md:flex-initial">
                  <h3 className="font-semibold text-stone-900 text-[13.5px] leading-snug truncate max-w-full">
                    {primary.service_name || "Recurring Series"}
                  </h3>
                  <span className="text-stone-300 hidden sm:inline">·</span>
                  {renderOwner(primary, () =>
                    handleToggleSelectSeries(occurrences),
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap leading-snug ${
                      hasPending
                        ? "bg-amber-100 text-amber-900 border border-amber-300"
                        : getStatusColor(activeStatus)
                    }`}
                  >
                    {hasPending
                      ? `${translateStatus("pending")} (${pendingCount}/${totalCount})`
                      : translateStatus(activeStatus)}
                  </span>
                </div>
              </div>

              {/* Row 2: Instrument · Date span (time) */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-600 leading-relaxed">
                <span className="font-medium text-stone-800 inline-flex items-center gap-1.5 min-w-0 max-w-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-700 shrink-0" />
                  <span className="truncate">
                    {primary.instrument_name ||
                      (isAr
                        ? `نوع الآلة: ${primary.requested_type || "غير محدد"}`
                        : `Type: ${primary.requested_type || "Any"}`)}
                  </span>
                </span>
                <span className="text-stone-300">·</span>
                <span className="inline-flex items-center gap-1 text-stone-600 whitespace-nowrap tabular-nums">
                  <CalendarDays className="w-3 h-3 text-stone-400 shrink-0" />
                  <span>{dateSpanText}</span>
                  <span className="text-stone-500">({timeFormatted})</span>
                </span>
              </div>
            </div>
          </div>

          {/* Right: Compact inline action strip + occurrences toggle */}
          <div className="flex items-center gap-1.5 shrink-0 pt-1.5 md:pt-0 border-t border-stone-200/60 md:border-t-0">
            {!isSelectionMode && hasPending && (
              <>
                {primary.is_type_request && !primary.instrument_id ? (
                  <button
                    type="button"
                    onClick={() =>
                      openAssignModal && openAssignModal(primary, true, false)
                    }
                    className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-purple-700 hover:bg-purple-800 active:bg-purple-900 text-white text-xs font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
                    title="Assign instrument to this recurring series"
                  >
                    <Sparkles className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {isAr ? "تخصيص آلة" : "Assign Gear"}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleApproveSeries(seriesId)}
                    className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white text-xs font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
                    title="Approve all future pending occurrences in this recurring series"
                  >
                    <Check className="w-3 h-3 shrink-0 stroke-[2.5]" />
                    <span className="truncate">
                      {t("admin.review.approveSeriesBtn", {
                        defaultValue: "Approve All",
                      })}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    openRejectModal(primary, true, occurrences.length)
                  }
                  className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-white hover:bg-red-50 active:bg-red-100 text-red-700 border border-stone-300 hover:border-red-300 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
                  title="Reject all occurrences in this recurring series"
                >
                  <X className="w-3 h-3 shrink-0 stroke-[2.5]" />
                  <span className="truncate">
                    {t("admin.review.rejectSeriesBtn", {
                      defaultValue: "Reject All",
                    })}
                  </span>
                </button>
              </>
            )}

            {renderDetailsButton(
              primary.id,
              "View details and conversation for this series",
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleMetaExpanded(`series:${seriesId}`);
              }}
              aria-expanded={expandedMetaIds.has(`series:${seriesId}`)}
              title={
                expandedMetaIds.has(`series:${seriesId}`)
                  ? t("common.lessDetails")
                  : t("common.moreDetails")
              }
              className={`h-8 md:h-7 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap ${
                expandedMetaIds.has(`series:${seriesId}`)
                  ? "bg-amber-50 border-amber-300 text-amber-900"
                  : "bg-white hover:bg-stone-100 border-stone-200 text-stone-600"
              }`}
            >
              <span className="hidden sm:inline">
                {expandedMetaIds.has(`series:${seriesId}`)
                  ? t("common.lessDetails")
                  : t("common.more")}
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  expandedMetaIds.has(`series:${seriesId}`) ? "rotate-180" : ""
                }`}
              />
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSeriesExpanded(seriesId);
              }}
              className={`h-8 md:h-7 px-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap ${
                isExpanded
                  ? "bg-amber-100 border-amber-300 text-amber-900"
                  : "bg-stone-100 hover:bg-stone-200 border-stone-200 text-stone-700"
              }`}
              title={
                isExpanded
                  ? t("admin.review.hideOccurrences", {
                      defaultValue: "Hide occurrences",
                    })
                  : t("admin.review.showOccurrences", {
                      defaultValue: `Show occurrences (${occurrences.length})`,
                      count: occurrences.length,
                    })
              }
              aria-expanded={isExpanded}
            >
              <Repeat className="w-3 h-3 shrink-0" />
              <span className="tabular-nums">{occurrences.length}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isExpanded ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>
        </div>

        {expandedMetaIds.has(`series:${seriesId}`) && (
          <div className="px-3 py-2.5 border-t border-stone-200/60 bg-stone-50/70 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {renderTypeBadge(primary)}
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-900 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200 leading-snug">
                <Repeat className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                <span>
                  {t("admin.review.datesCount", {
                    count: occurrences.length,
                    defaultValue: `${occurrences.length} dates`,
                  })}
                </span>
              </span>
              {primary.series_pattern_type && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white text-stone-700 border border-stone-200 text-[11px] font-semibold capitalize leading-snug">
                  {primary.series_pattern_type}
                </span>
              )}
              {primary.is_type_request && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-900 bg-purple-50 px-2 py-0.5 rounded-md border border-purple-200 leading-snug">
                  <Sparkles className="w-2.5 h-2.5 text-purple-700 shrink-0" />
                  <span>{isAr ? "طلب حسب النوع" : "Type request"}</span>
                </span>
              )}
              {primary.service_location && renderLocationBadge(primary)}
              {primary.musician_name && renderMusician(primary)}
            </div>
            {(primary.note || primary.rejection_reason) && (
              <div className="text-xs text-stone-600 leading-relaxed">
                {primary.note && <p>{primary.note}</p>}
                {primary.rejection_reason && (
                  <p className="text-rose-700 mt-0.5">{primary.rejection_reason}</p>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-stone-200/50">
              <span className="text-xs text-stone-500 font-mono tabular-nums">
                ID: {String(seriesId).slice(0, 8)}
              </span>
              <div className="flex items-center gap-1.5">
                {renderCalendarButton(primary)}
              </div>
            </div>
          </div>
        )}

        {isExpanded && (
          <div className="border-t border-stone-200/70 bg-stone-50/50 divide-y divide-stone-200/50">
            {occurrences.map((occ, idx) => {
              const isOccPending = occ.status === "pending";
              const isOccSelected = selectedReservationIds.includes(occ.id);
              return (
                <div
                  key={occ.id}
                  className={`px-2.5 py-1.5 sm:px-3 flex flex-wrap items-center justify-between gap-2 transition ${
                    isOccSelected ? "bg-amber-100/40" : "hover:bg-stone-100/60"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {isSelectionMode && (
                      <input
                        id={`select-occ-${occ.id}`}
                        type="checkbox"
                        aria-label={`Select occurrence ${idx + 1}`}
                        checked={isOccSelected}
                        onChange={() => handleToggleSelectReservation(occ.id)}
                        className="w-3.5 h-3.5 rounded text-amber-800 border-stone-300 focus:ring-amber-700/20 cursor-pointer shrink-0"
                      />
                    )}
                    <span className="shrink-0 w-5 h-5 rounded bg-stone-200/80 text-stone-700 text-xs font-bold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-xs font-semibold text-stone-900 whitespace-nowrap tabular-nums">
                        {formatCompactOccurrenceDate(
                          occ.start_time,
                          occ.end_time,
                        )}
                      </span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap leading-snug ${getStatusColor(
                          occ.status,
                        )}`}
                      >
                        {translateStatus(occ.status)}
                      </span>
                      {occ.is_no_show && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200 leading-snug">
                          <AlertTriangle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                          <span>{t("common.noShow")}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {!isSelectionMode && isOccPending && (
                    <div className="flex items-center gap-1 shrink-0 ms-auto">
                      <button
                        type="button"
                        onClick={() =>
                          occ.is_type_request && !occ.instrument_id
                            ? openAssignModal?.(occ, false, false)
                            : handleApprove(occ.id)
                        }
                        className="h-6 px-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                        title={t("admin.review.approveDateOnly", {
                          defaultValue: "Approve this date only",
                        })}
                      >
                        <Check className="w-3 h-3 stroke-[2.5]" />
                        <span>
                          {occ.is_type_request && !occ.instrument_id
                            ? isAr
                              ? "تخصيص آلة"
                              : "Assign"
                            : t("admin.review.approveOccurrenceBtn", {
                                defaultValue: "Approve",
                              })}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openRejectModal(occ, false)}
                        className="h-6 px-2 rounded-md bg-white hover:bg-red-50 text-red-700 border border-stone-300 hover:border-red-300 text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                        title={t("admin.review.rejectDateOnly", {
                          defaultValue: "Reject this date only",
                        })}
                      >
                        <X className="w-3 h-3 stroke-[2.5]" />
                        <span>
                          {t("admin.review.rejectOccurrenceBtn", {
                            defaultValue: "Reject",
                          })}
                        </span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderSingleCard = (r: any) => {
    const isPending = r.status === "pending";
    const isSelected = selectedReservationIds.includes(r.id);
    const showNoShowActions =
      r.status === "completed" &&
      (r.is_no_show || isNoShowWindowOpen(r, noShowWindowNow));
    const isFullDayRow =
      r.is_full_day || (r.start_hhmm === "09:00" && r.end_hhmm === "22:00");
    let limits: string[] = [];
    try {
      limits = Array.isArray(r.exceeded_limits)
        ? r.exceeded_limits
        : typeof r.exceeded_limits === "string"
          ? JSON.parse(r.exceeded_limits)
          : [];
    } catch {
      // ignore
    }

    return (
      <div
        key={r.id}
        {...longPress.getPressHandlers(r.id)}
        onClick={(e) => {
          if (longPress.interceptCardClick(r.id, e)) return;
        }}
        className={`rounded-xl border border-s-[3px] transition-all duration-150 overflow-hidden select-none sm:select-auto ${getStatusStripeClass(
          r.status,
          isSelected,
        )} ${isSelectionMode ? "cursor-pointer" : ""} ${
          isSelected
            ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-400/40 shadow-2xs"
            : isPending
              ? "border-amber-200/90 bg-amber-50/25 hover:border-amber-300"
              : "border-stone-200/90 bg-stone-50/40 hover:bg-stone-50/80 hover:border-stone-300"
        }`}
      >
        <div className="px-2.5 py-2 sm:px-3 sm:py-2 flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-3">
          {/* Left: Checkbox + compact 2-line info */}
          <div className="flex items-start md:items-center gap-2 min-w-0 flex-1">
            {isSelectionMode && (
              <span
                onClick={(e) => e.stopPropagation()}
                className="p-1 flex items-center justify-center shrink-0"
              >
                <input
                  id={`select-reservation-${r.id}`}
                  type="checkbox"
                  aria-label={`Select reservation for ${r.instrument_name || "Instrument"}`}
                  checked={isSelected}
                  onChange={() => handleToggleSelectReservation(r.id)}
                  className="w-4 h-4 rounded text-amber-800 border-stone-300 focus:ring-amber-700/20 cursor-pointer"
                />
              </span>
            )}

            <div className="min-w-0 flex-1 space-y-1">
              {/* Row 1: Service title · Owner · Status (+ urgent flags only) */}
              <div className="flex items-start md:items-center justify-between md:justify-start gap-x-2 gap-y-1 flex-wrap min-w-0">
                <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap min-w-0 flex-1 md:flex-initial">
                  <h3 className="font-semibold text-stone-900 text-[13.5px] leading-snug truncate max-w-full">
                    {r.service_name || "Reservation"}
                  </h3>
                  <span className="text-stone-300 hidden sm:inline">·</span>
                  {renderOwner(r, () => handleToggleSelectReservation(r.id))}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap leading-snug ${getStatusColor(
                      r.status,
                    )}`}
                  >
                    {translateStatus(r.status)}
                  </span>
                  {limits && limits.length > 0 && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap leading-snug"
                      title={limits.join(", ")}
                    >
                      <AlertTriangle className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                      <span>
                        {isAr
                          ? `تجاوز ${limits.length} حدود`
                          : `${limits.length} limits`}
                      </span>
                    </span>
                  )}
                  {r.is_no_show && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-rose-100 text-rose-800 border border-rose-200 whitespace-nowrap leading-snug">
                      <AlertTriangle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                      <span>{t("common.noShow")}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Row 2: Instrument · Date/Time */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-stone-600 leading-relaxed">
                <span className="font-medium text-stone-800 inline-flex items-center gap-1.5 min-w-0 max-w-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-700 shrink-0" />
                  <span className="truncate">
                    {r.instrument_name ||
                      (isAr
                        ? `في انتظار تخصيص (${r.requested_type || "آلة"})`
                        : `Awaiting assignment (${r.requested_type || "Instrument"})`)}
                  </span>
                </span>
                <span className="text-stone-300">·</span>
                <span className="inline-flex items-center gap-1 text-stone-600 whitespace-nowrap tabular-nums">
                  <CalendarDays className="w-3 h-3 text-stone-400 shrink-0" />
                  <span>
                    {new Date(r.start_time).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                  <span className="text-stone-500">
                    ({new Date(r.start_time).toLocaleTimeString([], SHORT_TIME)}
                    {" – "}
                    {new Date(r.end_time).toLocaleTimeString([], SHORT_TIME)})
                  </span>
                </span>
              </div>
            </div>
          </div>

          {/* Right: Compact inline action strip */}
          {!isSelectionMode && (
            <div className="flex items-center gap-1.5 shrink-0 pt-1.5 md:pt-0 border-t border-stone-200/60 md:border-t-0">
              {isPending && (
                <>
                  {r.is_type_request && !r.instrument_id ? (
                    <button
                      type="button"
                      onClick={() =>
                        openAssignModal && openAssignModal(r, false, false)
                      }
                      className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-purple-700 hover:bg-purple-800 active:bg-purple-900 text-white text-xs font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
                      title="Allocate instrument & approve"
                    >
                      <Sparkles className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {isAr ? "تخصيص آلة" : "Assign Gear"}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleApprove(r.id)}
                      className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white text-xs font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
                      title="Approve request"
                    >
                      <Check className="w-3 h-3 shrink-0 stroke-[2.5]" />
                      <span className="truncate">
                        {t("admin.review.approveBtn")}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openRejectModal(r)}
                    className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-white hover:bg-red-50 active:bg-red-100 text-red-700 border border-stone-300 hover:border-red-300 text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
                    title="Reject request"
                  >
                    <X className="w-3 h-3 shrink-0 stroke-[2.5]" />
                    <span className="truncate">
                      {t("admin.review.rejectBtn")}
                    </span>
                  </button>
                </>
              )}

              {renderDetailsButton(r.id, "View details and conversation")}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleMetaExpanded(String(r.id));
                }}
                aria-expanded={expandedMetaIds.has(String(r.id))}
                title={
                  expandedMetaIds.has(String(r.id))
                    ? t("common.lessDetails")
                    : t("common.moreDetails")
                }
                className={`h-8 md:h-7 px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap ${
                  expandedMetaIds.has(String(r.id))
                    ? "bg-amber-50 border-amber-300 text-amber-900"
                    : "bg-white hover:bg-stone-100 border-stone-200 text-stone-600"
                }`}
              >
                <span className="hidden sm:inline">
                  {expandedMetaIds.has(String(r.id))
                    ? t("common.lessDetails")
                    : t("common.more")}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    expandedMetaIds.has(String(r.id)) ? "rotate-180" : ""
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        {!isSelectionMode && expandedMetaIds.has(String(r.id)) && (
          <div className="px-3 py-2.5 border-t border-stone-200/60 bg-stone-50/70 space-y-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5">
              {renderTypeBadge(r)}
              {r.is_type_request && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-purple-100 text-purple-900 border border-purple-200 leading-snug">
                  <Sparkles className="w-2.5 h-2.5 text-purple-700 shrink-0" />
                  <span>{isAr ? "طلب حسب النوع" : "Type request"}</span>
                </span>
              )}
              {isFullDayRow && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-semibold leading-snug">
                  <Sun className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                  <span>{t("common.fullDay")}</span>
                </span>
              )}
              {r.service_location && renderLocationBadge(r)}
              {r.musician_name && renderMusician(r)}
            </div>
            {(r.note || r.rejection_reason || (limits && limits.length > 0)) && (
              <div className="space-y-1 text-xs text-stone-600 leading-relaxed">
                {limits && limits.length > 0 && (
                  <p className="text-amber-900">{limits.join(" · ")}</p>
                )}
                {r.note && <p>{r.note}</p>}
                {r.rejection_reason && (
                  <p className="text-rose-700">{r.rejection_reason}</p>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-stone-200/50">
              <span className="text-xs text-stone-500 font-mono tabular-nums">
                ID: {String(r.id).slice(0, 8)}
              </span>
              <div className="flex items-center gap-1.5">
                {r.status === "approved" && openAssignModal && (
                  <button
                    type="button"
                    onClick={() => openAssignModal(r, false, true)}
                    className="h-7 px-2.5 rounded-lg bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold transition flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3 text-amber-700 shrink-0" />
                    <span>{isAr ? "تغيير الآلة" : "Reassign"}</span>
                  </button>
                )}
                {r.status === "completed" &&
                  (r.is_no_show ? (
                    <button
                      type="button"
                      onClick={() => handleUnmarkNoShow(r.id)}
                      className="h-7 px-2.5 rounded-lg bg-white hover:bg-stone-100 text-stone-700 border border-stone-300 text-xs font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                    >
                      <UserCheck className="w-3 h-3 text-stone-600 shrink-0" />
                      <span>{t("common.unmarkNoShow")}</span>
                    </button>
                  ) : (
                    showNoShowActions && (
                      <button
                        type="button"
                        onClick={() => handleMarkNoShow(r.id)}
                        className="h-7 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 text-xs font-semibold flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                      >
                        <UserX className="w-3 h-3 text-rose-700 shrink-0" />
                        <span>{t("common.markNoShow")}</span>
                      </button>
                    )
                  ))}
                {renderCalendarButton(r)}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };

  const quickTabClass = (active: boolean) =>
    `shrink-0 whitespace-nowrap h-8 sm:h-9 px-3 rounded-xl text-xs font-bold transition cursor-pointer inline-flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
      active
        ? "bg-amber-800 text-white shadow-xs"
        : "bg-stone-100 text-stone-600 hover:text-stone-900"
    }`;

  return (
    <div className="bg-white border border-stone-200 rounded-3xl p-3.5 sm:p-5 shadow-xs space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 pb-3">
        <ScrollFadeStrip className="flex items-center gap-2 overflow-x-auto scrollbar-none -mx-1 px-1 shrink-0 max-w-full">
          <button
            onClick={() => {
              setFilterQuickTab("pending");
              setReviewFilters((prev) => ({ ...prev, statuses: ["pending"] }));
            }}
            className={quickTabClass(filterQuickTab === "pending")}
          >
            {t("admin.review.pendingTab", { count: stats.pendingRequests })}
          </button>
          <button
            onClick={() => {
              setFilterQuickTab("all");
              setReviewFilters((prev) => ({ ...prev, statuses: [] }));
            }}
            className={quickTabClass(filterQuickTab === "all")}
          >
            {t("common.all")}
          </button>
        </ScrollFadeStrip>

        {/* Search bar: full-width below tabs on mobile, inline beside Sort on desktop */}
        <SearchInput
          id="review-search-input"
          value={searchQuery}
          onChange={setSearchQuery}
          className="order-last w-full lg:order-none lg:flex-1 lg:min-w-[180px] lg:max-w-sm lg:ms-auto"
          placeholder={t("admin.review.searchBookingPlaceholder", {
            defaultValue:
              "Search service, member, musician, instrument, hall, or date...",
          })}
          clearLabel={t("admin.review.clearSearch", {
            defaultValue: "Clear search",
          })}
          trailing={
            !loadingReservations && groupedReservationItems.length > 0 ? (
              <span className="px-1.5 py-0.5 rounded-md bg-stone-200/70 text-stone-600 text-xs font-bold tabular-nums whitespace-nowrap pointer-events-none">
                {searchQuery.trim()
                  ? t("admin.review.resultsCount", {
                      shown: visibleReservationItems.length,
                      total: groupedReservationItems.length,
                      defaultValue: `${visibleReservationItems.length} of ${groupedReservationItems.length}`,
                    })
                  : visibleReservationItems.length}
              </span>
            ) : null
          }
        />

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <SortPopover<ReservationSortKey>
            id="review-sort-btn"
            value={sortBy}
            defaultValue={DEFAULT_RESERVATION_SORT}
            options={sortOptions}
            onChange={(next) => setSortBy(next)}
            open={showSortPopover}
            onToggle={() => {
              setShowSortPopover((open) => {
                const next = !open;
                if (next && showReviewFilters) setShowReviewFilters(false);
                return next;
              });
            }}
            onClose={() => setShowSortPopover(false)}
            label={t("admin.review.sort.button", { defaultValue: "Sort" })}
            title={t("admin.review.sort.title", {
              defaultValue: "Sort Requests",
            })}
            resetLabel={t("admin.review.sort.reset", {
              defaultValue: "Reset",
            })}
            isAr={isAr}
          />
          <ReservationFiltersPopover
            open={showReviewFilters}
            onToggle={() => {
              setShowReviewFilters((open) => {
                const next = !open;
                if (next && showSortPopover) setShowSortPopover(false);
                return next;
              });
            }}
            filters={reviewFilters}
            onChange={setReviewFilters}
            options={reviewFilterOptions}
            getOwnerName={getRowOwnerName}
            isAr={isAr}
          />
          {onToggleTriageDrawerMode && (
            <button
              type="button"
              id="review-toggle-side-drawer-btn"
              onClick={onToggleTriageDrawerMode}
              aria-pressed={triageDrawerMode}
              title={t("reservationDetail.sideDrawerToggle", {
                defaultValue: "Open bookings in side drawer beside list",
              })}
              className={`hidden lg:inline-flex shrink-0 h-8 sm:h-9 px-2.5 rounded-xl border text-xs font-bold transition cursor-pointer items-center gap-1.5 ${
                triageDrawerMode
                  ? "bg-amber-50 border-amber-300 text-amber-900"
                  : "bg-stone-50 border-stone-200 text-stone-600 hover:bg-stone-100 hover:text-stone-900"
              }`}
            >
              <PanelRight className="w-3.5 h-3.5 rtl:scale-x-[-1]" />
              <span className="hidden xl:inline">
                {t("reservationDetail.sideDrawerShort", {
                  defaultValue: "Side panel",
                })}
              </span>
            </button>
          )}
          {!isSelectionMode &&
            !loadingReservations &&
            visibleReservationItems.length > 0 && (
              <button
                type="button"
                onClick={enterSelectionMode}
                className="hidden sm:inline-flex shrink-0 h-8 sm:h-9 px-3 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-bold transition cursor-pointer items-center gap-1.5 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30"
                title={t("admin.review.selectModeTooltip")}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{t("admin.review.selectModeBtn")}</span>
              </button>
            )}
        </div>
      </div>

      {!isSelectionMode &&
        !loadingReservations &&
        visibleReservationItems.length > 0 && (
          <p className="sm:hidden text-xs text-stone-500 px-1">
            {t("bulkSelect.holdHint", {
              defaultValue: "Hold any card to select multiple & run bulk actions.",
            })}
          </p>
        )}

      <ActiveFiltersBar
        filters={reviewFilters}
        onChange={setReviewFilters}
        translateStatus={translateStatus}
      />

      <div className="mt-1">
        {loadingReservations ? (
          <div className="py-10 flex flex-col items-center gap-2 text-stone-500">
            <RefreshCw className="w-4 h-4 animate-spin text-amber-700" />
            <div className="text-xs">{t("admin.review.loading")}</div>
          </div>
        ) : visibleReservationItems.length === 0 ? (
          <div className="py-10 text-center space-y-2">
            <div className="text-stone-400 text-xs">
              {t("admin.review.empty")}
            </div>
            {searchQuery.trim() && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="px-3 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold transition cursor-pointer"
              >
                {t("admin.review.clearSearch", {
                  defaultValue: "Clear search",
                })}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1.5 sm:space-y-2">
            {visibleReservationItems.map((item) =>
              item.type === "series"
                ? renderSeriesCard(item)
                : renderSingleCard(item.reservation),
            )}
          </div>
        )}
      </div>

      <UniversalBulkBar
        id="review-bulk-bar"
        isOpen={isSelectionMode}
        selectedCount={selectedReservationIds.length}
        totalCount={allVisibleIds.length}
        allSelected={allSelected}
        someSelected={someSelected}
        onToggleSelectAll={handleToggleSelectAllReservations}
        onExit={exitSelectionMode}
        actions={bulkActions}
        ariaLabel={t("admin.review.bulkActionsLabel")}
        hint={
          selectedReservationIds.length > 0 &&
          selectedPending.length < selectedReservationIds.length ? (
            <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-1.5 py-0.5 whitespace-nowrap">
              {t("bulkSelect.pendingEligible", {
                pending: selectedPending.length,
                defaultValue: `${selectedPending.length} pending`,
              })}
            </span>
          ) : undefined
        }
      />

      <BulkActionModal
        isOpen={bulkModal === "approve"}
        title={t("bulkSelect.approveBookingsTitle", {
          count: selectedPending.length - selectedUnassignedCount,
          defaultValue: `Approve ${selectedPending.length - selectedUnassignedCount} booking(s)?`,
        })}
        description={t("bulkSelect.approveBookingsDesc", {
          defaultValue:
            "Only pending bookings with an assigned instrument will be approved.",
        })}
        confirmLabel={t("admin.review.approveBtn")}
        confirmVariant="success"
        loading={bulkBusy === "approve"}
        warnings={[
          ...(selectedUnassignedCount > 0
            ? [
                t("bulkSelect.warnUnassigned", {
                  count: selectedUnassignedCount,
                  defaultValue: `${selectedUnassignedCount} unassigned type request(s) will be skipped — assign an instrument first.`,
                }),
              ]
            : []),
          ...(selectedOutsideCount > 0
            ? [
                t("bulkSelect.warnOutsideFees", {
                  count: selectedOutsideCount,
                  defaultValue: `${selectedOutsideCount} outside-church booking(s) may carry rental fees.`,
                }),
              ]
            : []),
          ...(selectedLimitsCount > 0
            ? [
                t("bulkSelect.warnLimits", {
                  count: selectedLimitsCount,
                  defaultValue: `${selectedLimitsCount} booking(s) exceed configured limits.`,
                }),
              ]
            : []),
        ]}
        onConfirm={handleConfirmBulkApprove}
        onClose={() => setBulkModal(null)}
      />

      <BulkActionModal
        isOpen={bulkModal === "reject"}
        title={t("bulkSelect.rejectBookingsTitle", {
          count: selectedPending.length,
          defaultValue: `Reject ${selectedPending.length} pending booking(s)?`,
        })}
        description={t("bulkSelect.rejectBookingsDesc", {
          defaultValue:
            "This shared reason will be sent to all selected pending requests.",
        })}
        confirmLabel={t("admin.review.rejectBtn")}
        confirmVariant="danger"
        loading={bulkBusy === "reject"}
        showReasonField
        reasonRequired
        reasonLabel={t("bulkSelect.rejectReasonLabel", {
          defaultValue: "Rejection reason",
        })}
        reasonPlaceholder={t("bulkSelect.rejectReasonPlaceholder", {
          defaultValue: "Explain why these requests are being rejected...",
        })}
        onConfirm={({ reason }) => handleConfirmBulkReject(reason)}
        onClose={() => setBulkModal(null)}
      />
    </div>
  );
};
