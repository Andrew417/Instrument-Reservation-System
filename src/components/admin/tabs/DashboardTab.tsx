import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  RefreshCw,
  CalendarDays,
  Shield,
  Loader2,
  Fingerprint,
  KeyRound,
  Timer,
  UserCheck,
  KeySquare,
} from "lucide-react";
import { getStatusColor } from "../../../lib/status-colors";
import { adminFetch } from "../../../lib/auth-helpers";
import { parseJsonSafe } from "../../../lib/safe-fetch";
import { getDoorAccessBadgeDescriptor } from "../../../lib/door-access";
import { getCairoEpochMs } from "../../../lib/date-utils";
import type { ConfirmModalState } from "../AdminConfirmModal";
import {
  ReservationFiltersPopover,
  ActiveFiltersBar,
  type ReservationFilterState,
} from "../../ReservationFiltersPopover";
import { LoadingSpinner } from "../../shared/LoadingSpinner";
import { EmptyStateCard } from "../../shared/EmptyStateCard";

export interface DashboardTabProps {
  dashboardSubTab: "today" | "upcoming" | "past";
  setDashboardSubTab: (sub: "today" | "upcoming" | "past") => void;
  fetchTodaysReservations: () => void;
  fetchUpcomingReservations: () => void;
  fetchPastReservations: () => void;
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
    options?: { expandAccess?: boolean },
  ) => void;
  isReservationAdminBooked: (r: any) => boolean;
  getAdminDisplayName: (r: any) => string;
  isRoomServant?: boolean;
  currentStaffId?: string | null;
  onDoorDutyUpdated?: () => Promise<void> | void;
  onRequestConfirm?: (modal: ConfirmModalState | null) => void;
  onErrorNotice?: (message: string) => void;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  dashboardSubTab,
  setDashboardSubTab,
  fetchTodaysReservations,
  fetchUpcomingReservations,
  fetchPastReservations,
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
  isReservationAdminBooked,
  getAdminDisplayName,
  isRoomServant = false,
  currentStaffId = null,
  onDoorDutyUpdated,
  onRequestConfirm,
  onErrorNotice,
}) => {
  const { t } = useTranslation();
  const [savingDutyKey, setSavingDutyKey] = useState<string | null>(null);
  const [dutyStateOverrides, setDutyStateOverrides] = useState<
    Record<string, Record<string, unknown>>
  >({});
  const [dutyCheckboxOverrides, setDutyCheckboxOverrides] = useState<
    Record<string, boolean>
  >({});
  const canOpenRowDetail = Boolean(onOpenReservationDetail) && !isRoomServant;

  const isRowEnded = (r: any): boolean => {
    const endMs = getCairoEpochMs(r.end_time ?? r.endTime);
    return endMs !== null && endMs <= Date.now();
  };

  const isDutyEligible = (r: any): boolean =>
    Boolean(currentStaffId) &&
    (r.status === "approved" || r.status === "ongoing") &&
    !isRowEnded(r);

  const isRowInteractive = (_r: any): boolean => canOpenRowDetail;

  const getDutyRow = (r: any) => ({ ...r, ...dutyStateOverrides[r.id] });

  const executeRowDutySilent = async (
    reservationId: string,
    dutyRole: "open" | "close",
    action: "volunteer" | "release",
  ): Promise<boolean> => {
    const key = `${reservationId}:${dutyRole}`;
    const previousCheckboxOverride = dutyCheckboxOverrides[key];
    const rollbackCheckbox = () => {
      setDutyCheckboxOverrides((previous) => {
        const next = { ...previous };
        if (previousCheckboxOverride === undefined) {
          delete next[key];
        } else {
          next[key] = previousCheckboxOverride;
        }
        return next;
      });
    };

    setDutyCheckboxOverrides((previous) => ({
      ...previous,
      [key]: action === "volunteer",
    }));
    setSavingDutyKey(key);
    try {
      const res = await adminFetch(`/reservations/${reservationId}/door-duty`, {
        method: "PUT",
        body: JSON.stringify({
          roles: [dutyRole],
          action,
          scope: "single",
        }),
      });
      const parsed = await parseJsonSafe<{
        success?: boolean;
        error?: string;
        doorAccessType?: string | null;
        doorAccessSet?: boolean;
        doorOpenerId?: string | null;
        doorOpenerName?: string | null;
        doorCloserId?: string | null;
        doorCloserName?: string | null;
      }>(res);
      if (!parsed.ok || !parsed.data?.success) {
        rollbackCheckbox();
        console.log("[duty] save failed", { status: res.status, parsed });
        onErrorNotice?.(
          parsed.data?.error || t("roomAccess.errors.dutySaveFailed"),
        );
        return false;
      }
      const {
        success: _success,
        error: _error,
        ...savedDutyState
      } = parsed.data;
      setDutyStateOverrides((previous) => ({
        ...previous,
        [reservationId]: {
          ...(previous[reservationId] || {}),
          ...savedDutyState,
        },
      }));
      setDutyCheckboxOverrides((previous) => {
        const next = { ...previous };
        delete next[key];
        return next;
      });
      await onDoorDutyUpdated?.();
      return true;
    } catch {
      rollbackCheckbox();
      onErrorNotice?.(t("roomAccess.errors.dutySaveFailed"));
      return false;
    } finally {
      setSavingDutyKey(null);
    }
  };

  const getOpenerInfo = (r: any) => {
    const openerId = r.doorOpenerId ?? r.doorOpenerAdminId ?? null;
    const isAccessSet = Boolean(
      r.doorAccessSet ?? (r.doorAccessType ? true : false),
    );
    const isOpener =
      r.doorAccessType === "opener" && isAccessSet && Boolean(openerId);
    const isMyOpen = Boolean(isOpener && openerId === currentStaffId);
    return { openerId, isAccessSet, isOpener, isMyOpen };
  };

  const getCloserInfo = (r: any) => {
    const closerId = r.doorCloserId ?? r.doorCloserAdminId ?? null;
    const isCloser = Boolean(closerId && (r.doorCloserName || closerId));
    const isMyClose = Boolean(isCloser && closerId === currentStaffId);
    return { closerId, isCloser, isMyClose };
  };

  const handleRowClick = (r: any) => {
    onOpenReservationDetail?.(r.id, { expandAccess: true });
  };

  const handleToggleDashboardDuty = async (
    r: any,
    dutyRole: "open" | "close",
  ) => {
    if (!currentStaffId || savingDutyKey) return;

    const dutyRow = getDutyRow(r);
    console.log("[duty] toggle", {
      id: r.id,
      dutyRole,
      currentStaffId,
      doorAccessType: dutyRow.doorAccessType,
      doorAccessSet: dutyRow.doorAccessSet,
      doorOpenerId: dutyRow.doorOpenerId,
      doorCloserId: dutyRow.doorCloserId,
    });

    if (dutyRole === "open") {
      const { isAccessSet, isMyOpen } = getOpenerInfo(dutyRow);
      if (isRoomServant && isAccessSet && !isMyOpen) return; // can't override others
      const action = isMyOpen ? "release" : "volunteer";
      await executeRowDutySilent(r.id, "open", action);
      return;
    }

    const { isCloser, isMyClose } = getCloserInfo(dutyRow);
    if (isRoomServant && isCloser && !isMyClose) return;
    const action = isMyClose ? "release" : "volunteer";
    await executeRowDutySilent(r.id, "close", action);
  };

  const renderDoorAccessBadge = (r: any) => {
    const badgeRow = getDutyRow(r);
    const descriptor = getDoorAccessBadgeDescriptor(badgeRow);
    if (!descriptor) {
      return null;
    }

    const isSet = descriptor.tone === "green";
    const accessType = badgeRow.doorAccessType;

    const AccessIcon = !isSet
      ? KeySquare
      : accessType === "fingerprint"
        ? Fingerprint
        : accessType === "passcode"
          ? KeyRound
          : accessType === "temp_code"
            ? Timer
            : accessType === "opener"
              ? UserCheck
              : KeySquare;

    return (
      <span
        data-door-access-badge-group={r.id}
        className="flex flex-col items-end gap-0.5"
      >
        <span
          data-door-access-badge={isSet ? accessType || "set" : "unset"}
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap border ${
            isSet
              ? "bg-sky-50 text-sky-800 border-sky-200"
              : "bg-amber-50 text-amber-800 border-amber-200"
          }`}
        >
          <AccessIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>{t(descriptor.primaryKey, descriptor.primaryParams)}</span>
        </span>
        {descriptor.closerKey && (
          <span
            data-door-closer-badge={r.doorCloserId || "set"}
            className="px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap border bg-stone-100 text-stone-700 border-stone-200"
          >
            {t(descriptor.closerKey, descriptor.closerParams)}
          </span>
        )}
      </span>
    );
  };

  const renderDutyCheckboxes = (r: any) => {
    if (!isRoomServant || !isDutyEligible(r)) {
      return null;
    }

    const dutyRow = getDutyRow(r);
    const { isAccessSet, isMyOpen } = getOpenerInfo(dutyRow);
    const { isCloser, isMyClose } = getCloserInfo(dutyRow);

    const openDisabled =
      Boolean(savingDutyKey) ||
      (isRoomServant && isAccessSet && !isMyOpen);
    const closeDisabled =
      Boolean(savingDutyKey) || (isRoomServant && isCloser && !isMyClose);
    const openChecked = dutyCheckboxOverrides[`${r.id}:open`] ?? isMyOpen;
    const closeChecked = dutyCheckboxOverrides[`${r.id}:close`] ?? isMyClose;

    const isSavingOpen = savingDutyKey === `${r.id}:open`;
    const isSavingClose = savingDutyKey === `${r.id}:close`;

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1"
      >
        <label
          data-testid={`dashboard-open-label-${r.id}`}
          className={`inline-flex items-center gap-1 text-[10px] font-semibold leading-none select-none ${
            openDisabled
              ? "text-stone-400 cursor-not-allowed"
              : "text-stone-700 cursor-pointer hover:text-stone-900"
          }`}
        >
          <input
            type="checkbox"
            data-testid={`dashboard-open-checkbox-${r.id}`}
            checked={openChecked}
            disabled={openDisabled}
            onChange={() => void handleToggleDashboardDuty(r, "open")}
            className="h-3 w-3 rounded border-stone-300 accent-amber-800 cursor-pointer disabled:cursor-not-allowed"
          />
          <span className="whitespace-nowrap">
            {t("roomAccess.duty.willOpen")}
          </span>
          {isSavingOpen && (
            <Loader2 className="w-2.5 h-2.5 animate-spin text-amber-800 shrink-0" />
          )}
        </label>

        <label
          data-testid={`dashboard-close-label-${r.id}`}
          className={`inline-flex items-center gap-1 text-[10px] font-semibold leading-none select-none ${
            closeDisabled
              ? "text-stone-400 cursor-not-allowed"
              : "text-stone-700 cursor-pointer hover:text-stone-900"
          }`}
        >
          <input
            type="checkbox"
            data-testid={`dashboard-close-checkbox-${r.id}`}
            checked={closeChecked}
            disabled={closeDisabled}
            onChange={() => void handleToggleDashboardDuty(r, "close")}
            className="h-3 w-3 rounded border-stone-300 accent-amber-800 cursor-pointer disabled:cursor-not-allowed"
          />
          <span className="whitespace-nowrap">
            {t("roomAccess.duty.willClose")}
          </span>
          {isSavingClose && (
            <Loader2 className="w-2.5 h-2.5 animate-spin text-amber-800 shrink-0" />
          )}
        </label>
      </div>
    );
  };

  const renderGroupedSchedule = (
    rows: any[],
    emptyText: string,
    sortDaysDescending = false,
    showAccessBadges = false,
  ) => {
    const filtered = [...filterDashboardReservations(rows)].sort(
      (a, b) =>
        new Date(a.start_time).getTime() - new Date(b.start_time).getTime(),
    );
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
    const dayKeys = Object.keys(groups).sort((a, b) =>
      sortDaysDescending ? b.localeCompare(a) : a.localeCompare(b),
    );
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
            <div key={dayKey} className="space-y-2">
              <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs py-1.5 flex items-center gap-2.5">
                <CalendarDays className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                <span className="text-xs font-extrabold text-amber-950 tracking-wide whitespace-nowrap">
                  {dayLabel}
                </span>
                <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-2 py-0.5 shrink-0">
                  {dayRows.length}
                </span>
                <span
                  className="flex-1 h-0.5 rounded-full bg-amber-700"
                  aria-hidden="true"
                />
              </div>
              <div className="space-y-2">
                {dayRows.map((r) => (
                  <div
                    key={r.id}
                    data-dashboard-row={r.id}
                    role={isRowInteractive(r) ? "button" : undefined}
                    tabIndex={isRowInteractive(r) ? 0 : undefined}
                    onClick={
                      isRowInteractive(r) ? () => handleRowClick(r) : undefined
                    }
                    onKeyDown={
                      isRowInteractive(r)
                        ? (e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleRowClick(r);
                            }
                          }
                        : undefined
                    }
                    className={`relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-1.5 rounded-xl border border-stone-200 bg-stone-50/50 transition ${
                      isRowInteractive(r)
                        ? "cursor-pointer hover:border-amber-400 hover:bg-amber-50/40 hover:shadow-xs active:scale-[0.995] focus:outline-none focus:ring-2 focus:ring-amber-600/30"
                        : ""
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-stone-900 text-xs truncate leading-tight">
                        {r.instrument_name} — {r.service_name}
                      </div>
                      <div className="text-[10px] text-stone-500 flex items-center gap-1 flex-wrap leading-tight mt-0.5">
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
                      {renderDutyCheckboxes(r)}
                    </div>
                    <div className="flex flex-col items-end gap-0.5 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${getStatusColor(
                          r.status,
                        )}`}
                      >
                        {translateStatus(r.status)}
                      </span>
                      {showAccessBadges && renderDoorAccessBadge(r)}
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
      <div className="bg-white border border-stone-200 rounded-2xl p-5 shadow-2xs space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-stone-100 pb-3 flex-wrap">
          <div className="flex items-center gap-1.5 bg-stone-100 p-1 rounded-2xl border border-stone-200">
            <button
              type="button"
              id="dashboard-subtab-today"
              onClick={() => {
                setDashboardSubTab("today");
                fetchTodaysReservations();
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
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
              onClick={() => {
                setDashboardSubTab("upcoming");
                fetchUpcomingReservations();
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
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
              onClick={() => {
                setDashboardSubTab("past");
                fetchPastReservations();
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                dashboardSubTab === "past"
                  ? "bg-amber-800 text-white shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              {t("admin.dashboard.tabPast", { defaultValue: "Past" })}
            </button>
          </div>

          <div className="flex items-center gap-2 relative">
            <ReservationFiltersPopover
              open={showDashboardFilters}
              onToggle={() => setShowDashboardFilters((open) => !open)}
              filters={dashboardFilters}
              onChange={setDashboardFilters}
              options={dashboardFilterOptions}
              getOwnerName={getRowOwnerName}
              isAr={isAr}
            />

            <button
              type="button"
              onClick={() => {
                if (dashboardSubTab === "today") fetchTodaysReservations();
                else if (dashboardSubTab === "upcoming")
                  fetchUpcomingReservations();
                else fetchPastReservations();
              }}
              className="shrink-0 p-2 rounded-xl bg-stone-50 hover:bg-stone-100 text-stone-600 border border-stone-200 transition cursor-pointer"
              title={t("admin.dashboard.refreshTooltip")}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Active filters summary bar — identical to Review tab */}
        <ActiveFiltersBar
          filters={dashboardFilters}
          onChange={setDashboardFilters}
          translateStatus={translateStatus}
        />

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
              const todayApproved = filterDashboardReservations(
                todaysReservations,
              )
                .filter(
                  (r) =>
                    r.status === "approved" ||
                    r.status === "ongoing" ||
                    r.status === "completed",
                )
                .sort(
                  (a, b) =>
                    new Date(a.start_time).getTime() -
                    new Date(b.start_time).getTime(),
                );
              if (todayApproved.length === 0) {
                return (
                  <EmptyStateCard description={t("admin.dashboard.empty")} />
                );
              }
              return (
                <div className="space-y-2">
                  {todayApproved.map((r) => (
                    <div
                      key={r.id}
                      data-dashboard-row={r.id}
                      role={isRowInteractive(r) ? "button" : undefined}
                      tabIndex={isRowInteractive(r) ? 0 : undefined}
                      onClick={
                        isRowInteractive(r)
                          ? () => handleRowClick(r)
                          : undefined
                      }
                      onKeyDown={
                        isRowInteractive(r)
                          ? (e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                handleRowClick(r);
                              }
                            }
                          : undefined
                      }
                      className={`relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 px-2.5 py-1.5 rounded-xl border border-stone-200 bg-stone-50/50 transition ${
                        isRowInteractive(r)
                          ? "cursor-pointer hover:border-amber-400 hover:bg-amber-50/40 hover:shadow-xs active:scale-[0.995] focus:outline-none focus:ring-2 focus:ring-amber-600/30"
                          : ""
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-stone-900 text-xs truncate leading-tight">
                          {r.instrument_name} — {r.service_name}
                        </div>
                        <div className="text-[10px] text-stone-500 flex items-center gap-1 flex-wrap leading-tight mt-0.5">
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
                        {renderDutyCheckboxes(r)}
                      </div>
                      <div className="flex flex-col items-end gap-0.5 shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${getStatusColor(
                            r.status,
                          )}`}
                        >
                          {translateStatus(r.status)}
                        </span>
                        {renderDoorAccessBadge(r)}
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
              true,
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
            false,
          )
        )}
      </div>
    </div>
  );
};
