import React, { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  UserCheck,
  ExternalLink,
  Sparkles,
  MessageCircle,
  Clock,
  Check,
  X,
  Trash2,
  Users,
  ArrowDownAZ,
  ListFilter,
} from "lucide-react";
import { getStatusColor } from "../../../lib/status-colors";
import { LoadingSpinner } from "../../shared/LoadingSpinner";
import { SearchInput } from "../../shared/SearchInput";
import { SortPopover, type SortOption } from "../../shared/SortPopover";
import { useSessionState } from "../../../hooks/useSessionState";
import { ScrollFadeStrip } from "../../shared/ScrollFadeStrip";
import { useLongPressMultiSelect } from "../../../hooks/useLongPressMultiSelect";
import {
  UniversalBulkBar,
  type UniversalBulkAction,
} from "../../shared/UniversalBulkBar";
import { BulkActionModal } from "../../shared/BulkActionModal";
import { adminFetch } from "../../../lib/auth-helpers";

type ApprovalSortKey =
  | "newest"
  | "oldest"
  | "name_az"
  | "name_za"
  | "pending_first";

export interface ApprovalsTabProps {
  approvalsList: any[];
  loadingApprovals: boolean;
  approvalCounts: {
    pending: number;
    approved: number;
    rejected: number;
    total: number;
  };
  approvalFilterStatus: "pending" | "approved" | "rejected" | "all";
  setApprovalFilterStatus: (val: "pending" | "approved" | "rejected" | "all") => void;
  approvalSearch: string;
  setApprovalSearch: (val: string) => void;
  approvalActionId: string | null;
  fetchApprovals: (filter?: "pending" | "approved" | "rejected" | "all") => void;
  openUserProfile: (
    userId: string,
    entityType?: "user" | "admin",
    orderedUserIds?: string[],
  ) => void;
  handleApproveRegistration: (userId: string, userName: string) => void;
  triggerRejectUser: (user: any) => void;
  triggerDeleteUserPermanently: (user: any) => void;
  onNavigateToUsersWithSearch: (name: string) => void;
  onShowNotice?: (msg: string, type?: "success" | "error") => void;
  onRefreshStats?: () => void;
}

