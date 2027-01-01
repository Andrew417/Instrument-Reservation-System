import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  LayoutDashboard,
  CheckCircle2,
  Info,
  AlertTriangle,
  X,
  Download,
  CalendarCheck,
  UserCheck,
  Users,
  Guitar,
} from "lucide-react";
import { getTabScroll, saveTabScroll } from "../hooks/useSessionState";
import { BackToTopButton } from "./shared/BackToTopButton";
import { ScrollFadeStrip } from "./shared/ScrollFadeStrip";

import { AnalyticsTab } from "./AnalyticsTab";
import { AdminStatCards } from "./admin/AdminStatCards";
import { AdminModalsHost } from "./admin/AdminModalsHost";

import { DashboardTab } from "./admin/tabs/DashboardTab";
import { ReviewTab } from "./admin/tabs/ReviewTab";
import { ApprovalsTab } from "./admin/tabs/ApprovalsTab";
import { InstrumentsTab } from "./admin/tabs/InstrumentsTab";
import { ServicesTab } from "./admin/tabs/ServicesTab";
import { UsersTab } from "./admin/tabs/UsersTab";
import { MessagingTab } from "./admin/tabs/MessagingTab";
import { DoorPasscodesTab } from "./admin/tabs/DoorPasscodesTab";
import { IssueReportsTab } from "./admin/tabs/IssueReportsTab";

import { HardLimitsTab } from "./admin/HardLimitsTab";
import { PaymentSettingsTab } from "./admin/PaymentSettingsTab";
import { NotificationSettingsTab } from "./admin/NotificationSettingsTab";
import { AdminAccountsTab } from "./admin/AdminAccountsTab";
import { TrustedStatusTab } from "./admin/TrustedStatusTab";

import {
  useAdminPortalData,
  AdminTab,
  ADMIN_TABS_EVENT,
  UseAdminPortalDataProps,
} from "./admin/useAdminPortalData";
import { DEFAULT_INSTRUMENT_TYPE } from "../constants/instruments";
import { getTodayDateString } from "../lib/date-utils";

export interface AdminPortalProps extends UseAdminPortalDataProps {
  triageDrawerMode?: boolean;
  onToggleTriageDrawerMode?: () => void;
}

