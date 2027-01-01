import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ExternalLink,
  MessageCircle,
  Clock,
  X,
  Sparkles,
  Check,
  Plus,
  Music2,
  ShieldCheck,
  Church,
  ArrowDownAZ,
  ListFilter,
  UserX,
  UserCheck,
  ShieldOff,
  ChevronDown,
} from "lucide-react";
import { getStatusColor } from "../../../lib/status-colors";
import { LoadingSpinner } from "../../shared/LoadingSpinner";
import { SearchInput } from "../../shared/SearchInput";
import { SortPopover, type SortOption } from "../../shared/SortPopover";
import {
  ActiveFiltersBar,
  EMPTY_FILTER_STATE,
  ReservationFiltersPopover,
  type FilterOptions,
  type ReservationFilterState,
} from "../../ReservationFiltersPopover";
import { useSessionState } from "../../../hooks/useSessionState";
import { useLongPressMultiSelect } from "../../../hooks/useLongPressMultiSelect";
import {
  UniversalBulkBar,
  type UniversalBulkAction,
} from "../../shared/UniversalBulkBar";
import {
  BulkActionModal,
  type BulkActionModalOption,
} from "../../shared/BulkActionModal";
import { adminFetch } from "../../../lib/auth-helpers";

type UserSortKey =
  | "name_az"
  | "name_za"
  | "newest"
  | "oldest"
  | "trusted_first"
  | "musicians_first"
  | "pending_first";

export interface UsersTabProps {
  usersList: any[];
  loadingUsers: boolean;
  userSearch: string;
  setUserSearch: (val: string) => void;
  openUserProfile: (
    userId: string,
    entityType?: "user" | "admin",
    orderedUserIds?: string[],
  ) => void;
  handleApproveRegistration: (userId: string, userName: string) => void;
  triggerRejectUser: (user: any) => void;
  setBookOnBehalfUser: (user: any) => void;
  isSuperAdmin?: boolean;
  onPromoteUser?: (
    userId: string,
    userName: string,
    isMusician?: boolean,
    isCurrentlyAdmin?: boolean,
    isCurrentlySuperAdmin?: boolean,
    isCurrentlyRoomServant?: boolean,
  ) => void;
  onRefreshAfterBulk?: () => void;
  onShowNotice?: (msg: string, type?: "success" | "error") => void;
}

