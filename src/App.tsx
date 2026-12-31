import React, { useState, useEffect, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { AuthProvider, useAuth } from "./contexts/AuthContext.tsx";
import { ThemeProvider, useTheme } from "./contexts/ThemeContext.tsx";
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
  Moon,
  Sun,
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
  const [activeAdminTabId, setActiveAdminTabId] = useState<string>("dashboard");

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
  const { isDark, toggleTheme } = useTheme();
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
  // Navigation View: 'calendar' (Screen 2) | 'my_reservations' (Screen 5) | 'chat' | 'admin_portal'
  const [currentView, setCurrentView] = useState<
    "calendar" | "my_reservations" | "chat" | "admin_portal" | "notifications"
  >(() => (isAdminOrSuperAdmin ? "calendar" : "my_reservations"));
  const hasInitializedRoleViewRef = useRef<string | null>(null);

  useEffect(() => {
    if (profile?.id && hasInitializedRoleViewRef.current !== profile.id) {
      hasInitializedRoleViewRef.current = profile.id;
      const targetView = isAdminOrSuperAdmin ? "calendar" : "my_reservations";
      setCurrentView(targetView);
      setActiveMobileTab(targetView);
    }
  }, [profile?.id, isAdminOrSuperAdmin]);

  const prevViewRef = useRef<typeof currentView | null>(null);
  useEffect(() => {
    if (prevViewRef.current !== null && prevViewRef.current !== currentView) {
      window.scrollTo({ top: 0, behavior: "auto" });
    }
    prevViewRef.current = currentView;
  }, [currentView]);
  const [initialAdminTab, setInitialAdminTab] = useState<
    | "dashboard"
    | "review"
    | "approvals"
    | "instruments"
    | "issue_reports"
    | "users"
    | "analytics"
    | "messaging"
    | "door_passcodes"
  >("dashboard");

  // Modals & Active Selections
  const [selectedSlot, setSelectedSlot] = useState<SelectedSlotInfo | null>(
    null,
  );
  const [selectedInstrument, setSelectedInstrument] =
    useState<Instrument | null>(null);

  // Screen 6 (Reservation Detail Modal) and Edit Modal
  const [selectedReservationDetailId, setSelectedReservationDetailId] =
    useState<string | null>(null);
  const [reservationDetailInitialTab, setReservationDetailInitialTab] =
    useState<"details" | "chat">("details");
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
  const [activeMobileTab, setActiveMobileTab] = useState<
    "calendar" | "my_reservations" | "chat" | "notifications" | "admin_portal"
  >(() => (isAdminOrSuperAdmin ? "calendar" : "my_reservations"));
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

  // User Profile Modal with URL query param sync (?userId=<id>)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      return params.get("userId") || null;
    }
    return null;
  });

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

  const handleOpenUserProfile = (userId: string) => {
    setSelectedUserId(userId);
    setModalStackOrder("user_over_reservation");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("userId", userId);
      window.history.pushState({}, "", url.toString());
    }
  };

  const handleCloseUserProfile = () => {
    setSelectedUserId(null);
    setReservationDetailFromUserProfile(false);
    setModalStackOrder("reservation_over_user");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("userId");
      window.history.pushState({}, "", url.toString());
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      setSelectedUserId(params.get("userId") || null);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Listen for Notification click deep-links (via query params or service worker message)
  useEffect(() => {
    const handleUrlDeepLink = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const resId = params.get("reservationId");
        const tab = params.get("tab") as "details" | "chat" | null;
        const adminTab = params.get("adminTab");

        if (resId && !isRoomServant) {
          setSelectedReservationDetailId(resId);
          if (adminTab === "messaging") {
            setCurrentView("chat");
            setActiveMobileTab("chat");
          } else if (tab === "chat" && !isAdminOrSuperAdmin) {
            setCurrentView("chat");
            setActiveMobileTab("chat");
          } else {
            setReservationDetailInitialTab(tab || "details");
            setReservationDetailFromNotifications(true);
          }
          window.history.replaceState(
            {},
            document.title,
            window.location.pathname,
          );
        } else if (adminTab && isAdminOrSuperAdmin) {
          if (adminTab === "messaging") {
            setCurrentView("chat");
            setActiveMobileTab("chat");
          } else {
            setInitialAdminTab(adminTab as any);
            setCurrentView("admin_portal");
          }
          window.history.replaceState(
            {},
            document.title,
            window.location.pathname,
          );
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
          setSelectedReservationDetailId(payload.reservationId);
          if (payload.adminTab === "messaging" || payload.tab === "chat") {
            setCurrentView("chat");
            setActiveMobileTab("chat");
          } else {
            setReservationDetailInitialTab(payload.tab || "details");
            setReservationDetailFromNotifications(true);
          }
        } else if (payload.action === "approvals" && isAdminOrSuperAdmin) {
          setInitialAdminTab("approvals");
          setCurrentView("admin_portal");
        }
      }
    };

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
      return () => {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      };
    }
  }, [isAdminOrSuperAdmin]);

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
  const handleSelectInstrument = (instrument: Instrument) => {
    setSelectedInstrument(instrument);
  };

  const handleReservationSuccess = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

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
                setCurrentView("calendar");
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
                setCurrentView("my_reservations");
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
                setCurrentView("chat");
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
                  setInitialAdminTab("dashboard");
                  setCurrentView("admin_portal");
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
              onClick={() => setCurrentView("notifications")}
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
                  <span className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-amber-800 text-white font-bold text-[9px] rounded-full flex items-center justify-center ring-2 ring-white">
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

            {/* Quick Dark / Light Mode Toggle (also available inside profile dropdown on mobile) */}
            <button
              id="header-theme-toggle-btn"
              type="button"
              onClick={toggleTheme}
              className="hidden sm:flex p-2 rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-50 transition items-center justify-center cursor-pointer shrink-0"
              aria-label={
                isDark
                  ? isRTL
                    ? "تفعيل الوضع الفاتح"
                    : "Switch to light mode"
                  : isRTL
                    ? "تفعيل الوضع الداكن"
                    : "Switch to dark mode"
              }
              title={
                isDark
                  ? isRTL
                    ? "الوضع الفاتح"
                    : "Light mode"
                  : isRTL
                    ? "الوضع الداكن"
                    : "Dark mode"
              }
            >
              {isDark ? (
                <Sun className="w-4 h-4 text-amber-800" />
              ) : (
                <Moon className="w-4 h-4 text-amber-800" />
              )}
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
                      setSelectedReservationDetailId(reservationId);
                      setReservationDetailInitialTab("details");
                      setReservationDetailFromNotifications(false);
                      setReservationDetailFromUserProfile(false);
                      setModalStackOrder("reservation_over_user");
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
                setCurrentView(defaultView);
                setActiveMobileTab(defaultView);
              }}
              onUnreadCountChange={(cnt) => setUnreadCount(cnt)}
              onOpenAccountApprovals={
                isRoomServant
                  ? undefined
                  : () => {
                      setInitialAdminTab("approvals");
                      setCurrentView("admin_portal");
                    }
              }
              onSelectReservation={
                isRoomServant
                  ? undefined
                  : (reservationId, initialTab) => {
                      setSelectedReservationDetailId(reservationId);
                      setReservationDetailInitialTab(initialTab || "details");
                      setReservationDetailFromNotifications(true);
                      setReservationDetailFromUserProfile(false);
                      setModalStackOrder("reservation_over_user");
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
              onSelectReservationDetail={(id) => {
                setSelectedReservationDetailId(id);
                setReservationDetailFromNotifications(false);
                setReservationDetailFromUserProfile(false);
                setModalStackOrder("reservation_over_user");
              }}
              onEditReservation={(res) => {
                setEditingReservation(res);
                setReservationDetailFromNotifications(false);
                setReservationDetailFromUserProfile(false);
              }}
            />
          )}
          {currentView === "chat" && (
            <UserChatView
              onOpenReservationDetail={
                isRoomServant
                  ? undefined
                  : (reservationId) => {
                      setSelectedReservationDetailId(reservationId);
                      setReservationDetailInitialTab("details");
                      setReservationDetailFromNotifications(false);
                      setReservationDetailFromUserProfile(false);
                      setModalStackOrder("reservation_over_user");
                    }
              }
              onNavigateToCalendar={() => {
                setCurrentView("calendar");
                setActiveMobileTab("calendar");
              }}
              onUnreadChatCountChange={(cnt) => setUnreadChatCount(cnt)}
              preselectedReservationId={selectedReservationDetailId}
            />
          )}
          {currentView === "admin_portal" && hasAdminTabAccess && (
            <AdminPortal
              initialTab={isRoomServant ? "dashboard" : initialAdminTab}
              initialReservationId={selectedReservationDetailId}
              onBackToMemberView={() => setCurrentView("calendar")}
              onOpenReservationDetail={
                isRoomServant
                  ? undefined
                  : (id, initialTab) => {
                      setSelectedReservationDetailId(id);
                      setReservationDetailInitialTab(initialTab || "details");
                      setReservationDetailFromNotifications(false);
                      setReservationDetailFromUserProfile(false);
                      setModalStackOrder("reservation_over_user");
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
          onClose={() => setSelectedInstrument(null)}
          onSelectSlot={(inst, date, timeHhmm, durationHours) => {
            setSelectedInstrument(null);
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
          onClose={() => {
            setSelectedReservationDetailId(null);
            setReservationDetailInitialTab("details");
            setReservationDetailFromNotifications(false);
            setReservationDetailFromUserProfile(false);
            setModalStackOrder("user_over_reservation");
          }}
          onBack={
            reservationDetailFromNotifications
              ? () => {
                  setSelectedReservationDetailId(null);
                  setReservationDetailInitialTab("details");
                  setReservationDetailFromNotifications(false);
                  setIsNotificationsOpen(true);
                }
              : reservationDetailFromUserProfile
                ? () => {
                    setSelectedReservationDetailId(null);
                    setReservationDetailInitialTab("details");
                    setReservationDetailFromUserProfile(false);
                    setModalStackOrder("user_over_reservation");
                  }
                : undefined
          }
          onEdit={(res) => {
            setSelectedReservationDetailId(null);
            setReservationDetailInitialTab("details");
            setReservationDetailFromNotifications(false);
            setReservationDetailFromUserProfile(false);
            setEditingReservation(res);
          }}
          onCancelled={() => {
            setRefreshTrigger((prev) => prev + 1);
          }}
          onNavigateToReservation={(id) => {
            setSelectedReservationDetailId(id);
          }}
          onAssignInstrument={
            isAdminOrSuperAdmin
              ? (reservation) => {
                  setSelectedReservationDetailId(null);
                  setAssigningReservation(reservation);
                }
              : undefined
          }
          onOpenUserProfile={
            isAdminOrSuperAdmin ? handleOpenUserProfile : undefined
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
          zIndexClass={
            modalStackOrder === "user_over_reservation" ? "z-[105]" : "z-[100]"
          }
          onSelectReservation={(resId) => {
            setSelectedReservationDetailId(resId);
            setReservationDetailInitialTab("details");
            setReservationDetailFromNotifications(false);
            setReservationDetailFromUserProfile(true);
            setModalStackOrder("reservation_over_user");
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
          className={`lg:hidden fixed bottom-20 ${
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
              setActiveMobileTab("calendar");
              setCurrentView("calendar");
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
              setActiveMobileTab("my_reservations");
              setCurrentView("my_reservations");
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
              setActiveMobileTab("chat");
              setCurrentView("chat");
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
              setActiveMobileTab("notifications");
              setCurrentView("notifications");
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
                setActiveMobileTab("admin_portal");
                setInitialAdminTab("dashboard");
                setCurrentView("admin_portal");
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
                                <span className="absolute -top-1 -right-1 lg:flex hidden px-1 min-w-[16px] h-4 rounded-full text-[9px] font-extrabold bg-amber-700 text-white items-center justify-center ring-2 ring-white">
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
                                  <span className="absolute -top-1 -right-1 lg:flex hidden px-1 min-w-[16px] h-4 rounded-full text-[9px] font-extrabold bg-amber-700 text-white items-center justify-center ring-2 ring-white">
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
            className="mb-6 h-28 w-28 rounded-3xl border border-white/20 bg-white object-contain p-1.5 shadow-2xl"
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
