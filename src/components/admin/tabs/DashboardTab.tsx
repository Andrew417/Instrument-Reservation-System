import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarDays, Shield } from "lucide-react";
import { getStatusColor } from "../../../lib/status-colors";
import {
  ReservationFiltersPopover,
  ActiveFiltersBar,
  type ReservationFilterState,
} from "../../ReservationFiltersPopover";
import { LoadingSpinner } from "../../shared/LoadingSpinner";
import { EmptyStateCard } from "../../shared/EmptyStateCard";
import { SearchInput } from "../../shared/SearchInput";
import { SortPopover } from "../../shared/SortPopover";
import { useReservationSortOptions } from "../../../hooks/useReservationSortOptions";
import {
  type ReservationSortKey,
  buildSortableMeta,
  compareSortableReservations,
  matchesReservationSearch,
} from "../../../lib/reservation-sort";
import { useSessionState } from "../../../hooks/useSessionState";
import { getCairoDateString } from "../../../lib/date-utils";

const DASHBOARD_SORT_KEYS: ReservationSortKey[] = [
  "soonest",
  "latest_date",
  "newest",
  "owner_az",
  "service_az",
  "instrument_az",
  "outside_first",
];

export interface DashboardTabProps {
  dashboardSubTab: "today" | "upcoming" | "past";
  setDashboardSubTab: (sub: "today" | "upcoming" | "past") => void;
  showDashboardFilters: boolean;
  setShowDashboardFilters: React.Dispatch<React.SetStateAction<boolean>>;
  dashboardFilters: ReservationFilterState;
  setDashboardFilters: React.Dispatch<
    React.SetStateAction<ReservationFilterState>
  >;
  dashboardFilterOptions: any;
  getRowOwnerName: (r: any) => string;
  isAr: boolean;
  translateStatus: (status: string) => string;
  loadingTodaysReservations: boolean;
  todaysReservations: any[];
  loadingUpcomingReservations: boolean;
  upcomingReservations: any[];
  loadingPastReservations: boolean;
  pastReservations: any[];
  filterDashboardReservations: (list: any[]) => any[];
  onOpenReservationDetail?: (
    id: string,
    initialTab?: "details" | "chat",
    orderedIds?: string[],
  ) => void;
  onViewInCalendar?: (date: string) => void;
  isReservationAdminBooked: (r: any) => boolean;
  getAdminDisplayName: (r: any) => string;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  dashboardSubTab,
  setDashboardSubTab,
  showDashboardFilters,
  setShowDashboardFilters,
  dashboardFilters,
  setDashboardFilters,
  dashboardFilterOptions,
  getRowOwnerName,
  isAr,
  translateStatus,
  loadingTodaysReservations,
  todaysReservations,
  loadingUpcomingReservations,
  upcomingReservations,
  loadingPastReservations,
  pastReservations,
  filterDashboardReservations,
  onOpenReservationDetail,
  onViewInCalendar,
  isReservationAdminBooked,
  getAdminDisplayName,
}) => {
  const { t } = useTranslation();

  const renderCalendarBtn = (r: any) => {
    if (!onViewInCalendar || !r) return null;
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
        title={t("common.viewInCalendar", { defaultValue: "View in Calendar" })}
        aria-label={t("common.viewInCalendar", { defaultValue: "View in Calendar" })}
        className="h-7 w-7 rounded-lg bg-white hover:bg-amber-50 active:bg-amber-100 text-amber-800 border border-stone-200 hover:border-amber-300 transition flex items-center justify-center cursor-pointer shrink-0 touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
      >
        <CalendarDays className="w-3.5 h-3.5 shrink-0" />
      </button>
    );
  };
  const [searchQuery, setSearchQuery] = useSessionState(
    "admin.state.dashboardSearch",
    "",
  );
  const [sortBy, setSortBy] = useSessionState<ReservationSortKey>(
    "admin.state.dashboardSort",
    "soonest",
  );
  const [showSortPopover, setShowSortPopover] = useState(false);
  const sortOptions = useReservationSortOptions(DASHBOARD_SORT_KEYS);
  const locale = isAr ? "ar" : "en";

  const applySearchAndSort = (rows: any[]) => {
    const trimmed = searchQuery.trim();
    const filtered = filterDashboardReservations(rows).filter((r) =>
      trimmed
        ? matchesReservationSearch(r, trimmed, getRowOwnerName, translateStatus)
        : true,
    );
    return [...filtered].sort((a, b) =>
      compareSortableReservations(
        buildSortableMeta([a], a.status, getRowOwnerName),
        buildSortableMeta([b], b.status, getRowOwnerName),
        sortBy,
        locale,
      ),
    );
  };

  const renderGroupedSchedule = (
    rows: any[],
    emptyText: string,
    sortDaysDescending = false,
  ) => {
    const filtered = applySearchAndSort(rows);
    if (filtered.length === 0) {
      return <EmptyStateCard description={emptyText} />;
    }
    const groups: Record<string, any[]> = {};
    for (const r of filtered) {
      const d = new Date(r.start_time);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        "0",
      )}-${String(d.getDate()).padStart(2, "0")}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(r);
    }
    const shouldReverseDays =
      sortBy === "latest_date"
        ? true
        : sortBy === "soonest"
          ? false
          : sortDaysDescending;
    const dayKeys = Object.keys(groups).sort((a, b) =>
      shouldReverseDays ? b.localeCompare(a) : a.localeCompare(b),
    );
    const orderedIds = dayKeys.flatMap((key) => groups[key].map((row) => row.id));
    return (
      <div className="space-y-5">
        {dayKeys.map((dayKey) => {
          const dayRows = groups[dayKey];
          const d = new Date(dayRows[0].start_time);
          const weekday = d.toLocaleDateString(isAr ? "ar-EG" : "en-US", {
            weekday: "short",
          });
          const dd = String(d.getDate()).padStart(2, "0");
          const mm = String(d.getMonth() + 1).padStart(2, "0");
          const yyyy = d.getFullYear();
          const dayLabel = `${weekday} - ${dd}/${mm}/${yyyy}`;
          return (
            <div key={dayKey} className="space-y-2.5">
              <div className="sticky top-2 z-10 px-3 py-2 rounded-2xl bg-stone-200/75 backdrop-blur-md border border-stone-300/70 flex items-center gap-2.5">
                <CalendarDays className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                <span className="text-xs font-extrabold text-stone-900 tracking-wide whitespace-nowrap tabular-nums">
                  {dayLabel}
                </span>
                <span className="text-[11px] font-semibold text-amber-900 tabular-nums shrink-0">
                  · {dayRows.length}
                </span>
                <span className="flex-1 h-px bg-amber-900" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                {dayRows.map((r) => (
                  <div
                    key={r.id}
                    role={onOpenReservationDetail ? "button" : undefined}
                    tabIndex={onOpenReservationDetail ? 0 : undefined}
                    onClick={
                      onOpenReservationDetail
                        ? () =>
                            onOpenReservationDetail(
                              r.id,
                              "details",
                              orderedIds,
                            )
                        : undefined
                    }
                    onKeyDown={
                      onOpenReservationDetail
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              onOpenReservationDetail(
                                r.id,
                                "details",
                                orderedIds,
                              );
                            }
                          }
                        : undefined
                    }
                    className={`flex items-center justify-between gap-3 p-2.5 sm:p-3 rounded-2xl border border-stone-200/90 border-s-[3px] ${
                      r.status === "pending"
                        ? "border-s-amber-500"
                        : r.status === "approved" || r.status === "ongoing"
                          ? "border-s-emerald-600"
                          : r.status === "rejected" || r.status === "cancelled"
                            ? "border-s-rose-400"
                            : "border-s-stone-300"
                    } bg-white transition ${
                      onOpenReservationDetail
                        ? "cursor-pointer hover:border-amber-400/80 hover:bg-amber-50/45 hover:shadow-xs active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
                        : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-stone-900 text-xs truncate">
                        {r.instrument_name} — {r.service_name}
                      </div>
                      <div className="text-[11px] text-stone-500 flex items-center gap-1.5 flex-wrap">
                        {isReservationAdminBooked(r) ? (
                          <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                            <Shield className="w-3 h-3 text-amber-700 shrink-0" />
                            <span>{getAdminDisplayName(r)}</span>
                          </span>
                        ) : (
                          <span>{r.user_name || "Member"}</span>
                        )}
                        <span className="text-stone-300">·</span>
                        <span>
                          {new Date(r.start_time).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}{" "}
                          -{" "}
                          {new Date(r.end_time).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {renderCalendarBtn(r)}
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${getStatusColor(
                          r.status,
                        )}`}
                      >
                        {translateStatus(r.status)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div>
      {/* Schedule Card with Today / Upcoming / Past tabs */}
      <div className="bg-white border border-stone-200 rounded-3xl p-3.5 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex items-center justify-between gap-2 border-b border-stone-200/80 pb-3 flex-wrap">
          <div className="flex items-center gap-1 bg-stone-900/[0.06] p-1 rounded-2xl border border-stone-300/50">
            <button
              type="button"
              id="dashboard-subtab-today"
              onClick={() => setDashboardSubTab("today")}
              className={`h-7 sm:h-8 px-3 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
                dashboardSubTab === "today"
                  ? "bg-amber-800 text-white shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              {t("admin.dashboard.tabToday")}
            </button>
            <button
              type="button"
              id="dashboard-subtab-upcoming"
              onClick={() => setDashboardSubTab("upcoming")}
              className={`h-7 sm:h-8 px-3 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
                dashboardSubTab === "upcoming"
                  ? "bg-amber-800 text-white shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              {t("admin.dashboard.tabUpcoming")}
            </button>
            <button
              type="button"
              id="dashboard-subtab-past"
              onClick={() => setDashboardSubTab("past")}
              className={`h-7 sm:h-8 px-3 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
                dashboardSubTab === "past"
                  ? "bg-amber-800 text-white shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              {t("admin.dashboard.tabPast", { defaultValue: "Past" })}
            </button>
          </div>

          {/* Search bar: full-width below tabs on mobile, inline beside Sort on desktop */}
          <SearchInput
            id="dashboard-search-input"
            value={searchQuery}
            onChange={setSearchQuery}
            className="order-last w-full lg:order-none lg:flex-1 lg:min-w-[180px] lg:max-w-sm lg:ms-auto"
            placeholder={t("admin.listSort.dashboardSearch", {
              defaultValue: "Search instrument, service, member, or hall...",
            })}
            clearLabel={t("admin.review.clearSearch", {
              defaultValue: "Clear search",
            })}
          />

          <div className="flex items-center gap-1.5 sm:gap-2 relative shrink-0">
            <SortPopover<ReservationSortKey>
              id="dashboard-sort-btn"
              value={sortBy}
              defaultValue="soonest"
              options={sortOptions}
              onChange={(next) => setSortBy(next)}
              open={showSortPopover}
              onToggle={() => {
                setShowSortPopover((open) => {
                  const next = !open;
                  if (next && showDashboardFilters)
                    setShowDashboardFilters(false);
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
              open={showDashboardFilters}
              onToggle={() => {
                setShowDashboardFilters((open) => {
                  const next = !open;
                  if (next && showSortPopover) setShowSortPopover(false);
                  return next;
                });
              }}
              filters={dashboardFilters}
              onChange={setDashboardFilters}
              options={dashboardFilterOptions}
              getOwnerName={getRowOwnerName}
              isAr={isAr}
            />

          </div>
        </div>

        {/* Active filters summary bar — identical to Review tab */}
        <ActiveFiltersBar
          filters={dashboardFilters}
          onChange={setDashboardFilters}
          translateStatus={translateStatus}
        />

        <div key={dashboardSubTab} className="tab-panel-transition">
          {dashboardSubTab === "today" ? (
            loadingTodaysReservations ? (
              <LoadingSpinner
                centered
                label={
                  t("admin.dashboard.loading") || "Loading today's schedule..."
                }
              />
            ) : (
              (() => {
                const todayApproved = applySearchAndSort(
                  todaysReservations.filter(
                    (r) =>
                      r.status === "approved" ||
                      r.status === "ongoing" ||
                      r.status === "completed",
                  ),
                );
                if (todayApproved.length === 0) {
                  return (
                    <EmptyStateCard description={t("admin.dashboard.empty")} />
                  );
                }
                const todayIds = todayApproved.map((row) => row.id);
                return (
                  <div className="space-y-2">
                    {todayApproved.map((r) => (
                      <div
                        key={r.id}
                        role={onOpenReservationDetail ? "button" : undefined}
                        tabIndex={onOpenReservationDetail ? 0 : undefined}
                        onClick={
                          onOpenReservationDetail
                            ? () =>
                                onOpenReservationDetail(
                                  r.id,
                                  "details",
                                  todayIds,
                                )
                            : undefined
                        }
                        onKeyDown={
                          onOpenReservationDetail
                            ? (e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  onOpenReservationDetail(
                                    r.id,
                                    "details",
                                    todayIds,
                                  );
                                }
                              }
                            : undefined
                        }
                        className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-stone-200/90 bg-stone-900/[0.025] transition ${
                          onOpenReservationDetail
                            ? "cursor-pointer hover:border-amber-400/80 hover:bg-amber-50/55 hover:shadow-xs active:scale-[0.995] focus:outline-none focus:ring-2 focus:ring-amber-600/30"
                            : ""
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-stone-900 text-xs truncate">
                            {r.instrument_name} — {r.service_name}
                          </div>
                          <div className="text-[11px] text-stone-500 flex items-center gap-1.5 flex-wrap">
                            {isReservationAdminBooked(r) ? (
                              <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                                <Shield className="w-3 h-3 text-amber-700 shrink-0" />
                                <span>{getAdminDisplayName(r)}</span>
                              </span>
                            ) : (
                              <span>{r.user_name || "Member"}</span>
                            )}
                            <span className="text-stone-300">·</span>
                            <span>
                              {new Date(r.start_time).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}{" "}
                              -{" "}
                              {new Date(r.end_time).toLocaleTimeString([], {
                                hour: "2-digit",
                                minute: "2-digit",
                              })}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {renderCalendarBtn(r)}
                          <span
                            className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${getStatusColor(
                              r.status,
                            )}`}
                          >
                            {translateStatus(r.status)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()
            )
          ) : dashboardSubTab === "upcoming" ? (
            loadingUpcomingReservations ? (
              <LoadingSpinner
                centered
                label={
                  t("admin.dashboard.loading") || "Loading upcoming schedule..."
                }
              />
            ) : (
              renderGroupedSchedule(
                upcomingReservations,
                t("admin.dashboard.emptyUpcoming"),
                false,
              )
            )
          ) : loadingPastReservations ? (
            <LoadingSpinner
              centered
              label={t("admin.dashboard.loadingPast", {
                defaultValue: "Loading past schedule...",
              })}
            />
          ) : (
            renderGroupedSchedule(
              pastReservations,
              t("admin.dashboard.emptyPast", {
                defaultValue: "No past approved reservations found.",
              }),
              true,
            )
          )}
        </div>
      </div>
    </div>
  );
};