export const UsersTab: React.FC<UsersTabProps> = ({
  usersList,
  loadingUsers,
  userSearch,
  setUserSearch,
  openUserProfile,
  handleApproveRegistration,
  triggerRejectUser,
  setBookOnBehalfUser,
  isSuperAdmin,
  onPromoteUser,
  onRefreshAfterBulk,
  onShowNotice,
}) => {
  const { t, i18n } = useTranslation();
  const [showUserFilters, setShowUserFilters] = useState(false);
  const [showSortPopover, setShowSortPopover] = useState(false);
  const [expandedUserIds, setExpandedUserIds] = useState<Set<string>>(
    new Set(),
  );
  const toggleUserExpanded = (id: string) => {
    setExpandedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const [sortBy, setSortBy] = useSessionState<UserSortKey>(
    "admin.state.usersSort",
    "name_az",
  );
  const [userFilters, setUserFilters] = useSessionState<ReservationFilterState>(
    "admin.state.usersFilters",
    {
      ...EMPTY_FILTER_STATE,
    },
  );
  const isAr = i18n.language.startsWith("ar");
  const locale = isAr ? "ar" : "en";

  const sortOptions = useMemo<SortOption<UserSortKey>[]>(
    () => [
      {
        value: "name_az",
        label: t("admin.listSort.nameAz"),
        icon: <ArrowDownAZ className="w-3.5 h-3.5" />,
      },
      {
        value: "name_za",
        label: t("admin.listSort.nameZa"),
        icon: <ArrowDownAZ className="w-3.5 h-3.5" />,
      },
      {
        value: "newest",
        label: t("admin.listSort.newestJoined"),
        icon: <Clock className="w-3.5 h-3.5" />,
      },
      {
        value: "oldest",
        label: t("admin.listSort.oldestJoined"),
        icon: <Clock className="w-3.5 h-3.5" />,
      },
      {
        value: "trusted_first",
        label: t("admin.listSort.trustedFirst"),
        icon: <Sparkles className="w-3.5 h-3.5" />,
      },
      {
        value: "musicians_first",
        label: t("admin.listSort.musiciansFirst"),
        icon: <Music2 className="w-3.5 h-3.5" />,
      },
      {
        value: "pending_first",
        label: t("admin.listSort.pendingFirst"),
        icon: <ListFilter className="w-3.5 h-3.5" />,
      },
    ],
    [t],
  );

  const userFilterOptions = useMemo<FilterOptions>(
    () => ({
      users: [],
      instruments: [],
      categories: ["musician", "user"],
      statuses: ["trusted", "not_trusted"],
      instrumentStatuses: ["active", "deactivated", "pending", "rejected"],
    }),
    [],
  );

  const filteredUsers = useMemo(() => {
    const getApprovalRank = (user: any) => {
      const status =
        user.approval_status || user.approvalStatus || "approved";
      if (status === "pending") return 0;
      if (status === "rejected") return 1;
      return 2;
    };
    const getCreatedTime = (user: any) =>
      new Date(user.createdAt || user.created_at || 0).getTime() || 0;

    return usersList
      .filter((user) => {
        const approvalStatus =
          user.approval_status || user.approvalStatus || "approved";
        const accountStatus =
          approvalStatus === "pending"
            ? "pending"
            : approvalStatus === "rejected"
              ? "rejected"
              : user.isActive
                ? "active"
                : "deactivated";
        const role = user.isMusician ? "musician" : "user";
        const matchesRole =
          !userFilters.categories.length ||
          userFilters.categories.includes(role);
        const matchesBadge =
          !userFilters.statuses.length ||
          userFilters.statuses.includes(
            user.isTrusted ? "trusted" : "not_trusted",
          );
        const matchesStatus =
          !userFilters.instrumentStatuses?.length ||
          userFilters.instrumentStatuses.includes(accountStatus);
        return matchesRole && matchesBadge && matchesStatus;
      })
      .sort((a, b) => {
        const aName = String(a.name || "");
        const bName = String(b.name || "");
        switch (sortBy) {
          case "name_za":
            return bName.localeCompare(aName, locale);
          case "newest":
            return (
              getCreatedTime(b) - getCreatedTime(a) ||
              aName.localeCompare(bName, locale)
            );
          case "oldest":
            return (
              getCreatedTime(a) - getCreatedTime(b) ||
              aName.localeCompare(bName, locale)
            );
          case "trusted_first":
            return (
              Number(Boolean(b.isTrusted)) - Number(Boolean(a.isTrusted)) ||
              aName.localeCompare(bName, locale)
            );
          case "musicians_first":
            return (
              Number(Boolean(b.isMusician)) - Number(Boolean(a.isMusician)) ||
              aName.localeCompare(bName, locale)
            );
          case "pending_first":
            return (
              getApprovalRank(a) - getApprovalRank(b) ||
              aName.localeCompare(bName, locale)
            );
          case "name_az":
          default:
            return aName.localeCompare(bName, locale);
        }
      });
  }, [userFilters, usersList, sortBy, locale]);

  const orderedUserIds = useMemo(
    () => filteredUsers.map((u) => String(u.id)),
    [filteredUsers],
  );
  const [bulkModal, setBulkModal] = useState<
    null | "service" | "suspend" | "restore"
  >(null);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const [serviceOptions, setServiceOptions] = useState<BulkActionModalOption[]>(
    [],
  );

  const longPress = useLongPressMultiSelect({
    orderedIds: orderedUserIds,
    disableEscape: Boolean(bulkModal),
  });

  const openBulkServiceModal = async () => {
    setBulkModal("service");
    try {
      const res = await adminFetch("/services");
      const data = await res.json();
      const list: any[] = Array.isArray(data?.services) ? data.services : [];
      setServiceOptions(
        list
          .filter((s) => !s.isArchived && !s.is_archived)
          .map((s) => ({ value: String(s.id), label: String(s.name || "") })),
      );
    } catch {
      setServiceOptions([]);
    }
  };

  const runBulkServiceAssign = async (serviceId: string) => {
    if (!serviceId || longPress.selectedIds.length === 0) return;
    setBulkBusy("service");
    try {
      const res = await adminFetch("/users/bulk-services-assign", {
        method: "POST",
        body: JSON.stringify({ ids: longPress.selectedIds, serviceId }),
      });
      const data = await res.json();
      if (data.success) {
        onShowNotice?.(
          t("bulkSelect.usersServiceAssigned", {
            count: data.assignedCount || 0,
            service: data.serviceName || "",
            defaultValue: `Assigned ${data.assignedCount || 0} member(s) to ${data.serviceName || "service"}.`,
          }),
        );
        setBulkModal(null);
        longPress.exitSelection();
        onRefreshAfterBulk?.();
      } else {
        onShowNotice?.(data.error || "Failed to assign service.", "error");
      }
    } catch {
      onShowNotice?.("Failed to assign service.", "error");
    } finally {
      setBulkBusy(null);
    }
  };

  const runBulkTrusted = async (isTrusted: boolean) => {
    if (longPress.selectedIds.length === 0) return;
    setBulkBusy(isTrusted ? "trust" : "untrust");
    try {
      const res = await adminFetch("/users/bulk-trusted", {
        method: "POST",
        body: JSON.stringify({ ids: longPress.selectedIds, isTrusted }),
      });
      const data = await res.json();
      if (data.success) {
        onShowNotice?.(
          isTrusted
            ? t("bulkSelect.usersTrustedDone", {
                count: data.updatedCount || 0,
                defaultValue: `Granted Trusted status to ${data.updatedCount || 0} member(s).`,
              })
            : t("bulkSelect.usersUntrustedDone", {
                count: data.updatedCount || 0,
                defaultValue: `Revoked Trusted status from ${data.updatedCount || 0} member(s).`,
              }),
        );
        longPress.exitSelection();
        onRefreshAfterBulk?.();
      } else {
        onShowNotice?.(data.error || "Failed to update trust status.", "error");
      }
    } catch {
      onShowNotice?.("Failed to update trust status.", "error");
    } finally {
      setBulkBusy(null);
    }
  };

  const runBulkStatus = async (isActive: boolean) => {
    if (longPress.selectedIds.length === 0) return;
    setBulkBusy(isActive ? "restore" : "suspend");
    try {
      const res = await adminFetch("/users/bulk-status", {
        method: "POST",
        body: JSON.stringify({ ids: longPress.selectedIds, isActive }),
      });
      const data = await res.json();
      if (data.success) {
        onShowNotice?.(
          isActive
            ? t("bulkSelect.usersRestoredDone", {
                count: data.updatedCount || 0,
                defaultValue: `Restored ${data.updatedCount || 0} member(s).`,
              })
            : t("bulkSelect.usersSuspendedDone", {
                count: data.updatedCount || 0,
                defaultValue: `Deactivated ${data.updatedCount || 0} member(s).`,
              }),
        );
        setBulkModal(null);
        longPress.exitSelection();
        onRefreshAfterBulk?.();
      } else {
        onShowNotice?.(data.error || "Failed to update accounts.", "error");
      }
    } catch {
      onShowNotice?.("Failed to update accounts.", "error");
    } finally {
      setBulkBusy(null);
    }
  };

  const bulkActions = useMemo<UniversalBulkAction[]>(() => {
    const list: UniversalBulkAction[] = [
      {
        id: "btn-users-bulk-service",
        label: t("bulkSelect.assignService", { defaultValue: "Assign Service" }),
        icon: <Church className="w-3.5 h-3.5" />,
        variant: "primary",
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy === "service",
        onClick: openBulkServiceModal,
      },
    ];
    if (isSuperAdmin) {
      list.push(
        {
          id: "btn-users-bulk-trust",
          label: t("bulkSelect.trust", { defaultValue: "Trust" }),
          icon: <Sparkles className="w-3.5 h-3.5" />,
          variant: "success",
          disabled: longPress.selectedCount === 0,
          loading: bulkBusy === "trust",
          onClick: () => runBulkTrusted(true),
        },
        {
          id: "btn-users-bulk-untrust",
          label: t("bulkSelect.revokeTrust", { defaultValue: "Untrust" }),
          icon: <ShieldOff className="w-3.5 h-3.5" />,
          disabled: longPress.selectedCount === 0,
          loading: bulkBusy === "untrust",
          onClick: () => runBulkTrusted(false),
        },
      );
    }
    list.push(
      {
        id: "btn-users-bulk-suspend",
        label: t("bulkSelect.suspend", { defaultValue: "Deactivate" }),
        icon: <UserX className="w-3.5 h-3.5" />,
        variant: "danger",
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy === "suspend",
        onClick: () => setBulkModal("suspend"),
      },
      {
        id: "btn-users-bulk-restore",
        label: t("bulkSelect.restore", { defaultValue: "Restore" }),
        icon: <UserCheck className="w-3.5 h-3.5" />,
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy === "restore",
        onClick: () => setBulkModal("restore"),
      },
    );
    return list;
  }, [bulkBusy, isSuperAdmin, longPress.selectedCount, t]);

  return (
    <div className="bg-white border border-stone-200 rounded-3xl p-3.5 sm:p-5 shadow-xs space-y-3.5">
      <div className="flex flex-col gap-2.5 border-b border-stone-200/80 pb-3">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h2 className="font-bold text-stone-900 text-sm whitespace-nowrap">
            {t("admin.users.title")}
          </h2>
          {!loadingUsers && (
            <span className="px-2 py-0.5 rounded-full bg-stone-100 border border-stone-200 text-[11px] font-semibold text-stone-600 tabular-nums shrink-0">
              {filteredUsers.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <SearchInput
            id="users-search-input"
            value={userSearch}
            onChange={setUserSearch}
            placeholder={t("admin.users.searchPlaceholder")}
            clearLabel={t("admin.review.clearSearch")}
            className="flex-1 min-w-0"
          />
          <SortPopover<UserSortKey>
            id="users-sort-btn"
            value={sortBy}
            defaultValue="name_az"
            options={sortOptions}
            onChange={(next) => setSortBy(next)}
            open={showSortPopover}
            onToggle={() => {
              setShowSortPopover((open) => !open);
              setShowUserFilters(false);
            }}
            onClose={() => setShowSortPopover(false)}
            label={t("admin.review.sort.button")}
            title={t("admin.review.sort.button")}
            resetLabel={t("admin.review.sort.reset")}
            isAr={isAr}
          />
          <ReservationFiltersPopover
            open={showUserFilters}
            onToggle={() => {
              setShowUserFilters((open) => !open);
              setShowSortPopover(false);
            }}
            filters={userFilters}
            onChange={setUserFilters}
            options={userFilterOptions}
            getOwnerName={() => ""}
            isAr={isAr}
            context="user"
          />
        </div>
      </div>

      <ActiveFiltersBar
        filters={userFilters}
        onChange={setUserFilters}
        context="user"
      />

      {loadingUsers ? (
        <LoadingSpinner
          centered
          label={t("admin.users.loading") || "Loading users..."}
        />
      ) : (
        <>
          {/* Compact mobile/tablet cards (< md) matching Booking Requests style */}
          <div className="md:hidden space-y-2">
            {filteredUsers.map((u) => {
              const rawPhone = u.phoneNumber || u.phone_number || "";
              const whatsappNumber = rawPhone
                .replace(/[^\d]/g, "")
                .replace(/^0/, "20");
              const approvalStatus =
                u.approval_status || u.approvalStatus || "approved";
              const isPending = approvalStatus === "pending";
              const isRejected = approvalStatus === "rejected";
              const stripeClass = isPending
                ? "border-s-amber-500"
                : isRejected
                  ? "border-s-rose-400"
                  : u.isActive
                    ? "border-s-emerald-600"
                    : "border-s-stone-300";

              const isSel = longPress.selectedSet.has(String(u.id));
              return (
                <div
                  key={u.id}
                  {...longPress.getPressHandlers(String(u.id))}
                  onClick={(e) => {
                    if (longPress.interceptCardClick(String(u.id), e)) return;
                  }}
                  className={`rounded-2xl border border-s-[3px] select-none transition p-2.5 space-y-1.5 ${
                    isSel
                      ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-400/40 border-s-amber-500"
                      : `border-stone-200/90 ${stripeClass} bg-white hover:border-amber-300`
                  } ${longPress.isSelectionMode ? "cursor-pointer" : ""}`}
                >
                  {/* Line 1: Name + account status */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      {longPress.isSelectionMode && (
                        <input
                          type="checkbox"
                          checked={isSel}
                          onChange={() => longPress.toggleItem(String(u.id))}
                          onClick={(e) => e.stopPropagation()}
                          className="w-4 h-4 rounded accent-amber-800 border-stone-300 shrink-0 cursor-pointer"
                          aria-label={`Select ${u.name}`}
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          if (longPress.isSelectionMode) {
                            e.stopPropagation();
                            longPress.toggleItem(String(u.id), { shiftKey: e.shiftKey });
                            return;
                          }
                          openUserProfile(
                            u.id,
                            "user",
                            filteredUsers.map((row) => row.id),
                          );
                        }}
                        className="font-bold text-stone-900 hover:text-amber-900 text-start text-[13px] leading-tight cursor-pointer truncate flex items-center gap-1 group min-w-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
                      >
                        <span className="truncate">{u.name}</span>
                        {!longPress.isSelectionMode && (
                          <ExternalLink className="w-3 h-3 text-stone-400 group-hover:text-amber-800 transition shrink-0" />
                        )}
                      </button>
                    </div>

                    {isPending ? (
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusColor(
                          "pending",
                        )}`}
                      >
                        <Clock className="w-2.5 h-2.5" />
                        {t("admin.users.pendingApproval")}
                      </span>
                    ) : isRejected ? (
                      <span
                        className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusColor(
                          "rejected",
                        )}`}
                      >
                        <X className="w-2.5 h-2.5" />
                        {t("admin.users.rejected")}
                      </span>
                    ) : (
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
                          u.isActive
                            ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                            : "bg-stone-100 text-stone-600 border border-stone-200"
                        }`}
                      >
                        {u.isActive
                          ? t("admin.users.active")
                          : t("admin.users.deactivated")}
                      </span>
                    )}
                  </div>

                  {/* Line 2: Phone + quiet summary (only urgent no-show alert inline) */}
                  <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-stone-600">
                    {whatsappNumber ? (
                      <a
                        href={`https://wa.me/${whatsappNumber}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-mono truncate max-w-[160px] rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/25"
                      >
                        <MessageCircle className="w-3 h-3 shrink-0" />
                        <span className="truncate">{rawPhone}</span>
                      </a>
                    ) : (
                      <span className="text-stone-400">—</span>
                    )}
                    <span className="text-stone-300">·</span>
                    <span className="text-stone-600 font-medium">
                      {u.isMusician
                        ? t("admin.users.musicianRole")
                        : t("admin.users.userRole")}
                    </span>
                    {Number(u.noShowCount || 0) > 0 && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-semibold bg-rose-50 text-rose-800 border border-rose-200 leading-snug">
                        {u.noShowCount} {t("common.noShow")}
                      </span>
                    )}
                  </div>

                  {/* Inline compact action row + More details toggle */}
                  <div className="flex items-center gap-1.5 pt-1 border-t border-stone-100">
                    {isPending && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            handleApproveRegistration(u.id, u.name)
                          }
                          className="flex-1 h-8 px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap touch-manipulation transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600/30"
                        >
                          <Check className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {t("admin.users.approve")}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => triggerRejectUser(u)}
                          className="flex-1 h-8 px-2.5 rounded-lg bg-stone-50 hover:bg-rose-50 text-rose-700 border border-stone-200 hover:border-rose-200 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap touch-manipulation transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/25"
                        >
                          <X className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {t("admin.approvals.rejectBtn")}
                          </span>
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setBookOnBehalfUser(u)}
                      className="flex-1 h-8 px-2.5 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap touch-manipulation transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
                      title={t("admin.users.bookForTooltip")}
                    >
                      <Plus className="w-3 h-3 text-amber-800 shrink-0" />
                      <span className="truncate">
                        {t("admin.users.bookFor")}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleUserExpanded(String(u.id));
                      }}
                      aria-expanded={expandedUserIds.has(String(u.id))}
                      title={
                        expandedUserIds.has(String(u.id))
                          ? t("common.lessDetails")
                          : t("common.moreDetails")
                      }
                      className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition ${
                        expandedUserIds.has(String(u.id))
                          ? "bg-amber-50 border-amber-300 text-amber-900"
                          : "bg-white hover:bg-stone-100 border-stone-200 text-stone-600"
                      }`}
                    >
                      <span>
                        {expandedUserIds.has(String(u.id))
                          ? t("common.lessDetails")
                          : t("common.more")}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          expandedUserIds.has(String(u.id)) ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                  </div>

                  {/* Expanded secondary metadata & actions */}
                  {expandedUserIds.has(String(u.id)) && (
                    <div className="pt-2 border-t border-stone-100 space-y-2 text-xs">
                      <div className="flex items-center flex-wrap gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border leading-snug ${
                            u.isMusician
                              ? "bg-purple-50 text-purple-800 border-purple-200"
                              : "bg-yellow-50 text-yellow-800 border-yellow-200"
                          }`}
                        >
                          {u.isMusician && (
                            <Music2 className="w-2.5 h-2.5 shrink-0" />
                          )}
                          {u.isMusician
                            ? t("admin.users.musicianRole")
                            : t("admin.users.userRole")}
                        </span>
                        {u.isTrusted ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-200 leading-snug">
                            <Sparkles className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                            {t("admin.users.trustedMember")}
                          </span>
                        ) : null}
                        {u.services &&
                          u.services.map((srv: any) => (
                            <span
                              key={srv.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border leading-snug ${
                                srv.isArchived
                                  ? "bg-stone-100 text-stone-500 border-stone-200 line-through"
                                  : "bg-teal-50 text-teal-800 border-teal-200"
                              }`}
                            >
                              <Church className="w-2.5 h-2.5 text-teal-600 shrink-0" />
                              <span className="truncate max-w-[140px]">
                                {srv.name}
                              </span>
                            </span>
                          ))}
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-xs text-stone-500 truncate">
                          {u.email || `ID: ${String(u.id).slice(0, 8)}`}
                        </span>
                        {isSuperAdmin && onPromoteUser && (
                          <button
                            type="button"
                            onClick={() =>
                              onPromoteUser(
                                u.id,
                                u.name,
                                Boolean(u.isMusician),
                                false,
                                false,
                              )
                            }
                            className="h-7 px-2.5 rounded-lg bg-white hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                            <span>
                              {t("admin.userModal.promote", {
                                defaultValue: "Promote",
                              })}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop table (≥ md) */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-stone-300/60">
            <table className="w-full text-start text-xs border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-stone-300/70 bg-stone-900/[0.07] text-xs font-bold text-stone-700">
                <th className="py-2.5 px-2.5 whitespace-nowrap w-[180px]">
                  {t("admin.users.colMember")}
                </th>
                <th className="py-2.5 px-2.5 whitespace-nowrap w-[120px]">
                  {t("admin.users.colPhone")}
                </th>
                <th className="py-2.5 px-2.5 whitespace-nowrap w-[100px]">
                  {t("admin.users.colStatus")}
                </th>
                <th className="py-2.5 px-2.5 whitespace-nowrap w-[150px]">
                  {t("admin.users.colBadges")}
                </th>
                <th className="py-2.5 px-2.5 whitespace-nowrap min-w-[140px]">
                  {t("admin.users.colServices", { defaultValue: "Services" })}
                </th>
                <th className="py-2.5 px-2.5 text-end whitespace-nowrap w-[160px]">
                  {t("admin.users.colActions")}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {filteredUsers.map((u) => {
                const rawPhone = u.phoneNumber || u.phone_number || "";
                const whatsappNumber = rawPhone
                  .replace(/[^\d]/g, "")
                  .replace(/^0/, "20");

                const isSel = longPress.selectedSet.has(String(u.id));
                return (
                  <tr
                    key={u.id}
                    {...longPress.getPressHandlers(String(u.id))}
                    onClick={(e) => {
                      if (longPress.interceptCardClick(String(u.id), e)) return;
                    }}
                    className={`transition select-none sm:select-auto ${
                      isSel ? "bg-amber-50/70" : "hover:bg-stone-50/60"
                    } ${longPress.isSelectionMode ? "cursor-pointer" : ""}`}
                  >
                    {/* Member */}
                    <td className="py-3 px-2.5">
                      <div className="flex items-center gap-2">
                        {longPress.isSelectionMode && (
                          <input
                            type="checkbox"
                            checked={isSel}
                            onChange={() => longPress.toggleItem(String(u.id))}
                            onClick={(e) => e.stopPropagation()}
                            className="w-4 h-4 rounded accent-amber-800 border-stone-300 shrink-0 cursor-pointer"
                            aria-label={`Select ${u.name}`}
                          />
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            if (longPress.isSelectionMode) {
                              e.stopPropagation();
                              longPress.toggleItem(String(u.id), { shiftKey: e.shiftKey });
                              return;
                            }
                            e.stopPropagation();
                            openUserProfile(
                              u.id,
                              "user",
                              filteredUsers.map((row) => row.id),
                            );
                          }}
                          className="font-semibold text-stone-900 hover:text-amber-900 hover:underline text-start cursor-pointer transition flex items-center gap-1.5 group whitespace-nowrap"
                          title={
                            t("admin.userDetail.viewProfile") ||
                            "View Member Profile"
                          }
                        >
                          <span className="truncate max-w-[220px]">{u.name}</span>
                          <ExternalLink className="w-3 h-3 text-stone-400 group-hover:text-amber-800 transition shrink-0" />
                        </button>
                      </div>
                    </td>

                    {/* Phone (WhatsApp clickable) */}
                    <td className="py-3 px-2.5 font-mono text-stone-600">
                      {whatsappNumber ? (
                        <a
                          href={`https://wa.me/${whatsappNumber}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-900 hover:underline transition"
                          title={`Chat with ${u.name} on WhatsApp`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{rawPhone}</span>
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>

                    {/* Status */}
                    <td className="py-3 px-2.5">
                      {u.approval_status === "pending" ||
                      u.approvalStatus === "pending" ? (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${getStatusColor(
                            "pending",
                          )}`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          {t("admin.users.pendingApproval")}
                        </span>
                      ) : u.approval_status === "rejected" ||
                        u.approvalStatus === "rejected" ? (
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${getStatusColor(
                            "rejected",
                          )}`}
                        >
                          <X className="w-2.5 h-2.5" />
                          {t("admin.users.rejected")}
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            u.isActive
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : "bg-stone-100 text-stone-600 border border-stone-200"
                          }`}
                        >
                          {u.isActive
                            ? t("admin.users.active")
                            : t("admin.users.deactivated")}
                        </span>
                      )}
                    </td>

                    {/* Badges */}
                    <td className="py-3 px-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                            u.isMusician
                              ? "bg-purple-50 text-purple-800 border-purple-200"
                              : "bg-yellow-50 text-yellow-800 border-yellow-200"
                          }`}
                        >
                          {u.isMusician && (
                            <Music2 className="w-2.5 h-2.5 shrink-0" />
                          )}
                          {u.isMusician
                            ? t("admin.users.musicianRole")
                            : t("admin.users.userRole")}
                        </span>
                        {u.isTrusted ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                            <Sparkles className="w-2.5 h-2.5 text-amber-700" />
                            {t("admin.users.trustedMember")}
                          </span>
                        ) : null}
                        {Number(u.noShowCount || 0) > 0 && (
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-rose-50 text-rose-800 border border-rose-200"
                            title={`${u.noShowCount} no-show reservation(s)`}
                          >
                            {u.noShowCount} {t("common.noShow")}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Services (calm single chip + overflow count; full list in profile drawer) */}
                    <td className="py-3 px-2.5">
                      {u.services && u.services.length > 0 ? (
                        <div className="flex items-center gap-1 flex-nowrap">
                          {u.services.slice(0, 1).map((srv: any) => (
                            <span
                              key={srv.id}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                srv.isArchived
                                  ? "bg-stone-100 text-stone-500 border-stone-200 line-through"
                                  : "bg-teal-50 text-teal-800 border-teal-200"
                              }`}
                              title={
                                srv.isArchived
                                  ? `${srv.name} (Archived)`
                                  : srv.name
                              }
                            >
                              <Church className="w-2.5 h-2.5 text-teal-600 shrink-0" />
                              <span className="truncate max-w-[120px]">
                                {srv.name}
                              </span>
                            </span>
                          ))}
                          {u.services.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openUserProfile(
                                  u.id,
                                  "user",
                                  filteredUsers.map((row) => row.id),
                                );
                              }}
                              title={u.services
                                .slice(1)
                                .map((s: any) => s.name)
                                .join(", ")}
                              className="px-1.5 py-0.5 rounded-md bg-stone-100 hover:bg-stone-200 text-stone-600 border border-stone-200 text-[11px] font-semibold tabular-nums cursor-pointer shrink-0"
                            >
                              +{u.services.length - 1}
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-stone-400 text-xs">—</span>
                      )}
                    </td>

                    {/* Actions */}
                    <td className="py-3 px-2.5 text-end">
                      <div className="flex items-center justify-end gap-1.5 flex-nowrap">
                        {(u.approval_status === "pending" ||
                          u.approvalStatus === "pending") && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                handleApproveRegistration(u.id, u.name)
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
                              title={t("admin.users.approveTooltip")}
                            >
                              <Check className="w-3 h-3 shrink-0" />
                              <span>{t("admin.users.approve")}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => triggerRejectUser(u)}
                              className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-rose-50 text-rose-700 border border-stone-200 hover:border-rose-200 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              title="Reject registration (account preserved in audit database)"
                            >
                              <X className="w-3 h-3 shrink-0" />
                              <span>{t("admin.approvals.rejectBtn")}</span>
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => setBookOnBehalfUser(u)}
                          className="px-2.5 py-1 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 touch-manipulation"
                          title={t("admin.users.bookForTooltip")}
                        >
                          <Plus className="w-3 h-3 text-amber-800 shrink-0" />
                          <span>{t("admin.users.bookFor")}</span>
                        </button>

                        {isSuperAdmin && onPromoteUser && (
                          <button
                            type="button"
                            onClick={() =>
                              onPromoteUser(
                                u.id,
                                u.name,
                                Boolean(u.isMusician),
                                false,
                                false,
                              )
                            }
                            className="px-2.5 py-1 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 touch-manipulation"
                            title={t("admin.userModal.promote", {
                              defaultValue: "Promote / Change Role",
                            })}
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                            <span>
                              {t("admin.userModal.promote", {
                                defaultValue: "Promote",
                              })}
                            </span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        </>
      )}

      <UniversalBulkBar
        id="users-bulk-bar"
        isOpen={longPress.isSelectionMode}
        selectedCount={longPress.selectedCount}
        totalCount={orderedUserIds.length}
        allSelected={longPress.allVisibleSelected}
        someSelected={longPress.someVisibleSelected}
        onToggleSelectAll={longPress.toggleSelectAll}
        onExit={longPress.exitSelection}
        actions={bulkActions}
        ariaLabel={t("admin.users.title")}
      />

      <BulkActionModal
        isOpen={bulkModal === "service"}
        title={t("bulkSelect.assignServiceTitle", {
          count: longPress.selectedCount,
          defaultValue: `Assign ${longPress.selectedCount} member(s) to a service`,
        })}
        confirmLabel={t("bulkSelect.assignService", {
          defaultValue: "Assign Service",
        })}
        confirmVariant="primary"
        loading={bulkBusy === "service"}
        selectOptions={serviceOptions}
        selectLabel={t("bulkSelect.chooseService", {
          defaultValue: "Select service",
        })}
        selectPlaceholder={t("bulkSelect.chooseServicePlaceholder", {
          defaultValue: "Choose an active service...",
        })}
        onConfirm={({ selectedValue }) => runBulkServiceAssign(selectedValue)}
        onClose={() => setBulkModal(null)}
      />

      <BulkActionModal
        isOpen={bulkModal === "suspend"}
        title={t("bulkSelect.suspendUsersTitle", {
          count: longPress.selectedCount,
          defaultValue: `Deactivate ${longPress.selectedCount} member(s)?`,
        })}
        description={t("bulkSelect.suspendUsersDesc", {
          defaultValue:
            "Active future bookings for deactivated members will be automatically cancelled.",
        })}
        confirmLabel={t("bulkSelect.suspend", { defaultValue: "Deactivate" })}
        confirmVariant="danger"
        loading={bulkBusy === "suspend"}
        onConfirm={() => runBulkStatus(false)}
        onClose={() => setBulkModal(null)}
      />

      <BulkActionModal
        isOpen={bulkModal === "restore"}
        title={t("bulkSelect.restoreUsersTitle", {
          count: longPress.selectedCount,
          defaultValue: `Restore ${longPress.selectedCount} member(s)?`,
        })}
        description={t("bulkSelect.restoreUsersDesc", {
          defaultValue: "Selected accounts will be able to sign in and book again.",
        })}
        confirmLabel={t("bulkSelect.restore", { defaultValue: "Restore" })}
        confirmVariant="success"
        loading={bulkBusy === "restore"}
        onConfirm={() => runBulkStatus(true)}
        onClose={() => setBulkModal(null)}
      />
    </div>
  );
};
