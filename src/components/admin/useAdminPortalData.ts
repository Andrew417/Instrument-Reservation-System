import React, { useState, useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext.tsx";
import {
  readNavParams,
  updateNavParams,
  type NavAdminTab,
} from "../../lib/url-nav";
import { useSessionState } from "../../hooks/useSessionState";
import {
  getTodayDateString,
  formatHhmmTo12Hour,
  addDaysToDateString,
  formatDisplayDate,
  isNoShowWindowOpen,
} from "../../lib/date-utils";
import { REJECTION_REASON_PRESETS } from "../../constants/reservationPresets.ts";
import { DEFAULT_INSTRUMENT_TYPE } from "../../constants/instruments";
import {
  buildHardLimitsPayload,
  normalizeHardLimitsState,
} from "../../lib/hard-limits";
import { HandoverExportFormat } from "../../lib/handover-export";
import {
  EMPTY_FILTER_STATE,
  matchesFilters,
  type ReservationFilterState,
} from "../ReservationFiltersPopover";
import {
  getCurrentSubscription,
  subscribeToPush,
  sendTestNotification,
} from "../../lib/push-client";
import { adminFetch as baseAdminFetch } from "../../lib/auth-helpers";
import type { AdminPushPreferences } from "./NotificationSettingsTab";
import type {
  AffectedReservation,
  OutOfServiceImpactState,
} from "./OutOfServiceImpactModal";

export type AdminTab =
  | "dashboard"
  | "review"
  | "approvals"
  | "instruments"
  | "issue_reports"
  | "services"
  | "users"
  | "analytics"
  | "messaging"
  | "push_notifications"
  | "admin_accounts"
  | "trusted_status"
  | "hard_limits"
  | "payment_settings"
  | "notification_settings"
  | "door_passcodes";

export interface UseAdminPortalDataProps {
  onBackToMemberView?: () => void;
  onOpenReservationDetail?: (
    reservationId: string,
    initialTab?: "details" | "chat",
    orderedIds?: string[],
  ) => void;
  onEditReservation?: (res: any) => void;
  onInstrumentsChanged?: () => void;
  onOpenUserProfile?: (userId: string, orderedIds?: string[]) => void;
  onViewInCalendar?: (date: string) => void;
  initialTab?: AdminTab;
  initialReservationId?: string | null;
}

export const ADMIN_TABS_EVENT = "admin-tabs:update";

export function useAdminPortalData({
  onOpenReservationDetail,
  onInstrumentsChanged,
  onOpenUserProfile,
  initialTab,
  initialReservationId,
}: UseAdminPortalDataProps) {
  const { profile, sessionToken } = useAuth();
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === "ar";
  const isRTL = isAr;
  const isSuperAdmin = profile?.role === "super_admin" || profile?.isSuperAdmin;
  const isRoomServant = profile?.role === "room_servant";

  const [internalSelectedUserId, setInternalSelectedUserId] = useState<
    string | null
  >(null);
  const [internalSelectedEntityType, setInternalSelectedEntityType] = useState<
    "user" | "admin"
  >("user");
  const [userNavList, setUserNavList] = useState<string[]>([]);

  const openUserProfile = (
    userId: string,
    entityType: "user" | "admin" = "user",
    orderedUserIds?: string[],
  ) => {
    setUserNavList(orderedUserIds ?? []);
    if (onOpenUserProfile) {
      onOpenUserProfile(userId, orderedUserIds);
    } else {
      setInternalSelectedEntityType(entityType);
      setInternalSelectedUserId(userId);
      updateNavParams({ userId }, "push");
    }
  };

  const navigateInternalUser = (userId: string) => {
    setInternalSelectedUserId(userId);
    updateNavParams({ userId }, "replace");
  };

  const closeInternalUserProfile = () => {
    setInternalSelectedUserId(null);
    updateNavParams({ userId: null }, "push");
  };

  const [activeTab, setActiveTabState] = useState<AdminTab>(
    isRoomServant ? "dashboard" : initialTab || "dashboard",
  );

  const setActiveTab = React.useCallback(
    (nextTab: AdminTab, opts?: { fromPopState?: boolean; replaceUrl?: boolean }) => {
      const resolvedTab: AdminTab = isRoomServant ? "dashboard" : nextTab;
      setActiveTabState(resolvedTab);
      if (!opts?.fromPopState) {
        updateNavParams(
          { view: "admin_portal", adminTab: resolvedTab as NavAdminTab },
          opts?.replaceUrl ? "replace" : "push",
        );
      }
    },
    [isRoomServant],
  );

  useEffect(() => {
    if (isRoomServant) {
      setActiveTabState("dashboard");
    } else if (initialTab) {
      setActiveTabState(initialTab);
    }
  }, [initialTab, isRoomServant]);

  useEffect(() => {
    const onPopState = () => {
      const p = readNavParams();
      if (!p.userId && internalSelectedUserId) {
        setInternalSelectedUserId(null);
      }
      if (p.view === "admin_portal" && p.adminTab && !isRoomServant) {
        setActiveTabState(p.adminTab as AdminTab);
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [internalSelectedUserId, isRoomServant]);

  useEffect(() => {
    if (isRoomServant && activeTab !== "dashboard") {
      setActiveTab("dashboard");
      return;
    }
    const superAdminOnlyTabs: AdminTab[] = [
      "admin_accounts",
      "trusted_status",
      "hard_limits",
      "payment_settings",
    ];
    if (!isSuperAdmin && superAdminOnlyTabs.includes(activeTab)) {
      setActiveTab("dashboard");
    }
  }, [activeTab, isSuperAdmin, isRoomServant]);

  const [stats, setStats] = useState<{
    totalInstruments: number;
    pendingRequests: number;
    todayReservations: number;
    activeUsers: number;
    pendingUserApprovals?: number;
    upcomingApprovedCount?: number;
    openIssueReports?: number;
  }>({
    totalInstruments: 0,
    pendingRequests: 0,
    todayReservations: 0,
    activeUsers: 0,
    pendingUserApprovals: 0,
    upcomingApprovedCount: 0,
    openIssueReports: 0,
  });

  const [reservations, setReservations] = useState<any[]>([]);
  const [loadingReservations, setLoadingReservations] =
    useState<boolean>(false);
  const [noShowWindowNow, setNoShowWindowNow] = useState(() => Date.now());
  const [todaysReservations, setTodaysReservations] = useState<any[]>([]);
  const [loadingTodaysReservations, setLoadingTodaysReservations] =
    useState<boolean>(false);
  const [dashboardSubTab, setDashboardSubTab] = useSessionState<
    "today" | "upcoming" | "past"
  >("admin.state.dashboardSubTab", "today");
  const [upcomingReservations, setUpcomingReservations] = useState<any[]>([]);
  const [loadingUpcomingReservations, setLoadingUpcomingReservations] =
    useState<boolean>(false);
  const [pastReservations, setPastReservations] = useState<any[]>([]);
  const [loadingPastReservations, setLoadingPastReservations] =
    useState<boolean>(false);
  const [showDashboardFilters, setShowDashboardFilters] =
    useState<boolean>(false);
  const [showReviewFilters, setShowReviewFilters] = useState<boolean>(false);

  const [dashboardFilters, setDashboardFilters] =
    useSessionState<ReservationFilterState>("admin.state.dashboardFilters", {
      ...EMPTY_FILTER_STATE,
    });
  const [reviewFilters, setReviewFilters] =
    useSessionState<ReservationFilterState>("admin.state.reviewFilters", {
      ...EMPTY_FILTER_STATE,
    });

  const [filterQuickTab, setFilterQuickTab] = useSessionState<
    "all" | "today" | "pending"
  >("admin.state.filterQuickTab", "all");

  const [adminAccountsList, setAdminAccountsList] = useState<any[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState<boolean>(false);

  const getAdminDisplayName = (r: any): string => {
    if (
      r?.admin_name &&
      typeof r.admin_name === "string" &&
      r.admin_name.trim()
    ) {
      return r.admin_name.trim();
    }
    if (r?.admin_id) {
      const match = adminAccountsList.find((a) => a.id === r.admin_id);
      if (match?.name) return match.name;
    }
    if (profile?.name) return profile.name;
    return "Admin";
  };

  const isReservationAdminBooked = (r: any): boolean => {
    if (!r) return false;
    if (r.booked_by_admin || r.bookedByAdmin) return true;
    if (!r.user_id) return true;
    if (!r.user_name) return true;
    const lowerName =
      typeof r.user_name === "string" ? r.user_name.trim().toLowerCase() : "";
    if (lowerName === "unknown" || lowerName === "member") {
      return true;
    }
    return false;
  };

  const getRowOwnerName = (r: any): string => {
    if (!r) return "";
    if (isReservationAdminBooked(r)) return getAdminDisplayName(r);
    return r.user_name || r.userName || "Member";
  };

  const dashboardFilterOptions = useMemo(() => {
    const source = [
      ...todaysReservations,
      ...upcomingReservations,
      ...pastReservations,
    ];
    const unique = (key: string) =>
      Array.from(
        new Set(
          source
            .map((reservation) => reservation[key])
            .filter((value): value is string => Boolean(value)),
        ),
      ).sort((a, b) => a.localeCompare(b));

    const userNames = Array.from(
      new Set(
        source
          .map((r) => getRowOwnerName(r))
          .filter((value): value is string => Boolean(value)),
      ),
    ).sort((a, b) => a.localeCompare(b));

    return {
      users: userNames,
      instruments: unique("instrument_name"),
      categories: unique("instrument_type"),
      statuses: unique("status"),
    };
  }, [
    todaysReservations,
    upcomingReservations,
    pastReservations,
    getRowOwnerName,
  ]);

  const reviewFilterOptions = useMemo(() => {
    const unique = (key: string) =>
      Array.from(
        new Set(
          reservations
            .map((reservation) => reservation[key])
            .filter((value): value is string => Boolean(value)),
        ),
      ).sort((a, b) => a.localeCompare(b));
    const users = Array.from(
      new Set(
        reservations
          .map((r) => getRowOwnerName(r))
          .filter((value): value is string => Boolean(value)),
      ),
    ).sort((a, b) => a.localeCompare(b));

    return {
      users,
      instruments: unique("instrument_name"),
      categories: unique("instrument_type"),
      statuses: unique("status"),
    };
  }, [reservations, getRowOwnerName]);

  const filterDashboardReservations = (rows: any[]) =>
    rows.filter((r) => matchesFilters(r, dashboardFilters, getRowOwnerName));

  const filteredReviewReservations = useMemo(
    () =>
      reservations.filter((r) =>
        matchesFilters(r, reviewFilters, getRowOwnerName),
      ),
    [reservations, reviewFilters, getRowOwnerName],
  );

  const clearDashboardFilters = () =>
    setDashboardFilters({ ...EMPTY_FILTER_STATE });
  const clearReviewFilters = () => setReviewFilters({ ...EMPTY_FILTER_STATE });

  const [showHandoverModal, setShowHandoverModal] = useState<boolean>(false);
  const [handoverDefaultDate, setHandoverDefaultDate] =
    useState<string>(getTodayDateString());
  const [handoverDefaultMode, setHandoverDefaultMode] = useState<
    "day" | "week"
  >("day");
  const [handoverDefaultFormat, setHandoverDefaultFormat] =
    useState<HandoverExportFormat>("xlsx");

  const [instrumentsList, setInstrumentsList] = useState<any[]>([]);
  const [loadingInstruments, setLoadingInstruments] = useState<boolean>(false);
  const [showInstrumentModal, setShowInstrumentModal] =
    useState<boolean>(false);
  const [editingInstrument, setEditingInstrument] = useState<any | null>(null);
  const [instrumentForm, setInstrumentForm] = useState({
    name: "",
    alias: "",
    type: DEFAULT_INSTRUMENT_TYPE,
    photoUrl: "",
    description: "",
    outsideFeePerDay: "0.00",
    bookingMode: "instant" as "instant" | "manual",
    visibilityLevel: "public" as
      | "public"
      | "musician"
      | "room_stock"
      | "service",
    serviceId: null as string | null,
    isOutOfService: false,
  });
  const [removingInstrument, setRemovingInstrument] = useState<any | null>(
    null,
  );
  const [removeConfirmForce, setRemoveConfirmForce] = useState<boolean>(false);
  const [deletingInstrument, setDeletingInstrument] = useState<any | null>(
    null,
  );
  const [deleteConfirmChecked, setDeleteConfirmChecked] =
    useState<boolean>(false);
  const [isDeletingInstrument, setIsDeletingInstrument] =
    useState<boolean>(false);
  const [outOfServiceImpact, setOutOfServiceImpact] =
    useState<OutOfServiceImpactState | null>(null);

  const [usersList, setUsersList] = useState<any[]>([]);
  const [loadingUsers, setLoadingUsers] = useState<boolean>(false);
  const [userSearch, setUserSearch] = useSessionState<string>(
    "admin.state.userSearch",
    "",
  );
  const [userFilterStatus, setUserFilterStatus] = useState<
    "all" | "active" | "deactivated"
  >("all");
  const [bookOnBehalfUser, setBookOnBehalfUser] = useState<any | null>(null);

  const [approvalsList, setApprovalsList] = useState<any[]>([]);
  const [loadingApprovals, setLoadingApprovals] = useState<boolean>(false);
  const [approvalSearch, setApprovalSearch] = useSessionState<string>(
    "admin.state.approvalSearch",
    "",
  );
  const [approvalFilterStatus, setApprovalFilterStatus] = useSessionState<
    "pending" | "approved" | "rejected" | "all"
  >("admin.state.approvalFilterStatus", "pending");
  const [approvalActionId, setApprovalActionId] = useState<string | null>(null);

  const approvalCounts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    approvalsList.forEach((user) => {
      const status =
        user.approvalStatus || (user.isActive ? "approved" : "pending");
      if (status === "pending") pending++;
      else if (status === "approved") approved++;
      else if (status === "rejected") rejected++;
    });
    return { pending, approved, rejected, total: approvalsList.length };
  }, [approvalsList]);

  const [trustedAuditLogs, setTrustedAuditLogs] = useState<any[]>([]);
  const [musicianAuditLogs, setMusicianAuditLogs] = useState<any[]>([]);
  const [serviceAuditLogs, setServiceAuditLogs] = useState<any[]>([]);
  const [loadingAuditLogs, setLoadingAuditLogs] = useState<boolean>(false);

  const [messagingReservations, setMessagingReservations] = useState<any[]>([]);
  const [loadingMessagingReservations, setLoadingMessagingReservations] =
    useState<boolean>(false);
  const [selectedMsgReservation, setSelectedMsgReservation] = useState<
    any | null
  >(null);
  const [messageText, setMessageText] = useState("");
  const [sendingMessage, setSendingMessage] = useState(false);
  const [msgReservationSearch, setMsgReservationSearch] = useState("");

  // Enhanced Admin Messaging states
  const [conversations, setConversations] = useState<any[]>([]);
  const [loadingConversations, setLoadingConversations] =
    useState<boolean>(false);
  const [activeConversationMessages, setActiveConversationMessages] = useState<
    any[]
  >([]);
  const [loadingConversationMessages, setLoadingConversationMessages] =
    useState<boolean>(false);
  const [unreadMessageCount, setUnreadMessageCount] = useState<number>(0);
  const [conversationFilter, setConversationFilter] = useState<
    "all" | "unread" | "active" | "closed" | "has_messages"
  >("all");

  const [hardLimitsState, setHardLimitsState] = useState(() =>
    normalizeHardLimitsState(null),
  );
  const [loadingLimits, setLoadingLimits] = useState<boolean>(false);
  const [savingLimits, setSavingLimits] = useState<boolean>(false);

  const [notificationSettingsState, setNotificationSettingsState] = useState({
    muteAccountApprovalEmails: false,
    muteReservationRequestEmails: false,
  });
  const [savingNotificationSettings, setSavingNotificationSettings] =
    useState<boolean>(false);

  const [paymentSettingsState, setPaymentSettingsState] = useState({
    instapayNumber: "",
    instapayLink: "",
  });
  const [savingPayment, setSavingPayment] = useState<boolean>(false);

  const [adminPushPrefs, setAdminPushPrefs] = useState<AdminPushPreferences>({
    notifyNewRequests: true,
    notifyNewRegistrations: true,
    notifyMemberMessages: true,
  });
  const [loadingPushPrefs, setLoadingPushPrefs] = useState<boolean>(false);
  const [savingPushPrefs, setSavingPushPrefs] = useState<boolean>(false);
  const [adminDeviceSubscribed, setAdminDeviceSubscribed] =
    useState<boolean>(false);
  const [testPushSending, setTestPushSending] = useState<boolean>(false);
  const [testPushStatus, setTestPushStatus] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    type: "success" | "error" | "info";
    message: string;
  } | null>(null);

  const [rejectModal, setRejectModal] = useState<{
    isOpen: boolean;
    reservationId?: string;
    seriesId?: string | null;
    instrumentName: string;
    memberName: string;
    dateFormatted: string;
    timeFormatted: string;
    isSeriesReject: boolean;
    reason: string;
    submitting: boolean;
  } | null>(null);

  const [cancelReasonModal, setCancelReasonModal] = useState<{
    isOpen: boolean;
    ids: string[];
    preset: string;
    customText: string;
    submitting: boolean;
  } | null>(null);

  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    confirmLabel: string;
    isDestructive?: boolean;
    onConfirm: () => Promise<void> | void;
  } | null>(null);

  const [showNewAdminModal, setShowNewAdminModal] = useState(false);
  const [newAdminForm, setNewAdminForm] = useState({
    name: "",
    email: "",
    phoneNumber: "",
    password: "",
    isSuperAdmin: false,
    role: "admin" as "admin" | "room_servant" | "super_admin",
  });

  const [promoteModal, setPromoteModal] = useState<{
    isOpen: boolean;
    userId: string;
    userName: string;
    role: "user" | "musician" | "room_servant" | "admin" | "super_admin";
    isMusician?: boolean;
    isCurrentlyAdmin?: boolean;
    isCurrentlySuperAdmin?: boolean;
    isCurrentlyRoomServant?: boolean;
  } | null>(null);

  const [assignModal, setAssignModal] = useState<{
    isOpen: boolean;
    reservation: any | null;
    isSeries?: boolean;
    isReassign?: boolean;
  } | null>(null);

  const [isSelectionMode, setIsSelectionMode] = useState<boolean>(false);
  const [selectedReservationIds, setSelectedReservationIds] = useState<
    string[]
  >([]);
  const [expandedSeriesIds, setExpandedSeriesIds] = useState<string[]>([]);

  const firstLoadRef = useRef(true);

  const showNotice = (
    message: string,
    type: "success" | "error" | "info" = "success",
  ) => {
    setFeedback({ type, message });
    setTimeout(() => setFeedback(null), 5000);
  };

  const adminFetch = (endpoint: string, options: RequestInit = {}) =>
    baseAdminFetch(endpoint, options, sessionToken);

  const refreshAllStats = () => {
    if (!isRoomServant) {
      fetchStats();
    }
    if (activeTab === "dashboard") {
      fetchTodaysReservations();
      fetchUpcomingReservations();
      if (dashboardSubTab === "past") {
        fetchPastReservations();
      }
    }
  };

  const fetchStats = async () => {
    try {
      const res = await adminFetch("/dashboard-stats");
      const data = await res.json();
      if (!res.ok || !data.success || !data.stats) {
        throw new Error(data.error || "Failed to load dashboard statistics");
      }
      setStats((prev) => ({ ...prev, ...data.stats }));
    } catch (err: any) {
      showNotice(
        err.message || "Failed to load dashboard statistics",
        "error",
      );
    }
  };

  const fetchReservations = async () => {
    setLoadingReservations(true);
    try {
      const params = new URLSearchParams();
      params.append("sort", "created");
      if (filterQuickTab !== "all") params.append("quickTab", filterQuickTab);
      if (reviewFilters.statuses.length === 1) {
        params.append("status", reviewFilters.statuses[0]);
      }
      const res = await adminFetch(`/reservations?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setReservations(data.reservations || []);
      }
    } catch {
      showNotice("Failed to load reservations", "error");
    } finally {
      setLoadingReservations(false);
    }
  };

  const fetchTodaysReservations = async () => {
    setLoadingTodaysReservations(true);
    try {
      const res = await adminFetch("/reservations?quickTab=today");
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load today's schedule");
      }
      setTodaysReservations(data.reservations || []);
    } catch (err: any) {
      showNotice(err.message || "Failed to load today's schedule", "error");
    } finally {
      setLoadingTodaysReservations(false);
    }
  };

  const fetchUpcomingReservations = async () => {
    setLoadingUpcomingReservations(true);
    try {
      const res = await adminFetch(
        "/reservations?status=approved&upcoming=true",
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load upcoming schedule");
      }
      const now = Date.now();
      const upcoming = (data.reservations || []).filter((r: any) => {
        const start = new Date(r.start_time || r.startTime).getTime();
        return !isNaN(start) && start > now;
      });
      setUpcomingReservations(upcoming);
      setStats((prev) => ({ ...prev, upcomingApprovedCount: upcoming.length }));
    } catch (err: any) {
      showNotice(err.message || "Failed to load upcoming schedule", "error");
    } finally {
      setLoadingUpcomingReservations(false);
    }
  };

  const fetchPastReservations = async () => {
    setLoadingPastReservations(true);
    try {
      const res = await adminFetch("/reservations?past=true");
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to load past schedule");
      }
      setPastReservations(data.reservations || []);
    } catch (err: any) {
      showNotice(err.message || "Failed to load past schedule", "error");
    } finally {
      setLoadingPastReservations(false);
    }
  };

  const fetchInstruments = async () => {
    setLoadingInstruments(true);
    try {
      const res = await adminFetch("/instruments?includeRemoved=true");
      const data = await res.json();
      if (data.success) {
        setInstrumentsList(data.instruments || []);
      }
    } catch {
      showNotice("Failed to load instruments", "error");
    } finally {
      setLoadingInstruments(false);
    }
  };

  const fetchUsers = async () => {
    setLoadingUsers(true);
    try {
      const params = new URLSearchParams();
      if (userFilterStatus !== "all") params.append("status", userFilterStatus);
      if (userSearch.trim()) params.append("search", userSearch.trim());
      const res = await adminFetch(`/users?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setUsersList(data.users || []);
        if (data.activeUsersCount !== undefined) {
          setStats((prev) => ({ ...prev, activeUsers: data.activeUsersCount }));
        }
      }
    } catch {
      showNotice("Failed to load users", "error");
    } finally {
      setLoadingUsers(false);
    }
  };

  const fetchApprovals = async (
    filter: "pending" | "approved" | "rejected" | "all" = approvalFilterStatus,
  ) => {
    setLoadingApprovals(true);
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.append("status", filter);
      if (approvalSearch.trim()) params.append("search", approvalSearch.trim());
      const res = await adminFetch(`/approvals?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        setApprovalsList(data.approvals || []);
        if (data.pendingCount !== undefined) {
          setStats((prev) => ({
            ...prev,
            pendingUserApprovals: data.pendingCount,
          }));
        }
      }
    } catch {
      showNotice("Failed to load approvals", "error");
    } finally {
      setLoadingApprovals(false);
    }
  };

  const fetchAdmins = async () => {
    setLoadingAdmins(true);
    try {
      const res = await adminFetch("/admins");
      const data = await res.json();
      if (data.success) {
        setAdminAccountsList(data.admins || []);
      }
    } catch {
      showNotice("Failed to load admin accounts", "error");
    } finally {
      setLoadingAdmins(false);
    }
  };

  const fetchAuditLogs = async () => {
    setLoadingAuditLogs(true);
    try {
      const [trustedRes, musicianRes, serviceRes] = await Promise.all([
        adminFetch("/trusted-audit-logs"),
        adminFetch("/musician-audit-logs"),
        adminFetch("/service-audit-logs"),
      ]);
      const [trustedData, musicianData, serviceData] = await Promise.all([
        trustedRes.json(),
        musicianRes.json(),
        serviceRes.json(),
      ]);
      if (trustedData.success) {
        setTrustedAuditLogs(trustedData.auditLogs || trustedData.logs || []);
      }
      if (musicianData.success) {
        setMusicianAuditLogs(musicianData.auditLogs || musicianData.logs || []);
      }
      if (serviceData.success) {
        setServiceAuditLogs(serviceData.auditLogs || serviceData.logs || []);
      }
    } catch {
      showNotice("Failed to load audit logs", "error");
    } finally {
      setLoadingAuditLogs(false);
    }
  };

  const fetchHardLimits = async () => {
    setLoadingLimits(true);
    try {
      const res = await adminFetch("/hard-limits");
      const data = await res.json();
      if (data.success && (data.limits || data.hardLimits)) {
        setHardLimitsState(
          normalizeHardLimitsState(data.limits || data.hardLimits),
        );
      }
    } catch {
      showNotice("Failed to load reservation limits", "error");
    } finally {
      setLoadingLimits(false);
    }
  };

  const fetchNotificationSettings = async () => {
    try {
      const res = await adminFetch("/notification-settings");
      const data = await res.json();
      if (data.success && data.settings) {
        setNotificationSettingsState(data.settings);
      }
    } catch {
      showNotice("Failed to load notification settings", "error");
    }
  };

  const fetchPaymentSettings = async () => {
    try {
      const res = await adminFetch("/payment-settings");
      const data = await res.json();
      const settings = data.settings || data.paymentSettings;
      if (data.success && settings) {
        setPaymentSettingsState({
          instapayNumber:
            settings.instapayNumber || settings.instapay_number || "",
          instapayLink: settings.instapayLink || settings.instapay_link || "",
        });
      }
    } catch {
      showNotice("Failed to load payment settings", "error");
    }
  };

  const fetchPushPreferences = async () => {
    setLoadingPushPrefs(true);
    try {
      const res = await adminFetch("/push-preferences");
      const data = await res.json();
      if (data.success && data.preferences) {
        setAdminPushPrefs(data.preferences);
      }
    } catch {
      // silent
    } finally {
      setLoadingPushPrefs(false);
    }
  };

  const fetchUnreadMessageCount = async () => {
    try {
      const res = await adminFetch("/conversations/unread-count");
      const data = await res.json();
      if (data.success && typeof data.unreadCount === "number") {
        setUnreadMessageCount(data.unreadCount);
      }
    } catch {
      // silent
    }
  };

  const fetchConversations = async (
    searchTerm: string = msgReservationSearch,
    filter:
      | "all"
      | "unread"
      | "active"
      | "closed"
      | "has_messages" = conversationFilter,
  ) => {
    setLoadingConversations(true);
    setLoadingMessagingReservations(true);
    try {
      const params = new URLSearchParams();
      if (searchTerm.trim()) params.append("search", searchTerm.trim());
      if (filter && filter !== "all") params.append("filter", filter);
      const res = await adminFetch(`/conversations?${params.toString()}`);
      const data = await res.json();
      if (data.success) {
        const convList = data.conversations || [];
        setConversations(convList);
        setMessagingReservations(convList);
        if (initialReservationId && !selectedMsgReservation) {
          const matched = convList.find(
            (c: any) => c.id === initialReservationId,
          );
          if (matched) {
            selectConversation(matched);
          }
        }
      }
    } catch {
      // silent
    } finally {
      setLoadingConversations(false);
      setLoadingMessagingReservations(false);
    }
  };

  const fetchConversationMessages = async (reservationId: string) => {
    if (!reservationId) return;
    setLoadingConversationMessages(true);
    try {
      const res = await fetch(`/api/reservations/${reservationId}/messages`, {
        headers: { Authorization: `Bearer ${sessionToken || ""}` },
      });
      const data = await res.json();
      if (data.success) {
        setActiveConversationMessages(data.messages || []);
      }
    } catch {
      // silent
    } finally {
      setLoadingConversationMessages(false);
    }
  };

  const selectConversation = async (conv: any) => {
    setSelectedMsgReservation(conv);
    if (!conv?.id) return;
    fetchConversationMessages(conv.id);
    if (conv.unread_count && Number(conv.unread_count) > 0) {
      try {
        await adminFetch(`/conversations/${conv.id}/mark-read`, {
          method: "POST",
        });
        setConversations((prev) =>
          prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c)),
        );
        setMessagingReservations((prev) =>
          prev.map((c) => (c.id === conv.id ? { ...c, unread_count: 0 } : c)),
        );
        setUnreadMessageCount((prev) =>
          Math.max(0, prev - Number(conv.unread_count || 1)),
        );
      } catch {
        // silent
      }
    }
  };

  const sendChatMessage = async (customText?: string) => {
    const textToSend = (
      customText !== undefined ? customText : messageText
    ).trim();
    if (!textToSend || !selectedMsgReservation) return;
    setSendingMessage(true);
    try {
      const res = await fetch(
        `/api/reservations/${selectedMsgReservation.id}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken || ""}`,
          },
          body: JSON.stringify({
            content: textToSend,
            senderRole: "admin",
            senderName: profile?.name || "Church Administration",
          }),
        },
      );
      const data = await res.json();
      if (data.success) {
        setMessageText("");
        fetchConversationMessages(selectedMsgReservation.id);
        fetchConversations(msgReservationSearch, conversationFilter);
        showNotice(
          t("admin.messaging.sendSuccess", "Message sent successfully!"),
        );
      } else {
        showNotice(data.error || "Failed to send message", "error");
      }
    } catch {
      showNotice("Failed to send message", "error");
    } finally {
      setSendingMessage(false);
    }
  };

  const fetchMessagingReservations = async (term: string = "") => {
    await fetchConversations(term, conversationFilter);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    await sendChatMessage();
  };

  const handleApprove = async (reservationId: string) => {
    try {
      const res = await adminFetch(`/reservations/${reservationId}/approve`, {
        method: "POST",
      });
      const data = await res.json();
      if (data.success) {
        showNotice(t("admin.review.approveSuccess"));
        fetchReservations();
        refreshAllStats();
      } else {
        showNotice(data.error || t("admin.review.approveError"), "error");
      }
    } catch {
      showNotice(t("admin.review.approveError"), "error");
    }
  };

  const handleApproveSeries = async (seriesId: string) => {
    try {
      const res = await adminFetch(`/series/${seriesId}/approve`, {
        method: "POST",
      });
      const data = await res.json();
      if (data.success) {
        showNotice(t("admin.review.approveSuccess"));
        fetchReservations();
        refreshAllStats();
      } else {
        showNotice(data.error || t("admin.review.approveError"), "error");
      }
    } catch {
      showNotice(t("admin.review.approveError"), "error");
    }
  };

  const openRejectModal = (
    res: any,
    wholeSeries: boolean = true,
    _occurrenceCount?: number,
  ) => {
    const hasSeries = Boolean(res.series_id || res.seriesId);
    const reservationDate =
      res.reservation_date ||
      res.reservationDate ||
      (res.start_time || res.startTime
        ? new Date(res.start_time || res.startTime).toISOString().slice(0, 10)
        : "");
    const startTime = res.start_hhmm || res.startHhmm || "";
    const endTime = res.end_hhmm || res.endHhmm || "";

    setRejectModal({
      isOpen: true,
      reservationId: res.id,
      seriesId: res.series_id || res.seriesId,
      instrumentName: res.instrument_name || res.instrumentName || "Instrument",
      memberName:
        res.user_name || res.userName || res.musician_name || "Member",
      dateFormatted: formatDisplayDate(reservationDate),
      timeFormatted:
        startTime && endTime
          ? `${formatHhmmTo12Hour(startTime)} - ${formatHhmmTo12Hour(endTime)}`
          : "",
      isSeriesReject: hasSeries && wholeSeries,
      reason: REJECTION_REASON_PRESETS[0],
      submitting: false,
    });
  };

  const handleConfirmReject = async () => {
    if (!rejectModal) return;
    setRejectModal((prev) => (prev ? { ...prev, submitting: true } : null));
    const reason = rejectModal.reason.trim();
    try {
      let res;
      if (rejectModal.isSeriesReject && rejectModal.seriesId) {
        res = await adminFetch(`/series/${rejectModal.seriesId}/reject`, {
          method: "POST",
          body: JSON.stringify({ reason }),
        });
      } else {
        res = await adminFetch(
          `/reservations/${rejectModal.reservationId}/reject`,
          {
            method: "POST",
            body: JSON.stringify({ reason }),
          },
        );
      }
      const data = await res.json();
      if (data.success) {
        showNotice(t("admin.review.rejectSuccess"));
        setRejectModal(null);
        fetchReservations();
        refreshAllStats();
      } else {
        showNotice(data.error || t("admin.review.rejectError"), "error");
        setRejectModal((prev) =>
          prev ? { ...prev, submitting: false } : null,
        );
      }
    } catch {
      showNotice(t("admin.review.rejectError"), "error");
      setRejectModal((prev) => (prev ? { ...prev, submitting: false } : null));
    }
  };

  const handleMarkNoShow = async (reservationId: string) => {
    try {
      const res = await adminFetch(
        `/reservations/${reservationId}/mark-no-show`,
        {
          method: "POST",
        },
      );
      const data = await res.json();
      if (data.success) {
        showNotice(t("admin.review.noShowMarked"));
        fetchReservations();
      } else {
        showNotice(data.error || "Failed to mark no-show", "error");
      }
    } catch {
      showNotice("Failed to mark no-show", "error");
    }
  };

  const handleUnmarkNoShow = async (reservationId: string) => {
    try {
      const res = await adminFetch(
        `/reservations/${reservationId}/unmark-no-show`,
        {
          method: "POST",
        },
      );
      const data = await res.json();
      if (data.success) {
        showNotice(t("admin.review.noShowUnmarked"));
        fetchReservations();
      } else {
        showNotice(data.error || "Failed to unmark no-show", "error");
      }
    } catch {
      showNotice("Failed to unmark no-show", "error");
    }
  };

  const handleTriggerBulkCancel = () => {
    if (selectedReservationIds.length === 0) return;
    setCancelReasonModal({
      isOpen: true,
      ids: selectedReservationIds,
      preset: "Instrument in maintenance",
      customText: "",
      submitting: false,
    });
  };

  const handleConfirmBulkCancel = async () => {
    if (!cancelReasonModal) return;
    setCancelReasonModal((prev) =>
      prev ? { ...prev, submitting: true } : null,
    );
    const reason =
      cancelReasonModal.customText.trim() || cancelReasonModal.preset;
    try {
      const res = await adminFetch("/reservations/bulk-cancel", {
        method: "POST",
        body: JSON.stringify({
          ids: cancelReasonModal.ids,
          cancellationReason: reason,
        }),
      });
      const data = await res.json();
      if (data.success) {
        showNotice(
          t("admin.review.bulkCancelSuccess", {
            count: data.cancelledCount || cancelReasonModal.ids.length,
          }),
        );
        setCancelReasonModal(null);
        setSelectedReservationIds([]);
        setIsSelectionMode(false);
        fetchReservations();
        refreshAllStats();
      } else {
        showNotice(data.error || t("admin.review.bulkCancelError"), "error");
        setCancelReasonModal((prev) =>
          prev ? { ...prev, submitting: false } : null,
        );
      }
    } catch {
      showNotice(t("admin.review.bulkCancelError"), "error");
      setCancelReasonModal((prev) =>
        prev ? { ...prev, submitting: false } : null,
      );
    }
  };

  const handleTriggerBulkDelete = () => {
    if (selectedReservationIds.length === 0) return;
    setConfirmModal({
      isOpen: true,
      title: t("admin.review.bulkDeleteTitle"),
      description: t("admin.review.bulkDeleteConfirm", {
        count: selectedReservationIds.length,
      }),
      confirmLabel: t("admin.review.bulkDeleteButton"),
      isDestructive: true,
      onConfirm: async () => {
        try {
          const res = await adminFetch("/reservations/bulk-delete", {
            method: "POST",
            body: JSON.stringify({ ids: selectedReservationIds }),
          });
          const data = await res.json();
          if (data.success) {
            showNotice(
              t("admin.review.bulkDeleteSuccess", {
                count: data.deletedCount || selectedReservationIds.length,
              }),
            );
            setConfirmModal(null);
            setSelectedReservationIds([]);
            setIsSelectionMode(false);
            fetchReservations();
            refreshAllStats();
          } else {
            showNotice(
              data.error || t("admin.review.bulkDeleteError"),
              "error",
            );
          }
        } catch {
          showNotice(t("admin.review.bulkDeleteError"), "error");
        }
      },
    });
  };

  const handleOpenCreateInstrument = () => {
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
  };

  const handleOpenEditInstrument = (inst: any) => {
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
  };

  const executeSaveInstrument = async (form: any, targetInstrument?: any) => {
    try {
      let res;
      if (targetInstrument) {
        res = await adminFetch(`/instruments/${targetInstrument.id}`, {
          method: "PUT",
          body: JSON.stringify(form),
        });
      } else {
        res = await adminFetch("/instruments", {
          method: "POST",
          body: JSON.stringify(form),
        });
      }
      const data = await res.json();
      if (data.success) {
        showNotice(
          targetInstrument
            ? "Instrument updated successfully"
            : "Instrument created successfully",
        );
        if (data.instrument) {
          setInstrumentsList((prev) =>
            targetInstrument
              ? prev.map((instrument) =>
                  instrument.id === data.instrument.id
                    ? { ...instrument, ...data.instrument }
                    : instrument,
                )
              : [data.instrument, ...prev],
          );
        }
        setShowInstrumentModal(false);
        setEditingInstrument(null);
        setOutOfServiceImpact(null);
        fetchInstruments();
        refreshAllStats();
        if (onInstrumentsChanged) onInstrumentsChanged();
      } else {
        showNotice(data.error || "Failed to save instrument", "error");
        setOutOfServiceImpact((prev) =>
          prev ? { ...prev, submitting: false, error: data.error || "Failed to save instrument" } : null,
        );
      }
    } catch {
      showNotice("Failed to save instrument", "error");
      setOutOfServiceImpact((prev) =>
        prev ? { ...prev, submitting: false, error: "Failed to save instrument" } : null,
      );
    }
  };

  const loadOutOfServiceImpactBookings = async (
    instrument: { id: string; name: string; type?: string },
    pendingForm: any | null,
    isPreviewOnly = false,
  ): Promise<AffectedReservation[] | null> => {
    setOutOfServiceImpact({
      isOpen: true,
      instrument,
      pendingForm,
      bookings: [],
      loading: true,
      submitting: false,
      error: null,
      isPreviewOnly,
    });

    try {
      const res = await adminFetch(
        `/instruments/${instrument.id}/future-bookings`,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        const msg =
          data.error || "Failed to check upcoming reservations for this instrument.";
        setOutOfServiceImpact((prev) =>
          prev ? { ...prev, loading: false, error: msg } : null,
        );
        return null;
      }

      const bookings: AffectedReservation[] = Array.isArray(data.bookings)
        ? data.bookings
        : [];
      setOutOfServiceImpact((prev) =>
        prev ? { ...prev, loading: false, bookings, error: null } : null,
      );
      return bookings;
    } catch {
      const msg = "Failed to check upcoming reservations for this instrument.";
      setOutOfServiceImpact((prev) =>
        prev ? { ...prev, loading: false, error: msg } : null,
      );
      return null;
    }
  };

  const handleSaveInstrument = async (form: any) => {
    const wasOutOfService = Boolean(
      editingInstrument?.isOutOfService ??
        editingInstrument?.is_out_of_service,
    );
    const turningOutOfService = Boolean(
      editingInstrument && !wasOutOfService && form?.isOutOfService,
    );

    if (turningOutOfService) {
      const bookings = await loadOutOfServiceImpactBookings(
        {
          id: editingInstrument.id,
          name: form.name || editingInstrument.name,
          type: form.type || editingInstrument.type,
        },
        form,
        false,
      );
      if (bookings && bookings.length === 0) {
        setOutOfServiceImpact(null);
        await executeSaveInstrument(form, editingInstrument);
      }
      return;
    }

    await executeSaveInstrument(form, editingInstrument);
  };

  const handlePreviewOutOfServiceImpact = async (
    inst?: any,
    pendingForm: any | null = null,
    isPreviewOnly = true,
  ) => {
    const target = inst || editingInstrument;
    if (!target?.id) return;
    await loadOutOfServiceImpactBookings(
      {
        id: target.id,
        name: target.name,
        type: target.type,
      },
      pendingForm,
      isPreviewOnly,
    );
  };

  const handleRefreshOutOfServiceImpact = async () => {
    if (!outOfServiceImpact?.instrument?.id) return;
    await loadOutOfServiceImpactBookings(
      outOfServiceImpact.instrument,
      outOfServiceImpact.pendingForm,
      Boolean(outOfServiceImpact.isPreviewOnly),
    );
  };

  const handleConfirmOutOfServiceImpact = async () => {
    if (!outOfServiceImpact?.instrument || !outOfServiceImpact.pendingForm) {
      setOutOfServiceImpact(null);
      return;
    }
    setOutOfServiceImpact((prev) =>
      prev ? { ...prev, submitting: true, error: null } : null,
    );
    await executeSaveInstrument(
      outOfServiceImpact.pendingForm,
      outOfServiceImpact.instrument,
    );
  };

  const handleMessageImpactBooking = (booking: AffectedReservation) => {
    if (!booking?.id) return;
    setOutOfServiceImpact(null);
    setShowInstrumentModal(false);
    setEditingInstrument(null);
    setActiveTab("messaging");
    const matched =
      conversations.find((c) => c.id === booking.id) ||
      messagingReservations.find((r) => r.id === booking.id) ||
      booking;
    selectConversation(matched);
  };

  const handleExecuteRemoveInstrument = async (inst: any) => {
    try {
      const res = await adminFetch(`/instruments/${inst.id}/remove`, {
        method: "POST",
        body: JSON.stringify({ confirmForce: true }),
      });
      const data = await res.json();
      if (data.success) {
        showNotice(
          t("admin.modals.retireInstrument.retireSuccess", { name: inst.name }),
        );
        setRemovingInstrument(null);
        fetchInstruments();
        refreshAllStats();
        if (onInstrumentsChanged) onInstrumentsChanged();
      } else {
        showNotice(data.error || "Failed to retire instrument", "error");
      }
    } catch (err: any) {
      showNotice(err?.message || "Failed to retire instrument", "error");
    }
  };

  const handleExecuteDeleteInstrument = async (inst: any) => {
    setIsDeletingInstrument(true);
    try {
      const res = await adminFetch(`/instruments/${inst.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (data.success) {
        showNotice(
          t("admin.modals.deleteInstrument.deleteSuccess", { name: inst.name }),
        );
        setDeletingInstrument(null);
        fetchInstruments();
        refreshAllStats();
        if (onInstrumentsChanged) onInstrumentsChanged();
      } else {
        showNotice(data.error || "Failed to delete instrument", "error");
      }
    } catch {
      showNotice("Failed to delete instrument", "error");
    } finally {
      setIsDeletingInstrument(false);
    }
  };

  const handleRestoreInstrument = async (inst: any) => {
    try {
      const res = await adminFetch(`/instruments/${inst.id}/restore`, {
        method: "POST",
      });
      const data = await res.json();
      if (data.success) {
        showNotice(t("admin.instruments.restoreSuccess", { name: inst.name }));
        fetchInstruments();
        refreshAllStats();
        if (onInstrumentsChanged) onInstrumentsChanged();
      } else {
        showNotice(data.error || "Failed to restore instrument", "error");
      }
    } catch {
      showNotice("Failed to restore instrument", "error");
    }
  };

  const handleApproveRegistration = async (
    userId: string,
    userName: string,
  ) => {
    setApprovalActionId(userId);
    try {
      const res = await adminFetch(`/approvals/${userId}/approve`, {
        method: "POST",
      });
      const data = await res.json();
      if (data.success) {
        showNotice(t("admin.approvals.approveSuccess", { name: userName }));
        fetchApprovals();
        fetchUsers();
        refreshAllStats();
      } else {
        showNotice(data.error || "Failed to approve registration", "error");
      }
    } catch {
      showNotice("Failed to approve registration", "error");
    } finally {
      setApprovalActionId(null);
    }
  };

  const triggerRejectUser = (user: any) => {
    setConfirmModal({
      isOpen: true,
      title: t("admin.approvals.rejectTitle"),
      description: t("admin.approvals.rejectConfirm", { name: user.name }),
      confirmLabel: t("admin.approvals.rejectButton"),
      isDestructive: true,
      onConfirm: async () => {
        try {
          const res = await adminFetch(`/approvals/${user.id}/reject`, {
            method: "POST",
          });
          const data = await res.json();
          if (data.success) {
            showNotice(t("admin.approvals.rejectSuccess", { name: user.name }));
            setConfirmModal(null);
            fetchApprovals();
            fetchUsers();
            refreshAllStats();
          } else {
            showNotice(data.error || "Failed to reject registration", "error");
          }
        } catch {
          showNotice("Failed to reject registration", "error");
        }
      },
    });
  };

  const triggerDeleteUserPermanently = (user: any) => {
    setConfirmModal({
      isOpen: true,
      title: t("admin.approvals.deletePermanentlyTitle"),
      description: t("admin.approvals.deletePermanentlyConfirm", {
        name: user.name,
      }),
      confirmLabel: t("admin.approvals.deletePermanentlyButton"),
      isDestructive: true,
      onConfirm: async () => {
        try {
          const res = await adminFetch(`/users/${user.id}`, {
            method: "DELETE",
          });
          const data = await res.json();
          if (data.success) {
            showNotice(
              t("admin.approvals.deletePermanentlySuccess", {
                name: user.name,
              }),
            );
            setConfirmModal(null);
            fetchApprovals();
            fetchUsers();
            refreshAllStats();
          } else {
            showNotice(data.error || "Failed to delete user", "error");
          }
        } catch {
          showNotice("Failed to delete user", "error");
        }
      },
    });
  };

  const handleCreateAdmin = async (form: any) => {
    try {
      const res = await adminFetch("/admins", {
        method: "POST",
        body: JSON.stringify(form),
      });
      const data = await res.json();
      if (data.success) {
        showNotice("Admin account provisioned successfully!");
        setShowNewAdminModal(false);
        fetchAdmins();
      } else {
        showNotice(data.error || "Failed to create administrator", "error");
      }
    } catch {
      showNotice("Failed to create administrator", "error");
    }
  };

  const handleDemoteAdmin = (
    adminId: string,
    adminName: string,
    targetRole:
      | "user"
      | "musician"
      | "room_servant"
      | "admin"
      | "super_admin" = "user",
  ) => {
    const labelMap: Record<string, string> = {
      user: "Regular Member",
      musician: "Musician",
      room_servant: "Room Servant",
      admin: "Admin",
      super_admin: "Super Admin",
    };

    setConfirmModal({
      isOpen: true,
      title: "Change Administrator Role",
      description: `Change role for ${adminName} → ${labelMap[targetRole]}? Their reservation ownership will be transferred to the new role.`,
      confirmLabel: `Confirm → ${labelMap[targetRole]}`,
      isDestructive: targetRole === "user",
      onConfirm: async () => {
        try {
          const res = await adminFetch(`/admins/${adminId}/demote`, {
            method: "POST",
            body: JSON.stringify({ targetRole }),
          });
          const data = await res.json();
          if (data.success) {
            showNotice(
              data.message ||
                `${adminName} role updated to ${labelMap[targetRole]}.`,
            );
            setConfirmModal(null);
            fetchAdmins();
            fetchUsers();
            refreshAllStats();
          } else {
            showNotice(
              data.error || "Failed to change administrator role",
              "error",
            );
          }
        } catch (err: any) {
          showNotice(
            err?.message || "Failed to change administrator role",
            "error",
          );
        }
      },
    });
  };

  const handleRemoveAdmin = (admin: any) => {
    setConfirmModal({
      isOpen: true,
      title: "Remove Admin Account",
      description: `Permanently delete administrator account for ${admin.name}? This action cannot be undone.`,
      confirmLabel: "Delete Account",
      isDestructive: true,
      onConfirm: async () => {
        try {
          const res = await adminFetch(`/admins/${admin.id}`, {
            method: "DELETE",
          });
          const data = await res.json();
          if (data.success) {
            showNotice(`Administrator ${admin.name} removed`);
            setConfirmModal(null);
            fetchAdmins();
          } else {
            showNotice(data.error || "Failed to remove admin", "error");
          }
        } catch {
          showNotice("Failed to remove admin", "error");
        }
      },
    });
  };

  const handleOpenPromoteModal = (
    userId: string,
    userName: string,
    isMusician?: boolean,
    isCurrentlyAdmin?: boolean,
    isCurrentlySuperAdmin?: boolean,
    isCurrentlyRoomServant?: boolean,
  ) => {
    setPromoteModal({
      isOpen: true,
      userId,
      userName,
      role: isCurrentlySuperAdmin
        ? "super_admin"
        : isCurrentlyRoomServant
          ? "room_servant"
          : isCurrentlyAdmin
            ? "admin"
            : isMusician
              ? "musician"
              : "user",
      isMusician: Boolean(isMusician),
      isCurrentlyAdmin: Boolean(isCurrentlyAdmin || isCurrentlyRoomServant),
      isCurrentlySuperAdmin: Boolean(isCurrentlySuperAdmin),
      isCurrentlyRoomServant: Boolean(isCurrentlyRoomServant),
    });
  };

  const executePromoteUser = async (
    targetRole:
      | "user"
      | "musician"
      | "room_servant"
      | "admin"
      | "super_admin",
  ) => {
    if (!promoteModal) return;

    const fromAdminSide =
      Boolean(promoteModal.isCurrentlyAdmin) ||
      Boolean(promoteModal.isCurrentlySuperAdmin) ||
      Boolean(promoteModal.isCurrentlyRoomServant);

    try {
      // ─── Case A: Currently ADMIN / ROOM SERVANT / SUPER ADMIN → /admins/:id/demote ───
      if (fromAdminSide) {
        const res = await adminFetch(`/admins/${promoteModal.userId}/demote`, {
          method: "POST",
          body: JSON.stringify({ targetRole }),
        });
        const data = await res.json();
        if (data.success) {
          const labelMap: Record<string, string> = {
            user: "Regular Member",
            musician: "Musician",
            room_servant: "Room Servant",
            admin: "Admin",
            super_admin: "Super Admin",
          };
          showNotice(
            data.message ||
              `${promoteModal.userName} role changed to ${labelMap[targetRole]}.`,
          );
          setPromoteModal(null);
          fetchAdmins();
          fetchUsers();
          fetchApprovals();
          refreshAllStats();
          setInternalSelectedUserId(null);
        } else {
          showNotice(
            data.error || "Failed to change administrator role",
            "error",
          );
        }
        return;
      }

      // ─── Case B: Currently a USER / MUSICIAN ───
      // B1. Musician toggle / user reset on an existing `users` row
      if (targetRole === "musician" || targetRole === "user") {
        const nextMusician =
          targetRole === "musician" ? !promoteModal.isMusician : false;
        const res = await adminFetch(
          `/users/${promoteModal.userId}/musician-status`,
          {
            method: "POST",
            body: JSON.stringify({ isMusician: nextMusician }),
          },
        );
        const data = await res.json();
        if (data.success) {
          showNotice(
            nextMusician
              ? `Granted Musician role to ${promoteModal.userName} 🎵`
              : `Returned ${promoteModal.userName} to the regular member role`,
          );
          setPromoteModal(null);
          fetchUsers();
          fetchAdmins();
          refreshAllStats();
          setInternalSelectedUserId(null);
        } else {
          showNotice(data.error || "Failed to update musician status", "error");
        }
        return;
      }

      // B2. Promote a `users` row → `admins` table
      const res = await adminFetch(`/users/${promoteModal.userId}/promote`, {
        method: "POST",
        body: JSON.stringify({ role: targetRole }),
      });
      const data = await res.json();
      if (data.success) {
        const promotedLabel =
          targetRole === "super_admin"
            ? "Super Admin"
            : targetRole === "room_servant"
              ? "Room Servant"
              : "Admin";
        showNotice(`Promoted ${promoteModal.userName} to ${promotedLabel}`);
        setPromoteModal(null);
        fetchUsers();
        fetchAdmins();
        fetchApprovals();
        refreshAllStats();
        setInternalSelectedUserId(null);
      } else {
        showNotice(data.error || "Promotion failed", "error");
      }
    } catch (err: any) {
      showNotice(err?.message || "Promotion failed", "error");
    }
  };

  const handleDeleteUser = (userId: string, userName?: string) => {
    setConfirmModal({
      isOpen: true,
      title: t("admin.users.confirmDeleteTitle", {
        defaultValue: "Delete Account Permanently?",
      }),
      description: t("admin.users.confirmDeleteMessage", {
        name: userName || "this user",
        defaultValue: `Permanently delete the account for "${userName || "this user"}"? This action cannot be undone and will remove all their reservation history.`,
      }),
      confirmLabel: t("admin.users.confirmDeleteButton", {
        defaultValue: "Yes, Delete Permanently",
      }),
      isDestructive: true,
      onConfirm: async () => {
        try {
          const res = await adminFetch(`/users/${userId}`, {
            method: "DELETE",
          });
          const data = await res.json();
          if (data.success) {
            showNotice("User account deleted successfully");
            setConfirmModal(null);
            setInternalSelectedUserId(null);
            fetchUsers();
            fetchApprovals();
            refreshAllStats();
          } else {
            showNotice(data.error || "Failed to delete user", "error");
          }
        } catch {
          showNotice("Failed to delete user", "error");
        }
      },
    });
  };

  const handleSaveHardLimits = async () => {
    if (!hardLimitsState) return;
    setSavingLimits(true);
    try {
      const payload = buildHardLimitsPayload(hardLimitsState);
      const res = await adminFetch("/hard-limits", {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.success) {
        showNotice("Fair usage limits updated successfully!");
        setHardLimitsState(
          normalizeHardLimitsState(data.limits || data.hardLimits),
        );
      } else {
        showNotice(data.error || "Failed to save limits", "error");
      }
    } catch {
      showNotice("Failed to save limits", "error");
    } finally {
      setSavingLimits(false);
    }
  };

  const handleSavePaymentSettings = async () => {
    setSavingPayment(true);
    try {
      const res = await adminFetch("/payment-settings", {
        method: "PUT",
        body: JSON.stringify(paymentSettingsState),
      });
      const data = await res.json();
      if (data.success) {
        showNotice("Payment settings saved successfully!");
      } else {
        showNotice(data.error || "Failed to save payment settings", "error");
      }
    } catch {
      showNotice("Failed to save payment settings", "error");
    } finally {
      setSavingPayment(false);
    }
  };

  const handleAdminSubscribeDevice = async () => {
    try {
      const sub = await subscribeToPush(sessionToken || undefined);
      if (sub) {
        setAdminDeviceSubscribed(true);
        showNotice(t("adminPush.subscribedSuccess"));
      } else {
        showNotice(t("adminPush.subscribeFailed"), "error");
      }
    } catch {
      showNotice(t("adminPush.subscribeFailed"), "error");
    }
  };

  const handleAdminTestPush = async () => {
    if (!sessionToken) {
      showNotice(t("adminPush.subscribeFailed"), "error");
      return;
    }
    setTestPushSending(true);
    setTestPushStatus(null);
    const res = await sendTestNotification(sessionToken, i18n.language || "ar");
    setTestPushSending(false);
    if (res.success) {
      setTestPushStatus(t("adminPush.testDelivered"));
    } else {
      showNotice(res.error || t("adminPush.testFailed"), "error");
    }
  };

  const handleTogglePushPref = async (
    key:
      | "notifyNewRequests"
      | "notifyNewRegistrations"
      | "notifyMemberMessages",
    explicitValue?: boolean,
  ) => {
    const value =
      explicitValue !== undefined ? explicitValue : !adminPushPrefs[key];
    const updated: AdminPushPreferences = { ...adminPushPrefs, [key]: value };
    setAdminPushPrefs(updated);
    setSavingPushPrefs(true);
    try {
      await adminFetch("/push-preferences", {
        method: "PUT",
        body: JSON.stringify(updated),
      });
    } catch {
      // rollback on network fail
      setAdminPushPrefs(adminPushPrefs);
      showNotice(t("adminPush.prefSaveFailed"), "error");
    } finally {
      setSavingPushPrefs(false);
    }
  };

  const handleToggleEmailNotificationSetting = async (
    key: "muteAccountApprovalEmails" | "muteReservationRequestEmails",
    explicitValue?: boolean,
  ) => {
    if (!notificationSettingsState) return;
    const value =
      explicitValue !== undefined
        ? explicitValue
        : !notificationSettingsState[key];
    const updated = { ...notificationSettingsState, [key]: value };
    setNotificationSettingsState(updated);
    setSavingNotificationSettings(true);
    try {
      const res = await adminFetch("/notification-settings", {
        method: "PUT",
        body: JSON.stringify(updated),
      });
      const data = await res.json();
      if (!data.success) {
        setNotificationSettingsState(notificationSettingsState);
        showNotice("Failed to update notification setting", "error");
      }
    } catch {
      setNotificationSettingsState(notificationSettingsState);
      showNotice("Failed to update notification setting", "error");
    } finally {
      setSavingNotificationSettings(false);
    }
  };

  const handleBookOnBehalf = async (payload: any) => {
    try {
      const targetUserId = bookOnBehalfUser?.id || payload?.userId;
      const endpoint = payload?.occurrences
        ? targetUserId
          ? `/users/${targetUserId}/book-series-on-behalf`
          : "/reservations/book-series-on-behalf"
        : targetUserId
          ? `/users/${targetUserId}/book-on-behalf`
          : "/reservations/book-on-behalf";
      const res = await adminFetch(endpoint, {
        method: "POST",
        body: JSON.stringify({ ...payload, userId: targetUserId }),
      });
      const data = await res.json();
      if (data.success) {
        showNotice(
          payload?.occurrences
            ? "Recurring series booked and approved on behalf of member!"
            : "Reservation booked and approved on behalf of member!",
        );
        setBookOnBehalfUser(null);
        fetchReservations();
        refreshAllStats();
        return data;
      } else {
        showNotice(data.error || "Failed to book on behalf", "error");
        return null;
      }
    } catch (err: any) {
      showNotice(err?.message || "Failed to book on behalf", "error");
      return null;
    }
  };

  const enterSelectionMode = () => setIsSelectionMode(true);
  const exitSelectionMode = () => {
    setIsSelectionMode(false);
    setSelectedReservationIds([]);
  };

  const handleToggleSelectReservation = (id: string) => {
    setSelectedReservationIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleToggleSelectAllReservations = () => {
    if (reservations.length === 0) return;
    const allVisibleSelected = reservations.every((r) =>
      selectedReservationIds.includes(r.id),
    );
    if (allVisibleSelected) {
      const visibleIds = new Set(reservations.map((r) => r.id));
      setSelectedReservationIds((prev) =>
        prev.filter((id) => !visibleIds.has(id)),
      );
    } else {
      const combined = new Set([
        ...selectedReservationIds,
        ...reservations.map((r) => r.id),
      ]);
      setSelectedReservationIds(Array.from(combined));
    }
  };

  // Tab switch effect
  useEffect(() => {
    if (activeTab !== "review" && isSelectionMode) {
      setIsSelectionMode(false);
    }
    firstLoadRef.current = false;
    if (isRoomServant) {
      if (dashboardSubTab === "today") {
        fetchTodaysReservations();
      } else if (dashboardSubTab === "upcoming") {
        fetchUpcomingReservations();
      } else {
        fetchPastReservations();
      }
      return;
    }
    fetchStats();
    if (activeTab === "dashboard") {
      if (dashboardSubTab === "today") {
        fetchTodaysReservations();
      } else if (dashboardSubTab === "upcoming") {
        fetchUpcomingReservations();
      } else {
        fetchPastReservations();
      }
    } else if (activeTab === "review") {
      fetchReservations();
      fetchInstruments();
    } else if (activeTab === "approvals") {
      fetchApprovals();
    } else if (activeTab === "instruments") {
      fetchInstruments();
    } else if (activeTab === "users") {
      fetchUsers();
      fetchInstruments();
    } else if (activeTab === "admin_accounts") {
      fetchAdmins();
    } else if (activeTab === "trusted_status") {
      fetchUsers();
      fetchAuditLogs();
    } else if (activeTab === "hard_limits") {
      fetchHardLimits();
    } else if (activeTab === "payment_settings") {
      fetchPaymentSettings();
    } else if (
      activeTab === "notification_settings" ||
      activeTab === "push_notifications"
    ) {
      fetchNotificationSettings();
    } else if (activeTab === "messaging") {
      fetchConversations();
      fetchUnreadMessageCount();
    }
  }, [
    isRoomServant,
    activeTab,
    filterQuickTab,
    reviewFilters.statuses.join(","),
    approvalFilterStatus,
    approvalSearch,
    userFilterStatus,
    userSearch,
    dashboardSubTab,
    conversationFilter,
  ]);

  // Polling unread chat count & active conversation messages
  useEffect(() => {
    if (isRoomServant) return;
    fetchUnreadMessageCount();
    const interval = setInterval(() => {
      fetchUnreadMessageCount();
      if (activeTab === "messaging") {
        fetchConversations();
        if (selectedMsgReservation?.id) {
          fetchConversationMessages(selectedMsgReservation.id);
        }
      }
    }, 12000);
    return () => clearInterval(interval);
  }, [
    isRoomServant,
    activeTab,
    selectedMsgReservation?.id,
    conversationFilter,
    msgReservationSearch,
  ]);

  useEffect(() => {
    if (isRoomServant || activeTab !== "dashboard") return;
    const interval = window.setInterval(() => {
      void fetchStats();
    }, 30_000);
    return () => window.clearInterval(interval);
  }, [activeTab, isRoomServant, sessionToken]);

  // Push prefs on entering push tab
  useEffect(() => {
    if (isRoomServant) return;
    if (
      activeTab === "notification_settings" ||
      activeTab === "push_notifications"
    ) {
      fetchPushPreferences();
      getCurrentSubscription().then((sub) => {
        setAdminDeviceSubscribed(Boolean(sub));
      });
      if (isSuperAdmin) {
        fetchNotificationSettings();
      }
    }
  }, [isRoomServant, activeTab, sessionToken, isSuperAdmin]);

  // ESC key for modals
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (confirmModal) setConfirmModal(null);
      else if (promoteModal) setPromoteModal(null);
      else if (rejectModal) setRejectModal(null);
      else if (cancelReasonModal) setCancelReasonModal(null);
      else if (deletingInstrument) setDeletingInstrument(null);
      else if (removingInstrument) setRemovingInstrument(null);
      else if (showInstrumentModal) {
        setShowInstrumentModal(false);
        setEditingInstrument(null);
      } else if (showNewAdminModal) setShowNewAdminModal(false);
      else if (showHandoverModal) setShowHandoverModal(false);
      else if (internalSelectedUserId) setInternalSelectedUserId(null);
      else if (assignModal) setAssignModal(null);
      else if (bookOnBehalfUser) setBookOnBehalfUser(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    confirmModal,
    promoteModal,
    rejectModal,
    cancelReasonModal,
    deletingInstrument,
    removingInstrument,
    showInstrumentModal,
    showNewAdminModal,
    showHandoverModal,
    internalSelectedUserId,
    assignModal,
    bookOnBehalfUser,
  ]);

  const operationsTabs = useMemo(
    () =>
      isRoomServant
        ? [
            {
              id: "dashboard" as const,
              label: t("admin.tabDashboard"),
              count: 0,
            },
          ]
        : [
            {
              id: "dashboard" as const,
              label: t("admin.tabDashboard"),
              count: 0,
            },
            {
              id: "review" as const,
              label: t("admin.tabReview"),
              count: stats.pendingRequests,
            },
            {
              id: "approvals" as const,
              label: t("admin.tabApprovals"),
              count: stats.pendingUserApprovals || 0,
            },
            {
              id: "instruments" as const,
              label: t("admin.tabInstruments"),
              count: stats.totalInstruments,
            },
            {
              id: "issue_reports" as const,
              label: t("admin.tabIssueReports", {
                defaultValue: "Issue Reports",
              }),
              count: stats.openIssueReports || 0,
            },
            {
              id: "services" as const,
              label: t("admin.tabServices", { defaultValue: "Services" }),
              count: 0,
            },
            {
              id: "users" as const,
              label: t("admin.tabUsers"),
              count: stats.activeUsers,
            },
            {
              id: "analytics" as const,
              label: t("admin.tabAnalytics"),
              count: 0,
            },
            {
              id: "notification_settings" as const,
              label: t("admin.tabNotificationSettings"),
              count: 0,
            },
            {
              id: "door_passcodes" as const,
              label: t("admin.tabDoorPasscodes"),
              count: 0,
            },
          ],
    [t, stats, isRoomServant],
  );

  const superAdminTabs = useMemo(
    () =>
      isRoomServant
        ? []
        : [
            {
              id: "admin_accounts" as const,
              label: t("admin.tabAdminAccounts"),
              count: adminAccountsList.length,
            },
            {
              id: "trusted_status" as const,
              label: t("admin.tabTrustedStatus"),
              count: 0,
            },
            {
              id: "hard_limits" as const,
              label: t("admin.tabHardLimits"),
              count: 0,
            },
            {
              id: "payment_settings" as const,
              label: t("admin.tabPaymentSettings"),
              count: 0,
            },
          ],
    [t, adminAccountsList.length, isRoomServant],
  );

  useEffect(() => {
    const allTabs = [
      ...operationsTabs.map((tb) => ({
        id: tb.id,
        label: tb.label,
        count: tb.count,
        section: "operations" as const,
      })),
      ...superAdminTabs.map((tb) => ({
        id: tb.id,
        label: tb.label,
        count: tb.count,
        section: "super_admin" as const,
      })),
    ];
    window.dispatchEvent(
      new CustomEvent(ADMIN_TABS_EVENT, {
        detail: { tabs: allTabs, activeTabId: activeTab },
      }),
    );
  }, [activeTab, operationsTabs, superAdminTabs]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        id: string;
        fromPopState?: boolean;
      };
      if (detail?.id) {
        setActiveTab(isRoomServant ? "dashboard" : (detail.id as AdminTab), {
          fromPopState: detail.fromPopState,
        });
      }
    };
    window.addEventListener(ADMIN_TABS_EVENT + ":select", handler);
    return () =>
      window.removeEventListener(ADMIN_TABS_EVENT + ":select", handler);
  }, [isRoomServant, setActiveTab]);

  const activeTabTitle = useMemo(() => {
    return (
      operationsTabs.find((tb) => tb.id === activeTab)?.label ||
      superAdminTabs.find((tb) => tb.id === activeTab)?.label ||
      t("admin.tabDashboard")
    );
  }, [operationsTabs, superAdminTabs, activeTab, t]);

  return {
    profile,
    sessionToken,
    t,
    isAr,
    isRTL,
    isSuperAdmin,
    isRoomServant,
    internalSelectedUserId,
    setInternalSelectedUserId,
    internalSelectedEntityType,
    userNavList,
    navigateInternalUser,
    closeInternalUserProfile,
    openUserProfile,
    activeTab,
    setActiveTab,
    operationsTabs,
    superAdminTabs,
    activeTabTitle,
    stats,
    reservations,
    loadingReservations,
    noShowWindowNow,
    todaysReservations,
    loadingTodaysReservations,
    dashboardSubTab,
    setDashboardSubTab,
    upcomingReservations,
    loadingUpcomingReservations,
    pastReservations,
    loadingPastReservations,
    showDashboardFilters,
    setShowDashboardFilters,
    showReviewFilters,
    setShowReviewFilters,
    dashboardFilters,
    setDashboardFilters,
    reviewFilters,
    setReviewFilters,
    filterQuickTab,
    setFilterQuickTab,
    adminAccountsList,
    loadingAdmins,
    getAdminDisplayName,
    isReservationAdminBooked,
    getRowOwnerName,
    dashboardFilterOptions,
    reviewFilterOptions,
    filterDashboardReservations,
    filteredReviewReservations,
    clearDashboardFilters,
    clearReviewFilters,
    showHandoverModal,
    setShowHandoverModal,
    handoverDefaultDate,
    setHandoverDefaultDate,
    handoverDefaultMode,
    setHandoverDefaultMode,
    handoverDefaultFormat,
    setHandoverDefaultFormat,
    instrumentsList,
    loadingInstruments,
    showInstrumentModal,
    setShowInstrumentModal,
    editingInstrument,
    setEditingInstrument,
    instrumentForm,
    setInstrumentForm,
    removingInstrument,
    setRemovingInstrument,
    removeConfirmForce,
    setRemoveConfirmForce,
    deletingInstrument,
    setDeletingInstrument,
    deleteConfirmChecked,
    setDeleteConfirmChecked,
    isDeletingInstrument,
    usersList,
    loadingUsers,
    userSearch,
    setUserSearch,
    userFilterStatus,
    setUserFilterStatus,
    bookOnBehalfUser,
    setBookOnBehalfUser,
    approvalsList,
    loadingApprovals,
    approvalSearch,
    setApprovalSearch,
    approvalFilterStatus,
    setApprovalFilterStatus,
    approvalActionId,
    approvalCounts,
    trustedAuditLogs,
    musicianAuditLogs,
    serviceAuditLogs,
    loadingAuditLogs,
    messagingReservations,
    loadingMessagingReservations,
    selectedMsgReservation,
    setSelectedMsgReservation,
    messageText,
    setMessageText,
    sendingMessage,
    msgReservationSearch,
    setMsgReservationSearch,
    conversations,
    loadingConversations,
    activeConversationMessages,
    loadingConversationMessages,
    unreadMessageCount,
    conversationFilter,
    setConversationFilter,
    fetchConversations,
    fetchUnreadMessageCount,
    fetchConversationMessages,
    selectConversation,
    sendChatMessage,
    hardLimitsState,
    setHardLimitsState,
    loadingLimits,
    savingLimits,
    notificationSettingsState,
    savingNotificationSettings,
    paymentSettingsState,
    setPaymentSettingsState,
    savingPayment,
    adminPushPrefs,
    loadingPushPrefs,
    savingPushPrefs,
    adminDeviceSubscribed,
    testPushSending,
    testPushStatus,
    feedback,
    setFeedback,
    rejectModal,
    setRejectModal,
    cancelReasonModal,
    setCancelReasonModal,
    confirmModal,
    setConfirmModal,
    showNewAdminModal,
    setShowNewAdminModal,
    newAdminForm,
    setNewAdminForm,
    promoteModal,
    setPromoteModal,
    assignModal,
    setAssignModal,
    isSelectionMode,
    setIsSelectionMode,
    selectedReservationIds,
    setSelectedReservationIds,
    expandedSeriesIds,
    setExpandedSeriesIds,
    showNotice,
    adminFetch,
    refreshAllStats,
    fetchStats,
    fetchReservations,
    fetchTodaysReservations,
    fetchUpcomingReservations,
    fetchPastReservations,
    fetchInstruments,
    fetchUsers,
    fetchApprovals,
    fetchAdmins,
    fetchAuditLogs,
    fetchHardLimits,
    fetchNotificationSettings,
    fetchPaymentSettings,
    fetchPushPreferences,
    fetchMessagingReservations,
    handleSendMessage,
    handleApprove,
    handleApproveSeries,
    openRejectModal,
    handleConfirmReject,
    handleMarkNoShow,
    handleUnmarkNoShow,
    handleTriggerBulkCancel,
    handleConfirmBulkCancel,
    handleTriggerBulkDelete,
    handleSaveInstrument,
    outOfServiceImpact,
    setOutOfServiceImpact,
    handlePreviewOutOfServiceImpact,
    handleRefreshOutOfServiceImpact,
    handleConfirmOutOfServiceImpact,
    handleMessageImpactBooking,
    handleExecuteRemoveInstrument,
    handleExecuteDeleteInstrument,
    handleRestoreInstrument,
    handleApproveRegistration,
    triggerRejectUser,
    triggerDeleteUserPermanently,
    handleCreateAdmin,
    handleDemoteAdmin,
    handleRemoveAdmin,
    handleOpenPromoteModal,
    executePromoteUser,
    handleDeleteUser,
    handleSaveHardLimits,
    handleSavePaymentSettings,
    handleAdminSubscribeDevice,
    handleAdminTestPush,
    handleTogglePushPref,
    handleToggleEmailNotificationSetting,
    handleBookOnBehalf,
    enterSelectionMode,
    exitSelectionMode,
    handleToggleSelectReservation,
    handleToggleSelectAllReservations,
  };
}