export const AdminPortal: React.FC<AdminPortalProps> = ({
  triageDrawerMode,
  onToggleTriageDrawerMode,
  ...props
}) => {
  const admin = useAdminPortalData(props);
  const {
    setEditingInstrument,
    setInstrumentForm,
    setShowInstrumentModal,
    setRemovingInstrument,
    setDeletingInstrument,
    setDeleteConfirmChecked,
    setAssignModal,
    setCancelReasonModal,
    setNewAdminForm,
    setShowNewAdminModal,
    setUserSearch,
    setActiveTab,
    setFilterQuickTab,
    setReviewFilters,
    setHandoverDefaultMode,
    setHandoverDefaultDate,
    setHandoverDefaultFormat,
    setShowHandoverModal,
    setDashboardSubTab,
    fetchUpcomingReservations,
  } = admin;

  const handleOpenCreateInstrument = React.useCallback(() => {
    setEditingInstrument(null);
    setInstrumentForm({
      name: "",
      alias: "",
      type: DEFAULT_INSTRUMENT_TYPE,
      photoUrl: "",
      description: "",
      outsideFeePerDay: "0",
      bookingMode: "manual",
      visibilityLevel: "public",
      serviceId: null,
      isOutOfService: false,
    });
    setShowInstrumentModal(true);
  }, [setEditingInstrument, setInstrumentForm, setShowInstrumentModal]);

  const handleEditInstrument = React.useCallback(
    (inst: any) => {
      setEditingInstrument(inst);
      setInstrumentForm({
        name: inst.name,
        alias: inst.alias || "",
        type: inst.type,
        photoUrl: inst.photoUrl || inst.photo_url || "",
        description: inst.description || "",
        outsideFeePerDay: String(
          inst.outsideFeePerDay ?? inst.outside_fee_per_day ?? "0",
        ),
        bookingMode: (inst.bookingMode ?? inst.booking_mode) || "manual",
        visibilityLevel:
          (inst.visibilityLevel ?? inst.visibility_level) || "public",
        serviceId: inst.serviceId ?? inst.service_id ?? null,
        isOutOfService: Boolean(inst.isOutOfService ?? inst.is_out_of_service),
      });
      setShowInstrumentModal(true);
    },
    [setEditingInstrument, setInstrumentForm, setShowInstrumentModal],
  );

  const handleRetireInstrument = React.useCallback(
    (inst: any) => setRemovingInstrument(inst),
    [setRemovingInstrument],
  );

  const handleDeleteInstrument = React.useCallback(
    (inst: any) => {
      setDeletingInstrument(inst);
      setDeleteConfirmChecked(false);
    },
    [setDeletingInstrument, setDeleteConfirmChecked],
  );

  const handleOpenAssignModal = React.useCallback(
    (r: any, isSeries?: boolean, isReassign?: boolean) => {
      setAssignModal({ isOpen: true, reservation: r, isSeries, isReassign });
    },
    [setAssignModal],
  );

  const handleOpenCancelModal = React.useCallback(
    (r: any) => {
      setCancelReasonModal({
        isOpen: true,
        ids: [r.id],
        preset: "Instrument in maintenance",
        customText: "",
        submitting: false,
      });
    },
    [setCancelReasonModal],
  );

  const handleOpenCreateAdmin = React.useCallback(() => {
    setNewAdminForm({
      name: "",
      email: "",
      phoneNumber: "",
      password: "",
      isSuperAdmin: false,
      role: "admin",
    });
    setShowNewAdminModal(true);
  }, [setNewAdminForm, setShowNewAdminModal]);

  const handleNavigateToUsersWithSearch = React.useCallback(
    (name: string) => {
      setActiveTab("users");
      setUserSearch(name);
    },
    [setActiveTab, setUserSearch],
  );

  const handleFilterPendingReview = React.useCallback(() => {
    setActiveTab("review");
    setFilterQuickTab("pending");
    setReviewFilters((prev) => ({ ...prev, statuses: ["pending"] }));
  }, [setActiveTab, setFilterQuickTab, setReviewFilters]);

  const handleSelectDashboardSubTab = React.useCallback(
    (sub: "today" | "upcoming") => {
      setActiveTab("dashboard");
      setDashboardSubTab(sub);
      if (sub === "upcoming") fetchUpcomingReservations();
    },
    [setActiveTab, setDashboardSubTab, fetchUpcomingReservations],
  );

  const handleExportHandover = React.useCallback(() => {
    setHandoverDefaultMode("day");
    setHandoverDefaultDate(getTodayDateString());
    setHandoverDefaultFormat("xlsx");
    setShowHandoverModal(true);
  }, [
    setHandoverDefaultMode,
    setHandoverDefaultDate,
    setHandoverDefaultFormat,
    setShowHandoverModal,
  ]);
  const { t, i18n } = useTranslation();

  const translateStatus = (status: string) => t(`common.${status}`, status);

  const activeTabRef = React.useRef<AdminTab>(admin.activeTab);
  const restoringScrollRef = React.useRef(false);
  const mobileQuickStripRef = React.useRef<HTMLDivElement>(null);

  useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (restoringScrollRef.current) return;
      if (!ticking) {
        ticking = true;
        window.requestAnimationFrame(() => {
          ticking = false;
          if (!restoringScrollRef.current) {
            saveTabScroll(activeTabRef.current, window.scrollY);
          }
        });
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    activeTabRef.current = admin.activeTab;
    const targetY = getTabScroll(admin.activeTab);
    restoringScrollRef.current = true;

    let cancelled = false;
    const cancelOnUserScroll = () => {
      cancelled = true;
      restoringScrollRef.current = false;
    };
    window.addEventListener("wheel", cancelOnUserScroll, {
      passive: true,
      once: true,
    });
    window.addEventListener("touchstart", cancelOnUserScroll, {
      passive: true,
      once: true,
    });

    const rafId = window.requestAnimationFrame(() => {
      if (!cancelled) {
        window.scrollTo({ top: targetY, behavior: "auto" });
      }
    });
    const timerId = window.setTimeout(() => {
      if (!cancelled && targetY > 0) {
        window.scrollTo({ top: targetY, behavior: "auto" });
      }
      restoringScrollRef.current = false;
    }, 110);

    // Keep active mobile quick-tab chip scrolled into view
    const strip = mobileQuickStripRef.current;
    const chip = document.getElementById(`mobile-quick-tab-${admin.activeTab}`);
    if (strip && chip) {
      const stripRect = strip.getBoundingClientRect();
      const chipRect = chip.getBoundingClientRect();
      const nextScrollLeft =
        chipRect.left -
        stripRect.left +
        strip.scrollLeft -
        (strip.clientWidth - chipRect.width) / 2;
      strip.scrollTo({ left: nextScrollLeft, behavior: "smooth" });
    }

    return () => {
      cancelled = true;
      restoringScrollRef.current = false;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timerId);
      window.removeEventListener("wheel", cancelOnUserScroll);
      window.removeEventListener("touchstart", cancelOnUserScroll);
    };
  }, [admin.activeTab]);

  const mobileQuickTabs = React.useMemo(() => {
    if (admin.isRoomServant) return [];
    const iconMap: Record<string, React.ComponentType<{ className?: string }>> = {
      dashboard: LayoutDashboard,
      review: CalendarCheck,
      approvals: UserCheck,
      users: Users,
      instruments: Guitar,
    };
    const order: AdminTab[] = [
      "dashboard",
      "review",
      "approvals",
      "users",
      "instruments",
    ];
    return order
      .map((id) => {
        const meta = admin.operationsTabs.find((tab) => tab.id === id);
        if (!meta) return null;
        return {
          id,
          label: meta.label,
          count: meta.count || 0,
          Icon: iconMap[id] || LayoutDashboard,
        };
      })
      .filter(Boolean) as Array<{
      id: AdminTab;
      label: string;
      count: number;
      Icon: React.ComponentType<{ className?: string }>;
    }>;
  }, [admin.isRoomServant, admin.operationsTabs]);

  return (
    <div
      id="admin-portal-root"
      className={`space-y-4 ${
        admin.activeTab === "review" && admin.isSelectionMode
          ? "pb-[calc(12rem+env(safe-area-inset-bottom,0px))] sm:pb-0"
          : ""
      }`}
    >
      {/* Feedback Banner */}
      {admin.feedback && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center justify-between shadow-2xs border transition animate-in fade-in slide-in-from-top-1 duration-150 ${
            admin.feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : admin.feedback.type === "info"
                ? "bg-amber-50 border-amber-200 text-amber-950"
                : "bg-red-50 border-red-200 text-red-900"
          }`}
        >
          <div className="flex items-center gap-2">
            {admin.feedback.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700" />
            ) : admin.feedback.type === "info" ? (
              <Info className="w-4 h-4 text-amber-800" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-red-700" />
            )}
            <span>{admin.feedback.message}</span>
          </div>
          <button
            onClick={() => admin.setFeedback(null)}
            className="text-stone-400 hover:text-stone-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Admin Console Header Card */}
      <div className="bg-white border border-stone-200 rounded-3xl shadow-xs overflow-hidden">
        {/* Row 1 — title + role + export button */}
        <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 bg-stone-900/[0.05] border-b border-stone-300/60">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-800 text-white flex items-center justify-center shrink-0 shadow-2xs">
              <LayoutDashboard className="w-4 h-4" />
            </div>
            <h1 className="text-sm sm:text-base font-bold text-stone-900 leading-tight whitespace-nowrap">
              {admin.isRoomServant
                ? t("admin.roomServantTitle", { defaultValue: "Room Schedule" })
                : admin.isSuperAdmin
                  ? t("admin.consoleTitle")
                  : t("admin.adminTitle")}
            </h1>
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase tracking-wider whitespace-nowrap ${
                admin.isSuperAdmin
                  ? "bg-amber-100 text-amber-900 border border-amber-200"
                  : admin.isRoomServant
                    ? "bg-teal-100 text-teal-900 border border-teal-200"
                    : "bg-stone-100 text-stone-700 border border-stone-200"
              }`}
            >
              {admin.isSuperAdmin
                ? t("common.superAdmin")
                : admin.isRoomServant
                  ? t("common.roomServant", { defaultValue: "Room Servant" })
                  : t("common.admin")}
            </span>
          </div>

          {!admin.isRoomServant && (
            <button
              id="btn-admin-export-handover"
              type="button"
              onClick={() => {
                admin.setHandoverDefaultMode("day");
                admin.setHandoverDefaultDate(getTodayDateString());
                admin.setHandoverDefaultFormat("xlsx");
                admin.setShowHandoverModal(true);
              }}
              className="shrink-0 px-3 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shadow-xs"
              title="Export confirmed bookings handover sheet for key-holder (XLSX or CSV)"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {t("admin.exportHandover")}
              </span>
            </button>
          )}
        </div>

        {/* Row 2 — 5 stat cards (admins/super admins only) */}
        {!admin.isRoomServant && (
          <AdminStatCards
            stats={admin.stats}
            onSelectTab={admin.setActiveTab}
            onSelectDashboardSubTab={(sub) => {
              admin.setActiveTab("dashboard");
              admin.setDashboardSubTab(sub);
              if (sub === "upcoming") admin.fetchUpcomingReservations();
            }}
            onFilterPendingReview={() => {
              admin.setActiveTab("review");
              admin.setFilterQuickTab("pending");
              admin.setReviewFilters((prev) => ({
                ...prev,
                statuses: ["pending"],
              }));
            }}
          />
        )}
      </div>

      {/* Compact mobile horizontal quick-tab strip */}
      {!admin.isRoomServant && mobileQuickTabs.length > 0 && (
        <ScrollFadeStrip
          innerRef={mobileQuickStripRef}
          role="tablist"
          ariaLabel={t("admin.quickTabs", { defaultValue: "Quick navigation" })}
          className="lg:hidden flex items-center gap-1.5 overflow-x-auto scrollbar-none -mx-1 px-1 py-0.5 scroll-smooth"
        >
          {mobileQuickTabs.map(({ id, label, count, Icon }) => {
            const isActive = admin.activeTab === id;
            return (
              <button
                key={id}
                id={`mobile-quick-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => admin.setActiveTab(id)}
                className={`shrink-0 h-8 px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer touch-manipulation active:scale-95 whitespace-nowrap border ${
                  isActive
                    ? "bg-amber-800 text-white border-amber-900 shadow-xs"
                    : "bg-white/95 text-stone-700 border-stone-200 hover:border-amber-300"
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive ? "text-amber-100" : "text-amber-800"
                  }`}
                />
                <span>{label}</span>
                {count > 0 && (
                  <span
                    className={`px-1.5 min-w-[18px] h-[18px] rounded-full text-[10px] font-extrabold inline-flex items-center justify-center tabular-nums leading-none ${
                      isActive
                        ? "bg-amber-100 text-amber-950"
                        : "bg-amber-100 text-amber-900 border border-amber-200"
                    }`}
                  >
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </button>
            );
          })}
        </ScrollFadeStrip>
      )}

      {/* Content Area for active tab */}
      <main className="flex-1 min-w-0 space-y-4">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-[11px] px-1">
          {!admin.isRoomServant && admin.activeTab !== "dashboard" ? (
            <button
              type="button"
              onClick={() => admin.setActiveTab("dashboard")}
              title={t("admin.tabs.dashboard", { defaultValue: "Dashboard" })}
              className="font-bold uppercase tracking-wider text-stone-200/85 hover:text-white hover:underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/60 transition"
            >
              {admin.isSuperAdmin
                ? t("common.superAdmin")
                : t("common.admin")}
            </button>
          ) : (
            <span className="font-bold uppercase tracking-wider text-stone-200/80">
              {admin.isSuperAdmin
                ? t("common.superAdmin")
                : admin.isRoomServant
                  ? t("common.roomServant", { defaultValue: "Room Servant" })
                  : t("common.admin")}
            </span>
          )}
          <span className="text-white/40">/</span>
          <span className="font-bold text-white drop-shadow-xs">
            {admin.activeTabTitle}
          </span>
        </div>

        <div key={admin.activeTab} className="tab-panel-transition space-y-4">
          {(admin.activeTab === "dashboard" || admin.isRoomServant) && (
            <DashboardTab
            dashboardSubTab={admin.dashboardSubTab}
            setDashboardSubTab={admin.setDashboardSubTab}
            showDashboardFilters={admin.showDashboardFilters}
            setShowDashboardFilters={admin.setShowDashboardFilters}
            dashboardFilters={admin.dashboardFilters}
            setDashboardFilters={admin.setDashboardFilters}
            dashboardFilterOptions={admin.dashboardFilterOptions}
            getRowOwnerName={admin.getRowOwnerName}
            isAr={admin.isAr}
            translateStatus={translateStatus}
            loadingTodaysReservations={admin.loadingTodaysReservations}
            todaysReservations={admin.todaysReservations}
            loadingUpcomingReservations={admin.loadingUpcomingReservations}
            upcomingReservations={admin.upcomingReservations}
            loadingPastReservations={admin.loadingPastReservations}
            pastReservations={admin.pastReservations}
            filterDashboardReservations={admin.filterDashboardReservations}
            onOpenReservationDetail={props.onOpenReservationDetail}
            onViewInCalendar={props.onViewInCalendar}
            isReservationAdminBooked={admin.isReservationAdminBooked}
            getAdminDisplayName={admin.getAdminDisplayName}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "review" && (
          <ReviewTab
            reservations={admin.filteredReviewReservations}
            loadingReservations={admin.loadingReservations}
            filterQuickTab={admin.filterQuickTab}
            setFilterQuickTab={admin.setFilterQuickTab}
            reviewFilters={admin.reviewFilters}
            setReviewFilters={admin.setReviewFilters}
            showReviewFilters={admin.showReviewFilters}
            setShowReviewFilters={admin.setShowReviewFilters}
            reviewFilterOptions={admin.reviewFilterOptions}
            getRowOwnerName={admin.getRowOwnerName}
            isAr={admin.isAr}
            stats={admin.stats}
            isSelectionMode={admin.isSelectionMode}
            enterSelectionMode={admin.enterSelectionMode}
            exitSelectionMode={admin.exitSelectionMode}
            selectedReservationIds={admin.selectedReservationIds}
            setSelectedReservationIds={admin.setSelectedReservationIds}
            handleTriggerBulkCancel={admin.handleTriggerBulkCancel}
            handleTriggerBulkDelete={admin.handleTriggerBulkDelete}
            isSuperAdmin={Boolean(admin.isSuperAdmin)}
            translateStatus={translateStatus}
            openUserProfile={admin.openUserProfile}
            onOpenReservationDetail={props.onOpenReservationDetail}
            onViewInCalendar={props.onViewInCalendar}
            handleApprove={admin.handleApprove}
            handleApproveSeries={admin.handleApproveSeries}
            openRejectModal={admin.openRejectModal}
            handleMarkNoShow={admin.handleMarkNoShow}
            handleUnmarkNoShow={admin.handleUnmarkNoShow}
            noShowWindowNow={admin.noShowWindowNow}
            isReservationAdminBooked={admin.isReservationAdminBooked}
            getAdminDisplayName={admin.getAdminDisplayName}
            openCancelModal={(r) => {
              admin.setCancelReasonModal({
                isOpen: true,
                ids: [r.id],
                preset: "Instrument in maintenance",
                customText: "",
                submitting: false,
              });
            }}
            expandedSeriesIds={admin.expandedSeriesIds}
            setExpandedSeriesIds={admin.setExpandedSeriesIds}
            openAssignModal={(r, isSeries, isReassign) =>
              admin.setAssignModal({
                isOpen: true,
                reservation: r,
                isSeries,
                isReassign,
              })
            }
            triageDrawerMode={triageDrawerMode}
            onToggleTriageDrawerMode={onToggleTriageDrawerMode}
            onRefreshAfterBulk={() => {
              admin.fetchReservations();
              admin.refreshAllStats();
            }}
            onShowNotice={admin.showNotice}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "approvals" && (
          <ApprovalsTab
            approvalsList={admin.approvalsList}
            loadingApprovals={admin.loadingApprovals}
            approvalCounts={admin.approvalCounts}
            approvalFilterStatus={admin.approvalFilterStatus}
            setApprovalFilterStatus={admin.setApprovalFilterStatus}
            approvalSearch={admin.approvalSearch}
            setApprovalSearch={admin.setApprovalSearch}
            approvalActionId={admin.approvalActionId}
            fetchApprovals={admin.fetchApprovals}
            openUserProfile={admin.openUserProfile}
            handleApproveRegistration={admin.handleApproveRegistration}
            triggerRejectUser={admin.triggerRejectUser}
            triggerDeleteUserPermanently={admin.triggerDeleteUserPermanently}
            onNavigateToUsersWithSearch={(name) => {
              admin.setActiveTab("users");
              admin.setUserSearch(name);
            }}
            onShowNotice={admin.showNotice}
            onRefreshStats={admin.refreshAllStats}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "instruments" && (
          <InstrumentsTab
            instrumentsList={admin.instrumentsList}
            loadingInstruments={admin.loadingInstruments}
            onOpenCreateInstrument={handleOpenCreateInstrument}
            onEditInstrument={handleEditInstrument}
            onRetireInstrument={handleRetireInstrument}
            onDeleteInstrument={handleDeleteInstrument}
            onRestoreInstrument={admin.handleRestoreInstrument}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "issue_reports" && (
          <IssueReportsTab
            onOpenReservationDetail={props.onOpenReservationDetail}
            onOpenUserProfile={admin.openUserProfile}
            onInspectInstrumentImpact={(inst) =>
              admin.handlePreviewOutOfServiceImpact(inst, null, true)
            }
            onStatsChanged={admin.refreshAllStats}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "services" && (
          <ServicesTab
            onOpenUserProfile={admin.openUserProfile}
            onServiceUpdated={() => {
              admin.fetchInstruments();
              admin.fetchUsers();
              admin.refreshAllStats();
            }}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "users" && (
          <UsersTab
            usersList={admin.usersList}
            loadingUsers={admin.loadingUsers}
            userSearch={admin.userSearch}
            setUserSearch={admin.setUserSearch}
            openUserProfile={admin.openUserProfile}
            handleApproveRegistration={admin.handleApproveRegistration}
            triggerRejectUser={admin.triggerRejectUser}
            setBookOnBehalfUser={admin.setBookOnBehalfUser}
            isSuperAdmin={Boolean(admin.isSuperAdmin)}
            onPromoteUser={admin.handleOpenPromoteModal}
            onRefreshAfterBulk={() => {
              admin.fetchUsers();
              admin.refreshAllStats();
            }}
            onShowNotice={admin.showNotice}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "messaging" && (
          <MessagingTab
            conversations={admin.conversations}
            loadingConversations={admin.loadingConversations}
            activeConversationMessages={admin.activeConversationMessages}
            loadingConversationMessages={admin.loadingConversationMessages}
            unreadMessageCount={admin.unreadMessageCount}
            conversationFilter={admin.conversationFilter}
            setConversationFilter={admin.setConversationFilter}
            selectConversation={admin.selectConversation}
            sendChatMessage={admin.sendChatMessage}
            onRefreshConversations={admin.fetchConversations}
            onOpenReservationDetail={props.onOpenReservationDetail}
            onOpenUserProfile={admin.openUserProfile}
            reservations={admin.reservations}
            messagingReservations={admin.messagingReservations}
            loadingMessagingReservations={admin.loadingMessagingReservations}
            msgReservationSearch={admin.msgReservationSearch}
            setMsgReservationSearch={admin.setMsgReservationSearch}
            fetchMessagingReservations={admin.fetchMessagingReservations}
            selectedMsgReservation={admin.selectedMsgReservation}
            setSelectedMsgReservation={admin.setSelectedMsgReservation}
            messageText={admin.messageText}
            setMessageText={admin.setMessageText}
            handleSendMessage={admin.handleSendMessage}
            sendingMessage={admin.sendingMessage}
          />
        )}

        {!admin.isRoomServant && admin.activeTab === "analytics" && (
          <AnalyticsTab />
        )}

        {!admin.isRoomServant &&
          admin.activeTab === "admin_accounts" &&
          admin.isSuperAdmin && (
            <AdminAccountsTab
              adminAccountsList={admin.adminAccountsList}
              loadingAdmins={admin.loadingAdmins}
              currentProfile={admin.profile}
              onOpenUserProfile={admin.openUserProfile}
              onOpenCreateAdminModal={() => {
                admin.setNewAdminForm({
                  name: "",
                  email: "",
                  phoneNumber: "",
                  password: "",
                  isSuperAdmin: false,
                  role: "admin",
                });
                admin.setShowNewAdminModal(true);
              }}
              onChangeRole={(adminId, adminName, isSuperAdmin, role) => {
                admin.handleOpenPromoteModal(
                  adminId,
                  adminName,
                  false,
                  true,
                  isSuperAdmin,
                  role === "room_servant",
                );
              }}
              onRemoveAdmin={admin.handleRemoveAdmin}
            />
          )}

        {!admin.isRoomServant &&
          admin.activeTab === "trusted_status" &&
          admin.isSuperAdmin && (
            <TrustedStatusTab
              trustedAuditLogs={admin.trustedAuditLogs}
              musicianAuditLogs={admin.musicianAuditLogs}
              serviceAuditLogs={admin.serviceAuditLogs}
              loadingAuditLogs={admin.loadingAuditLogs}
            />
          )}

        {!admin.isRoomServant &&
          admin.activeTab === "hard_limits" &&
          admin.isSuperAdmin && (
            <HardLimitsTab
              hardLimitsState={admin.hardLimitsState}
              setHardLimitsState={admin.setHardLimitsState}
              loadingLimits={admin.loadingLimits}
              savingLimits={admin.savingLimits}
              onSave={admin.handleSaveHardLimits}
            />
          )}

        {!admin.isRoomServant &&
          admin.activeTab === "payment_settings" &&
          admin.isSuperAdmin && (
            <PaymentSettingsTab
              paymentSettingsState={admin.paymentSettingsState}
              setPaymentSettingsState={admin.setPaymentSettingsState}
              savingPayment={admin.savingPayment}
              onSave={admin.handleSavePaymentSettings}
            />
          )}

        {!admin.isRoomServant &&
          (admin.activeTab === "notification_settings" ||
            admin.activeTab === "push_notifications") && (
            <NotificationSettingsTab
              isSuperAdmin={Boolean(admin.isSuperAdmin)}
              adminDeviceSubscribed={admin.adminDeviceSubscribed}
              savingPushPrefs={admin.savingPushPrefs}
              loadingPushPrefs={admin.loadingPushPrefs}
              testPushSending={admin.testPushSending}
              testPushStatus={admin.testPushStatus}
              adminPushPrefs={admin.adminPushPrefs}
              notificationSettingsState={admin.notificationSettingsState}
              savingNotificationSettings={admin.savingNotificationSettings}
              onSubscribeDevice={admin.handleAdminSubscribeDevice}
              onTestPush={admin.handleAdminTestPush}
              onTogglePushPref={admin.handleTogglePushPref}
              onToggleEmailSetting={admin.handleToggleEmailNotificationSetting}
            />
          )}

        {!admin.isRoomServant && admin.activeTab === "door_passcodes" && (
          <DoorPasscodesTab
            sessionToken={admin.sessionToken}
            onRequestConfirm={admin.setConfirmModal}
            onOpenReservationDetail={props.onOpenReservationDetail}
          />
        )}
        </div>
      </main>

      {/* Admin Modals Host */}
      <AdminModalsHost
        admin={admin}
        onOpenReservationDetail={props.onOpenReservationDetail}
      />

      <BackToTopButton
        targetId="admin-portal-root"
        positionClass={
          admin.activeTab === "review" && admin.isSelectionMode
            ? "bottom-[calc(var(--mobile-bottom-nav-height,0px)+4.5rem)] sm:bottom-[calc(var(--mobile-bottom-nav-height,0px)+0.75rem)] lg:bottom-6 end-4"
            : "bottom-[calc(var(--mobile-bottom-nav-height,0px)+0.75rem)] lg:bottom-6 end-4"
        }
      />
    </div>
  );
};
