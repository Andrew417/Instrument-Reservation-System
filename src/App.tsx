import React, { useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { AuthProvider, useAuth } from "./contexts/AuthContext.tsx";
import { ThemeProvider } from "./contexts/ThemeContext.tsx";
import { LanguageProfileDropdown } from "./components/LanguageProfileDropdown.tsx";
import { AuthScreen } from "./components/AuthScreen.tsx";
import {
  AvailabilityCalendar,
  Instrument,
} from "./components/AvailabilityCalendar.tsx";
import { ChristmasGlassBackdrop } from "./components/ChristmasGlassBackdrop.tsx";
import { ReservationFormModal } from "./components/ReservationFormModal.tsx";
import { InstrumentDetailModal } from "./components/InstrumentDetailModal.tsx";
import { MyReservations } from "./components/MyReservations.tsx";
import { ReservationDetailModal } from "./components/ReservationDetailModal.tsx";
import { EditReservationModal } from "./components/EditReservationModal.tsx";
import { AssignInstrumentModal } from "./components/AssignInstrumentModal.tsx";
import { NotificationsModal } from "./components/NotificationsModal.tsx";
import { AdminPortal } from "./components/AdminPortal.tsx";
import { UserChatView } from "./components/UserChatView.tsx";
import { getTodayDateString } from "./lib/date-utils";
import {
  readNavParams,
  updateNavParams,
  readAutoAdvancePreference,
  writeAutoAdvancePreference,
  readDrawerModePreference,
  writeDrawerModePreference,
  type AppView,
  type NavAdminTab,
  type ResDetailTab,
} from "./lib/url-nav";
import { QuickJumpPalette } from "./components/shared/QuickJumpPalette";
import { PolicyExplainerModal } from "./components/PolicyExplainerModal.tsx";
import { UserDetailModal } from "./components/UserDetailModal.tsx";
import { ConditionCheckModal } from "./components/ConditionCheckModal.tsx";
import { MusicianMinistryProfileModal } from "./components/MusicianMinistryProfileModal.tsx";
import { PushNotificationPrompt } from "./components/PushNotificationPrompt.tsx";
import { PasskeyEnablePrompt } from "./components/PasskeyEnablePrompt.tsx";
import { InstallAppPrompt } from "./components/InstallAppPrompt.tsx";
import {
  InstallPromptState,
  useInstallPrompt,
} from "./hooks/useInstallPrompt.ts";
import { useAppModalSequence } from "./hooks/useAppModalSequence.ts";
import {
  getPushPromptStatus,
  isInAppBrowser,
  isIOS,
  isIOSStandalone,
} from "./lib/push-client";
import {
  LogOut,
  Sparkles,
  Phone,
  Church,
  Layers,
  Calendar,
  CheckCircle2,
  Bell,
  Guitar,
  AlertTriangle,
  HelpCircle,
  Menu,
  LayoutDashboard,
  CalendarCheck,
  MessageSquare,
  MessageSquare as MessageSquareIcon,
  ShieldCheck,
  Sliders,
  CreditCard,
  Users as UsersIcon,
  UserCheck,
  Clock,
  DollarSign,
  User,
  Shield,
  X,
  Plus,
  BookmarkCheck,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  KeyRound,
  Search,
} from "lucide-react";

interface SelectedSlotInfo {
  instrument?: Instrument | null;
  date: string;
  timeHhmm: string;
  duration: number;
  initialServiceName?: string;
  initialMusicianName?: string;
}

// Simple event bus so AdminPortal can publish its tab list to the App
// for the left sidebar. No external state library required.
const ADMIN_TABS_EVENT = "admin-tabs:update";
interface AdminTabInfo {
  id: string;
  label: string;
  Icon?: React.ComponentType<{ className?: string }>;
  count?: number;
  section: "operations" | "super_admin";
}

const getAdminTabIcon = (
  tabId: string,
): React.ComponentType<{ className?: string }> => {
  switch (tabId) {
    case "dashboard":
      return LayoutDashboard;
    case "review":
      return CalendarCheck;
    case "approvals":
      return UserCheck;
    case "instruments":
      return Guitar;
    case "issue_reports":
      return AlertTriangle;
    case "services":
      return Church;
    case "users":
      return UsersIcon;
    case "analytics":
      return Sliders;
    case "messaging":
      return MessageSquareIcon;
    case "notification_settings":
      return Bell;
    case "admin_accounts":
      return ShieldCheck;
    case "trusted_status":
      return Sparkles;
    case "hard_limits":
      return Clock;
    case "payment_settings":
      return CreditCard;
    case "door_passcodes":
      return KeyRound;
    default:
      return LayoutDashboard;
  }
};

interface UserPortalMainProps {
  installPrompt: InstallPromptState;
}

const UserPortalMain: React.FC<UserPortalMainProps> = ({ installPrompt }) => {
  // Admin tab list (published by AdminPortal via event bus)
  const [adminTabs, setAdminTabs] = useState<AdminTabInfo[]>([]);
  const [activeAdminTabId, setActiveAdminTabId] = useState<string>(() => {
    const p = readNavParams();
    return p.adminTab || "dashboard";
  });

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as {
        tabs: AdminTabInfo[];
        activeTabId: string;
      };
      if (detail?.tabs) setAdminTabs(detail.tabs);
      if (detail?.activeTabId) setActiveAdminTabId(detail.activeTabId);
    };
    window.addEventListener(ADMIN_TABS_EVENT, handler);
    return () => window.removeEventListener(ADMIN_TABS_EVENT, handler);
  }, []);
  const { profile, logout, sessionToken } = useAuth();
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === "ar";
  const isAdminOrSuperAdmin =
    profile?.role === "admin" ||
    profile?.role === "super_admin" ||
    profile?.isSuperAdmin;
  const isRoomServant = profile?.role === "room_servant";
  const hasAdminTabAccess = Boolean(isAdminOrSuperAdmin || isRoomServant);
  const canViewCalendarDetails = Boolean(isAdminOrSuperAdmin);
  const [policyExplainerEnabled, setPolicyExplainerEnabled] = useState(true);
  // Policy explainer modal opens only when triggered manually by the user
  const [isPolicyModalOpen, setIsPolicyModalOpen] = useState(false);
  const [pushPromptResolved, setPushPromptResolved] = useState(
    () =>
      getPushPromptStatus() === "enabled" ||
      (isIOS() && !isIOSStandalone() && !isInAppBrowser()),
  );
  const handlePushPromptResolved = useCallback(
    () => setPushPromptResolved(true),
    [],
  );
  const isMember = profile?.role === "user" || profile?.role === "musician";

  // Hook managing PWA installation state and native/iOS prompts
  const {
    isInstalled,
    canPromptNatively,
    isIOSManualInstall,
    isAndroidManualInstall,
    isInstallApplicable,
    promptInstall,
    dismiss: dismissInstallPrompt,
  } = installPrompt;

  // Enforce sequential popup display: PolicyExplainerModal -> InstallAppPrompt -> PushNotificationPrompt
  const { showInstallPrompt, showPushPrompt, handleInstallModalClose } =
    useAppModalSequence({
      isPolicyModalOpen,
      isInstallApplicable,
    });

  useEffect(() => {
    console.log("[InstallPrompt] sequence", {
      standalone: isInstalled,
      cooldownActive: false,
      policyResolved: !isPolicyModalOpen,
      installStepActive: showInstallPrompt,
      modalRendered:
        showInstallPrompt &&
        !isInstalled &&
        (canPromptNatively || isIOSManualInstall || isAndroidManualInstall),
    });
  }, [
    isInstalled,
    isPolicyModalOpen,
    showInstallPrompt,
    canPromptNatively,
    isIOSManualInstall,
    isAndroidManualInstall,
  ]);
  // Navigation View: 'calendar' | 'my_reservations' | 'chat' | 'admin_portal' | 'notifications'
  const [currentView, setCurrentView] = useState<AppView>(() => {
    const p = readNavParams();
    if (p.view) return p.view;
    if (p.adminTab) return "admin_portal";
    return isAdminOrSuperAdmin ? "calendar" : "my_reservations";
  });
  const hasInitializedRoleViewRef = useRef<string | null>(null);

  const [initialAdminTab, setInitialAdminTab] = useState<NavAdminTab>(() => {
    const p = readNavParams();
    return p.adminTab || "dashboard";
  });

  const navigateToView = useCallback(
    (
      nextView: AppView,
      opts?: { adminTab?: NavAdminTab; replace?: boolean },
    ) => {
      const targetAdminTab = opts?.adminTab;
      setCurrentView(nextView);
      setActiveMobileTab(nextView);
      if (nextView === "admin_portal" && targetAdminTab) {
        setInitialAdminTab(targetAdminTab);
        setActiveAdminTabId(targetAdminTab);
      }
      updateNavParams(
        {
          view: nextView,
          adminTab:
            nextView === "admin_portal"
              ? (targetAdminTab || (activeAdminTabId as NavAdminTab) || "dashboard")
              : null,
        },
        opts?.replace ? "replace" : "push",
      );
    },
    [activeAdminTabId],
  );

  useEffect(() => {
    if (profile?.id && hasInitializedRoleViewRef.current !== profile.id) {
      hasInitializedRoleViewRef.current = profile.id;
      const p = readNavParams();
      const roleDefault: AppView = isAdminOrSuperAdmin
        ? "calendar"
        : "my_reservations";

      if (p.adminTab === "messaging" && hasAdminTabAccess) {
        setInitialAdminTab("dashboard");
        navigateToView("chat", { replace: true });
        return;
      }

      if (p.view === "admin_portal" || p.adminTab) {
        if (hasAdminTabAccess) {
          const targetTab: NavAdminTab = isRoomServant
            ? "dashboard"
            : p.adminTab || "dashboard";
          setInitialAdminTab(targetTab);
          setActiveAdminTabId(targetTab);
          setCurrentView("admin_portal");
          setActiveMobileTab("admin_portal");
          updateNavParams(
            { view: "admin_portal", adminTab: targetTab },
            "replace",
          );
          return;
        }
        navigateToView(roleDefault, { replace: true });
        return;
      }

      if (p.view) {
        setCurrentView(p.view);
        setActiveMobileTab(p.view);
        return;
      }

      setCurrentView(roleDefault);
      setActiveMobileTab(roleDefault);
      updateNavParams({ view: roleDefault, adminTab: null }, "replace");
    }
  }, [
    profile?.id,
    isAdminOrSuperAdmin,
    hasAdminTabAccess,
    isRoomServant,
    navigateToView,
  ]);

  const prevViewRef = useRef<typeof currentView | null>(null);
  useEffect(() => {
    if (prevViewRef.current !== null && prevViewRef.current !== currentView) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    prevViewRef.current = currentView;
  }, [currentView]);

  // Modals & Active Selections
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlotInfo | null>(
    null,
  );
  const [selectedInstrument, setSelectedInstrument] =
    useState<Instrument | null>(null);
  const [pendingInstrumentId, setPendingInstrumentId] = useState<string | null>(
    () => readNavParams().instrumentId,
  );
  const [instrumentNavList, setInstrumentNavList] = useState<Instrument[]>([]);
  const [calendarDate, setCalendarDate] = useState<string>(
    () => readNavParams().date || getTodayDateString(),
  );

  // Screen 6 (Reservation Detail Modal) and Edit Modal
  const [selectedReservationDetailId, setSelectedReservationDetailId] =
    useState<string | null>(() => readNavParams().reservationId);
  const [reservationNavList, setReservationNavList] = useState<string[]>([]);
  const [autoAdvanceEnabled, setAutoAdvanceEnabled] = useState<boolean>(() =>
    readAutoAdvancePreference(),
  );
  const handleToggleAutoAdvance = useCallback((enabled: boolean) => {
    setAutoAdvanceEnabled(enabled);
    writeAutoAdvancePreference(enabled);
  }, []);
  const [triageDrawerMode, setTriageDrawerMode] = useState<boolean>(() =>
    readDrawerModePreference(),
  );
  const handleToggleTriageDrawerMode = useCallback(() => {
    setTriageDrawerMode((prev) => {
      const next = !prev;
      writeDrawerModePreference(next);
      return next;
    });
  }, []);
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState<boolean>(false);
  const [reservationDetailInitialTab, setReservationDetailInitialTab] =
    useState<ResDetailTab>(() => readNavParams().resTab || "details");
  const [
    reservationDetailFromNotifications,
    setReservationDetailFromNotifications,
  ] = useState<boolean>(false);
  const [
    reservationDetailFromUserProfile,
    setReservationDetailFromUserProfile,
  ] = useState<boolean>(false);
  const [modalStackOrder, setModalStackOrder] = useState<
    "reservation_over_user" | "user_over_reservation"
  >("user_over_reservation");
  const [editingReservation, setEditingReservation] = useState<any | null>(
    null,
  );
  const [assigningReservation, setAssigningReservation] = useState<any | null>(
    null,
  );

  // User-facing features: Condition Check, Ministry Profile
  const [isMinistryProfileModalOpen, setIsMinistryProfileModalOpen] =
    useState<boolean>(false);
  const [conditionCheckReservation, setConditionCheckReservation] = useState<
    any | null
  >(null);

  // Screen 7: Notifications & Chat Unread
  const [isNotificationsOpen, setIsNotificationsOpen] =
    useState<boolean>(false);
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [unreadChatCount, setUnreadChatCount] = useState<number>(0);
  // Bottom nav — which tab is visually active
  const [activeMobileTab, setActiveMobileTab] = useState<AppView>(() => {
    const p = readNavParams();
    if (p.view) return p.view;
    if (p.adminTab) return "admin_portal";
    return isAdminOrSuperAdmin ? "calendar" : "my_reservations";
  });
  // Admin sidebar (left menu) — opens as drawer on mobile, fixed on desktop
  const [isAdminSidebarOpen, setIsAdminSidebarOpen] = useState<boolean>(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      return localStorage.getItem("church_admin_sidebar_collapsed") === "true";
    }
    return false;
  });
  const toggleSidebarCollapsed = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("church_admin_sidebar_collapsed", String(next));
      }
      return next;
    });
  };
  const [allInstruments, setAllInstruments] = useState<Instrument[]>([]);
  const [refreshTrigger, setRefreshTrigger] = useState<number>(0);

  useEffect(() => {
    if (!sessionToken) return;
    fetch("/api/instruments", {
      headers: { Authorization: `Bearer ${sessionToken}` },
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success && Array.isArray(data.instruments)) {
          setAllInstruments(data.instruments);
        }
      })
      .catch(() => {});
  }, [sessionToken, refreshTrigger]);

  useEffect(() => {
    if (!pendingInstrumentId || allInstruments.length === 0) return;
    const match = allInstruments.find((i) => i.id === pendingInstrumentId);
    if (match) {
      setSelectedInstrument(match);
    }
    setPendingInstrumentId(null);
  }, [pendingInstrumentId, allInstruments]);

  // User Profile Modal with URL query param sync (?userId=<id>)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(
    () => readNavParams().userId,
  );
  const [userNavList, setUserNavList] = useState<string[]>([]);

  const isAnyModalActive = Boolean(
    editingReservation ||
    selectedSlot ||
    selectedReservationDetailId ||
    isMinistryProfileModalOpen ||
    conditionCheckReservation ||
    selectedUserId ||
    selectedInstrument ||
    assigningReservation ||
    showInstallPrompt,
  );

  const openReservationDetail = useCallback(
    (
      id: string,
      opts?: {
        initialTab?: ResDetailTab;
        fromNotifications?: boolean;
        fromUserProfile?: boolean;
        orderedIds?: string[];
        replace?: boolean;
      },
    ) => {
      const nextTab = opts?.initialTab || "details";
      setSelectedReservationDetailId(id);
      setReservationDetailInitialTab(nextTab);
      setReservationDetailFromNotifications(Boolean(opts?.fromNotifications));
      setReservationDetailFromUserProfile(Boolean(opts?.fromUserProfile));
      setModalStackOrder("reservation_over_user");
      if (opts?.orderedIds) {
        setReservationNavList(opts.orderedIds);
      } else {
        setReservationNavList([]);
      }
      updateNavParams(
        { reservationId: id, resTab: nextTab },
        opts?.replace ? "replace" : "push",
      );
    },
    [],
  );

  const handleNavigateReservationItem = useCallback((id: string) => {
    setSelectedReservationDetailId(id);
    updateNavParams({ reservationId: id }, "replace");
  }, []);

  const handleCloseReservationDetail = useCallback(() => {
    setSelectedReservationDetailId(null);
    setReservationDetailInitialTab("details");
    setReservationDetailFromNotifications(false);
    setReservationDetailFromUserProfile(false);
    setModalStackOrder("user_over_reservation");
    updateNavParams({ reservationId: null, resTab: null }, "push");
  }, []);

  const handleOpenUserProfile = useCallback(
    (userId: string, orderedIds?: string[]) => {
      setSelectedUserId(userId);
      setUserNavList(orderedIds ?? []);
      setModalStackOrder("user_over_reservation");
      updateNavParams({ userId }, "push");
    },
    [],
  );

  const handleNavigateUserItem = useCallback((userId: string) => {
    setSelectedUserId(userId);
    updateNavParams({ userId }, "replace");
  }, []);

  const handleCloseUserProfile = useCallback(() => {
    setSelectedUserId(null);
    setReservationDetailFromUserProfile(false);
    setModalStackOrder("reservation_over_user");
    updateNavParams({ userId: null }, "push");
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const p = readNavParams();
      const roleDefault: AppView = isAdminOrSuperAdmin
        ? "calendar"
        : "my_reservations";
      const nextView: AppView =
        p.view && (p.view !== "admin_portal" || hasAdminTabAccess)
          ? p.view
          : p.adminTab && hasAdminTabAccess
            ? "admin_portal"
            : roleDefault;

      setCurrentView(nextView);
      setActiveMobileTab(nextView);

      if (nextView === "admin_portal" && hasAdminTabAccess) {
        const nextAdminTab: NavAdminTab = isRoomServant
          ? "dashboard"
          : p.adminTab || "dashboard";
        setInitialAdminTab(nextAdminTab);
        setActiveAdminTabId(nextAdminTab);
        window.dispatchEvent(
          new CustomEvent(ADMIN_TABS_EVENT + ":select", {
            detail: { id: nextAdminTab, fromPopState: true },
          }),
        );
      }

      setSelectedReservationDetailId(!isRoomServant ? p.reservationId : null);
      setReservationDetailInitialTab(p.resTab || "details");
      setSelectedUserId(isAdminOrSuperAdmin ? p.userId : null);

      if (p.date) {
        setCalendarDate(p.date);
      } else if (nextView === "calendar") {
        setCalendarDate(getTodayDateString());
      }

      if (p.instrumentId) {
        const match = allInstruments.find((i) => i.id === p.instrumentId);
        if (match) {
          setSelectedInstrument(match);
        } else {
          setPendingInstrumentId(p.instrumentId);
        }
      } else {
        setSelectedInstrument(null);
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [isAdminOrSuperAdmin, hasAdminTabAccess, isRoomServant, allInstruments]);

  // Listen for Notification click deep-links (via query params or service worker message)
  useEffect(() => {
    const handleUrlDeepLink = () => {
      try {
        const p = readNavParams();
        if (p.reservationId && !isRoomServant) {
          setSelectedReservationDetailId(p.reservationId);
          if (p.adminTab === "messaging") {
            navigateToView("chat", { replace: true });
          } else if (p.resTab === "chat" && !isAdminOrSuperAdmin) {
            navigateToView("chat", { replace: true });
          } else {
            setReservationDetailInitialTab(p.resTab || "details");
            setReservationDetailFromNotifications(
              p.view === "notifications" || !p.view,
            );
          }
        } else if (p.adminTab && isAdminOrSuperAdmin) {
          if (p.adminTab === "messaging") {
            navigateToView("chat", { replace: true });
          } else {
            setInitialAdminTab(p.adminTab);
            setActiveAdminTabId(p.adminTab);
            setCurrentView("admin_portal");
          }
        }
      } catch {
        // non-fatal
      }
    };

    handleUrlDeepLink();

    const onSwMessage = (e: MessageEvent) => {
      if (e.data?.type === "NOTIFICATION_CLICKED" && e.data?.payload) {
        const payload = e.data.payload;
        if (payload.reservationId && !isRoomServant) {
          if (payload.adminTab === "messaging" || payload.tab === "chat") {
            navigateToView("chat");
          }
          openReservationDetail(payload.reservationId, {
            initialTab: payload.tab || "details",
            fromNotifications: true,
          });
        } else if (payload.action === "approvals" && isAdminOrSuperAdmin) {
          navigateToView("admin_portal", { adminTab: "approvals" });
        }
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
      return () => {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      };
    }
  }, [isAdminOrSuperAdmin, isRoomServant, navigateToView, openReservationDetail]);

  // Synchronize mobile bottom tab indicator whenever currentView changes
  useEffect(() => {
    if (
      currentView === "calendar" ||
      currentView === "my_reservations" ||
      currentView === "chat" ||
      currentView === "notifications" ||
      currentView === "admin_portal"
    ) {
      setActiveMobileTab(currentView);
    }
  }, [currentView]);

  // Initial fetch and periodic polling for notifications and chat unread counts
  useEffect(() => {
    const checkUnread = async () => {
      if (!sessionToken) return;
      try {
        const [notifRes, chatRes] = await Promise.all([
          fetch("/api/notifications", {
            headers: {
              Authorization: `Bearer ${sessionToken}`,
            },
          }),
          fetch("/api/reservations/user-conversations/unread-count", {
            headers: {
              Authorization: `Bearer ${sessionToken}`,
            },
          }),
        ]);
        const notifData = await notifRes.json();
        if (notifData.success) {
          setUnreadCount(notifData.unreadCount || 0);
        }
        const chatData = await chatRes.json();
        if (chatData.success && typeof chatData.unreadCount === "number") {
          setUnreadChatCount(chatData.unreadCount);
        }
      } catch {
        // silent fail
      }
    };
    checkUnread();
    const interval = setInterval(checkUnread, 12000);
    return () => clearInterval(interval);
  }, [sessionToken, refreshTrigger]);

  useEffect(() => {
    const fetchPolicyFlag = async () => {
      try {
        const res = await fetch("/api/reservations/limits");
        const data = await res.json();
        if (data.success && data.limits) {
          setPolicyExplainerEnabled(
            data.limits.showPolicyExplainerToUsers ??
              data.limits.show_policy_explainer_to_users ??
              true,
          );
        }
      } catch {
        // default stays true; non-fatal
      }
    };
    fetchPolicyFlag();
  }, []);

  // Callback from Screen 2 when tapping a free slot
  const handleSelectSlot = (
    instrument: Instrument,
    date: string,
    timeHhmm: string,
    durationHours: number,
    initialServiceName?: string,
    initialMusicianName?: string,
  ) => {
    setSelectedSlot({
      instrument,
      date,
      timeHhmm,
      duration: durationHours,
      initialServiceName,
      initialMusicianName,
    });
  };

  // Callback from Screen 2 when tapping a column header
  const handleSelectInstrument = useCallback(
    (instrument: Instrument) => {
      setSelectedInstrument(instrument);
      setInstrumentNavList(allInstruments);
      updateNavParams({ instrumentId: instrument.id }, "push");
    },
    [allInstruments],
  );

  const handleNavigateInstrumentItem = useCallback((instrument: Instrument) => {
    setSelectedInstrument(instrument);
    updateNavParams({ instrumentId: instrument.id }, "replace");
  }, []);

  const handleCloseInstrument = useCallback(() => {
    setSelectedInstrument(null);
    updateNavParams({ instrumentId: null }, "push");
  }, []);

  const handleCalendarDateChange = useCallback((nextDate: string) => {
    setCalendarDate(nextDate);
    updateNavParams({ date: nextDate }, "replace");
  }, []);

  const handleViewInCalendar = useCallback((date: string) => {
    if (!date) return;
    setSelectedReservationDetailId(null);
    setReservationDetailInitialTab("details");
    setReservationDetailFromNotifications(false);
    setReservationDetailFromUserProfile(false);
    setSelectedUserId(null);
    setSelectedInstrument(null);
    setCalendarDate(date);
    setCurrentView("calendar");
    setActiveMobileTab("calendar");
    updateNavParams(
      {
        view: "calendar",
        adminTab: null,
        date,
        reservationId: null,
        resTab: null,
        userId: null,
        instrumentId: null,
      },
      "push",
    );
  }, []);

  const handleReservationSuccess = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  // Global desktop keyboard shortcuts: Cmd/Ctrl+K (quick jump), / (focus search), Esc (close topmost overlay)
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target.isContentEditable
      );
    };

    const focusCurrentSearchInput = () => {
      const candidateIds: string[] = [];
      if (currentView === "my_reservations") {
        candidateIds.push("my-reservations-search-input");
      } else if (currentView === "chat") {
        candidateIds.push("chat-search-input");
      } else if (currentView === "admin_portal") {
        candidateIds.push(
          `${activeAdminTabId}-search-input`,
          "review-search-input",
          "users-search-input",
          "approvals-search-input",
          "instruments-search-input",
          "services-search-input",
          "dashboard-search-input",
          "issue-reports-search-input",
        );
      }
      for (const id of candidateIds) {
        const el = document.getElementById(id) as HTMLInputElement | null;
        if (el && el.offsetParent !== null) {
          el.focus();
          el.select?.();
          return true;
        }
      }
      const fallback = document.querySelector<HTMLInputElement>(
        'main input[id$="-search-input"], main input[type="search"]',
      );
      if (fallback && fallback.offsetParent !== null) {
        fallback.focus();
        fallback.select?.();
        return true;
      }
      return false;
    };

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl + K -> Quick Jump Palette
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsQuickJumpOpen((open) => !open);
        return;
      }

      // `/` -> Focus current tab's search bar (only when idle & not typing)
      if (
        e.key === "/" &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !isQuickJumpOpen &&
        !isAnyModalActive &&
        !isPolicyModalOpen &&
        !isTypingTarget(e.target)
      ) {
        const focused = focusCurrentSearchInput();
        if (focused) {
          e.preventDefault();
        }
        return;
      }

      // `Esc` -> Close topmost open modal/drawer/palette if not already handled
      if (e.key === "Escape" && !e.defaultPrevented) {
        if (isQuickJumpOpen) {
          e.preventDefault();
          setIsQuickJumpOpen(false);
        } else if (isAdminSidebarOpen) {
          e.preventDefault();
          setIsAdminSidebarOpen(false);
        } else if (isPolicyModalOpen) {
          e.preventDefault();
          setIsPolicyModalOpen(false);
        } else if (isMinistryProfileModalOpen) {
          e.preventDefault();
          setIsMinistryProfileModalOpen(false);
        } else if (conditionCheckReservation) {
          e.preventDefault();
          setConditionCheckReservation(null);
        } else if (editingReservation) {
          e.preventDefault();
          setEditingReservation(null);
        } else if (assigningReservation) {
          e.preventDefault();
          setAssigningReservation(null);
        } else if (selectedSlot) {
          e.preventDefault();
          setSelectedSlot(null);
        } else if (selectedInstrument) {
          e.preventDefault();
          handleCloseInstrument();
        } else if (
          selectedReservationDetailId &&
          modalStackOrder === "reservation_over_user"
        ) {
          e.preventDefault();
          handleCloseReservationDetail();
        } else if (selectedUserId) {
          e.preventDefault();
          handleCloseUserProfile();
        } else if (selectedReservationDetailId) {
          e.preventDefault();
          handleCloseReservationDetail();
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [
    currentView,
    activeAdminTabId,
    isQuickJumpOpen,
    isAnyModalActive,
    isPolicyModalOpen,
    isAdminSidebarOpen,
    isMinistryProfileModalOpen,
    conditionCheckReservation,
    editingReservation,
    assigningReservation,
    selectedSlot,
    selectedInstrument,
    selectedReservationDetailId,
    selectedUserId,
    modalStackOrder,
    handleCloseInstrument,
    handleCloseReservationDetail,
    handleCloseUserProfile,
  ]);

  return (
    <div
      id="user-portal-root"
      className="glass-app christmas-portal-root min-h-screen font-sans flex flex-col relative"
    >
      <ChristmasGlassBackdrop />
      {/* Top Application Header */}
      <header className="glass-chrome border-b sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 lg:gap-1.5">
          <div className="flex items-center gap-3 min-w-0">
            {/* ✅ Admin menu trigger — only in Admin Portal view (mobile) */}
            {isAdminOrSuperAdmin && currentView === "admin_portal" && (
              <button
                type="button"
                onClick={() => setIsAdminSidebarOpen(true)}
                className="lg:hidden p-2 -ml-1 rounded-xl text-stone-700 hover:bg-stone-100 transition cursor-pointer shrink-0"
                title={t("common.openAdminMenu")}
                aria-label={t("common.openAdminMenu")}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}

            <img
              src="/logo.png"
              alt="Church logo"
              className="w-10 h-10 rounded-2xl object-cover shadow-sm border border-stone-200 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-bold text-stone-900 text-xs lg:text-xs xl:text-base leading-tight truncate">
                {t("common.appName")}
              </div>
              <div className="text-[10px] lg:text-[9px] xl:text-[11px] text-stone-500 font-medium whitespace-nowrap">
                {t("common.appSubtitle")}
              </div>
            </div>
          </div>

          {/* Navigation View Switcher (Screen 2 vs Screen 5 vs Admin) */}
          <div className="hidden lg:flex items-center bg-stone-100/85 backdrop-blur-md p-1 rounded-2xl border border-white/70 shrink-0">
            <button
              id="nav-btn-calendar"
              type="button"
              onClick={() => {
                setIsNotificationsOpen(false);
                navigateToView("calendar");
              }}
              className={`px-2.5 lg:px-2 xl:px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1 lg:gap-1 xl:gap-1.5 cursor-pointer whitespace-nowrap ${
                currentView === "calendar"
                  ? "bg-white text-stone-900 shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <CalendarDays className="w-3.5 h-3.5 text-amber-800" />
              <span>{t("nav.availabilityCalendar")}</span>
            </button>

            <button
              id="nav-btn-my-reservations"
              type="button"
              onClick={() => {
                setIsNotificationsOpen(false);
                navigateToView("my_reservations");
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                currentView === "my_reservations"
                  ? "bg-white text-stone-900 shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <BookmarkCheck className="w-3.5 h-3.5 text-amber-800" />
              <span>{t("nav.myReservations")}</span>
            </button>

            <button
              id="nav-btn-chat"
              type="button"
              onClick={() => {
                setIsNotificationsOpen(false);
                navigateToView("chat");
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                currentView === "chat"
                  ? "bg-white text-stone-900 shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 text-amber-800" />
              <span>{t("nav.chat", "Chat")}</span>
              {unreadChatCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-yellow-400 animate-pulse ring-1 ring-yellow-500/50" />
              )}
            </button>

            {hasAdminTabAccess && (
              <button
                id="nav-btn-admin-portal"
                type="button"
                onClick={() => {
                  setIsNotificationsOpen(false);
                  navigateToView("admin_portal", { adminTab: "dashboard" });
                }}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  currentView === "admin_portal"
                    ? "bg-white text-stone-900 shadow-2xs"
                    : "text-stone-600 hover:text-stone-900 hover:bg-white/60"
                }`}
              >
                <Shield className="w-3.5 h-3.5 text-amber-800" />
                <span>
                  {isRoomServant
                    ? t("admin.roomServantTitle", {
                        defaultValue: "Room Schedule",
                      })
                    : t("nav.adminPortal")}
                </span>
              </button>
            )}
          </div>

          {/* User Profile & Actions */}
          <div className="flex items-center gap-2 sm:gap-2.5">
            <button
              id="header-quick-jump-btn"
              type="button"
              onClick={() => setIsQuickJumpOpen(true)}
              className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-stone-200 text-stone-600 hover:text-stone-900 hover:bg-stone-50 transition text-xs font-semibold cursor-pointer shrink-0"
              title={t("quickJump.openTooltip", {
                defaultValue: "Quick jump (Ctrl/Cmd+K)",
              })}
              aria-label={t("quickJump.title", { defaultValue: "Quick Jump" })}
            >
              <Search className="w-3.5 h-3.5 text-stone-500" />
              <span className="hidden xl:inline text-[11px] font-medium">
                {t("quickJump.buttonShort", { defaultValue: "Jump" })}
              </span>
              <kbd className="px-1.5 py-0.5 rounded bg-stone-100 border border-stone-200 text-[9px] font-bold text-stone-500 font-mono leading-none">
                ⌘K
              </kbd>
            </button>

            {policyExplainerEnabled && (
              <button
                id="header-policy-help-btn"
                type="button"
                onClick={() => setIsPolicyModalOpen(true)}
                className="p-2 sm:px-3 sm:py-1.5 rounded-xl border border-stone-200 text-stone-700 text-xs font-bold hover:bg-stone-50 transition flex items-center gap-2 cursor-pointer"
                title={t("nav.howBookingWorks")}
              >
                <HelpCircle className="w-4 h-4 text-stone-600" />
                <span className="hidden xl:inline">
                  {t("nav.howBookingWorks")}
                </span>
              </button>
            )}

            {/* Screen 7: Notifications Bell Button */}
            <button
              id="header-notifications-bell-btn"
              type="button"
              onClick={() => navigateToView("notifications")}
              className={`hidden lg:flex relative p-2 sm:px-3 sm:py-1.5 rounded-xl border text-xs font-bold transition items-center gap-2 cursor-pointer ${
                unreadCount > 0
                  ? "bg-amber-50 border-amber-200 text-amber-900 shadow-2xs"
                  : "border-stone-200 text-stone-700 hover:bg-stone-50"
              }`}
              title={t("nav.alerts")}
            >
              <div className="relative">
                <Bell
                  className={`w-4 h-4 ${unreadCount > 0 ? "text-amber-800" : "text-stone-600"}`}
                />
                {unreadCount > 0 && (
                  <span className="absolute -top-1.5 -end-1.5 w-4 h-4 bg-amber-800 text-white font-bold text-[9px] rounded-full flex items-center justify-center ring-2 ring-white">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </div>
              <span className="hidden xl:inline">
                {unreadCount > 0
                  ? `${unreadCount} ${t("nav.alerts")}`
                  : t("nav.alerts")}
              </span>
            </button>

            {/* Profile Dropdown with Arabic / English Language Toggle & Ministry Profile */}
            <LanguageProfileDropdown
              onOpenMinistryProfile={() => setIsMinistryProfileModalOpen(true)}
              hideMinistryProfile={
                currentView === "admin_portal" || hasAdminTabAccess
              }
            />
          </div>
        </div>
      </header>

      {/* Main Content Area — clean floating cards directly over the sanctuary backdrop */}
      <main
        className={`relative flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-7 pb-[calc(6.5rem+env(safe-area-inset-bottom,0px))] lg:pb-8 transition-[padding] duration-200 ${
          isAdminOrSuperAdmin && currentView === "admin_portal"
            ? isRTL
              ? isSidebarCollapsed
                ? "lg:pr-20 lg:pl-6"
                : "lg:pr-72 lg:pl-6"
              : isSidebarCollapsed
                ? "lg:pl-20 lg:pr-6"
                : "lg:pl-72 lg:pr-6"
            : ""
        }`}
      >
        {/* Friendly Web Push Notification Enable Prompt - sequentially rendered after Policy and Install prompts */}
        {showPushPrompt && (
          <PushNotificationPrompt onResolved={handlePushPromptResolved} />
        )}
        {showPushPrompt && pushPromptResolved && isMember && (
          <PasskeyEnablePrompt />
        )}

        <div key={currentView} className="screen-transition-fade">
          {currentView === "calendar" && (
            <AvailabilityCalendar
              initialDate={calendarDate}
              onDateChange={handleCalendarDateChange}
              onSelectSlot={handleSelectSlot}
              onSelectInstrument={handleSelectInstrument}
              refreshTrigger={refreshTrigger}
              onLoadedInstruments={(insts) => {
                if (!isRoomServant) {
                  setAllInstruments(insts);
                }
              }}
              onReservationSuccess={handleReservationSuccess}
              onOpenReservationDetail={
                canViewCalendarDetails
                  ? (reservationId) => {
                      openReservationDetail(reservationId, {
                        initialTab: "details",
                      });
                    }
                  : undefined
              }
            />
          )}
          {currentView === "notifications" && (
            <NotificationsModal
              isOpen={true}
              onClose={() => {
                const defaultView = isAdminOrSuperAdmin
                  ? "calendar"
                  : "my_reservations";
                navigateToView(defaultView);
              }}
              onUnreadCountChange={(cnt) => setUnreadCount(cnt)}
              onOpenAccountApprovals={
                isRoomServant
                  ? undefined
                  : () => {
                      navigateToView("admin_portal", { adminTab: "approvals" });
                    }
              }
              onSelectReservation={
                isRoomServant
                  ? undefined
                  : (reservationId, initialTab) => {
                      openReservationDetail(reservationId, {
                        initialTab: initialTab || "details",
                        fromNotifications: true,
                      });
                    }
              }
              onOpenUserProfile={
                isAdminOrSuperAdmin ? handleOpenUserProfile : undefined
              }
            />
          )}
          {currentView === "my_reservations" && (
            <MyReservations
              allInstruments={allInstruments}
              refreshTrigger={refreshTrigger}
              onOpenConditionCheck={(res) => setConditionCheckReservation(res)}
              onOpenNewReservation={() => {
                setSelectedSlot({
                  instrument: null,
                  date: getTodayDateString(),
                  timeHhmm: "10:00",
                  duration: 2,
                });
              }}
              onSelectReservationDetail={(id, orderedIds) => {
                openReservationDetail(id, {
                  initialTab: "details",
                  orderedIds,
                });
              }}
              onEditReservation={(res) => {
                setEditingReservation(res);
                setReservationDetailFromNotifications(false);
                setReservationDetailFromUserProfile(false);
              }}
              onViewInCalendar={handleViewInCalendar}
            />
          )}
          {currentView === "chat" && (
            <UserChatView
              onOpenReservationDetail={
                isRoomServant
                  ? undefined
                  : (reservationId) => {
                      openReservationDetail(reservationId, {
                        initialTab: "details",
                      });
                    }
              }
              onNavigateToCalendar={() => {
                navigateToView("calendar");
              }}
              onUnreadChatCountChange={(cnt) => setUnreadChatCount(cnt)}
              preselectedReservationId={selectedReservationDetailId}
            />
          )}
          {currentView === "admin_portal" && hasAdminTabAccess && (
            <AdminPortal
              initialTab={isRoomServant ? "dashboard" : initialAdminTab}
              initialReservationId={selectedReservationDetailId}
              onBackToMemberView={() => navigateToView("calendar")}
              onOpenReservationDetail={
                isRoomServant
                  ? undefined
                  : (id, initialTab, orderedIds) => {
                      openReservationDetail(id, {
                        initialTab: initialTab || "details",
                        orderedIds,
                      });
                    }
              }
              onEditReservation={(res) => {
                setEditingReservation(res);
                setReservationDetailFromNotifications(false);
                setReservationDetailFromUserProfile(false);
              }}
              onInstrumentsChanged={() => {
                setRefreshTrigger((prev) => prev + 1);
              }}
              onViewInCalendar={handleViewInCalendar}
              triageDrawerMode={triageDrawerMode}
              onToggleTriageDrawerMode={handleToggleTriageDrawerMode}
            />
          )}
        </div>
      </main>

      {/* Screen 3: Reservation Form Modal */}
      {selectedSlot && (
        <ReservationFormModal
          initialInstrument={selectedSlot.instrument}
          allInstruments={
            allInstruments.length > 0
              ? allInstruments
              : selectedSlot.instrument
                ? [selectedSlot.instrument]
                : []
          }
          initialDate={selectedSlot.date}
          initialTimeHhmm={selectedSlot.timeHhmm}
          initialDuration={selectedSlot.duration}
          initialServiceName={selectedSlot.initialServiceName}
          initialMusicianName={selectedSlot.initialMusicianName}
          onClose={() => setSelectedSlot(null)}
          onSuccess={handleReservationSuccess}
        />
      )}

      {/* Screen 4: Instrument Detail Modal */}
      {selectedInstrument && (
        <InstrumentDetailModal
          instrument={selectedInstrument}
          allInstruments={allInstruments}
          zIndexClass={selectedReservationDetailId ? "z-[115]" : "z-[100]"}
          navigationList={
            instrumentNavList.length > 0 ? instrumentNavList : allInstruments
          }
          onNavigateInstrument={handleNavigateInstrumentItem}
          onClose={handleCloseInstrument}
          onSelectSlot={(inst, date, timeHhmm, durationHours) => {
            handleCloseInstrument();
            setSelectedSlot({
              instrument: inst,
              date,
              timeHhmm,
              duration: durationHours,
            });
          }}
          onInstrumentUpdated={(updatedInst) => {
            setSelectedInstrument(updatedInst);
            setAllInstruments((prev) =>
              prev.map((i) => (i.id === updatedInst.id ? updatedInst : i)),
            );
            setRefreshTrigger((prev) => prev + 1);
          }}
        />
      )}

      {/* Screen 6: Reservation Detail Modal */}
      {selectedReservationDetailId && (
        <ReservationDetailModal
          key={selectedReservationDetailId}
          reservationId={selectedReservationDetailId}
          allInstruments={allInstruments}
          initialTab={reservationDetailInitialTab}
          navigationList={reservationNavList}
          onNavigateItem={handleNavigateReservationItem}
          onTabChange={(nextTab) => {
            setReservationDetailInitialTab(nextTab);
            updateNavParams({ resTab: nextTab }, "replace");
          }}
          autoAdvanceEnabled={autoAdvanceEnabled}
          onToggleAutoAdvance={handleToggleAutoAdvance}
          zIndexClass={
            modalStackOrder === "reservation_over_user" ? "z-[105]" : "z-[100]"
          }
          backButtonTitle={
            reservationDetailFromNotifications
              ? t("reservationDetail.backToNotifications")
              : reservationDetailFromUserProfile
                ? t("reservationDetail.backToProfile") ||
                  "Back to Member Profile"
                : undefined
          }
          onClose={handleCloseReservationDetail}
          onBack={
            reservationDetailFromNotifications
              ? () => {
                  handleCloseReservationDetail();
                  setIsNotificationsOpen(true);
                }
              : reservationDetailFromUserProfile
                ? () => {
                    handleCloseReservationDetail();
                    setModalStackOrder("user_over_reservation");
                  }
                : undefined
          }
          onEdit={(res) => {
            handleCloseReservationDetail();
            setEditingReservation(res);
          }}
          onCancelled={() => {
            setRefreshTrigger((prev) => prev + 1);
          }}
          onNavigateToReservation={(id) => {
            handleNavigateReservationItem(id);
          }}
          onAssignInstrument={
            isAdminOrSuperAdmin
              ? (reservation) => {
                  handleCloseReservationDetail();
                  setAssigningReservation(reservation);
                }
              : undefined
          }
          onOpenUserProfile={
            isAdminOrSuperAdmin ? handleOpenUserProfile : undefined
          }
          onViewInCalendar={handleViewInCalendar}
          onOpenInstrument={(inst) => handleSelectInstrument(inst)}
          layoutMode={
            isAdminOrSuperAdmin &&
            triageDrawerMode &&
            currentView === "admin_portal"
              ? "drawer"
              : "modal"
          }
          onToggleLayoutMode={
            isAdminOrSuperAdmin ? handleToggleTriageDrawerMode : undefined
          }
        />
      )}

      {/* Assign Instrument Modal (opened in place from the reservation detail) */}
      {assigningReservation && (
        <AssignInstrumentModal
          isOpen={true}
          reservation={assigningReservation}
          isSeries={Boolean(
            assigningReservation.series_id || assigningReservation.seriesId,
          )}
          isReassign={Boolean(assigningReservation._isReassign)}
          onClose={() => setAssigningReservation(null)}
          onSuccess={() => {
            setAssigningReservation(null);
            setRefreshTrigger((prev) => prev + 1);
          }}
        />
      )}

      {/* Edit Reservation Modal */}
      {editingReservation && (
        <EditReservationModal
          reservation={editingReservation}
          allInstruments={allInstruments}
          initialScope={editingReservation._initialScope}
          initialSelectedIds={editingReservation._selectedOccurrenceIds}
          onClose={() => setEditingReservation(null)}
          onSuccess={() => {
            setEditingReservation(null);
            setRefreshTrigger((prev) => prev + 1);
          }}
          onReassignReservation={
            isAdminOrSuperAdmin
              ? (reservation) => {
                  setEditingReservation(null);
                  setAssigningReservation({
                    ...reservation,
                    _isReassign: true,
                  });
                }
              : undefined
          }
        />
      )}

      <PolicyExplainerModal
        isOpen={isPolicyModalOpen}
        onClose={() => setIsPolicyModalOpen(false)}
      />

      {/* Add to Home Screen / Install App Prompt Modal */}
      <InstallAppPrompt
        isOpen={showInstallPrompt}
        onClose={handleInstallModalClose}
        isInstalled={isInstalled}
        canPromptNatively={canPromptNatively}
        isIOSManualInstall={isIOSManualInstall}
        isAndroidManualInstall={isAndroidManualInstall}
        promptInstall={promptInstall}
        onDismiss={dismissInstallPrompt}
      />

      {/* Musician Ministry Profile Modal (Celebration of Service) */}
      {isMinistryProfileModalOpen && (
        <MusicianMinistryProfileModal
          isOpen={isMinistryProfileModalOpen}
          onClose={() => setIsMinistryProfileModalOpen(false)}
        />
      )}

      {/* Handover Condition & Damage Check Modal */}
      {conditionCheckReservation && (
        <ConditionCheckModal
          isOpen={Boolean(conditionCheckReservation)}
          reservation={conditionCheckReservation}
          onClose={() => setConditionCheckReservation(null)}
          onSaved={() => {
            setRefreshTrigger((prev) => prev + 1);
          }}
        />
      )}

      {/* User Profile Modal (Admin / Super Admin) */}
      {selectedUserId && isAdminOrSuperAdmin && (
        <UserDetailModal
          userId={selectedUserId}
          isOpen={Boolean(selectedUserId)}
          onClose={handleCloseUserProfile}
          navigationList={userNavList}
          onNavigateUser={handleNavigateUserItem}
          zIndexClass={
            modalStackOrder === "user_over_reservation" ? "z-[105]" : "z-[100]"
          }
          onSelectReservation={(resId) => {
            openReservationDetail(resId, {
              initialTab: "details",
              fromUserProfile: true,
            });
          }}
          isSuperAdmin={Boolean(
            profile?.role === "super_admin" || profile?.isSuperAdmin,
          )}
          sessionToken={sessionToken}
          onUserUpdated={() => setRefreshTrigger((prev) => prev + 1)}
        />
      )}

      {/* Mobile Floating Action Button (FAB) for fast 1-tap booking */}
      {currentView === "calendar" && !isAnyModalActive && (
        <button
          type="button"
          id="mobile-fast-book-fab"
          onClick={() => {
            if (allInstruments.length > 0) {
              setSelectedSlot({
                instrument: null,
                date: getTodayDateString(),
                timeHhmm: "10:00",
                duration: 2,
              });
            }
          }}
          className={`lg:hidden fixed bottom-[calc(var(--mobile-bottom-nav-height,0px)+0.75rem)] ${
            isRTL ? "left-4" : "right-4"
          } z-40 bg-amber-800 hover:bg-amber-900 active:scale-95 text-white font-bold rounded-full py-3 px-4 shadow-xl flex items-center gap-2 border border-amber-900/20 transition-all touch-manipulation`}
          aria-label={t("myReservations.newReservation")}
        >
          <Plus className="w-4 h-4 stroke-[2.5]" />
          <span className="text-xs font-bold whitespace-nowrap">
            {isRTL ? "حجز آلة" : "Reserve"}
          </span>
        </button>
      )}

      {/* ✅ Mobile Bottom Navigation Bar — polished */}
      <nav
        id="mobile-bottom-nav"
        className={`lg:hidden fixed bottom-0 left-0 right-0 z-[75] glass-chrome border-t pb-[env(safe-area-inset-bottom)] transition-all duration-200 ${
          isAnyModalActive
            ? "translate-y-full pointer-events-none opacity-0 invisible"
            : "translate-y-0 opacity-100 visible"
        }`}
        style={{
          transform: isAnyModalActive ? "translateY(100%)" : "translateZ(0)",
        }}
        dir={isRTL ? "rtl" : "ltr"}
        aria-hidden={isAnyModalActive}
      >
        <div className="flex items-stretch justify-around max-w-lg mx-auto px-1">
          {/* Calendar */}
          <button
            type="button"
            id="bottom-nav-calendar"
            onClick={() => {
              setIsNotificationsOpen(false);
              navigateToView("calendar");
            }}
            aria-current={activeMobileTab === "calendar" ? "page" : undefined}
            className="relative flex-1 flex flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 px-1 transition-all duration-200 cursor-pointer touch-manipulation active:scale-95 group"
          >
            {/* Active pill background behind icon */}
            <div
              className={`relative flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${
                activeMobileTab === "calendar"
                  ? "bg-amber-800 shadow-sm"
                  : "bg-transparent group-hover:bg-stone-100"
              }`}
            >
              <CalendarDays
                className={`w-[18px] h-[18px] transition-colors ${
                  activeMobileTab === "calendar"
                    ? "text-white"
                    : "text-stone-500 group-hover:text-stone-700"
                }`}
              />
            </div>
            <span
              className={`text-[10px] font-semibold leading-none mt-0.5 transition-colors ${
                activeMobileTab === "calendar"
                  ? "text-amber-900"
                  : "text-stone-500 group-hover:text-stone-700"
              }`}
            >
              {t("nav.calendarShort")}
            </span>
          </button>

          {/* My Bookings */}
          <button
            type="button"
            id="bottom-nav-bookings"
            onClick={() => {
              setIsNotificationsOpen(false);
              navigateToView("my_reservations");
            }}
            aria-current={
              activeMobileTab === "my_reservations" ? "page" : undefined
            }
            className="relative flex-1 flex flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 px-1 transition-all duration-200 cursor-pointer touch-manipulation active:scale-95 group"
          >
            <div
              className={`relative flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${
                activeMobileTab === "my_reservations"
                  ? "bg-amber-800 shadow-sm"
                  : "bg-transparent group-hover:bg-stone-100"
              }`}
            >
              <BookmarkCheck
                className={`w-[18px] h-[18px] transition-colors ${
                  activeMobileTab === "my_reservations"
                    ? "text-white"
                    : "text-stone-500 group-hover:text-stone-700"
                }`}
              />
            </div>
            <span
              className={`text-[10px] font-semibold leading-none mt-0.5 transition-colors ${
                activeMobileTab === "my_reservations"
                  ? "text-amber-900"
                  : "text-stone-500 group-hover:text-stone-700"
              }`}
            >
              {t("nav.bookingsShort")}
            </span>
          </button>

          {/* User Reservation Chat (Beside Notifications) */}
          <button
            type="button"
            id="bottom-nav-chat"
            onClick={() => {
              setIsNotificationsOpen(false);
              navigateToView("chat");
            }}
            aria-current={activeMobileTab === "chat" ? "page" : undefined}
            className="relative flex-1 flex flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 px-1 transition-all duration-200 cursor-pointer touch-manipulation active:scale-95 group"
          >
            <div
              className={`relative flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${
                activeMobileTab === "chat"
                  ? "bg-amber-800 shadow-sm"
                  : "bg-transparent group-hover:bg-stone-100"
              }`}
            >
              <MessageSquare
                className={`w-[18px] h-[18px] transition-colors ${
                  activeMobileTab === "chat"
                    ? "text-white"
                    : "text-stone-500 group-hover:text-stone-700"
                }`}
              />
              {unreadChatCount > 0 && (
                <span
                  className={`absolute -top-1 -right-0.5 min-w-[16px] h-[16px] px-1 text-yellow-950 font-black text-[9px] rounded-full flex items-center justify-center ring-2 transition-colors ${
                    activeMobileTab === "chat"
                      ? "bg-yellow-400 ring-amber-800"
                      : "bg-yellow-400 ring-white"
                  }`}
                >
                  {unreadChatCount > 9 ? "9+" : unreadChatCount}
                </span>
              )}
            </div>
            <span
              className={`text-[10px] font-semibold leading-none mt-0.5 transition-colors ${
                activeMobileTab === "chat"
                  ? "text-amber-900"
                  : "text-stone-500 group-hover:text-stone-700"
              }`}
            >
              {t("nav.chatShort", "Chat")}
            </span>
          </button>

          {/* Notifications */}
          <button
            type="button"
            id="bottom-nav-notifications"
            onClick={() => {
              navigateToView("notifications");
            }}
            aria-current={
              activeMobileTab === "notifications" ? "page" : undefined
            }
            className="relative flex-1 flex flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 px-1 transition-all duration-200 cursor-pointer touch-manipulation active:scale-95 group"
          >
            <div
              className={`relative flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${
                activeMobileTab === "notifications"
                  ? "bg-amber-800 shadow-sm"
                  : "bg-transparent group-hover:bg-stone-100"
              }`}
            >
              <Bell
                className={`w-[18px] h-[18px] transition-colors ${
                  activeMobileTab === "notifications"
                    ? "text-white"
                    : "text-stone-500 group-hover:text-stone-700"
                }`}
              />
              {unreadCount > 0 && (
                <span
                  className={`absolute -top-1 -right-0.5 min-w-[16px] h-[16px] px-1 text-white font-bold text-[9px] rounded-full flex items-center justify-center ring-2 transition-colors ${
                    activeMobileTab === "notifications"
                      ? "bg-amber-600 ring-amber-800"
                      : "bg-amber-600 ring-white"
                  }`}
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </div>
            <span
              className={`text-[10px] font-semibold leading-none mt-0.5 transition-colors ${
                activeMobileTab === "notifications"
                  ? "text-amber-900"
                  : "text-stone-500 group-hover:text-stone-700"
              }`}
            >
              {t("nav.alerts")}
            </span>
          </button>

          {/* Admin Portal — admins and room servants */}
          {hasAdminTabAccess && (
            <button
              type="button"
              id="bottom-nav-admin"
              onClick={() => {
                setIsNotificationsOpen(false);
                navigateToView("admin_portal", { adminTab: "dashboard" });
              }}
              aria-current={
                activeMobileTab === "admin_portal" ? "page" : undefined
              }
              className="relative flex-1 flex flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 px-1 transition-all duration-200 cursor-pointer touch-manipulation active:scale-95 group"
            >
              <div
                className={`relative flex items-center justify-center w-12 h-7 rounded-full transition-all duration-200 ${
                  activeMobileTab === "admin_portal"
                    ? "bg-amber-800 shadow-sm"
                    : "bg-transparent group-hover:bg-stone-100"
                }`}
              >
                <Shield
                  className={`w-[18px] h-[18px] transition-colors ${
                    activeMobileTab === "admin_portal"
                      ? "text-white"
                      : "text-stone-500 group-hover:text-stone-700"
                  }`}
                />
              </div>
              <span
                className={`text-[10px] font-semibold leading-none mt-0.5 transition-colors ${
                  activeMobileTab === "admin_portal"
                    ? "text-amber-900"
                    : "text-stone-500 group-hover:text-stone-700"
                }`}
              >
                {isRoomServant
                  ? t("admin.roomServantTitle", {
                      defaultValue: "Room Schedule",
                    })
                  : t("nav.adminShort")}
              </span>
            </button>
          )}
        </div>
      </nav>

      {/* ✅ Admin Sidebar — desktop collapsible & RTL aware; mobile drawer */}
      {isAdminOrSuperAdmin && currentView === "admin_portal" && (
        <>
          {/* Backdrop (mobile only) */}
          {isAdminSidebarOpen && (
            <div
              className="fixed inset-x-0 top-16 bottom-0 z-[60] bg-black/50 backdrop-blur-xs lg:hidden animate-in fade-in duration-150"
              onClick={() => setIsAdminSidebarOpen(false)}
              aria-hidden="true"
            />
          )}

          {/* Sidebar panel */}
          <aside
            dir={isRTL ? "rtl" : "ltr"}
            className={`fixed top-16 z-[80] glass-chrome flex-col h-[calc(100dvh-4rem)] pb-[env(safe-area-inset-bottom)] transition-all duration-200 lg:flex ${
              isRTL
                ? "right-0 border-l lg:border-l"
                : "left-0 border-r lg:border-r"
            } ${
              isSidebarCollapsed
                ? "lg:w-20 w-72 max-w-[85vw]"
                : "lg:w-72 w-72 max-w-[85vw]"
            } ${
              isAdminSidebarOpen
                ? `flex translate-x-0 ${
                    isRTL ? "drawer-slide-rtl" : "drawer-slide-ltr"
                  }`
                : `hidden lg:flex ${
                    isRTL
                      ? "translate-x-full lg:translate-x-0"
                      : "-translate-x-full lg:translate-x-0"
                  }`
            }`}
            aria-label={t("common.adminNav")}
          >
            {/* Header inside sidebar */}
            <div
              className={`flex items-center justify-between px-3.5 py-3 border-b border-stone-200 shrink-0 ${
                isSidebarCollapsed ? "lg:px-2.5 lg:justify-center" : ""
              }`}
            >
              <div
                className={`flex items-center gap-2.5 min-w-0 ${
                  isSidebarCollapsed ? "lg:hidden" : ""
                }`}
              >
                <div className="w-9 h-9 rounded-2xl bg-amber-800 text-white flex items-center justify-center shrink-0 shadow-2xs">
                  <LayoutDashboard className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-stone-900 truncate">
                    {profile?.role === "super_admin"
                      ? t("admin.consoleTitle")
                      : t("admin.adminTitle")}
                  </div>
                  <div className="text-[10px] text-stone-500 truncate">
                    {t("admin.consoleSubtitle")}
                  </div>
                </div>
              </div>

              {/* Collapsed view top icon (desktop only) */}
              {isSidebarCollapsed && (
                <div
                  className="hidden lg:flex w-9 h-9 rounded-2xl bg-amber-800 text-white items-center justify-center shrink-0 shadow-2xs cursor-pointer"
                  onClick={toggleSidebarCollapsed}
                  title={t("admin.sidebar.expandSidebar")}
                >
                  <LayoutDashboard className="w-4 h-4" />
                </div>
              )}

              {/* Mobile Close Button */}
              <button
                type="button"
                onClick={() => setIsAdminSidebarOpen(false)}
                className="lg:hidden shrink-0 p-2 -mr-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition cursor-pointer"
                aria-label={t("common.closeAdminMenu")}
              >
                <X className="w-4 h-4" />
              </button>

              {/* Desktop Collapse / Expand Toggle Button */}
              <button
                type="button"
                id="btn-desktop-toggle-admin-sidebar"
                onClick={toggleSidebarCollapsed}
                className={`hidden lg:flex p-1.5 rounded-xl text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition cursor-pointer shrink-0 ${
                  isSidebarCollapsed ? "mt-2" : ""
                }`}
                title={
                  isSidebarCollapsed
                    ? t("admin.sidebar.expandSidebar")
                    : t("admin.sidebar.collapseSidebar")
                }
                aria-label={
                  isSidebarCollapsed
                    ? t("admin.sidebar.expandSidebar")
                    : t("admin.sidebar.collapseSidebar")
                }
              >
                {isRTL ? (
                  isSidebarCollapsed ? (
                    <ChevronLeft className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )
                ) : isSidebarCollapsed ? (
                  <ChevronRight className="w-4 h-4" />
                ) : (
                  <ChevronLeft className="w-4 h-4" />
                )}
              </button>
            </div>

            {/* Tabs List */}
            <div className="flex-1 overflow-y-auto py-2 px-2 space-y-3">
              {/* Operations section */}
              {(() => {
                const filteredOps = adminTabs.filter(
                  (tab) => tab.section === "operations",
                );

                return (
                  <div>
                    {!isSidebarCollapsed && (
                      <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                        {t("admin.sidebar.operationsSection")}
                      </div>
                    )}
                    <nav className="space-y-1">
                      {filteredOps.map((tab) => {
                        const isActive =
                          currentView === "admin_portal" &&
                          activeAdminTabId === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => {
                              window.dispatchEvent(
                                new CustomEvent(ADMIN_TABS_EVENT + ":select", {
                                  detail: { id: tab.id },
                                }),
                              );
                              setActiveAdminTabId(tab.id);
                              setInitialAdminTab(tab.id as NavAdminTab);
                              setCurrentView("admin_portal");
                              setActiveMobileTab("admin_portal");
                              setIsNotificationsOpen(false);
                              setIsAdminSidebarOpen(false);
                            }}
                            title={isSidebarCollapsed ? tab.label : undefined}
                            className={`w-full flex items-center ${
                              isSidebarCollapsed
                                ? "lg:justify-center px-2 py-2.5"
                                : "justify-between px-3 py-2"
                            } rounded-xl text-xs font-bold transition-all cursor-pointer relative group ${
                              isActive
                                ? "bg-amber-50 text-amber-950 border border-amber-200/80 shadow-2xs font-extrabold"
                                : "text-stone-600 hover:text-stone-900 hover:bg-stone-50 border border-transparent"
                            }`}
                          >
                            {/* Active border bar indicator */}
                            {isActive && (
                              <span
                                className={`hidden lg:block absolute top-1.5 bottom-1.5 w-1 bg-amber-800 rounded-full ${
                                  isRTL ? "right-0.5" : "left-0.5"
                                }`}
                              />
                            )}

                            <div
                              className={`flex items-center gap-2.5 min-w-0 ${
                                isSidebarCollapsed ? "lg:justify-center" : ""
                              }`}
                            >
                              {(() => {
                                const TabIcon =
                                  tab.Icon || getAdminTabIcon(tab.id);
                                return (
                                  <TabIcon
                                    className={`w-4 h-4 shrink-0 transition-colors ${
                                      isActive
                                        ? "text-amber-800"
                                        : "text-stone-500 group-hover:text-amber-800"
                                    }`}
                                  />
                                );
                              })()}
                              <span
                                className={`truncate ${
                                  isSidebarCollapsed ? "lg:hidden" : ""
                                }`}
                              >
                                {tab.label}
                              </span>
                            </div>

                            {/* Badge count */}
                            {typeof tab.count === "number" &&
                              tab.count > 0 &&
                              (isSidebarCollapsed ? (
                                <span className="absolute -top-1 -end-1 lg:flex hidden px-1 min-w-[16px] h-4 rounded-full text-[9px] font-extrabold bg-amber-700 text-white items-center justify-center ring-2 ring-white">
                                  {tab.count > 9 ? "9+" : tab.count}
                                </span>
                              ) : (
                                <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-200">
                                  {tab.count > 9 ? "9+" : tab.count}
                                </span>
                              ))}
                          </button>
                        );
                      })}
                    </nav>
                  </div>
                );
              })()}

              {/* Super Admin section */}
              {(profile?.role === "super_admin" || profile?.isSuperAdmin) &&
                (() => {
                  const filteredSuper = adminTabs.filter(
                    (tab) => tab.section === "super_admin",
                  );

                  return (
                    <div className="pt-1">
                      {!isSidebarCollapsed && (
                        <div className="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                          <Sparkles className="w-3 h-3 text-amber-700 shrink-0" />
                          <span>{t("admin.sidebar.superAdminSection")}</span>
                        </div>
                      )}
                      <nav className="space-y-1">
                        {filteredSuper.map((tab) => {
                          const isActive =
                            currentView === "admin_portal" &&
                            activeAdminTabId === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => {
                                window.dispatchEvent(
                                  new CustomEvent(
                                    ADMIN_TABS_EVENT + ":select",
                                    {
                                      detail: { id: tab.id },
                                    },
                                  ),
                                );
                                setActiveAdminTabId(tab.id);
                                setInitialAdminTab(tab.id as NavAdminTab);
                                setCurrentView("admin_portal");
                                setActiveMobileTab("admin_portal");
                                setIsNotificationsOpen(false);
                                setIsAdminSidebarOpen(false);
                              }}
                              title={isSidebarCollapsed ? tab.label : undefined}
                              className={`w-full flex items-center ${
                                isSidebarCollapsed
                                  ? "lg:justify-center px-2 py-2.5"
                                  : "justify-between px-3 py-2"
                              } rounded-xl text-xs font-bold transition-all cursor-pointer relative group ${
                                isActive
                                  ? "bg-amber-100 text-amber-950 border border-amber-300 shadow-2xs font-extrabold"
                                  : "text-stone-600 hover:text-amber-950 hover:bg-amber-50/60 border border-transparent"
                              }`}
                            >
                              {/* Active border bar indicator */}
                              {isActive && (
                                <span
                                  className={`hidden lg:block absolute top-1.5 bottom-1.5 w-1 bg-amber-800 rounded-full ${
                                    isRTL ? "right-0.5" : "left-0.5"
                                  }`}
                                />
                              )}

                              <div
                                className={`flex items-center gap-2.5 min-w-0 ${
                                  isSidebarCollapsed ? "lg:justify-center" : ""
                                }`}
                              >
                                {(() => {
                                  const TabIcon =
                                    tab.Icon || getAdminTabIcon(tab.id);
                                  return (
                                    <TabIcon
                                      className={`w-4 h-4 shrink-0 transition-colors ${
                                        isActive
                                          ? "text-amber-800"
                                          : "text-stone-500 group-hover:text-amber-800"
                                      }`}
                                    />
                                  );
                                })()}
                                <span
                                  className={`truncate ${
                                    isSidebarCollapsed ? "lg:hidden" : ""
                                  }`}
                                >
                                  {tab.label}
                                </span>
                              </div>

                              {typeof tab.count === "number" &&
                                tab.count > 0 &&
                                (isSidebarCollapsed ? (
                                  <span className="absolute -top-1 -end-1 lg:flex hidden px-1 min-w-[16px] h-4 rounded-full text-[9px] font-extrabold bg-amber-700 text-white items-center justify-center ring-2 ring-white">
                                    {tab.count > 9 ? "9+" : tab.count}
                                  </span>
                                ) : (
                                  <span className="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-200/60 text-amber-950 border border-amber-300/60">
                                    {tab.count > 9 ? "9+" : tab.count}
                                  </span>
                                ))}
                            </button>
                          );
                        })}
                      </nav>
                    </div>
                  );
                })()}
            </div>

            {/* Bottom Return to Member View quick link */}
            <div className="p-2 border-t border-stone-200 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCurrentView("calendar");
                  setActiveMobileTab("calendar");
                }}
                title={t("admin.returnToCalendar")}
                className={`w-full flex items-center ${
                  isSidebarCollapsed
                    ? "justify-center p-2.5"
                    : "gap-2 px-3 py-2"
                } rounded-xl text-xs font-semibold text-stone-500 hover:text-stone-800 hover:bg-stone-100 transition cursor-pointer`}
              >
                <ArrowLeft
                  className={`w-4 h-4 shrink-0 ${isRTL ? "rotate-180" : ""}`}
                />
                {!isSidebarCollapsed && (
                  <span className="truncate">
                    {t("admin.returnToCalendar")}
                  </span>
                )}
              </button>
            </div>
          </aside>
        </>
      )}

      {/* Global Quick-Jump Command Palette (Cmd/Ctrl + K) */}
      <QuickJumpPalette
        isOpen={isQuickJumpOpen}
        onClose={() => setIsQuickJumpOpen(false)}
        hasAdminTabAccess={hasAdminTabAccess}
        isAdminOrSuperAdmin={Boolean(isAdminOrSuperAdmin)}
        isRoomServant={isRoomServant}
        adminTabs={adminTabs}
        instruments={allInstruments}
        onNavigateView={(view, opts) => {
          setIsNotificationsOpen(false);
          navigateToView(view, opts);
        }}
        onSelectAdminTab={(tabId) => {
          setIsNotificationsOpen(false);
          const safeTab = isRoomServant ? "dashboard" : tabId;
          setActiveAdminTabId(safeTab);
          setInitialAdminTab(safeTab);
          setCurrentView("admin_portal");
          setActiveMobileTab("admin_portal");
          window.dispatchEvent(
            new CustomEvent(ADMIN_TABS_EVENT + ":select", {
              detail: { id: safeTab },
            }),
          );
          updateNavParams(
            { view: "admin_portal", adminTab: safeTab },
            "push",
          );
        }}
        onSelectInstrument={(inst) => {
          handleSelectInstrument(inst);
        }}
        onJumpToDate={(dateStr) => {
          handleViewInCalendar(dateStr);
        }}
      />
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <div className="min-h-[100svh] w-full bg-white">
          <AppRoot />
        </div>
      </ThemeProvider>
    </AuthProvider>
  );
}

const AppRoot: React.FC = () => {
  const { firebaseUser, loading } = useAuth();
  const installPrompt = useInstallPrompt();

  if (loading) {
    return (
      <div
        key="loading"
        dir="ltr"
        lang="en"
        className="screen-transition-fade relative flex min-h-[100svh] items-center justify-center overflow-hidden bg-stone-950 px-5 text-center text-white"
      >
        <img
          src="/auth-bg.png"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-stone-950/55" />
        <div className="relative flex flex-col items-center">
          <img
            src="/logo.png"
            alt="St. Mark Musicians"
            className="mb-6 h-28 w-28 rounded-3xl bg-white object-contain p-1.5 shadow-2xl"
          />
          <p className="text-lg font-medium text-stone-200">Welcome to</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
            St. Mark Musicians
          </h1>
        </div>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div key="auth" className="screen-transition-fade">
        <AuthScreen installPrompt={installPrompt} />
      </div>
    );
  }

  return (
    <div key="portal" className="screen-transition-fade">
      <UserPortalMain installPrompt={installPrompt} />
    </div>
  );
};