export const ApprovalsTab: React.FC<ApprovalsTabProps> = ({
  approvalsList,
  loadingApprovals,
  approvalCounts,
  approvalFilterStatus,
  setApprovalFilterStatus,
  approvalSearch,
  setApprovalSearch,
  approvalActionId,
  fetchApprovals,
  openUserProfile,
  handleApproveRegistration,
  triggerRejectUser,
  triggerDeleteUserPermanently,
  onNavigateToUsersWithSearch,
  onShowNotice,
  onRefreshStats,
}) => {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language.startsWith("ar");
  const locale = isAr ? "ar" : "en";
  const [sortBy, setSortBy] = useSessionState<ApprovalSortKey>(
    "admin.state.approvalsSort",
    "newest",
  );
  const [showSortPopover, setShowSortPopover] = useState(false);

  const sortOptions = useMemo<SortOption<ApprovalSortKey>[]>(
    () => [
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
        value: "pending_first",
        label: t("admin.listSort.pendingFirst"),
        icon: <ListFilter className="w-3.5 h-3.5" />,
      },
    ],
    [t],
  );

  const sortedApprovals = useMemo(() => {
    const getStatusRank = (u: any) => {
      const status =
        u.approvalStatus ||
        u.approval_status ||
        (u.isActive ? "approved" : "pending");
      if (status === "pending") return 0;
      if (status === "rejected") return 1;
      return 2;
    };
    const getCreatedTime = (u: any) =>
      new Date(u.createdAt || u.created_at || 0).getTime() || 0;

    return [...approvalsList].sort((a, b) => {
      const aName = String(a.name || "");
      const bName = String(b.name || "");
      const aTime = getCreatedTime(a);
      const bTime = getCreatedTime(b);
      switch (sortBy) {
        case "oldest":
          return aTime - bTime || aName.localeCompare(bName, locale);
        case "name_az":
          return aName.localeCompare(bName, locale);
        case "name_za":
          return bName.localeCompare(aName, locale);
        case "pending_first":
          return (
            getStatusRank(a) - getStatusRank(b) ||
            bTime - aTime ||
            aName.localeCompare(bName, locale)
          );
        case "newest":
        default:
          return bTime - aTime || aName.localeCompare(bName, locale);
      }
    });
  }, [approvalsList, sortBy, locale]);

  const orderedApprovalIds = useMemo(
    () => sortedApprovals.map((u) => String(u.id)),
    [sortedApprovals],
  );
  const [bulkModal, setBulkModal] = useState<null | "approve" | "reject">(null);
  const [bulkBusy, setBulkBusy] = useState(false);

  const longPress = useLongPressMultiSelect({
    orderedIds: orderedApprovalIds,
    disableEscape: Boolean(bulkModal),
  });

  const selectedUsers = useMemo(
    () => sortedApprovals.filter((u) => longPress.selectedSet.has(String(u.id))),
    [sortedApprovals, longPress.selectedSet],
  );
  const selectedPendingIds = useMemo(
    () =>
      selectedUsers
        .filter(
          (u) =>
            (u.approvalStatus ||
              u.approval_status ||
              (u.isActive ? "approved" : "pending")) === "pending",
        )
        .map((u) => String(u.id)),
    [selectedUsers],
  );

  const runBulkApprove = async () => {
    if (selectedPendingIds.length === 0) {
      setBulkModal(null);
      return;
    }
    setBulkBusy(true);
    try {
      const res = await adminFetch("/approvals/bulk-approve", {
        method: "POST",
        body: JSON.stringify({ ids: selectedPendingIds }),
      });
      const data = await res.json();
      if (data.success) {
        onShowNotice?.(
          t("bulkSelect.approvalsApprovedDone", {
            count: data.approvedCount || 0,
            defaultValue: `Approved ${data.approvedCount || 0} account(s).`,
          }),
        );
        setBulkModal(null);
        longPress.exitSelection();
        fetchApprovals(approvalFilterStatus);
        onRefreshStats?.();
      } else {
        onShowNotice?.(data.error || "Bulk approve failed.", "error");
      }
    } catch {
      onShowNotice?.("Bulk approve failed.", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const runBulkReject = async () => {
    if (longPress.selectedIds.length === 0) {
      setBulkModal(null);
      return;
    }
    setBulkBusy(true);
    try {
      const res = await adminFetch("/approvals/bulk-reject", {
        method: "POST",
        body: JSON.stringify({ ids: longPress.selectedIds }),
      });
      const data = await res.json();
      if (data.success) {
        onShowNotice?.(
          t("bulkSelect.approvalsRejectedDone", {
            count: data.rejectedCount || 0,
            defaultValue: `Rejected ${data.rejectedCount || 0} account(s).`,
          }),
        );
        setBulkModal(null);
        longPress.exitSelection();
        fetchApprovals(approvalFilterStatus);
        onRefreshStats?.();
      } else {
        onShowNotice?.(data.error || "Bulk reject failed.", "error");
      }
    } catch {
      onShowNotice?.("Bulk reject failed.", "error");
    } finally {
      setBulkBusy(false);
    }
  };

  const bulkActions = useMemo<UniversalBulkAction[]>(
    () => [
      {
        id: "btn-approvals-bulk-approve",
        label:
          selectedPendingIds.length > 0
            ? `${t("admin.approvals.approveBtn")} (${selectedPendingIds.length})`
            : t("admin.approvals.approveBtn"),
        icon: <Check className="w-3.5 h-3.5" />,
        variant: "success",
        disabled: selectedPendingIds.length === 0,
        loading: bulkBusy && bulkModal === "approve",
        onClick: () => setBulkModal("approve"),
      },
      {
        id: "btn-approvals-bulk-reject",
        label:
          longPress.selectedCount > 0
            ? `${t("admin.approvals.rejectBtn")} (${longPress.selectedCount})`
            : t("admin.approvals.rejectBtn"),
        icon: <X className="w-3.5 h-3.5" />,
        variant: "danger",
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy && bulkModal === "reject",
        onClick: () => setBulkModal("reject"),
      },
    ],
    [bulkBusy, bulkModal, longPress.selectedCount, selectedPendingIds.length, t],
  );

  return (
    <div
      id="admin-section-approvals"
      className="bg-white border border-stone-200 rounded-3xl shadow-xs overflow-hidden"
    >
      <div className="p-3.5 sm:p-5 border-b border-stone-200/80 bg-stone-900/[0.03]">
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-bold text-stone-900 text-sm whitespace-nowrap">
              {t("admin.accountApprovals")}
            </h2>
            {approvalCounts.pending > 0 && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-900 border border-amber-300 whitespace-nowrap">
                {approvalCounts.pending} new
              </span>
            )}
          </div>

        </div>

        <div className="flex items-center gap-2">
          <SearchInput
            id="approvals-search-input"
            value={approvalSearch}
            onChange={setApprovalSearch}
            placeholder={t("admin.approvals.searchPlaceholder")}
            clearLabel={t("admin.review.clearSearch")}
            className="flex-1 min-w-0"
          />
          <SortPopover<ApprovalSortKey>
            id="approvals-sort-btn"
            value={sortBy}
            defaultValue="newest"
            options={sortOptions}
            onChange={(next) => setSortBy(next)}
            open={showSortPopover}
            onToggle={() => setShowSortPopover((open) => !open)}
            onClose={() => setShowSortPopover(false)}
            label={t("admin.review.sort.button")}
            title={t("admin.review.sort.button")}
            resetLabel={t("admin.review.sort.reset")}
            isAr={isAr}
          />
        </div>

        <ScrollFadeStrip className="flex items-center gap-1.5 mt-2.5 overflow-x-auto -mx-1 px-1 pb-2 scrollbar-none">
          {(
            [
              {
                key: "pending" as const,
                label: t("common.pending"),
                count: approvalCounts.pending,
                Icon: Clock,
              },
              {
                key: "approved" as const,
                label: t("common.approved"),
                count: approvalCounts.approved,
                Icon: Check,
              },
              {
                key: "rejected" as const,
                label: t("common.rejected"),
                count: approvalCounts.rejected,
                Icon: X,
              },
              {
                key: "all" as const,
                label: t("common.all"),
                count: approvalCounts.total,
                Icon: null,
              },
            ] as const
          ).map((tab) => {
            const isActive = approvalFilterStatus === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  if (approvalFilterStatus === tab.key) {
                    fetchApprovals(tab.key);
                  } else {
                    setApprovalFilterStatus(tab.key);
                  }
                }}
                className={`shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  isActive
                    ? "bg-amber-800 text-white shadow-xs"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200/70"
                }`}
              >
                {tab.Icon && <tab.Icon className="w-3 h-3" />}
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 rounded-full text-[11px] font-semibold ${
                    isActive
                      ? "bg-amber-900 text-amber-100"
                      : "bg-stone-200 text-stone-700"
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </ScrollFadeStrip>
      </div>

      {/* Table / List */}
      <div className="p-3 sm:p-4 pt-0">
        {loadingApprovals ? (
          <LoadingSpinner centered label={t("admin.approvals.loading") || "Loading approvals..."} />
        ) : approvalsList.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-stone-200 rounded-xl bg-stone-50/50">
            <UserCheck className="w-8 h-8 text-stone-300 mx-auto mb-2" />
            <div className="font-bold text-stone-700 text-xs">
              {approvalFilterStatus === "pending"
                ? t("admin.approvals.emptyPendingTitle")
                : t("admin.approvals.emptyFilteredTitle")}
            </div>
            <p className="text-xs text-stone-400 mt-1 max-w-sm mx-auto">
              {approvalFilterStatus === "pending"
                ? t("admin.approvals.emptyPendingDesc")
                : t("admin.approvals.emptyFilteredDesc")}
            </p>
          </div>
        ) : (
          <>
            {/* Mobile card list (< sm) */}
            <div className="sm:hidden space-y-2">
              {sortedApprovals.map((u) => {
                const status =
                  u.approvalStatus ||
                  u.approval_status ||
                  (u.isActive ? "approved" : "pending");
                const isActioning = approvalActionId === u.id;
                const rawPhone = u.phoneNumber || u.phone_number || "";
                const whatsappNumber = rawPhone
                  .replace(/[^\d]/g, "")
                  .replace(/^0/, "20");

                const isSel = longPress.selectedSet.has(String(u.id));
                return (
                  <div
                    key={u.id}
                    {...longPress.getPressHandlers(String(u.id))}
                    onClick={(e) => {
                      if (longPress.interceptCardClick(String(u.id), e)) return;
                    }}
                    className={`border border-s-[3px] select-none ${
                      isSel
                        ? "border-amber-400 bg-amber-50/50 ring-1 ring-amber-400/40 border-s-amber-500"
                        : status === "pending"
                          ? "border-stone-200/90 border-s-amber-500 bg-white hover:border-amber-300"
                          : status === "approved"
                            ? "border-stone-200/90 border-s-emerald-600 bg-white hover:border-amber-300"
                            : "border-stone-200/90 border-s-rose-400 bg-white hover:border-amber-300"
                    } rounded-2xl p-2.5 transition space-y-1.5 ${longPress.isSelectionMode ? "cursor-pointer" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-2">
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
                              sortedApprovals.map((row) => row.id),
                            );
                          }}
                          className="font-bold text-stone-900 hover:text-amber-900 text-start text-[13px] cursor-pointer truncate flex items-center gap-1 group min-w-0"
                        >
                          <span className="truncate">{u.name}</span>
                          {!longPress.isSelectionMode && (
                            <ExternalLink className="w-2.5 h-2.5 text-stone-400 group-hover:text-amber-800 transition shrink-0" />
                          )}
                        </button>
                      </div>

                      {status === "pending" && (
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${getStatusColor(
                            "pending",
                          )}`}
                        >
                          <Clock className="w-2.5 h-2.5" />
                          {t("common.pending")}
                        </span>
                      )}
                      {status === "approved" && (
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${getStatusColor(
                            "approved",
                          )}`}
                        >
                          <Check className="w-2.5 h-2.5" />
                          {t("common.approved")}
                        </span>
                      )}
                      {status === "rejected" && (
                        <span
                          className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${getStatusColor(
                            "rejected",
                          )}`}
                        >
                          <X className="w-2.5 h-2.5" />
                          {t("common.rejected")}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs text-stone-500">
                      {whatsappNumber ? (
                        <a
                          href={`https://wa.me/${whatsappNumber}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 font-mono truncate"
                        >
                          <MessageCircle className="w-3 h-3 shrink-0" />
                          {rawPhone}
                        </a>
                      ) : (
                        <span className="text-stone-300">—</span>
                      )}
                      <span className="shrink-0 font-mono text-stone-400">
                        {new Date(
                          u.createdAt || u.created_at,
                        ).toLocaleDateString()}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      {status === "pending" && (
                        <>
                          <button
                            type="button"
                            disabled={isActioning}
                            onClick={() =>
                              handleApproveRegistration(u.id, u.name)
                            }
                            className="flex-1 px-3 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>{t("admin.approvals.approveBtn")}</span>
                          </button>
                          <button
                            type="button"
                            disabled={isActioning}
                            onClick={() => triggerRejectUser(u)}
                            className="flex-1 px-3 py-2 rounded-lg bg-stone-100 hover:bg-rose-50 text-rose-700 border border-stone-200 hover:border-rose-200 disabled:opacity-50 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5 shrink-0" />
                            <span>{t("admin.approvals.rejectBtn")}</span>
                          </button>
                        </>
                      )}

                      {status === "rejected" && (
                        <>
                          <button
                            type="button"
                            disabled={isActioning}
                            onClick={() =>
                              handleApproveRegistration(u.id, u.name)
                            }
                            className="flex-1 px-3 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 disabled:opacity-50 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {t("admin.approvals.reApproveBtn")}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isActioning}
                            onClick={() =>
                              triggerDeleteUserPermanently(u)
                            }
                            className="px-3 py-2 rounded-lg bg-stone-50 hover:bg-rose-50 text-stone-500 hover:text-rose-700 border border-stone-200 hover:border-rose-200 disabled:opacity-50 cursor-pointer"
                            title="Delete permanently"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      {status === "approved" && (
                        <button
                          type="button"
                          onClick={() => onNavigateToUsersWithSearch(u.name)}
                          className="w-full px-3 py-2 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Users className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                          <span>
                            {t("admin.approvals.viewInDirectoryBtn")}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table (≥ sm) */}
            <div className="hidden sm:block overflow-x-auto rounded-2xl border border-stone-300/60 mt-3">
              <table className="w-full text-start text-xs border-collapse">
                <thead>
                  <tr className="border-b border-stone-300/70 bg-stone-900/[0.07] text-xs font-bold text-stone-700">
                    <th className="py-2.5 px-3">
                      {t("admin.approvals.colApplicantName")}
                    </th>
                    <th className="py-2.5 px-3 w-[140px]">
                      {t("admin.approvals.colPhoneNumber")}
                    </th>
                    <th className="py-2.5 px-3 w-[110px]">
                      {t("admin.approvals.colRegistrationDate")}
                    </th>
                    <th className="py-2.5 px-3 w-[110px]">
                      {t("admin.approvals.colApprovalStatus")}
                    </th>
                    <th className="py-2.5 px-3 text-end w-[200px]">
                      {t("common.actions")}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {sortedApprovals.map((u) => {
                    const status =
                      u.approvalStatus ||
                      u.approval_status ||
                      (u.isActive ? "approved" : "pending");
                    const isActioning = approvalActionId === u.id;
                    const rawPhone =
                      u.phoneNumber || u.phone_number || "";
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
                          isSel
                            ? "bg-amber-50/70"
                            : "hover:bg-stone-50/60"
                        } ${longPress.isSelectionMode ? "cursor-pointer" : ""}`}
                      >
                        <td className="py-3 px-3">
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
                                  sortedApprovals.map((row) => row.id),
                                );
                              }}
                              className="font-semibold text-stone-900 hover:text-amber-900 hover:underline text-start cursor-pointer transition flex items-center gap-1 group whitespace-nowrap"
                            >
                              <span className="truncate max-w-[200px]">
                                {u.name}
                              </span>
                              <ExternalLink className="w-2.5 h-2.5 text-stone-400 group-hover:text-amber-800 transition shrink-0" />
                            </button>
                            {u.isTrusted && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                                <Sparkles className="w-2.5 h-2.5 text-amber-700" />
                                {t("common.trusted")}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3 px-3 font-mono text-stone-600 whitespace-nowrap">
                          {whatsappNumber ? (
                            <a
                              href={`https://wa.me/${whatsappNumber}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-emerald-700 hover:text-emerald-900 hover:underline transition"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate max-w-[110px]">
                                {rawPhone}
                              </span>
                            </a>
                          ) : (
                            "—"
                          )}
                        </td>

                        <td className="py-3 px-3 text-stone-500 text-xs whitespace-nowrap">
                          {new Date(
                            u.createdAt || u.created_at,
                          ).toLocaleDateString()}
                        </td>

                        <td className="py-3 px-3">
                          {status === "pending" && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusColor(
                                "pending",
                              )}`}
                            >
                              <Clock className="w-3 h-3" />
                              {t("common.pending")}
                            </span>
                          )}
                          {status === "approved" && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusColor(
                                "approved",
                              )}`}
                            >
                              <Check className="w-3 h-3" />
                              {t("common.approved")}
                            </span>
                          )}
                          {status === "rejected" && (
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${getStatusColor(
                                "rejected",
                              )}`}
                            >
                              <X className="w-3 h-3" />
                              {t("common.rejected")}
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 text-end">
                          <div className="flex items-center justify-end gap-1.5 flex-nowrap">
                            {status === "pending" && (
                              <>
                                <button
                                  type="button"
                                  disabled={isActioning}
                                  onClick={() =>
                                    handleApproveRegistration(
                                      u.id,
                                      u.name,
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer shadow-2xs whitespace-nowrap shrink-0"
                                >
                                  <Check className="w-3 h-3 shrink-0" />
                                  <span>
                                    {t("admin.approvals.approveBtn")}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isActioning}
                                  onClick={() => triggerRejectUser(u)}
                                  className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-rose-50 text-rose-700 border border-stone-200 hover:border-rose-200 disabled:opacity-50 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <X className="w-3 h-3 shrink-0" />
                                  <span>
                                    {t("admin.approvals.rejectBtn")}
                                  </span>
                                </button>
                              </>
                            )}

                            {status === "rejected" && (
                              <>
                                <button
                                  type="button"
                                  disabled={isActioning}
                                  onClick={() =>
                                    handleApproveRegistration(
                                      u.id,
                                      u.name,
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-lg bg-stone-50 hover:bg-emerald-50 text-emerald-800 border border-stone-200 hover:border-emerald-200 disabled:opacity-50 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                                >
                                  <Check className="w-3 h-3 text-emerald-700 shrink-0" />
                                  <span>
                                    {t("admin.approvals.reApproveBtn")}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isActioning}
                                  onClick={() =>
                                    triggerDeleteUserPermanently(u)
                                  }
                                  className="p-1.5 rounded-lg bg-stone-50 hover:bg-rose-50 text-stone-500 hover:text-rose-700 border border-stone-200 hover:border-rose-200 transition cursor-pointer shrink-0"
                                  title="Delete permanently"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {status === "approved" && (
                              <button
                                type="button"
                                onClick={() => onNavigateToUsersWithSearch(u.name)}
                                className="px-2.5 py-1 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200 text-xs font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                              >
                                <Users className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                                <span>
                                  {t(
                                    "admin.approvals.viewInDirectoryBtn",
                                  )}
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
      </div>

      <UniversalBulkBar
        id="approvals-bulk-bar"
        isOpen={longPress.isSelectionMode}
        selectedCount={longPress.selectedCount}
        totalCount={orderedApprovalIds.length}
        allSelected={longPress.allVisibleSelected}
        someSelected={longPress.someVisibleSelected}
        onToggleSelectAll={longPress.toggleSelectAll}
        onExit={longPress.exitSelection}
        actions={bulkActions}
        ariaLabel={t("admin.accountApprovals")}
      />

      <BulkActionModal
        isOpen={bulkModal === "approve"}
        title={t("bulkSelect.approveAccountsTitle", {
          count: selectedPendingIds.length,
          defaultValue: `Approve ${selectedPendingIds.length} account(s)?`,
        })}
        description={t("bulkSelect.approveAccountsDesc", {
          defaultValue: "Approved members will be notified and can sign in right away.",
        })}
        confirmLabel={t("admin.approvals.approveBtn")}
        confirmVariant="success"
        loading={bulkBusy}
        onConfirm={runBulkApprove}
        onClose={() => setBulkModal(null)}
      />

      <BulkActionModal
        isOpen={bulkModal === "reject"}
        title={t("bulkSelect.rejectAccountsTitle", {
          count: longPress.selectedCount,
          defaultValue: `Reject ${longPress.selectedCount} account(s)?`,
        })}
        description={t("bulkSelect.rejectAccountsDesc", {
          defaultValue: "Selected registrations will be marked rejected and active sessions terminated.",
        })}
        confirmLabel={t("admin.approvals.rejectBtn")}
        confirmVariant="danger"
        loading={bulkBusy}
        showReasonField
        reasonLabel={t("bulkSelect.optionalNote", { defaultValue: "Internal note" })}
        onConfirm={runBulkReject}
        onClose={() => setBulkModal(null)}
      />
    </div>
  );
};
