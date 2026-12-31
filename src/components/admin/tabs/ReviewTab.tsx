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
  Clock,
  ArrowDownAZ,
  Music2,
  ListFilter,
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
import { SortPopover, type SortOption } from "../../shared/SortPopover";
import {
  DEFAULT_RESERVATION_SORT,
  type ReservationSortKey,
  buildSortableMeta,
  compareSortableReservations,
  matchesReservationSearch,
} from "../../../lib/reservation-sort";
import { isNoShowWindowOpen } from "../../../lib/date-utils";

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
  fetchReservations: () => void;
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
  ) => void;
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
  fetchReservations,
  selectedReservationIds,
  setSelectedReservationIds,
  handleTriggerBulkCancel,
  handleTriggerBulkDelete,
  isSuperAdmin,
  translateStatus,
  openUserProfile,
  onOpenReservationDetail,
  handleApprove,
  handleApproveSeries,
  openRejectModal,
  handleMarkNoShow,
  handleUnmarkNoShow,
  noShowWindowNow,
  isReservationAdminBooked,
  getAdminDisplayName,
  openAssignModal,
}) => {
  const { t } = useTranslation();
  const [expandedSeriesIds, setExpandedSeriesIds] = React.useState<Set<string>>(
    new Set(),
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [sortBy, setSortBy] = React.useState<ReservationSortKey>(
    DEFAULT_RESERVATION_SORT,
  );
  const [showSortPopover, setShowSortPopover] = React.useState(false);

  const sortOptions = React.useMemo<SortOption<ReservationSortKey>[]>(
    () => [
      {
        value: "newest",
        label: t("admin.review.sort.newest", {
          defaultValue: "Newest submitted",
        }),
        description: t("admin.review.sort.newestDesc", {
          defaultValue: "Most recently requested first",
        }),
        icon: <Clock className="w-3.5 h-3.5" />,
      },
      {
        value: "oldest",
        label: t("admin.review.sort.oldest", {
          defaultValue: "Oldest submitted",
        }),
        description: t("admin.review.sort.oldestDesc", {
          defaultValue: "Requests waiting longest first",
        }),
        icon: <Clock className="w-3.5 h-3.5" />,
      },
      {
        value: "soonest",
        label: t("admin.review.sort.soonest", {
          defaultValue: "Soonest booking date",
        }),
        description: t("admin.review.sort.soonestDesc", {
          defaultValue: "Upcoming reservations first",
        }),
        icon: <CalendarDays className="w-3.5 h-3.5" />,
      },
      {
        value: "latest_date",
        label: t("admin.review.sort.latestDate", {
          defaultValue: "Latest booking date",
        }),
        description: t("admin.review.sort.latestDateDesc", {
          defaultValue: "Furthest future date first",
        }),
        icon: <CalendarDays className="w-3.5 h-3.5" />,
      },
      {
        value: "pending_first",
        label: t("admin.review.sort.pendingFirst", {
          defaultValue: "Pending first",
        }),
        description: t("admin.review.sort.pendingFirstDesc", {
          defaultValue: "Unreviewed requests at the top",
        }),
        icon: <ListFilter className="w-3.5 h-3.5" />,
      },
      {
        value: "owner_az",
        label: t("admin.review.sort.ownerAz", {
          defaultValue: "Requester (A–Z)",
        }),
        description: t("admin.review.sort.ownerAzDesc", {
          defaultValue: "Alphabetical by member name",
        }),
        icon: <ArrowDownAZ className="w-3.5 h-3.5" />,
      },
      {
        value: "service_az",
        label: t("admin.review.sort.serviceAz", {
          defaultValue: "Service (A–Z)",
        }),
        description: t("admin.review.sort.serviceAzDesc", {
          defaultValue: "Alphabetical by service name",
        }),
        icon: <ArrowDownAZ className="w-3.5 h-3.5" />,
      },
      {
        value: "instrument_az",
        label: t("admin.review.sort.instrumentAz", {
          defaultValue: "Instrument (A–Z)",
        }),
        description: t("admin.review.sort.instrumentAzDesc", {
          defaultValue: "Alphabetical by instrument or type",
        }),
        icon: <Music2 className="w-3.5 h-3.5" />,
      },
      {
        value: "outside_first",
        label: t("admin.review.sort.outsideFirst", {
          defaultValue: "Outside church first",
        }),
        description: t("admin.review.sort.outsideFirstDesc", {
          defaultValue: "Prioritize outside/paid bookings",
        }),
        icon: <DollarSign className="w-3.5 h-3.5" />,
      },
    ],
    [t],
  );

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

  const toggleSeriesExpanded = (seriesId: string) => {
    setExpandedSeriesIds((prev) => {
      const next = new Set(prev);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });
  };

  const handleToggleSelectReservation = (id: string) => {
    setSelectedReservationIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleToggleSelectSeries = (occurrences: any[]) => {
    const ids = occurrences.map((o) => o.id);
    setSelectedReservationIds((prev) => {
      const everySelected = ids.every((id) => prev.includes(id));
      if (everySelected) return prev.filter((id) => !ids.includes(id));
      return Array.from(new Set([...prev, ...ids]));
    });
  };

  const handleToggleSelectAllReservations = () => {
    setSelectedReservationIds(allSelected ? [] : allVisibleIds);
  };

  const renderOwner = (r: any, onSelectionClick: () => void) => {
    if (isReservationAdminBooked(r)) {
      return (
        <span className="text-[11px] font-bold text-amber-800 inline-flex items-center gap-1 min-w-0 max-w-full">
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
          className={`text-[11px] font-medium inline-flex items-center gap-0.5 group min-w-0 max-w-full leading-tight ${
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
      <span className="text-[11px] font-semibold text-stone-700 truncate">
        {r.user_name || "Member"}
      </span>
    );
  };

  const renderTypeBadge = (r: any) => (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap leading-none ${getReservationTypeColor(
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
      <span className="inline-flex items-center gap-1 font-medium text-amber-900 text-[11px] min-w-0 max-w-[180px]">
        <Church className="w-3 h-3 text-amber-700 shrink-0" />
        <span className="truncate">{r.service_location}</span>
      </span>
    );

  const renderMusician = (r: any) =>
    r.musician_name && (
      <span className="inline-flex items-center gap-1 text-[11px] text-stone-600 min-w-0 max-w-[180px]">
        <span className="text-stone-400 text-[10px] shrink-0">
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

  const renderDetailsButton = (id: string, title: string) =>
    !isSelectionMode &&
    onOpenReservationDetail && (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpenReservationDetail(id, "details");
        }}
        className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-white transition-all duration-150 cursor-pointer text-[11px] font-bold flex items-center justify-center gap-1 shadow-2xs touch-manipulation active:scale-[0.98] whitespace-nowrap"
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
        className={`rounded-xl border border-s-[3px] transition-all duration-150 overflow-hidden ${getStatusStripeClass(
          activeStatus,
          allOccsSelected,
        )} ${isSelectionMode ? "cursor-pointer" : ""} ${
          allOccsSelected
            ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-400/40 shadow-2xs"
            : hasPending
              ? "border-amber-200/90 bg-amber-50/25 hover:border-amber-300"
              : "border-stone-200/90 bg-stone-50/40 hover:bg-stone-50/80 hover:border-stone-300"
        }`}
        onClick={
          isSelectionMode
            ? () => handleToggleSelectSeries(occurrences)
            : undefined
        }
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
              {/* Row 1: Title · Owner · Status & type chips */}
              <div className="flex items-start md:items-center justify-between md:justify-start gap-x-2 gap-y-1 flex-wrap min-w-0">
                <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap min-w-0 flex-1 md:flex-initial">
                  <h3 className="font-bold text-stone-900 text-[13px] leading-tight truncate max-w-full">
                    {primary.service_name || "Recurring Series"}
                  </h3>
                  <span className="text-stone-300 hidden sm:inline">·</span>
                  {renderOwner(primary, () =>
                    handleToggleSelectSeries(occurrences),
                  )}
                </div>

                <div className="flex items-center gap-1 flex-wrap shrink-0">
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide whitespace-nowrap leading-none ${
                      hasPending
                        ? "bg-amber-100 text-amber-900 border border-amber-300"
                        : getStatusColor(activeStatus)
                    }`}
                  >
                    {hasPending
                      ? `${translateStatus("pending")} (${pendingCount}/${totalCount})`
                      : translateStatus(activeStatus)}
                  </span>
                  {renderTypeBadge(primary)}
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-900 bg-amber-50 px-1.5 py-0.5 rounded-md border border-amber-200 whitespace-nowrap leading-none">
                    <Repeat className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                    <span>
                      {t("admin.review.datesCount", {
                        count: occurrences.length,
                        defaultValue: `${occurrences.length} dates`,
                      })}
                    </span>
                  </span>
                  {primary.series_pattern_type && (
                    <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-stone-100 text-stone-700 border border-stone-200 text-[10px] font-bold capitalize leading-none">
                      {primary.series_pattern_type}
                    </span>
                  )}
                  {primary.is_type_request && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-purple-900 bg-purple-50 px-1.5 py-0.5 rounded-md border border-purple-200 whitespace-nowrap leading-none">
                      <Sparkles className="w-2.5 h-2.5 text-purple-700 shrink-0" />
                      <span>{isAr ? "طلب حسب النوع" : "Type request"}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Row 2: Instrument · Date/Time · Location · Musician */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-600 leading-snug">
                <span className="font-semibold text-stone-800 inline-flex items-center gap-1 min-w-0 max-w-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-700 shrink-0" />
                  <span className="truncate">
                    {primary.instrument_name ||
                      (isAr
                        ? `نوع الآلة: ${primary.requested_type || "غير محدد"}`
                        : `Type: ${primary.requested_type || "Any"}`)}
                  </span>
                </span>
                <span className="text-stone-300">•</span>
                <span className="inline-flex items-center gap-1 font-medium text-stone-700 whitespace-nowrap tabular-nums">
                  <CalendarDays className="w-3 h-3 text-stone-400 shrink-0" />
                  <span>{dateSpanText}</span>
                  <span className="text-stone-500 font-normal">
                    ({timeFormatted})
                  </span>
                </span>
                {primary.service_location && (
                  <>
                    <span className="text-stone-300">•</span>
                    {renderLocationBadge(primary)}
                  </>
                )}
                {primary.musician_name && (
                  <>
                    <span className="text-stone-300">•</span>
                    {renderMusician(primary)}
                  </>
                )}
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
                    className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-purple-700 hover:bg-purple-800 active:bg-purple-900 text-white text-[11px] font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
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
                    className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white text-[11px] font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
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
                  className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-white hover:bg-red-50 active:bg-red-100 text-red-700 border border-stone-300 hover:border-red-300 text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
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
                toggleSeriesExpanded(seriesId);
              }}
              className={`h-8 md:h-7 px-2 rounded-lg border text-[11px] font-bold flex items-center justify-center gap-1 transition cursor-pointer shrink-0 whitespace-nowrap ${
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
              <span className="tabular-nums">{occurrences.length}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-200 ${
                  isExpanded ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>
        </div>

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
                    <span className="shrink-0 w-5 h-5 rounded bg-stone-200/80 text-stone-700 text-[10px] font-bold flex items-center justify-center tabular-nums">
                      {idx + 1}
                    </span>
                    <div className="min-w-0 flex-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="text-[11px] font-semibold text-stone-900 whitespace-nowrap tabular-nums">
                        {formatCompactOccurrenceDate(
                          occ.start_time,
                          occ.end_time,
                        )}
                      </span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase whitespace-nowrap leading-none ${getStatusColor(
                          occ.status,
                        )}`}
                      >
                        {translateStatus(occ.status)}
                      </span>
                      {occ.is_no_show && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 leading-none">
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
                        className="h-6 px-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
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
                        className="h-6 px-2 rounded-md bg-white hover:bg-red-50 text-red-700 border border-stone-300 hover:border-red-300 text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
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
        onClick={
          isSelectionMode
            ? () => handleToggleSelectReservation(r.id)
            : undefined
        }
        className={`rounded-xl border border-s-[3px] transition-all duration-150 overflow-hidden ${getStatusStripeClass(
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
              {/* Row 1: Service title · Owner · Status & chips */}
              <div className="flex items-start md:items-center justify-between md:justify-start gap-x-2 gap-y-1 flex-wrap min-w-0">
                <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap min-w-0 flex-1 md:flex-initial">
                  <h3 className="font-bold text-stone-900 text-[13px] leading-tight truncate max-w-full">
                    {r.service_name || "Reservation"}
                  </h3>
                  <span className="text-stone-300 hidden sm:inline">·</span>
                  {renderOwner(r, () => handleToggleSelectReservation(r.id))}
                </div>

                <div className="flex items-center gap-1 flex-wrap shrink-0">
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide whitespace-nowrap leading-none ${getStatusColor(
                      r.status,
                    )}`}
                  >
                    {translateStatus(r.status)}
                  </span>
                  {renderTypeBadge(r)}
                  {r.is_type_request && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-purple-100 text-purple-900 border border-purple-200 whitespace-nowrap leading-none">
                      <Sparkles className="w-2.5 h-2.5 text-purple-700 shrink-0" />
                      <span>{isAr ? "طلب حسب النوع" : "Type request"}</span>
                    </span>
                  )}
                  {isFullDayRow && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold whitespace-nowrap leading-none">
                      <Sun className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                      <span>{t("common.fullDay")}</span>
                    </span>
                  )}
                  {limits && limits.length > 0 && (
                    <span
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap leading-none"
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
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200 whitespace-nowrap leading-none">
                      <AlertTriangle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                      <span>{t("common.noShow")}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Row 2: Instrument · Date/Time · Location · Musician */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-600 leading-snug">
                <span className="font-semibold text-stone-800 inline-flex items-center gap-1 min-w-0 max-w-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-700 shrink-0" />
                  <span className="truncate">
                    {r.instrument_name ||
                      (isAr
                        ? `في انتظار تخصيص (${r.requested_type || "آلة"})`
                        : `Awaiting assignment (${r.requested_type || "Instrument"})`)}
                  </span>
                </span>
                <span className="text-stone-300">•</span>
                <span className="inline-flex items-center gap-1 font-medium text-stone-700 whitespace-nowrap tabular-nums">
                  <CalendarDays className="w-3 h-3 text-stone-400 shrink-0" />
                  <span>
                    {new Date(r.start_time).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                  <span className="text-stone-500 font-normal">
                    ({new Date(r.start_time).toLocaleTimeString([], SHORT_TIME)}
                    {" – "}
                    {new Date(r.end_time).toLocaleTimeString([], SHORT_TIME)})
                  </span>
                </span>
                {r.service_location && (
                  <>
                    <span className="text-stone-300">•</span>
                    {renderLocationBadge(r)}
                  </>
                )}
                {r.musician_name && (
                  <>
                    <span className="text-stone-300">•</span>
                    {renderMusician(r)}
                  </>
                )}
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
                      className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-purple-700 hover:bg-purple-800 active:bg-purple-900 text-white text-[11px] font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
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
                      className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900 text-white text-[11px] font-bold transition-all cursor-pointer shadow-2xs flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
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
                    className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-white hover:bg-red-50 active:bg-red-100 text-red-700 border border-stone-300 hover:border-red-300 text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 touch-manipulation whitespace-nowrap"
                    title="Reject request"
                  >
                    <X className="w-3 h-3 shrink-0 stroke-[2.5]" />
                    <span className="truncate">
                      {t("admin.review.rejectBtn")}
                    </span>
                  </button>
                </>
              )}

              {r.status === "approved" && openAssignModal && (
                <button
                  type="button"
                  onClick={() => openAssignModal(r, false, true)}
                  className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-stone-100 hover:bg-stone-200 active:bg-stone-300 text-stone-700 text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap"
                  title="Move approved booking to a different instrument"
                >
                  <Sparkles className="w-3 h-3 text-amber-700 shrink-0" />
                  <span className="truncate">
                    {isAr ? "تغيير الآلة" : "Reassign"}
                  </span>
                </button>
              )}

              {r.status === "completed" &&
                (r.is_no_show ? (
                  <button
                    type="button"
                    onClick={() => handleUnmarkNoShow(r.id)}
                    className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-white hover:bg-stone-100 text-stone-700 border border-stone-300 text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer touch-manipulation whitespace-nowrap"
                    title={t("common.unmarkNoShow")}
                  >
                    <UserCheck className="w-3 h-3 text-stone-600 shrink-0" />
                    <span className="truncate">{t("common.unmarkNoShow")}</span>
                  </button>
                ) : (
                  showNoShowActions && (
                    <button
                      type="button"
                      onClick={() => handleMarkNoShow(r.id)}
                      className="flex-1 md:flex-initial min-w-0 h-8 md:h-7 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-300 text-[11px] font-bold flex items-center justify-center gap-1 transition-all cursor-pointer touch-manipulation whitespace-nowrap"
                      title={t("common.markNoShow")}
                    >
                      <UserX className="w-3 h-3 text-rose-700 shrink-0" />
                      <span className="truncate">{t("common.markNoShow")}</span>
                    </button>
                  )
                ))}

              {renderDetailsButton(r.id, "View details and conversation")}
            </div>
          )}
        </div>
      </div>
    );
  };

  const quickTabClass = (active: boolean) =>
    `shrink-0 whitespace-nowrap px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
      active
        ? "bg-amber-800 text-white shadow-xs"
        : "bg-stone-100 text-stone-600 hover:text-stone-900"
    }`;

  return (
    <div className="bg-white border border-stone-200 rounded-3xl p-3 sm:p-4 shadow-xs space-y-2.5 sm:space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-2.5">
        <div className="flex items-center gap-2 overflow-x-auto -mx-1 px-1 shrink-0">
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
        </div>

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
              <span className="px-1.5 py-0.5 rounded-md bg-stone-200/70 text-stone-600 text-[10px] font-bold tabular-nums whitespace-nowrap pointer-events-none">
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
          {!isSelectionMode &&
            !loadingReservations &&
            visibleReservationItems.length > 0 && (
              <button
                type="button"
                onClick={enterSelectionMode}
                className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                title={t("admin.review.selectModeTooltip")}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>{t("admin.review.selectModeBtn")}</span>
              </button>
            )}
          <button
            onClick={fetchReservations}
            className="shrink-0 p-2 rounded-xl bg-stone-50 hover:bg-stone-100 text-stone-600 border border-stone-200 transition cursor-pointer"
            title={t("admin.review.refreshTooltip")}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isSelectionMode && (
        <div
          id="bulk-selection-desktop-toolbar"
          role="toolbar"
          aria-label={t("admin.review.bulkActionsLabel")}
          className="hidden sm:flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-3 py-2.5"
        >
          <div className="flex items-center gap-3 min-w-0">
            <label
              htmlFor="select-all-reservations-checkbox-desktop"
              className="flex items-center gap-2 cursor-pointer min-w-0"
            >
              <input
                id="select-all-reservations-checkbox-desktop"
                type="checkbox"
                aria-label="Select all visible reservations"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected;
                }}
                onChange={handleToggleSelectAllReservations}
                className="w-4 h-4 rounded accent-amber-800 text-amber-800 border-stone-300 focus:ring-amber-700/20 cursor-pointer shrink-0"
              />
              <span className="text-xs font-bold text-amber-950 truncate">
                {selectedReservationIds.length > 0
                  ? t("admin.review.selectedCount", {
                      count: selectedReservationIds.length,
                      total: allVisibleIds.length,
                    })
                  : t("admin.review.selectAllVisible", {
                      count: allVisibleIds.length,
                    })}
              </span>
            </label>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              id="btn-bulk-cancel-selected-desktop"
              type="button"
              disabled={selectedReservationIds.length === 0}
              onClick={handleTriggerBulkCancel}
              className="px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 disabled:bg-stone-200 disabled:text-stone-500 disabled:shadow-none disabled:cursor-not-allowed text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
            >
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{t("admin.review.cancelSelected")}</span>
            </button>

            {isSuperAdmin && (
              <button
                id="btn-bulk-delete-selected-desktop"
                type="button"
                disabled={selectedReservationIds.length === 0}
                onClick={handleTriggerBulkDelete}
                className="px-3 py-1.5 rounded-xl bg-red-700 hover:bg-red-800 disabled:bg-stone-200 disabled:text-stone-500 disabled:shadow-none disabled:cursor-not-allowed text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>{t("admin.review.deleteSelected")}</span>
              </button>
            )}

            <div className="w-px h-5 bg-amber-200 mx-1" />

            <button
              type="button"
              onClick={exitSelectionMode}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-stone-50 text-stone-700 border border-stone-200 text-xs font-bold transition cursor-pointer"
            >
              {t("admin.review.exitSelection")}
            </button>
          </div>
        </div>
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
    </div>
  );
};
