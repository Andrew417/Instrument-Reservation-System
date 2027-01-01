import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext.tsx";
import { Instrument } from "./AvailabilityCalendar.tsx";
import { REJECTION_REASON_PRESETS } from "../constants/reservationPresets.ts";
import { PolicyExplainerModal } from "./PolicyExplainerModal.tsx";
import {
  formatDisplayDate,
  formatHhmmTo12Hour,
  getCairoDateString,
  getCairoTimeString,
  isConditionCheckWindowOpen,
} from "../lib/date-utils";
import { useWindowExpiryTimer } from "../hooks/useWindowExpiryTimer";
import {
  ConditionCheckModal,
  CONDITION_TAG_OPTIONS,
} from "./ConditionCheckModal.tsx";
import { getReservationInstrumentDisplayName } from "../lib/instrument-display";
import {
  isFlexibleTimeEnabled,
  formatFlexibleDuration,
} from "../lib/dev-flags";
import {
  Calendar,
  Clock,
  Music2,
  DollarSign,
  Shield,
  ShieldCheck,
  Camera,
  Sun,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
  X,
  Repeat,
  ArrowRight,
  ArrowLeft,
  Info,
  User,
  Phone,
  FileText,
  Trash2,
  Edit,
  ChevronRight,
  Upload,
  ExternalLink,
  MessageSquare,
  History,
  Image as ImageIcon,
  Check,
  Send,
  Pencil,
  MoreHorizontal,
  Church,
  KeyRound,
  Loader2,
  Lock,
  SkipForward,
  CalendarDays,
  Link2,
  PanelRight,
  Maximize2,
} from "lucide-react";
import {
  ModalNavStepper,
  resolveStepState,
  useModalSteppingShortcuts,
} from "./shared/ModalNavStepper";
import { CopyButton } from "./shared/CopyButton";
import { getStatusColor } from "../lib/status-colors.ts";
import { adminFetch } from "../lib/auth-helpers";
import { sortConfirmedPasscodesForReservation } from "../lib/door-passcode-helpers";
import {
  notifyDoorPasscodesChanged,
  onDoorPasscodesChanged,
} from "../lib/door-passcodes-sync";
import type { DoorPasscodeItem } from "./admin/tabs/DoorPasscodesTab";

function formatMessageTime(dateInput: any): string {
  if (!dateInput) return "";
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return "";
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const time = d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${formatDisplayDate(iso)} • ${formatHhmmTo12Hour(time)}`;
}

function formatRelativeMessageTime(dateInput: any, isRTL = false): string {
  if (!dateInput) return "";
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return "";
  const now = new Date();
  const diffMs = now.getTime() - d.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return isRTL ? "الآن" : "Just now";
  if (diffMins < 60) return isRTL ? `منذ ${diffMins} د` : `${diffMins}m ago`;
  if (diffHours < 24) return isRTL ? `منذ ${diffHours} س` : `${diffHours}h ago`;
  if (diffDays === 1) return isRTL ? "أمس" : "1d ago";
  if (diffDays < 30) return isRTL ? `منذ ${diffDays} يوم` : `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return isRTL ? `منذ ${diffMonths} شهر` : `${diffMonths}mo ago`;
  const diffYears = Math.floor(diffDays / 365);
  return isRTL ? `منذ ${diffYears} سنة` : `${diffYears}y ago`;
}

export interface ReservationDetailModalProps {
  reservationId: string;
  allInstruments: Instrument[];
  onClose: () => void;
  onBack?: () => void;
  backButtonTitle?: string;
  onEdit: (reservation: any) => void;
  onCancelled: () => void;
  onNavigateToReservation?: (id: string) => void;
  initialTab?: "details" | "chat" | "history";
  onOpenUserProfile?: (userId: string) => void;
  zIndexClass?: string;
  onAssignInstrument?: (reservation: any) => void;
  navigationList?: string[];
  onNavigateItem?: (id: string) => void;
  onTabChange?: (tab: "details" | "chat" | "history") => void;
  autoAdvanceEnabled?: boolean;
  onToggleAutoAdvance?: (enabled: boolean) => void;
  onViewInCalendar?: (date: string) => void;
  onOpenInstrument?: (instrument: Instrument) => void;
  layoutMode?: "modal" | "drawer";
  onToggleLayoutMode?: () => void;
}

export const ReservationDetailModal: React.FC<ReservationDetailModalProps> = ({
  reservationId,
  allInstruments,
  onClose,
  onBack,
  backButtonTitle,
  onEdit,
  onCancelled,
  onNavigateToReservation,
  initialTab = "details",
  onOpenUserProfile,
  zIndexClass = "z-50",
  onAssignInstrument,
  navigationList,
  onNavigateItem,
  onTabChange,
  autoAdvanceEnabled = false,
  onToggleAutoAdvance,
  onViewInCalendar,
  onOpenInstrument,
  layoutMode = "modal",
  onToggleLayoutMode,
}) => {
  const isDrawer = layoutMode === "drawer";
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === "ar";
  const ArrowIcon = isRTL ? ArrowLeft : ArrowRight;
  const { profile, sessionToken } = useAuth();
  const isAdminViewer = Boolean(
    profile?.role === "admin" ||
    profile?.role === "super_admin" ||
    profile?.isSuperAdmin,
  );
  const isRoomServant = profile?.role === "room_servant";

  const [activeTab, setActiveTab] = useState<"details" | "chat" | "history">(
    initialTab || "details",
  );

  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab]);

  const stepState = React.useMemo(
    () => resolveStepState(navigationList, reservationId),
    [navigationList, reservationId],
  );
  const canStep = Boolean(
    onNavigateItem && stepState.total > 1 && stepState.index >= 0,
  );
  const autoAdvanceTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
      }
    };
  }, []);

  const handleStepPrev = React.useCallback(() => {
    if (stepState.prevItem && onNavigateItem) {
      onNavigateItem(stepState.prevItem);
    }
  }, [stepState.prevItem, onNavigateItem]);

  const handleStepNext = React.useCallback(() => {
    if (stepState.nextItem && onNavigateItem) {
      onNavigateItem(stepState.nextItem);
    }
  }, [stepState.nextItem, onNavigateItem]);

  const switchTab = React.useCallback(
    (tab: "details" | "chat" | "history") => {
      setActiveTab(tab);
      onTabChange?.(tab);
    },
    [onTabChange],
  );

  const [reservation, setReservation] = useState<any | null>(null);
  const [showPolicyExplainer, setShowPolicyExplainer] = useState(false);
  const [seriesOccurrences, setSeriesOccurrences] = useState<any[]>([]);
  const [adminMessages, setAdminMessages] = useState<any[]>([]);
  const [reservationHistory, setReservationHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyReloadKey, setHistoryReloadKey] = useState(0);
  const [paymentSettings, setPaymentSettings] = useState<{
    instapayNumber: string;
    instapayLink: string;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  // Admin approve / reject
  const [isApproving, setIsApproving] = useState(false);
  const [isRejectOpen, setIsRejectOpen] = useState(false);
  const [rejectMode, setRejectMode] = useState<"single" | "series">("single");
  const [rejectReason, setRejectReason] = useState("");
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [isRejecting, setIsRejecting] = useState(false);

  // Full-day transform
  const [isTransformingFullDay, setIsTransformingFullDay] = useState(false);
  const [fullDayConfirmOpen, setFullDayConfirmOpen] = useState(false);

  // No-show
  const [isNoShowProcessing, setIsNoShowProcessing] = useState(false);

  // Payment screenshot
  const [uploadingScreenshot, setUploadingScreenshot] = useState(false);
  const [screenshotSuccess, setScreenshotSuccess] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingScreenshot, setPendingScreenshot] = useState<{
    dataUrl: string;
    fileName: string;
    sizeBytes: number;
  } | null>(null);
  const [isDeletingScreenshot, setIsDeletingScreenshot] = useState(false);
  const [deleteScreenshotConfirmOpen, setDeleteScreenshotConfirmOpen] =
    useState(false);
  const [isConfirmingPaid, setIsConfirmingPaid] = useState(false);
  const [paidConfirmedThisSession, setPaidConfirmedThisSession] =
    useState(false);

  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showInstrumentDetails, setShowInstrumentDetails] = useState(false);
  const [isConditionModalOpen, setIsConditionModalOpen] = useState(false);
  const conditionWindowNow = useWindowExpiryTimer(30_000);

  // Inline Door access (Admin & Super Admin only)
  const [doorPasscodes, setDoorPasscodes] = useState<DoorPasscodeItem[]>([]);
  const [doorPasscodesLoading, setDoorPasscodesLoading] = useState(false);
  const [doorAccessError, setDoorAccessError] = useState<string | null>(null);
  const [doorPickerExpanded, setDoorPickerExpanded] = useState(false);
  const [doorLabelDrafts, setDoorLabelDrafts] = useState<
    Record<string, string>
  >({});
  const [doorLabelStatus, setDoorLabelStatus] = useState<
    Record<string, "saving" | "saved" | undefined>
  >({});
  const [assigningPasscodeId, setAssigningPasscodeId] = useState<string | null>(
    null,
  );
  const [unassigningDoorAccess, setUnassigningDoorAccess] = useState(false);

  // Cancellation
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelPrompt, setCancelPrompt] = useState<"single" | "series" | null>(
    null,
  );
  const [cancelReasonPreset, setCancelReasonPreset] = useState(
    "Instrument in maintenance",
  );
  const [cancelReasonCustom, setCancelReasonCustom] = useState("");

  const CANCELLATION_REASON_PRESETS = [
    "Instrument in maintenance",
    "Schedule conflict",
    "Duplicate reservation",
    "Policy violation",
    "Urgent event — no other instrument available",
    "Other",
  ];

  // Chat
  const [replyContent, setReplyContent] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const chatInputRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (cancelPrompt) {
          setCancelPrompt(null);
        } else if (showMoreMenu) {
          setShowMoreMenu(false);
        } else if (deleteScreenshotConfirmOpen) {
          setDeleteScreenshotConfirmOpen(false);
        } else if (showInstrumentDetails) {
          setShowInstrumentDetails(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    cancelPrompt,
    showMoreMenu,
    deleteScreenshotConfirmOpen,
    showInstrumentDetails,
    onClose,
  ]);

  useModalSteppingShortcuts({
    enabled:
      canStep &&
      !cancelPrompt &&
      !showMoreMenu &&
      !deleteScreenshotConfirmOpen &&
      !showInstrumentDetails &&
      !isRejectOpen &&
      !showPolicyExplainer &&
      !isConditionModalOpen,
    hasPrev: stepState.hasPrev,
    hasNext: stepState.hasNext,
    onPrev: handleStepPrev,
    onNext: handleStepNext,
    isRTL,
  });

  useEffect(() => {
    if (activeTab === "chat") {
      setTimeout(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 120);
    }
  }, [activeTab, adminMessages.length]);

  const focusChat = () => {
    switchTab("chat");
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
      chatInputRef.current?.focus();
    }, 80);
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const content = replyContent.trim();
    if (!content || sendingReply) return;

    setSendingReply(true);
    setReplyError(null);

    try {
      const res = await fetch(`/api/reservations/${reservationId}/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(sessionToken ? { Authorization: `Bearer ${sessionToken}` } : {}),
        },
        body: JSON.stringify({
          content,
          senderRole: isAdminViewer ? "admin" : "user",
          senderName:
            profile?.name ||
            (isAdminViewer
              ? t("reservationDetail.churchAdministration")
              : t("reservationDetail.member")),
          userId:
            !isAdminViewer && !isRoomServant ? profile?.id : undefined,
          adminId:
            isAdminViewer || isRoomServant ? profile?.id : undefined,
        }),
      });

      const data = await res.json();
      if (data.success && data.message) {
        setAdminMessages((prev) => [...prev, data.message]);
        setReplyContent("");
        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
        }, 80);
      } else {
        setReplyError(data.error || t("reservationDetail.sendError"));
      }
    } catch (err: any) {
      setReplyError(err.message || t("reservationDetail.sendError"));
    } finally {
      setSendingReply(false);
    }
  };

  const loadReservationData = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const authHeaders = sessionToken
        ? { Authorization: `Bearer ${sessionToken}` }
        : undefined;
      const res = await fetch(`/api/reservations/${reservationId}`, {
        headers: authHeaders,
      });
      const data = await res.json();
      if (!res.ok || !data.success || !data.reservation) {
        setErrorMsg(data.error || t("reservationDetail.loadError"));
        setLoading(false);
        return;
      }
      setReservation(data.reservation);

      if (data.reservation.admin_id && isAdminViewer) {
        try {
          const adminRes = await fetch(
            `/api/admin/admins/${data.reservation.admin_id}`,
            {
              headers: {
                Authorization: `Bearer ${sessionToken}`,
                "Content-Type": "application/json",
              },
            },
          );
          if (adminRes.ok) {
            const adminData = await adminRes.json();
            if (adminData.success && adminData.admin) {
              setReservation((prev: any) => ({
                ...prev,
                admin_name: adminData.admin.name,
                admin_phone: adminData.admin.phone_number,
              }));
            }
          }
        } catch (adminErr) {
          console.error("Failed to fetch admin:", adminErr);
        }
      }

      const msgRes = await fetch(
        `/api/reservations/${reservationId}/messages`,
        { headers: authHeaders },
      );
      const msgData = await msgRes.json();
      if (msgData.success && Array.isArray(msgData.messages)) {
        setAdminMessages(msgData.messages);
      }

      if (data.reservation.reservation_type === "outside_church") {
        const payRes = await fetch("/api/reservations/payment-settings");
        const payData = await payRes.json();
        if (payData.success && payData.settings) {
          setPaymentSettings({
            instapayNumber: payData.settings.instapay_number || "0100 123 4567",
            instapayLink:
              payData.settings.instapay_link ||
              "https://ipn.eg/coptic-church-instruments",
          });
        }
      }

      if (data.reservation.series_id) {
        const seriesRes = await fetch(
          `/api/reservations?seriesId=${data.reservation.series_id}`,
          { headers: authHeaders },
        );
        const seriesData = await seriesRes.json();
        if (seriesData.success && Array.isArray(seriesData.reservations)) {
          setSeriesOccurrences(seriesData.reservations);
        }
      }
    } catch (err: any) {
      setErrorMsg(err.message || t("reservationDetail.networkError"));
    } finally {
      setLoading(false);
    }
  };

  const fetchDoorPasscodes = async (silent = false) => {
    if (!isAdminViewer) return;
    if (!silent) {
      setDoorPasscodesLoading(true);
    }
    setDoorAccessError(null);
    try {
      const res = await adminFetch("/door-passcodes", {}, sessionToken);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.error || t("reservationDetail.doorAccess.loadError"),
        );
      }
      const rows: DoorPasscodeItem[] = Array.isArray(data.passcodes)
        ? data.passcodes
        : [];
      setDoorPasscodes(rows);
      setDoorLabelDrafts(() => {
        const next: Record<string, string> = {};
        for (const row of rows) {
          next[row.id] = row.label ?? "";
        }
        return next;
      });
      setReservation((prev: any) => {
        if (!prev?.door_passcode_id) return prev;
        const matched = rows.find((p) => p.id === prev.door_passcode_id) ?? null;
        return {
          ...prev,
          door_passcode: matched,
          door_passcode_id: matched ? matched.id : null,
          door_access_type: matched ? prev.door_access_type : null,
        };
      });
    } catch (err: any) {
      if (!silent) {
        setDoorAccessError(
          err?.message || t("reservationDetail.doorAccess.loadError"),
        );
      }
    } finally {
      if (!silent) {
        setDoorPasscodesLoading(false);
      }
    }
  };

  useEffect(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    setDoorPickerExpanded(false);
    setDoorAccessError(null);
    setIsRejectOpen(false);
    setRejectReason("");
    setRejectError(null);
    setCancelPrompt(null);
    setShowMoreMenu(false);
    setActionNotice(null);
    setErrorMsg(null);
    setPaidConfirmedThisSession(false);
    loadReservationData();
    if (isAdminViewer) {
      void fetchDoorPasscodes(true);
    }
  }, [reservationId, isAdminViewer]);

  useEffect(() => {
    if (activeTab !== "history") return;
    let active = true;
    setHistoryLoading(true);
    setHistoryError(null);
    fetch(`/api/reservations/${reservationId}/history`, {
      headers: sessionToken
        ? { Authorization: `Bearer ${sessionToken}` }
        : undefined,
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok || !data.success || !Array.isArray(data.history)) {
          throw new Error(data.error || t("reservationDetail.history.loadError"));
        }
        if (active) setReservationHistory(data.history);
      })
      .catch((error: unknown) => {
        if (active) {
          setHistoryError(
            error instanceof Error
              ? error.message
              : t("reservationDetail.history.loadError"),
          );
        }
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, historyReloadKey, reservationId, sessionToken, t]);

  useEffect(() => {
    if (!isAdminViewer) return;
    return onDoorPasscodesChanged((source) => {
      if (source !== "modal") {
        void fetchDoorPasscodes(true);
      }
    });
  }, [isAdminViewer, sessionToken]);

  const handleSaveDoorLabel = async (item: DoorPasscodeItem) => {
    const draft = (doorLabelDrafts[item.id] ?? "").trim();
    const current = (item.label ?? "").trim();
    if (draft === current) {
      if ((doorLabelDrafts[item.id] ?? "") !== current) {
        setDoorLabelDrafts((prev) => ({ ...prev, [item.id]: current }));
      }
      return;
    }

    setDoorLabelStatus((prev) => ({ ...prev, [item.id]: "saving" }));
    setDoorAccessError(null);
    try {
      const res = await adminFetch(
        `/door-passcodes/${item.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ label: draft }),
        },
        sessionToken,
      );
      const data = await res.json();
      if (!res.ok || !data.success || !data.passcode) {
        throw new Error(
          data.error || t("reservationDetail.doorAccess.updateError"),
        );
      }
      const updated: DoorPasscodeItem = data.passcode;
      setDoorPasscodes((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      setDoorLabelDrafts((prev) => ({
        ...prev,
        [updated.id]: updated.label ?? "",
      }));
      setReservation((prev: any) =>
        prev?.door_passcode_id === updated.id
          ? { ...prev, door_passcode: updated }
          : prev,
      );
      setDoorLabelStatus((prev) => ({ ...prev, [item.id]: "saved" }));
      notifyDoorPasscodesChanged("modal");
      setTimeout(() => {
        setDoorLabelStatus((prev) =>
          prev[item.id] === "saved" ? { ...prev, [item.id]: undefined } : prev,
        );
      }, 2000);
    } catch (err: any) {
      setDoorLabelStatus((prev) => ({ ...prev, [item.id]: undefined }));
      setDoorAccessError(
        err?.message || t("reservationDetail.doorAccess.updateError"),
      );
    }
  };

  const handleAssignDoorPasscode = async (passcodeId: string) => {
    if (
      !reservation ||
      assigningPasscodeId ||
      unassigningDoorAccess ||
      reservation.status === "completed"
    ) {
      return;
    }
    setAssigningPasscodeId(passcodeId);
    setDoorAccessError(null);
    try {
      const res = await adminFetch(
        `/reservations/${reservation.id}/door-access`,
        {
          method: "PUT",
          body: JSON.stringify({ doorPasscodeId: passcodeId }),
        },
        sessionToken,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.error || t("reservationDetail.doorAccess.updateError"),
        );
      }
      setReservation((prev: any) => ({
        ...prev,
        door_passcode_id: data.doorPasscodeId,
        door_access_type: data.doorAccessType,
        door_passcode: data.doorPasscode,
      }));
      setDoorPickerExpanded(false);
      await fetchDoorPasscodes(true);
      notifyDoorPasscodesChanged("modal");
    } catch (err: any) {
      setDoorAccessError(
        err?.message || t("reservationDetail.doorAccess.updateError"),
      );
    } finally {
      setAssigningPasscodeId(null);
    }
  };

  const handleUnassignDoorPasscode = async () => {
    if (
      !reservation ||
      unassigningDoorAccess ||
      assigningPasscodeId ||
      reservation.status === "completed"
    ) {
      return;
    }
    setUnassigningDoorAccess(true);
    setDoorAccessError(null);
    try {
      const res = await adminFetch(
        `/reservations/${reservation.id}/door-access`,
        {
          method: "PUT",
          body: JSON.stringify({ doorPasscodeId: null }),
        },
        sessionToken,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.error || t("reservationDetail.doorAccess.updateError"),
        );
      }
      setReservation((prev: any) => ({
        ...prev,
        door_passcode_id: null,
        door_access_type: null,
        door_passcode: null,
      }));
      setDoorPickerExpanded(false);
      await fetchDoorPasscodes(true);
      notifyDoorPasscodesChanged("modal");
    } catch (err: any) {
      setDoorAccessError(
        err?.message || t("reservationDetail.doorAccess.updateError"),
      );
    } finally {
      setUnassigningDoorAccess(false);
    }
  };

  const processScreenshotFile = (file: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrorMsg(t("reservationDetail.invalidImageType"));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg(t("reservationDetail.imageTooLarge"));
      return;
    }

    setErrorMsg(null);
    setScreenshotSuccess(false);

    const reader = new FileReader();
    reader.onload = (e) => {
      const base64Url = e.target?.result as string;
      if (!base64Url) {
        setErrorMsg(t("reservationDetail.processImageError"));
        return;
      }
      setPendingScreenshot({
        dataUrl: base64Url,
        fileName: file.name,
        sizeBytes: file.size,
      });
    };
    reader.onerror = () => setErrorMsg(t("reservationDetail.readFileError"));
    reader.readAsDataURL(file);
  };

  const handleDeleteScreenshot = async () => {
    if (isDeletingScreenshot) return;
    setIsDeletingScreenshot(true);
    setErrorMsg(null);

    try {
      const res = await fetch(
        `/api/reservations/${reservationId}/payment-screenshot`,
        {
          method: "DELETE",
          headers: {
            "Content-Type": "application/json",
            ...(sessionToken
              ? { Authorization: `Bearer ${sessionToken}` }
              : {}),
          },
        },
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(
          data.error ||
            t("reservationDetail.deleteScreenshotError") ||
            "Failed to delete payment screenshot.",
        );
        setIsDeletingScreenshot(false);
        setDeleteScreenshotConfirmOpen(false);
        return;
      }

      setReservation((prev: any) => ({
        ...prev,
        payment_screenshot_url: null,
      }));
      setPaidConfirmedThisSession(false);
      setIsDeletingScreenshot(false);
      setDeleteScreenshotConfirmOpen(false);
      setScreenshotSuccess(false);
      setActionNotice({
        message:
          t("reservationDetail.screenshotDeleted") ||
          "Payment screenshot deleted.",
        type: "success",
      });
      setTimeout(() => setActionNotice(null), 4000);
    } catch (err: any) {
      setErrorMsg(
        err.message ||
          t("reservationDetail.deleteScreenshotError") ||
          "Failed to delete payment screenshot.",
      );
      setIsDeletingScreenshot(false);
      setDeleteScreenshotConfirmOpen(false);
    }
  };

  const handleConfirmPaid = async () => {
    if (isConfirmingPaid) return;

    const hasSaved = Boolean(reservation?.payment_screenshot_url);
    const hasPending = Boolean(pendingScreenshot);

    if (!hasSaved && !hasPending) {
      setErrorMsg(
        t("reservationDetail.mustUploadBeforeSave") ||
          "Please upload a payment screenshot first.",
      );
      setTimeout(() => setErrorMsg(null), 4000);
      return;
    }

    setIsConfirmingPaid(true);
    setErrorMsg(null);

    try {
      if (pendingScreenshot) {
        setUploadingScreenshot(true);
        const uploadRes = await fetch(
          `/api/reservations/${reservationId}/payment-screenshot`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${sessionToken}`,
            },
            body: JSON.stringify({ screenshotUrl: pendingScreenshot.dataUrl }),
          },
        );
        const uploadData = await uploadRes.json();
        setUploadingScreenshot(false);

        if (!uploadRes.ok || !uploadData.success) {
          setErrorMsg(
            uploadData.error ||
              t("reservationDetail.uploadError") ||
              "Failed to upload screenshot.",
          );
          setIsConfirmingPaid(false);
          return;
        }

        setReservation((prev: any) => ({
          ...prev,
          payment_screenshot_url: pendingScreenshot.dataUrl,
        }));
        setPendingScreenshot(null);
        setScreenshotSuccess(true);
        setTimeout(() => setScreenshotSuccess(false), 4000);
      }

      const res = await fetch(
        `/api/reservations/${reservationId}/confirm-paid`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(sessionToken
              ? { Authorization: `Bearer ${sessionToken}` }
              : {}),
          },
        },
      );

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(
          data.error ||
            t("reservationDetail.savePaidError") ||
            "Failed to confirm payment.",
        );
        setIsConfirmingPaid(false);
        return;
      }

      setPaidConfirmedThisSession(true);
      setIsConfirmingPaid(false);
      setActionNotice({
        message:
          t("reservationDetail.savePaidSuccess") ||
          "Payment confirmed. Church administration has been notified.",
        type: "success",
      });
      setTimeout(() => setActionNotice(null), 5000);
    } catch (err: any) {
      setErrorMsg(
        err.message ||
          t("reservationDetail.savePaidError") ||
          "Failed to confirm payment.",
      );
      setIsConfirmingPaid(false);
      setUploadingScreenshot(false);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") setDragActive(true);
    else if (e.type === "dragleave") setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files?.[0])
      processScreenshotFile(e.dataTransfer.files[0]);
  };

  const handleCancelExecution = async (mode: "single" | "series") => {
    if (!profile) return;
    setIsCancelling(true);
    setErrorMsg(null);
    try {
      const cancellationReason = isAdminViewer
        ? cancelReasonPreset === "Other"
          ? cancelReasonCustom.trim() || undefined
          : cancelReasonPreset
        : undefined;

      const res = await fetch(`/api/reservations/${reservationId}/cancel`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          userId: profile.id,
          cancelMode: mode,
          cancellationReason,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t("reservationDetail.cancelFailed"));
        setIsCancelling(false);
        setCancelPrompt(null);
        return;
      }

      setIsCancelling(false);
      setCancelPrompt(null);
      onCancelled();
      onClose();
    } catch (err: any) {
      setErrorMsg(err.message || t("reservationDetail.cancelError"));
      setIsCancelling(false);
      setCancelPrompt(null);
    }
  };

  const handleAdminTransformFullDay = async () => {
    if (!isAdminViewer || isTransformingFullDay) return;
    setIsTransformingFullDay(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/admin/reservations/${reservationId}/transform-full-day`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken || ""}`,
          },
        },
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.error ||
            t("reservationDetail.transformToFullDayError") ||
            "Failed to transform reservation to full day.",
        );
      }
      setIsTransformingFullDay(false);
      setFullDayConfirmOpen(false);
      setActionNotice({
        message:
          t("reservationDetail.transformToFullDaySuccess") ||
          "Reservation successfully transformed to Full Day!",
        type: "success",
      });
      await loadReservationData();
    } catch (err: any) {
      setErrorMsg(
        err.message || "Failed to transform reservation to full day.",
      );
      setIsTransformingFullDay(false);
    }
  };

  const handleAdminApprove = async (mode: "single" | "series" = "single") => {
    if (!isAdminViewer || isApproving) return;
    setIsApproving(true);
    setErrorMsg(null);
    try {
      let url = `/api/admin/reservations/${reservationId}/approve`;
      if (mode === "series" && reservation?.series_id) {
        url = `/api/admin/reservations/series/${reservation.series_id}/approve`;
      }

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken || ""}`,
        },
        body: JSON.stringify({ adminId: profile?.id }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t("reservationDetail.approveFailed"));
        setIsApproving(false);
        return;
      }

      setReservation((prev: any) => ({ ...prev, status: "approved" }));
      if (mode === "series" && reservation?.series_id) {
        setSeriesOccurrences((prev) =>
          prev.map((occ) => ({ ...occ, status: "approved" })),
        );
      }

      setActionNotice({
        message:
          mode === "series"
            ? t("reservationDetail.seriesApproved")
            : t("reservationDetail.singleApproved"),
        type: "success",
      });

      const nextTargetId =
        autoAdvanceEnabled && onNavigateItem ? stepState.nextItem : null;
      setIsRejectOpen(false);
      onCancelled();
      if (nextTargetId && onNavigateItem) {
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          onNavigateItem(nextTargetId);
        }, 220);
      }
    } catch (err: any) {
      setErrorMsg(err.message || t("reservationDetail.approveNetworkError"));
    } finally {
      setIsApproving(false);
    }
  };

  const handleAdminReject = async () => {
    if (!isAdminViewer || isRejecting) return;
    if (!rejectReason.trim()) {
      setRejectError(t("reservationDetail.rejectReasonRequired"));
      return;
    }

    setRejectError(null);
    setIsRejecting(true);
    setErrorMsg(null);

    try {
      let url = `/api/admin/reservations/${reservationId}/reject`;
      if (rejectMode === "series" && reservation?.series_id) {
        url = `/api/admin/reservations/series/${reservation.series_id}/reject`;
      }

      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken || ""}`,
        },
        body: JSON.stringify({
          reason: rejectReason.trim(),
          adminId: profile?.id,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || t("reservationDetail.rejectFailed"));
        setIsRejecting(false);
        return;
      }

      setReservation((prev: any) => ({
        ...prev,
        status: "rejected",
        rejection_reason: rejectReason.trim(),
      }));

      if (rejectMode === "series" && reservation?.series_id) {
        setSeriesOccurrences((prev) =>
          prev.map((occ) => ({
            ...occ,
            status: "rejected",
            rejection_reason: rejectReason.trim(),
          })),
        );
      }

      setIsRejectOpen(false);
      setRejectReason("");
      setActionNotice({
        message:
          rejectMode === "series"
            ? t("reservationDetail.seriesRejected")
            : t("reservationDetail.singleRejected"),
        type: "success",
      });

      const nextTargetId =
        autoAdvanceEnabled && onNavigateItem ? stepState.nextItem : null;
      onCancelled();
      if (nextTargetId && onNavigateItem) {
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          onNavigateItem(nextTargetId);
        }, 220);
      }
    } catch (err: any) {
      setErrorMsg(err.message || t("reservationDetail.rejectNetworkError"));
    } finally {
      setIsRejecting(false);
    }
  };

  const handleMarkNoShow = async () => {
    if (!isAdminViewer || isNoShowProcessing) return;
    setIsNoShowProcessing(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/admin/reservations/${reservationId}/mark-no-show`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken || ""}`,
          },
        },
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to mark as no-show.");
      }
      setReservation((prev: any) => ({
        ...prev,
        is_no_show: true,
        no_show_marked_at:
          data.reservation?.noShowMarkedAt || new Date().toISOString(),
        no_show_admin_name:
          data.reservation?.noShowAdminName || profile?.name || "Administrator",
      }));
      setActionNotice({
        message:
          t("common.markNoShowSuccess") || "Reservation marked as No-Show.",
        type: "success",
      });
      onCancelled();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to mark as no-show.");
    } finally {
      setIsNoShowProcessing(false);
    }
  };

  const handleUnmarkNoShow = async () => {
    if (!isAdminViewer || isNoShowProcessing) return;
    setIsNoShowProcessing(true);
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/api/admin/reservations/${reservationId}/unmark-no-show`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken || ""}`,
          },
        },
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to unmark no-show.");
      }
      setReservation((prev: any) => ({
        ...prev,
        is_no_show: false,
        no_show_marked_at: null,
        no_show_admin_id: null,
        no_show_admin_name: null,
      }));
      setActionNotice({
        message: t("common.unmarkNoShowSuccess") || "No-Show status removed.",
        type: "success",
      });
      onCancelled();
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to unmark no-show.");
    } finally {
      setIsNoShowProcessing(false);
    }
  };

  // ---------- Loading & Not-Found ----------
  if (loading) {
    return (
      <div
        className={`fixed inset-0 ${zIndexClass} flex ${
          isDrawer
            ? "items-stretch justify-center lg:justify-end bg-stone-900/60 backdrop-blur-xs lg:bg-transparent lg:backdrop-blur-none lg:pointer-events-none"
            : "items-center justify-center bg-stone-900/60 backdrop-blur-xs p-4"
        } pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]`}
        dir={isRTL ? "rtl" : "ltr"}
      >
        <div
          className={`bg-white p-8 text-center space-y-4 shadow-2xl border border-stone-200 flex flex-col items-center justify-center ${
            isDrawer
              ? "w-full lg:w-[min(34rem,46vw)] lg:h-full lg:rounded-none lg:border-y-0 lg:border-e-0 lg:border-s lg:pointer-events-auto"
              : "rounded-2xl max-w-md w-full"
          }`}
        >
          <div className="w-8 h-8 border-2 border-amber-800 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-bold text-stone-600">
            {t("reservationDetail.loadingDetails")}
          </p>
        </div>
      </div>
    );
  }

  if (!reservation) {
    return (
      <div
        className={`fixed inset-0 ${zIndexClass} flex ${
          isDrawer
            ? "items-stretch justify-center lg:justify-end bg-stone-900/60 backdrop-blur-xs lg:bg-transparent lg:backdrop-blur-none lg:pointer-events-none"
            : "items-center justify-center bg-stone-900/60 backdrop-blur-xs p-4"
        } pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]`}
        dir={isRTL ? "rtl" : "ltr"}
      >
        <div
          className={`bg-white p-6 space-y-4 shadow-2xl border border-stone-200 ${
            isDrawer
              ? "w-full lg:w-[min(34rem,46vw)] lg:h-full lg:rounded-none lg:border-y-0 lg:border-e-0 lg:border-s lg:pointer-events-auto"
              : "rounded-2xl max-w-md w-full"
          }`}
        >
          <div className="flex items-center gap-2 text-red-700">
            <AlertCircle className="w-5 h-5" />
            <h3 className="font-bold text-sm">
              {t("reservationDetail.notFound")}
            </h3>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed">
            {errorMsg || t("reservationDetail.notFoundDesc")}
          </p>
          <button
            onClick={onClose}
            className="w-full h-10 bg-stone-900 hover:bg-stone-800 text-white rounded-xl text-sm font-bold cursor-pointer transition"
          >
            {t("reservationDetail.close")}
          </button>
        </div>
      </div>
    );
  }

  const startUtc = new Date(reservation.start_time || reservation.startTime);
  const endUtc = new Date(reservation.end_time || reservation.endTime);
  const rawDate =
    reservation.reservation_date ||
    (reservation.start_time
      ? String(reservation.start_time).substring(0, 10)
      : getCairoDateString(startUtc));
  const dateStr = formatDisplayDate(rawDate);
  const timeStr =
    reservation.start_hhmm && reservation.end_hhmm
      ? `${formatHhmmTo12Hour(reservation.start_hhmm)} – ${formatHhmmTo12Hour(reservation.end_hhmm)}`
      : `${formatHhmmTo12Hour(getCairoTimeString(startUtc))} – ${formatHhmmTo12Hour(getCairoTimeString(endUtc))}`;
  const durationHours = (
    (endUtc.getTime() - startUtc.getTime()) /
    (3600 * 1000)
  )
    .toFixed(1)
    .replace(".0", "");

  const isPast = endUtc < new Date();
  const isCancelled =
    reservation.status === "cancelled" || reservation.status === "rejected";
  const isApproved =
    reservation.status === "approved" ||
    reservation.status === "ongoing" ||
    reservation.status === "completed";
  const isPending = reservation.status === "pending";
  const isCompleted = reservation.status === "completed";
  const isExpired = reservation.status === "expired";
  const isNoShow = Boolean(reservation.is_no_show);
  const isFullDay = Boolean(
    reservation.is_full_day ||
    reservation.isFullDay ||
    (reservation.start_hhmm === "09:00" && reservation.end_hhmm === "22:00") ||
    Number(durationHours) >= 13,
  );
  const hoursSinceEnd =
    (new Date().getTime() - endUtc.getTime()) / (3600 * 1000);
  const canMarkNoShow =
    isAdminViewer &&
    isCompleted &&
    !isNoShow &&
    hoursSinceEnd >= 0 &&
    hoursSinceEnd <= 48;
  const canUnmarkNoShow = isAdminViewer && isNoShow;
  const isOutsideChurch = reservation.reservation_type === "outside_church";
  const isApprovedOutsideChurch = isApproved && isOutsideChurch;
  const isAdminBooked = Boolean(
    reservation.booked_by_admin || reservation.bookedByAdmin,
  );
  const showDoorAccessCard =
    isAdminViewer &&
    (reservation.status === "approved" ||
      reservation.status === "ongoing" ||
      reservation.status === "completed");
  const isDoorAccessReadOnly = reservation.status === "completed";
  const assignedDoorPasscode: DoorPasscodeItem | null =
    reservation.door_passcode || null;
  const ownerNameForDoorMatch =
    reservation.user_name || reservation.admin_name || null;
  const musicianNameForDoorMatch =
    reservation.musician_name || reservation.musicianName || null;
  const confirmedDoorPasscodes = sortConfirmedPasscodesForReservation(
    doorPasscodes,
    ownerNameForDoorMatch,
    musicianNameForDoorMatch,
  );
  const conditionCheckWindowOpen = isConditionCheckWindowOpen(
    reservation,
    conditionWindowNow,
  );

  const previewScreenshotUrl =
    pendingScreenshot?.dataUrl || reservation.payment_screenshot_url || null;
  const hasAnyScreenshot = Boolean(previewScreenshotUrl);
  const isPendingOnly =
    Boolean(pendingScreenshot) && !reservation.payment_screenshot_url;

  const statusLabel = (status: string) =>
    ({
      approved: t("reservationDetail.approved"),
      pending: t("reservationDetail.pending"),
      rejected: t("reservationDetail.rejected"),
      cancelled: t("reservationDetail.cancelled"),
      ongoing: t("reservationDetail.ongoing"),
      completed: t("reservationDetail.completed"),
      expired: t("reservationDetail.expired") || "Expired",
    })[status] || status;

  const isOwner = Boolean(
    (reservation.user_id && profile?.id === reservation.user_id) ||
      (!reservation.user_id &&
        reservation.admin_id &&
        profile?.id === reservation.admin_id),
  );
  const isHiddenMemberDoorStatus =
    reservation.status === "cancelled" ||
    reservation.status === "rejected" ||
    reservation.status === "auto_rejected" ||
    reservation.status === "expired";
  const showMemberDoorAccessCard =
    !isAdminViewer && !isRoomServant && isOwner && !isHiddenMemberDoorStatus;
  const canManageReservation = isAdminViewer || isOwner;
  const canCancelNow = !isPast && !isCancelled && !isCompleted;
  const needsAssignment = Boolean(
    reservation.is_type_request && !reservation.instrument_id,
  );
  const showApprove = isAdminViewer && isPending && !needsAssignment;
  const showAssign =
    isAdminViewer &&
    isPending &&
    needsAssignment &&
    Boolean(onAssignInstrument);
  const showReject = isAdminViewer && isPending;
  const showSavePayment =
    isOwner &&
    !isAdminViewer &&
    isOutsideChurch &&
    isApprovedOutsideChurch &&
    canCancelNow;
  const showCancel =
    canManageReservation && canCancelNow && !showApprove && !showAssign;
  const showNoShowToggle =
    isAdminViewer && isCompleted && (canMarkNoShow || canUnmarkNoShow);
  const showMoreButton =
    canManageReservation &&
    reservation.status !== "cancelled" &&
    !isPast &&
    !isCompleted;
  const showFooter =
    showApprove ||
    showAssign ||
    showReject ||
    showSavePayment ||
    showCancel ||
    showNoShowToggle;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex ${
        isDrawer
          ? "items-stretch justify-center sm:items-center lg:items-stretch lg:justify-end bg-stone-900/60 backdrop-blur-xs lg:bg-transparent lg:backdrop-blur-none lg:pointer-events-none p-0 sm:p-4 lg:p-0"
          : "items-stretch sm:items-center justify-center bg-stone-900/60 backdrop-blur-xs p-0 sm:p-4"
      }`}
      dir={isRTL ? "rtl" : "ltr"}
    >
      <div
        className={`bg-white shadow-2xl w-full z-10 flex flex-col overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] ${
          isDrawer
            ? "sm:rounded-2xl sm:border sm:border-stone-200 sm:max-w-xl h-full sm:h-auto sm:max-h-[92vh] lg:pointer-events-auto lg:w-[min(34rem,46vw)] lg:max-w-none lg:h-full lg:max-h-screen lg:rounded-none lg:border-y-0 lg:border-e-0 lg:border-s lg:border-stone-300 lg:shadow-[-12px_0_40px_-16px_rgba(0,0,0,0.35)] rtl:lg:shadow-[12px_0_40px_-16px_rgba(0,0,0,0.35)]"
            : "sm:rounded-2xl sm:border sm:border-stone-200 sm:max-w-xl h-full sm:h-auto sm:max-h-[92vh]"
        }`}
      >
        {/* Modal Top Header */}
        <div className="shrink-0 bg-stone-900 text-white px-4 sm:px-5 py-3 sm:py-3.5 flex items-center justify-between border-b border-stone-800">
          <div className="flex items-center gap-3 min-w-0">
            {/* Back button (if any) */}
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="w-9 h-9 -ml-1 rounded-full bg-stone-800 text-stone-300 hover:text-white hover:bg-stone-700 active:bg-stone-600 flex items-center justify-center transition cursor-pointer shrink-0 touch-manipulation"
                aria-label={
                  backButtonTitle || t("reservationDetail.backToNotifications")
                }
              >
                <ArrowIcon className="w-4.5 h-4.5" />
              </button>
            )}

            <div className="w-9 h-9 rounded-2xl bg-amber-800 text-amber-100 flex items-center justify-center font-bold shadow-xs shrink-0">
              <Music2 className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[13px] sm:text-sm font-bold text-white leading-tight truncate">
                {t("reservationDetail.title")}
              </h2>
              <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                <p className="text-[10px] sm:text-[11px] text-stone-400 truncate">
                  {getReservationInstrumentDisplayName(
                    reservation,
                    isAdminViewer,
                  ) || "Instrument"}{" "}
                  · <span className="font-mono">#{reservation.id.substring(0, 6)}</span>
                </p>
                <CopyButton
                  value={reservation.id}
                  tone="dark"
                  iconOnly
                  title={t("common.copyId", { defaultValue: "Copy booking ID" })}
                />
                <CopyButton
                  value={
                    typeof window !== "undefined"
                      ? `${window.location.origin}${window.location.pathname}?reservationId=${encodeURIComponent(reservation.id)}&resTab=${activeTab}`
                      : ""
                  }
                  tone="dark"
                  iconOnly
                  icon={<Link2 className="w-3 h-3 shrink-0" />}
                  title={t("common.copyLink", { defaultValue: "Copy link" })}
                />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            {canStep && (
              <ModalNavStepper
                currentIndex={stepState.index}
                total={stepState.total}
                onPrev={handleStepPrev}
                onNext={handleStepNext}
                tone="dark"
                isRTL={isRTL}
                disabled={isApproving || isRejecting || isCancelling}
              />
            )}

            <span
              className={`hidden sm:inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase whitespace-nowrap ${getStatusColor(reservation.status)}`}
            >
              {statusLabel(reservation.status)}
            </span>

            {/* 🚫 Edit button — hidden for read-only viewers, completed, or cancelled/rejected reservations */}
            {canManageReservation &&
              (!isPast || isAdminViewer) &&
              !isCancelled &&
              !isCompleted && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onEdit(reservation);
                  }}
                  aria-label={t("reservationDetail.editSlot")}
                  className="shrink-0 w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-stone-800 text-stone-300 hover:text-white hover:bg-stone-700 active:bg-stone-600 transition cursor-pointer touch-manipulation"
                >
                  <Edit className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
                </button>
              )}

            {onToggleLayoutMode && (
              <button
                type="button"
                id="btn-res-detail-toggle-drawer"
                onClick={onToggleLayoutMode}
                title={
                  isDrawer
                    ? t("reservationDetail.centerModal", {
                        defaultValue: "Switch to centered modal",
                      })
                    : t("reservationDetail.sideDrawer", {
                        defaultValue: "Open as side drawer",
                      })
                }
                aria-label={
                  isDrawer
                    ? t("reservationDetail.centerModal", {
                        defaultValue: "Switch to centered modal",
                      })
                    : t("reservationDetail.sideDrawer", {
                        defaultValue: "Open as side drawer",
                      })
                }
                className="hidden lg:flex shrink-0 w-9 h-9 sm:w-10 sm:h-10 items-center justify-center rounded-full bg-stone-800 text-stone-300 hover:text-white hover:bg-stone-700 active:bg-stone-600 transition cursor-pointer touch-manipulation"
              >
                {isDrawer ? (
                  <Maximize2 className="w-4 h-4" />
                ) : (
                  <PanelRight className="w-4 h-4 rtl:scale-x-[-1]" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={t("reservationDetail.close")}
              className="shrink-0 w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center rounded-full bg-stone-800 text-stone-300 hover:text-white hover:bg-stone-700 active:bg-stone-600 transition cursor-pointer touch-manipulation"
            >
              <X className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-3 py-2 bg-stone-900 border-b border-stone-800 shrink-0">
          <div className="flex items-center bg-stone-800 rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => switchTab("details")}
              className={`flex-1 min-w-0 py-1.5 text-[11px] sm:text-xs font-bold rounded-md transition cursor-pointer ${
                activeTab === "details"
                  ? "bg-white text-stone-900 shadow-sm"
                  : "text-stone-400"
              }`}
            >
              {t("reservationDetail.detailsTab")}
            </button>
            <button
              type="button"
              onClick={() => switchTab("history")}
              className={`flex-1 min-w-0 py-1.5 text-[11px] sm:text-xs font-bold rounded-md transition cursor-pointer flex items-center justify-center gap-1 ${
                activeTab === "history"
                  ? "bg-white text-stone-900 shadow-sm"
                  : "text-stone-400"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>{t("reservationDetail.historyTab")}</span>
            </button>
            <button
              type="button"
              onClick={focusChat}
              className={`flex-1 min-w-0 py-1.5 text-[11px] sm:text-xs font-bold rounded-md transition cursor-pointer flex items-center justify-center gap-1 ${
                activeTab === "chat"
                  ? "bg-white text-stone-900 shadow-sm"
                  : "text-stone-400"
              }`}
            >
              <span className="truncate">{t("reservationDetail.chatTab")}</span>
              {adminMessages.length > 0 && (
                <span
                  className={`px-1.5 rounded-full text-[10px] font-bold ${
                    activeTab === "chat"
                      ? "bg-amber-100 text-amber-900"
                      : "bg-stone-700 text-stone-300"
                  }`}
                >
                  {adminMessages.length}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Content */}
        {activeTab === "details" ? (
          <div className="p-3.5 sm:p-5 pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-5 overflow-y-auto overscroll-contain space-y-3 sm:space-y-3.5 flex-1 min-h-0">
            {actionNotice && (
              <div
                className={`p-3 rounded-xl border text-[11px] sm:text-xs font-semibold flex items-center justify-between gap-2 ${
                  actionNotice.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-900"
                    : "bg-red-50 border-red-200 text-red-900"
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {actionNotice.type === "success" ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                  )}
                  <span className="truncate">{actionNotice.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setActionNotice(null)}
                  className="text-stone-400 hover:text-stone-600 p-1 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {errorMsg && (
              <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-red-900 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="text-[11px] sm:text-xs break-words">
                  {errorMsg}
                </div>
              </div>
            )}

            {/* Inline Reject Panel */}
            {isAdminViewer && isPending && isRejectOpen && (
              <div className="bg-red-50/70 border border-red-300 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-[13px] sm:text-sm font-bold text-red-950">
                    {t("reservationDetail.rejectRequest")}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setIsRejectOpen(false);
                      setRejectError(null);
                    }}
                    className="text-stone-400 hover:text-stone-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {reservation.series_id && (
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setRejectMode("single")}
                      className={`flex-1 h-9 rounded-lg font-bold transition cursor-pointer ${
                        rejectMode === "single"
                          ? "bg-red-700 text-white"
                          : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {t("reservationDetail.thisOccurrenceOnly")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRejectMode("series")}
                      className={`flex-1 h-9 rounded-lg font-bold transition cursor-pointer ${
                        rejectMode === "series"
                          ? "bg-red-700 text-white"
                          : "bg-stone-100 text-stone-600"
                      }`}
                    >
                      {t("reservationDetail.entireSeries")}
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {REJECTION_REASON_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setRejectReason(preset);
                        setRejectError(null);
                      }}
                      className={`text-[11px] px-2.5 py-1 rounded-lg border cursor-pointer ${
                        rejectReason === preset
                          ? "bg-red-700 text-white border-red-700 font-bold"
                          : "bg-white text-stone-700 border-red-200"
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>

                <textarea
                  value={rejectReason}
                  onChange={(e) => {
                    setRejectReason(e.target.value);
                    if (e.target.value.trim()) setRejectError(null);
                  }}
                  placeholder={t("reservationDetail.rejectPlaceholder")}
                  rows={3}
                  className={`w-full text-[13px] p-2.5 rounded-xl border focus:outline-none bg-white resize-none ${
                    rejectError
                      ? "border-red-500"
                      : "border-stone-300 focus:border-red-600"
                  }`}
                />
                {rejectError && (
                  <p className="text-[11px] font-bold text-red-700">
                    {rejectError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleAdminReject}
                  disabled={isRejecting}
                  className="w-full h-10 bg-red-600 hover:bg-red-700 text-white rounded-xl text-[13px] font-bold transition flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isRejecting ? (
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <XCircle className="w-4 h-4" />
                  )}
                  {t("reservationDetail.confirmReject")}
                </button>
              </div>
            )}

            {/* 1. First Card: Reservation Purpose, Musician Name, Reserved Name & Phone Number (2-column layout) */}
            <div className="bg-stone-50 border border-stone-200 rounded-2xl p-3 sm:p-3.5 space-y-2.5">
              <div className="grid grid-cols-2 gap-x-3 sm:gap-x-5 gap-y-2.5">
                {/* Col 1, Row 1: Reservation Purpose */}
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] font-medium text-stone-500 leading-tight">
                    {t("reservationDetail.reservationPurpose")}
                  </div>
                  <div className="text-xs sm:text-[13px] font-bold text-stone-900 break-words leading-snug">
                    {reservation.service_name ||
                      reservation.serviceName ||
                      t("reservationDetail.churchService")}
                  </div>
                  {((reservation.service_location ||
                    reservation.serviceLocation) ||
                    isAdminBooked) && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
                      {(reservation.service_location ||
                        reservation.serviceLocation) && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 font-medium">
                          <Church className="w-3 h-3 shrink-0" />
                          <span className="truncate">
                            {reservation.service_location ||
                              reservation.serviceLocation}
                          </span>
                        </span>
                      )}
                      {isAdminBooked && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-800">
                          <Shield className="w-3 h-3 shrink-0" />
                          <span>{t("common.adminBooked")}</span>
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Col 2, Row 1: Musician Name */}
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] font-medium text-stone-500 leading-tight">
                    {t("reservationDetail.musicianName")}
                  </div>
                  <div className="text-xs sm:text-[13px] font-bold text-stone-900 break-words leading-snug">
                    {reservation.musician_name ||
                      reservation.musicianName ||
                      "—"}
                  </div>
                </div>

                {/* Col 1, Row 2: Reserved Name */}
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] font-medium text-stone-500 leading-tight">
                    {t("reservationDetail.reservedName")}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {isAdminViewer &&
                    reservation.user_id &&
                    onOpenUserProfile ? (
                      <button
                        type="button"
                        onClick={() => onOpenUserProfile(reservation.user_id)}
                        className="text-xs sm:text-[13px] font-semibold text-stone-900 hover:text-amber-800 cursor-pointer inline-flex items-center gap-1 text-start break-words leading-snug"
                      >
                        <span>
                          {reservation.user_name ||
                            reservation.admin_name ||
                            t("reservationDetail.churchMember")}
                        </span>
                        <ExternalLink className="w-3 h-3 text-stone-400 shrink-0" />
                      </button>
                    ) : (
                      <span className="text-xs sm:text-[13px] font-semibold text-stone-900 break-words leading-snug">
                        {reservation.user_name ||
                          reservation.admin_name ||
                          t("reservationDetail.churchMember")}
                      </span>
                    )}
                    {reservation.user_is_trusted && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                        <Shield className="w-2.5 h-2.5" />
                        {t("reservationDetail.trusted")}
                      </span>
                    )}
                  </div>
                </div>

                {/* Col 2, Row 2: Phone Number */}
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] font-medium text-stone-500 leading-tight">
                    {t("reservationDetail.phoneNumber")}
                  </div>
                  {reservation.user_phone || reservation.admin_phone ? (
                    <a
                      href={`https://wa.me/${String(
                        reservation.user_phone || reservation.admin_phone,
                      )
                        .replace(/[^\d]/g, "")
                        .replace(/^0/, "20")}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-800 text-xs sm:text-[13px] font-mono font-semibold [unicode-bidi:isolate] leading-snug"
                    >
                      <Phone className="w-3 h-3 shrink-0" />
                      <span>
                        {reservation.user_phone || reservation.admin_phone}
                      </span>
                    </a>
                  ) : (
                    <div className="text-xs sm:text-[13px] text-stone-400 leading-snug">
                      —
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-2 border-t border-stone-200/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500">
                <span>
                  {t("reservationDetail.requestSubmitted")}:{" "}
                  <span className="font-mono text-stone-700">
                    {new Date(
                      reservation.created_at || Date.now(),
                    ).toLocaleDateString(isRTL ? "ar-EG" : "en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                </span>
                {isPending && (
                  <button
                    type="button"
                    onClick={() => setShowPolicyExplainer(true)}
                    className="inline-flex items-center gap-1 text-[11px] text-amber-800 font-semibold cursor-pointer"
                  >
                    <Info className="w-3 h-3" />
                    {t("reservationDetail.learnMore")}
                  </button>
                )}
              </div>
            </div>

            {/* 2. Second Card: Date, Time Slot & Instrument */}
            <div className="bg-stone-50 border border-stone-200 rounded-2xl overflow-hidden">
              <div className="p-3 sm:px-3.5">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-stone-700">
                    <Calendar className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                    <span>{t("reservationDetail.dateTimeSlot")}</span>
                  </div>

                  {/* Top-right slot: View in Calendar + Full Day badge / Transform button */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {onViewInCalendar && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) && (
                      <button
                        type="button"
                        onClick={() => onViewInCalendar(rawDate)}
                        title={t("common.viewInCalendar", {
                          defaultValue: "View in Calendar",
                        })}
                        className="inline-flex items-center gap-1 text-[10px] font-bold text-stone-700 bg-white hover:bg-amber-50 hover:text-amber-900 hover:border-amber-300 border border-stone-200 rounded-md px-2 py-0.5 transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
                      >
                        <CalendarDays className="w-3 h-3 text-amber-800 shrink-0" />
                        <span className="hidden sm:inline">
                          {t("common.viewInCalendar", {
                            defaultValue: "View in Calendar",
                          })}
                        </span>
                      </button>
                    )}
                    {isFullDay ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px] whitespace-nowrap">
                        <Sun className="w-3 h-3" />
                        {t("common.fullDay")}
                      </span>
                    ) : (
                      isAdminViewer &&
                      !isPast &&
                      !isCancelled &&
                      !isCompleted && (
                        <button
                          type="button"
                          onClick={() => setFullDayConfirmOpen(true)}
                          title={t("reservationDetail.transformToFullDay")}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-100 hover:bg-amber-200 border border-amber-300 rounded-md px-2 py-0.5 transition cursor-pointer whitespace-nowrap"
                        >
                          <Sun className="w-3 h-3" />
                          <span className="hidden sm:inline">
                            {t("reservationDetail.transformToFullDay")}
                          </span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-bold text-stone-900 text-[13px] sm:text-sm">
                    {dateStr}
                  </span>
                  <span className="text-stone-400">·</span>
                  <span className="text-xs sm:text-[13px] text-stone-700 font-medium">
                    {timeStr}
                  </span>
                  <span className="text-stone-400">·</span>
                  <span className="text-stone-500 text-[11px] font-medium">
                    {isFlexibleTimeEnabled()
                      ? formatFlexibleDuration(
                          (endUtc.getTime() - startUtc.getTime()) /
                            (3600 * 1000),
                          i18n.language === "ar",
                        )
                      : `${durationHours} ${t("reservationDetail.hour")}${Number(durationHours) > 1 ? "s" : ""}`}
                  </span>
                </div>
              </div>

              {fullDayConfirmOpen && (
                <div className="bg-amber-50 border-t border-amber-200 p-3 space-y-2 animate-in fade-in duration-150">
                  <div className="flex items-start gap-2">
                    <Sun className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <p className="text-[11px] sm:text-xs text-amber-900 leading-relaxed">
                      {t("reservationDetail.transformToFullDayDesc")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setFullDayConfirmOpen(false)}
                      disabled={isTransformingFullDay}
                      className="flex-1 h-8 bg-white border border-stone-300 text-stone-700 text-xs font-bold rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      {t("common.cancel")}
                    </button>
                    <button
                      type="button"
                      onClick={handleAdminTransformFullDay}
                      disabled={isTransformingFullDay}
                      className="flex-1 h-8 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isTransformingFullDay ? (
                        <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      ) : (
                        <Sun className="w-3.5 h-3.5" />
                      )}
                      {t("reservationDetail.transformToFullDay")}
                    </button>
                  </div>
                </div>
              )}

              {/* Instrument row inside the same Date & Time card */}
              {(() => {
                const matchedInstrument = reservation.instrument_id
                  ? allInstruments.find((i) => i.id === reservation.instrument_id)
                  : undefined;
                const displayInstrumentName =
                  reservation.is_type_request && !reservation.instrument_id
                    ? `${reservation.requested_type || reservation.instrument_type} (${t("reservations.awaitingAssignment", { defaultValue: "Awaiting assignment" })})`
                    : getReservationInstrumentDisplayName(
                        reservation,
                        isAdminViewer,
                      ) || t("reservationDetail.instrument");

                return (
                  <div className="border-t border-stone-200">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setShowInstrumentDetails(!showInstrumentDetails)
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setShowInstrumentDetails(!showInstrumentDetails);
                        }
                      }}
                      className="w-full px-3 sm:px-3.5 py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:bg-stone-100/60 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 focus-visible:ring-inset"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-amber-100/70 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0 overflow-hidden">
                          {reservation.instrument_photo_url ||
                          reservation.photoUrl ? (
                            <img
                              src={
                                reservation.instrument_photo_url ||
                                reservation.photoUrl
                              }
                              alt=""
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Music2 className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0 text-start">
                          <div className="text-[10px] uppercase font-bold text-stone-500 leading-tight">
                            {reservation.is_type_request &&
                            !reservation.instrument_id
                              ? t("reservationDetail.requestedCategory", {
                                  defaultValue: "Requested Category",
                                })
                              : t("reservationDetail.instrument")}
                          </div>
                          <div className="font-bold text-stone-900 text-[13px] flex items-center gap-1.5 flex-wrap leading-tight">
                            {matchedInstrument && onOpenInstrument ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenInstrument(matchedInstrument);
                                }}
                                title={t("common.openInstrument", {
                                  defaultValue: "Open instrument schedule",
                                })}
                                className="inline-flex items-center gap-1 min-w-0 max-w-full text-amber-900 hover:text-amber-700 underline decoration-amber-400/70 underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30"
                              >
                                <span className="truncate">
                                  {displayInstrumentName}
                                </span>
                                <ExternalLink className="w-3 h-3 shrink-0 opacity-80" />
                              </button>
                            ) : (
                              <span className="truncate">
                                {displayInstrumentName}
                              </span>
                            )}
                            {isAdminViewer &&
                              (reservation.instrument_alias ||
                                reservation.instrumentAlias) && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-violet-50 text-violet-800 border border-violet-200 shrink-0">
                                  {reservation.instrument_alias ||
                                    reservation.instrumentAlias}
                                </span>
                              )}
                          </div>
                        </div>
                      </div>
                      <ChevronRight
                        className={`w-4 h-4 text-stone-400 shrink-0 transition-transform ${
                          showInstrumentDetails ? "rotate-90" : ""
                        }`}
                      />
                    </div>

                {showInstrumentDetails && (
                  <div className="px-3 sm:px-3.5 pb-2.5 space-y-1 text-[11px] sm:text-xs border-t border-stone-200/80 pt-2">
                    {reservation.instrument_alias && (
                      <div className="flex justify-between items-center">
                        <span className="text-stone-500">
                          {t("admin.modals.instrumentForm.aliasLabel", {
                            defaultValue: "Alias",
                          })}
                        </span>
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-violet-50 text-violet-800 border border-violet-200">
                          {reservation.instrument_alias}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-stone-500">
                        {t("reservationDetail.type")}
                      </span>
                      <span className="font-semibold text-stone-800">
                        {reservation.instrument_type || "General"}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-stone-500">
                        {t("reservationDetail.bookingMode")}
                      </span>
                      <span className="font-semibold text-stone-800 capitalize">
                        {reservation.booking_mode || "Manual"}
                      </span>
                    </div>
                    {reservation.instrument_description && (
                      <p className="text-stone-600 italic pt-0.5 leading-relaxed">
                        {reservation.instrument_description}
                      </p>
                    )}
                  </div>
                )}
                  </div>
                );
              })()}
            </div>

            {/* 3. Third Card: Door Access (Admin/Super Admin or eligible Member Owner) */}
            {showDoorAccessCard && (
              <div
                id="reservation-door-access-card"
                className="bg-stone-50 rounded-2xl border border-stone-200 p-3 sm:p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-stone-200/80">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <KeyRound className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                    <span className="text-xs font-bold text-stone-800 truncate">
                      {t("reservationDetail.doorAccess.title")}
                    </span>
                  </div>
                  {isDoorAccessReadOnly && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 shrink-0">
                      <Lock className="w-3 h-3 shrink-0" />
                      {t("reservationDetail.doorAccess.readOnlyBadge")}
                    </span>
                  )}
                </div>

                {doorAccessError && (
                  <div className="p-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-center gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                    <span className="break-words">{doorAccessError}</span>
                  </div>
                )}

                {isDoorAccessReadOnly ? (
                  assignedDoorPasscode ? (
                    <div className="px-3 py-2 bg-white border border-stone-200/90 rounded-xl flex flex-wrap items-center gap-2">
                      <span
                        aria-label={t("admin.doorPasscodes.numberAria", {
                          slot: assignedDoorPasscode.slotNumber,
                        })}
                        className="w-6 h-6 rounded-md bg-stone-50 border border-stone-200 text-stone-700 font-bold text-[11px] flex items-center justify-center shrink-0"
                      >
                        {assignedDoorPasscode.slotNumber}
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono text-[13px] sm:text-sm font-bold tracking-wider text-stone-900 bg-amber-50/90 border border-amber-200 rounded-lg px-2.5 py-0.5 [unicode-bidi:isolate] select-all shrink-0"
                      >
                        {assignedDoorPasscode.code}
                      </span>
                      <CopyButton
                        value={assignedDoorPasscode.code}
                        tone="amber"
                        label={t("common.copy", { defaultValue: "Copy" })}
                        title={t("common.copyCode", {
                          defaultValue: "Copy code",
                        })}
                      />
                      {assignedDoorPasscode.label && (
                        <span className="text-xs font-medium text-stone-700 truncate max-w-[180px]">
                          {assignedDoorPasscode.label}
                        </span>
                      )}
                      {assignedDoorPasscode.isStale && (
                        <span className="text-[11px] font-semibold text-amber-800 whitespace-nowrap shrink-0">
                          · {t("reservationDetail.doorAccess.staleBadge")}
                        </span>
                      )}
                      {!assignedDoorPasscode.confirmedOnLock && (
                        <span className="text-[11px] font-semibold text-red-700 whitespace-nowrap shrink-0">
                          · {t("reservationDetail.doorAccess.unconfirmedBadge")}
                        </span>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500 font-medium">
                      {t("reservationDetail.doorAccess.noAssignedReadOnly")}
                    </p>
                  )
                ) : (
                  <div className="space-y-2">
                    {assignedDoorPasscode ? (
                      <div className="px-3 py-2 bg-white border border-stone-200/90 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0 flex-wrap">
                          <span
                            aria-label={t("admin.doorPasscodes.numberAria", {
                              slot: assignedDoorPasscode.slotNumber,
                            })}
                            className="w-6 h-6 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px] flex items-center justify-center shrink-0"
                          >
                            {assignedDoorPasscode.slotNumber}
                          </span>
                          <span
                            dir="ltr"
                            className="font-mono text-[13px] sm:text-sm font-bold tracking-wider text-stone-900 bg-amber-50/90 border border-amber-200 rounded-lg px-2.5 py-0.5 [unicode-bidi:isolate] select-all shrink-0"
                          >
                            {assignedDoorPasscode.code}
                          </span>
                          <CopyButton
                            value={assignedDoorPasscode.code}
                            tone="amber"
                            label={t("common.copy", { defaultValue: "Copy" })}
                            title={t("common.copyCode", {
                              defaultValue: "Copy code",
                            })}
                          />
                          {assignedDoorPasscode.label && (
                            <span className="text-xs font-medium text-stone-700 truncate max-w-[160px]">
                              {assignedDoorPasscode.label}
                            </span>
                          )}
                          {assignedDoorPasscode.isStale && (
                            <span className="text-[11px] font-semibold text-amber-800 whitespace-nowrap shrink-0">
                              · {t("reservationDetail.doorAccess.staleBadge")}
                            </span>
                          )}
                          {!assignedDoorPasscode.confirmedOnLock && (
                            <span className="text-[11px] font-semibold text-red-700 whitespace-nowrap shrink-0">
                              ·{" "}
                              {t(
                                "reservationDetail.doorAccess.unconfirmedBadge",
                              )}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            id="btn-door-access-change"
                            type="button"
                            disabled={
                              unassigningDoorAccess ||
                              Boolean(assigningPasscodeId)
                            }
                            onClick={() => {
                              const next = !doorPickerExpanded;
                              setDoorPickerExpanded(next);
                              if (next) {
                                void fetchDoorPasscodes();
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] sm:text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                          >
                            {doorPickerExpanded
                              ? t(
                                  "reservationDetail.doorAccess.cancelChangeButton",
                                )
                              : t("reservationDetail.doorAccess.changeButton")}
                          </button>
                          <button
                            id="btn-door-access-unassign"
                            type="button"
                            disabled={
                              unassigningDoorAccess ||
                              Boolean(assigningPasscodeId)
                            }
                            onClick={handleUnassignDoorPasscode}
                            className="px-2.5 py-1 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-[11px] sm:text-xs font-semibold transition cursor-pointer disabled:opacity-50 inline-flex items-center gap-1"
                          >
                            {unassigningDoorAccess && (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            )}
                            <span>
                              {unassigningDoorAccess
                                ? t(
                                    "reservationDetail.doorAccess.unassigning",
                                  )
                                : t(
                                    "reservationDetail.doorAccess.unassignButton",
                                  )}
                            </span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        id="btn-door-access-passcode-option"
                        type="button"
                        onClick={() => {
                          const next = !doorPickerExpanded;
                          setDoorPickerExpanded(next);
                          if (next) {
                            void fetchDoorPasscodes();
                          }
                        }}
                        aria-expanded={doorPickerExpanded}
                        className={`w-full px-3 py-2 rounded-xl border text-start transition flex items-center justify-between gap-2 cursor-pointer ${
                          doorPickerExpanded
                            ? "bg-amber-50/70 border-amber-300"
                            : "bg-white border-stone-200 hover:bg-stone-50"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-lg bg-amber-100/70 border border-amber-200 text-amber-800 flex items-center justify-center shrink-0">
                            <Lock className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-stone-900">
                              {t("reservationDetail.doorAccess.optionPasscode")}
                            </div>
                            <div className="text-[11px] text-stone-500 truncate">
                              {t(
                                "reservationDetail.doorAccess.optionPasscodeDesc",
                              )}
                            </div>
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 text-stone-500 shrink-0 transition-transform ${
                            doorPickerExpanded
                              ? isRTL
                                ? "-rotate-90"
                                : "rotate-90"
                              : isRTL
                                ? "rotate-180"
                                : ""
                          }`}
                        />
                      </button>
                    )}

                    {doorPickerExpanded && (
                      <div className="space-y-1.5 pt-0.5 animate-in fade-in duration-150">
                        {doorPasscodesLoading ? (
                          <div className="flex items-center gap-2 py-2 px-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-600">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-800 shrink-0" />
                            <span>
                              {t(
                                "reservationDetail.doorAccess.loadingPasscodes",
                              )}
                            </span>
                          </div>
                        ) : confirmedDoorPasscodes.length === 0 ? (
                          <div className="py-2 px-3 rounded-xl bg-white border border-stone-200 text-xs text-stone-500">
                            {t(
                              "reservationDetail.doorAccess.noConfirmedPasscodes",
                            )}
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            {confirmedDoorPasscodes.map((item) => {
                              const status = doorLabelStatus[item.id];
                              const isAssigningThis =
                                assigningPasscodeId === item.id;
                              return (
                                <div
                                  key={item.id}
                                  data-door-passcode-row={item.slotNumber}
                                  data-name-match={
                                    item.isNameMatch ? "true" : "false"
                                  }
                                  className={`rounded-xl border p-2 transition flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0 ${
                                    item.isNameMatch
                                      ? "bg-amber-50/80 border-amber-300"
                                      : "bg-white border-stone-200"
                                  }`}
                                >
                                  <span
                                    aria-label={t(
                                      "admin.doorPasscodes.numberAria",
                                      { slot: item.slotNumber },
                                    )}
                                    className={`w-6 h-6 rounded-md border font-bold text-[11px] flex items-center justify-center shrink-0 ${
                                      item.isNameMatch
                                        ? "bg-amber-100 border-amber-300 text-amber-900"
                                        : "bg-stone-50 border-stone-200 text-stone-700"
                                    }`}
                                  >
                                    {item.slotNumber}
                                  </span>

                                  <span
                                    dir="ltr"
                                    className="font-mono text-xs font-bold text-stone-900 bg-stone-50 border border-stone-200 rounded-md px-2 py-0.5 [unicode-bidi:isolate] select-all shrink-0"
                                  >
                                    {item.code}
                                  </span>

                                  <div className="relative flex-1 min-w-[120px]">
                                    <input
                                      type="text"
                                      maxLength={80}
                                      value={doorLabelDrafts[item.id] ?? ""}
                                      aria-label={t(
                                        "reservationDetail.doorAccess.labelAria",
                                        { slot: item.slotNumber },
                                      )}
                                      placeholder={t(
                                        "reservationDetail.doorAccess.labelPlaceholder",
                                      )}
                                      onChange={(e) =>
                                        setDoorLabelDrafts((prev) => ({
                                          ...prev,
                                          [item.id]: e.target.value,
                                        }))
                                      }
                                      onBlur={() => handleSaveDoorLabel(item)}
                                      onKeyDown={(e) => {
                                        if (e.key === "Enter") {
                                          e.preventDefault();
                                          e.currentTarget.blur();
                                        }
                                      }}
                                      className="w-full min-w-0 px-2.5 py-1 pr-7 rtl:pr-2.5 rtl:pl-7 text-xs font-medium bg-white border border-stone-300 rounded-lg text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-800/40 focus:border-amber-800 transition"
                                    />
                                    {status && (
                                      <span
                                        aria-live="polite"
                                        title={
                                          status === "saving"
                                            ? t(
                                                "reservationDetail.doorAccess.savingLabel",
                                              )
                                            : t(
                                                "reservationDetail.doorAccess.savedLabel",
                                              )
                                        }
                                        className="absolute top-1/2 -translate-y-1/2 right-2 rtl:right-auto rtl:left-2 pointer-events-none flex items-center"
                                      >
                                        {status === "saving" ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin text-stone-400" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5 text-emerald-700" />
                                        )}
                                      </span>
                                    )}
                                  </div>

                                  {item.isStale && (
                                    <span className="text-[11px] font-semibold text-amber-800 whitespace-nowrap shrink-0">
                                      ·{" "}
                                      {t(
                                        "reservationDetail.doorAccess.staleBadge",
                                      )}
                                    </span>
                                  )}

                                  <button
                                    type="button"
                                    disabled={
                                      Boolean(assigningPasscodeId) ||
                                      unassigningDoorAccess
                                    }
                                    onClick={() =>
                                      handleAssignDoorPasscode(item.id)
                                    }
                                    className="px-2.5 py-1 rounded-lg bg-amber-800 hover:bg-amber-900 active:bg-amber-950 disabled:bg-stone-300 disabled:text-stone-500 disabled:cursor-not-allowed text-white text-[11px] font-semibold transition cursor-pointer shrink-0 inline-flex items-center gap-1 whitespace-nowrap"
                                  >
                                    {isAssigningThis && (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    )}
                                    <span>
                                      {isAssigningThis
                                        ? t(
                                            "reservationDetail.doorAccess.assigning",
                                          )
                                        : t(
                                            "reservationDetail.doorAccess.assignButton",
                                          )}
                                    </span>
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {showMemberDoorAccessCard && (
              <div
                id="member-door-access-card"
                className="bg-stone-50 rounded-2xl border border-stone-200 p-3 sm:p-3.5 space-y-2"
              >
                <div className="flex items-center gap-1.5 min-w-0 pb-1.5 border-b border-stone-200/80">
                  <KeyRound className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                  <span className="text-xs font-bold text-stone-800">
                    {t("reservationDetail.doorAccess.title")}
                  </span>
                </div>

                {assignedDoorPasscode?.code ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-3 bg-white border border-stone-200/90 rounded-xl px-3 py-2">
                      <span className="text-xs font-semibold text-stone-700">
                        {t("reservationDetail.doorAccess.memberPasscodeLabel")}
                      </span>
                      <span
                        dir="ltr"
                        className="font-mono text-sm sm:text-[15px] font-bold tracking-wider text-stone-900 bg-amber-50/90 border border-amber-200 rounded-lg px-2.5 py-0.5 [unicode-bidi:isolate] select-all shrink-0"
                      >
                        {assignedDoorPasscode.code}
                      </span>
                    </div>
                    <p className="text-[11px] sm:text-xs font-medium text-stone-600 leading-relaxed flex items-start gap-1.5 px-0.5">
                      <Clock className="w-3.5 h-3.5 text-amber-700/80 shrink-0 mt-0.5" />
                      <span>
                        {t("reservationDetail.doorAccess.memberPasscodeNote")}
                      </span>
                    </p>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-xs sm:text-[13px] font-medium text-stone-600 py-0.5">
                    <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                    <span>
                      {t("reservationDetail.doorAccess.memberPreparing")}
                    </span>
                  </div>
                )}
              </div>
            )}

            {reservation.note && (
              <div className="bg-stone-50/80 border border-stone-200 rounded-2xl p-2.5 flex items-start gap-2">
                <FileText className="w-3.5 h-3.5 text-stone-500 shrink-0 mt-0.5" />
                <p className="text-[11px] sm:text-xs text-stone-700 leading-relaxed whitespace-pre-wrap break-words">
                  {reservation.note}
                </p>
              </div>
            )}

            {reservation.rejection_reason && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-3 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <div className="text-[11px] sm:text-xs space-y-2 flex-1 min-w-0">
                  <span className="font-bold text-red-950 block">
                    {t("reservationDetail.adminRejectionReason")}
                  </span>
                  <div className="text-red-800 leading-relaxed break-words">
                    {reservation.rejection_reason}
                  </div>
                  {canManageReservation && !isAdminViewer && (
                    <button
                      type="button"
                      onClick={focusChat}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-100 text-red-900 font-bold text-[11px] cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      {t("reservationDetail.replyToAdmin")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {reservation.status === "cancelled" &&
              reservation.cancellation_reason && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex items-start gap-2.5">
                  <XCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div className="text-[11px] sm:text-xs">
                    <div className="font-bold text-amber-950">
                      {t("reservationDetail.cancellationReason")}
                    </div>
                    <div className="text-amber-900 leading-relaxed">
                      {reservation.cancellation_reason}
                    </div>
                  </div>
                </div>
              )}

            {isNoShow && (
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-3 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
                <div className="text-[11px] sm:text-xs text-rose-900 leading-relaxed">
                  {t("common.markedNoShowBy")}{" "}
                  <strong>
                    {reservation.no_show_admin_name || "Administrator"}
                  </strong>
                </div>
              </div>
            )}

            {isExpired && (
              <div className="bg-stone-100 border border-stone-300 rounded-2xl p-3 flex items-start gap-2.5">
                <Clock className="w-4 h-4 text-stone-600 shrink-0 mt-0.5" />
                <div className="text-[11px] sm:text-xs text-stone-600 leading-relaxed">
                  This reservation was pending review and expired because its
                  scheduled start time has passed.
                </div>
              </div>
            )}

            {/* Payment */}
            <div
              className={`rounded-2xl border px-3 py-2.5 ${
                isOutsideChurch
                  ? "bg-purple-50/60 border-purple-200"
                  : "bg-emerald-50/60 border-emerald-200"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <DollarSign
                    className={`w-4 h-4 ${isOutsideChurch ? "text-purple-700" : "text-emerald-700"}`}
                  />
                  <span className="text-[11px] sm:text-xs font-bold text-stone-800">
                    {t("reservationDetail.usageAndFee")}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap ${
                    isOutsideChurch
                      ? "bg-purple-100 text-purple-900 border border-purple-200"
                      : "bg-emerald-100 text-emerald-900 border border-emerald-200"
                  }`}
                >
                  {isOutsideChurch
                    ? t("reservationDetail.outsideChurch")
                    : t("reservationDetail.inChurchFree")}
                </span>
              </div>

              {!isOutsideChurch ? (
                <div className="flex items-center gap-1.5 text-[11px] text-emerald-800">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  {t("reservationDetail.noFeeInChurch")}
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] text-purple-700 font-semibold leading-tight">
                      {t("reservationDetail.requiredOutsideFee")}
                    </div>
                    <div className="text-[15px] sm:text-base font-bold text-purple-950 leading-tight">
                      {t("reservationDetail.egp")}{" "}
                      {reservation.fee_snapshot ||
                        reservation.outside_fee_per_day ||
                        0}
                    </div>
                  </div>

                  {isOwner &&
                    !isAdminViewer &&
                    isApprovedOutsideChurch &&
                    paymentSettings?.instapayLink && (
                      <a
                        href={paymentSettings.instapayLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 inline-flex items-center gap-1.5 h-8 px-2.5 bg-purple-700 hover:bg-purple-800 text-white text-[11px] font-bold rounded-lg transition cursor-pointer"
                      >
                        {t("reservationDetail.openInstapay")}
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}
                </div>
              )}

              {isOutsideChurch && (isAdminViewer || !isOwner) && (
                <div className="flex items-center gap-1.5 text-[10px] text-stone-500 mt-1.5">
                  <Info className="w-3 h-3 shrink-0" />
                  {t("reservationDetail.memberPaysViaInstapay")}
                </div>
              )}
            </div>

            {/* Payment screenshot */}
            {isOutsideChurch && (isAdminViewer || isApprovedOutsideChurch) && (
              <div className="rounded-2xl border border-purple-200 bg-purple-50/40 px-3 py-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-purple-700 shrink-0" />
                  <span className="text-[11px] sm:text-xs font-bold text-stone-800 flex-1 min-w-0 truncate">
                    {t("reservationDetail.paymentScreenshot") ||
                      "Payment Screenshot"}
                  </span>

                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold whitespace-nowrap shrink-0 ${
                      isPendingOnly
                        ? "bg-sky-100 text-sky-900 border border-sky-200"
                        : reservation.payment_screenshot_url
                          ? "bg-emerald-100 text-emerald-900 border border-emerald-200"
                          : "bg-amber-100 text-amber-900 border border-amber-200"
                    }`}
                  >
                    {isPendingOnly
                      ? t("reservationDetail.pendingSave") || "Pending Save"
                      : reservation.payment_screenshot_url
                        ? t("reservationDetail.uploaded") || "Uploaded"
                        : t("reservationDetail.pendingUpload") ||
                          "Pending Upload"}
                  </span>

                  {isOwner && !isAdminViewer && hasAnyScreenshot && (
                    <>
                      <label
                        htmlFor="payment-screenshot-input"
                        className="w-7 h-7 flex items-center justify-center rounded-md bg-white border border-stone-300 text-stone-600 hover:bg-stone-50 cursor-pointer shrink-0"
                        title={t("reservationDetail.replace") || "Change"}
                      >
                        {uploadingScreenshot ? (
                          <div className="w-3 h-3 border-2 border-stone-400 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Pencil className="w-3.5 h-3.5" />
                        )}
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          isPendingOnly
                            ? setPendingScreenshot(null)
                            : setDeleteScreenshotConfirmOpen(true)
                        }
                        disabled={uploadingScreenshot || isDeletingScreenshot}
                        className="w-7 h-7 flex items-center justify-center rounded-md bg-red-50 border border-red-200 text-red-700 hover:bg-red-100 disabled:opacity-50 cursor-pointer shrink-0"
                        title={
                          t("reservationDetail.deleteScreenshot") || "Delete"
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {hasAnyScreenshot ? (
                  <div className="space-y-1.5">
                    <a
                      href={previewScreenshotUrl!}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`block relative rounded-lg overflow-hidden border bg-white ${
                        isPendingOnly ? "border-sky-300" : "border-purple-200"
                      }`}
                    >
                      <img
                        src={previewScreenshotUrl!}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full max-h-48 object-contain bg-stone-50"
                      />
                    </a>

                    {isPendingOnly && (
                      <div className="flex items-center gap-1.5 text-[10px] text-sky-800">
                        <Clock className="w-3 h-3 shrink-0" />
                        {t("reservationDetail.pendingSaveHint") ||
                          "Not saved yet — press Save below."}
                      </div>
                    )}
                  </div>
                ) : isAdminViewer || !isOwner ? (
                  <div className="text-[11px] text-stone-500 italic text-center py-1">
                    {t("reservationDetail.memberUploadsScreenshot") ||
                      "Member uploads the payment screenshot"}
                  </div>
                ) : (
                  <label
                    htmlFor="payment-screenshot-input"
                    onDragEnter={handleDrag}
                    onDragLeave={handleDrag}
                    onDragOver={handleDrag}
                    onDrop={handleDrop}
                    className={`flex items-center gap-2.5 rounded-lg border-2 border-dashed px-3 py-2.5 cursor-pointer transition ${
                      dragActive
                        ? "border-purple-600 bg-purple-100/60"
                        : "border-purple-300 bg-white hover:border-purple-500"
                    } ${uploadingScreenshot ? "opacity-60 pointer-events-none" : ""}`}
                  >
                    {uploadingScreenshot ? (
                      <div className="w-5 h-5 border-2 border-purple-700 border-t-transparent rounded-full animate-spin shrink-0" />
                    ) : (
                      <Upload className="w-5 h-5 text-purple-700 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-stone-800 leading-tight">
                        {t("reservationDetail.tapToUpload") ||
                          "Tap to upload payment screenshot"}
                      </div>
                      <div className="text-[10px] text-stone-500 leading-tight">
                        {t("reservationDetail.uploadHint") ||
                          "PNG, JPG — Max 5MB"}
                      </div>
                    </div>
                  </label>
                )}

                {screenshotSuccess && (
                  <div className="flex items-center gap-1.5 text-[10px] text-emerald-800">
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    {t("reservationDetail.screenshotUploaded") ||
                      "Uploaded successfully."}
                  </div>
                )}

                {deleteScreenshotConfirmOpen && (
                  <div className="bg-red-50 border border-red-200 rounded-lg p-2 space-y-2">
                    <p className="text-[11px] font-bold text-red-950">
                      {t("reservationDetail.confirmDeleteScreenshot") ||
                        "Delete this payment screenshot?"}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setDeleteScreenshotConfirmOpen(false)}
                        disabled={isDeletingScreenshot}
                        className="flex-1 h-8 bg-white border border-stone-300 text-stone-700 text-[11px] font-bold rounded-md cursor-pointer disabled:opacity-50"
                      >
                        {t("common.cancel") || "Cancel"}
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteScreenshot}
                        disabled={isDeletingScreenshot}
                        className="flex-1 h-8 bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold rounded-md flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isDeletingScreenshot ? (
                          <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          t("reservationDetail.yesDelete") || "Yes, delete"
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <input
              id="payment-screenshot-input"
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) processScreenshotFile(file);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
            />

            {/* Handover Condition & Damage Check Card */}
            <div className="p-3.5 bg-white border border-stone-200 rounded-2xl space-y-2.5 shadow-2xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span className="text-[11px] sm:text-xs font-bold text-stone-900 truncate">
                    {isRTL
                      ? "الإبلاغ عن مشكلة في الآلة"
                      : "Instrument Problem Report"}
                  </span>
                </div>
                {reservation.condition_status === "reported_issues" ? (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                      reservation.condition_resolution_status === "resolved"
                        ? "bg-emerald-100 text-emerald-900 border-emerald-300"
                        : reservation.condition_resolution_status === "acknowledged"
                          ? "bg-sky-100 text-sky-900 border-sky-300"
                          : reservation.condition_resolution_status === "dismissed"
                            ? "bg-stone-100 text-stone-700 border-stone-300"
                            : "bg-amber-100 text-amber-900 border-amber-300"
                    }`}
                  >
                    {reservation.condition_resolution_status === "resolved"
                      ? isRTL
                        ? "تم الحل"
                        : "Resolved"
                      : reservation.condition_resolution_status === "acknowledged"
                        ? isRTL
                          ? "قيد المراجعة"
                          : "In Review"
                        : reservation.condition_resolution_status === "dismissed"
                          ? isRTL
                            ? "مغلق"
                            : "Dismissed"
                          : isRTL
                            ? "بلاغ مفتوح"
                            : "Open Report"}
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-stone-100 text-stone-600 border border-stone-200 shrink-0">
                    {isRTL ? "لا توجد بلاغات" : "No problems reported"}
                  </span>
                )}
              </div>

              {reservation.condition_status &&
              reservation.condition_status !== "uninspected" ? (
                <div className="p-2.5 bg-stone-50 rounded-xl border border-stone-200 space-y-2 text-[11px] sm:text-xs">
                  <div className="flex items-center justify-between text-[10px] sm:text-[11px] text-stone-500 gap-2">
                    <span className="truncate">
                      {isRTL ? "تم الإبلاغ بواسطة:" : "Reported by:"}{" "}
                      <strong className="text-stone-800">
                        {reservation.condition_checked_by ||
                          reservation.musician_name ||
                          "Musician"}
                      </strong>
                    </span>
                    {reservation.condition_checked_at && (
                      <span className="shrink-0">
                        {formatDisplayDate(reservation.condition_checked_at)}
                      </span>
                    )}
                  </div>

                  {reservation.condition_tags && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {reservation.condition_tags
                        .split(",")
                        .map((tag: string, tidx: number) => {
                          const tagId = tag.trim();
                          const option = CONDITION_TAG_OPTIONS.find(
                            (conditionTag) => conditionTag.id === tagId,
                          );
                          return (
                            <span
                              key={tidx}
                              className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-white border border-stone-200 text-stone-700"
                            >
                              {option
                                ? isRTL
                                  ? option.ar
                                  : option.en
                                : tagId}
                            </span>
                          );
                        })}
                    </div>
                  )}

                  {reservation.condition_notes && (
                    <p className="text-stone-700 bg-white p-2 rounded-lg border border-stone-200 leading-relaxed break-words">
                      {reservation.condition_notes}
                    </p>
                  )}

                  {reservation.condition_photo_url &&
                    (/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(
                      String(reservation.condition_photo_url),
                    ) ||
                      String(reservation.condition_photo_url).startsWith(
                        "https://",
                      )) && (
                      <div className="pt-1">
                        <div className="inline-block relative rounded-lg overflow-hidden border border-stone-200 bg-white">
                          <img
                            src={reservation.condition_photo_url}
                            alt={
                              isRTL
                                ? "صورة المشكلة المبلغ عنها"
                                : "Reported instrument issue photo"
                            }
                            className="max-h-40 object-contain rounded-md"
                          />
                        </div>
                      </div>
                    )}

                  {reservation.condition_admin_notes && (
                    <div className="p-2 rounded-lg bg-sky-50 border border-sky-200 text-sky-950 text-[11px] space-y-0.5">
                      <div className="font-bold text-[10px] uppercase tracking-wider text-sky-800">
                        {isRTL ? "رد الإدارة" : "Admin Note"}
                        {reservation.condition_resolved_by
                          ? ` • ${reservation.condition_resolved_by}`
                          : ""}
                      </div>
                      <p className="leading-relaxed break-words">
                        {reservation.condition_admin_notes}
                      </p>
                    </div>
                  )}

                  {canManageReservation && conditionCheckWindowOpen && (
                    <div className="pt-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setIsConditionModalOpen(true)}
                        className="text-[11px] sm:text-xs font-bold text-amber-800 hover:text-amber-950 transition cursor-pointer"
                      >
                        {isRTL ? "تعديل البلاغ" : "Edit Problem Report"}
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3 bg-amber-50/80 border-2 border-amber-200 rounded-2xl space-y-2 text-[11px] sm:text-xs">
                  <p className="text-amber-950 leading-relaxed font-medium">
                    {isRTL
                      ? "هل لاحظت مشكلة في الآلة المخصصة لك؟ يمكنك الإبلاغ بإضافة ملاحظة أو صورة اختيارية."
                      : "Notice a problem with your assigned instrument? Flag it below with an optional note or photo."}
                  </p>
                  {canManageReservation && conditionCheckWindowOpen ? (
                    <button
                      type="button"
                      id="btn-report-instrument-problem"
                      onClick={() => setIsConditionModalOpen(true)}
                      className="w-full py-2 px-3 bg-amber-700 hover:bg-amber-800 active:bg-amber-900 text-white rounded-xl text-[11px] sm:text-xs font-black transition flex items-center justify-center gap-2 cursor-pointer shadow-xs active:scale-98"
                    >
                      <AlertTriangle className="w-4 h-4" />
                      <span>
                        {isRTL ? "الإبلاغ عن مشكلة" : "Report a Problem"}
                      </span>
                    </button>
                  ) : (
                    <p className="text-[11px] font-semibold text-stone-600">
                      {!canManageReservation
                        ? isRTL
                          ? "لا توجد بلاغات عن مشاكل."
                          : "No problems reported."
                        : !reservation.instrument_id
                          ? isRTL
                            ? "يتاح الإبلاغ بعد تخصيص آلة للحجز."
                            : "Problem reporting is available once an instrument is assigned."
                          : isRTL
                            ? "انتهت نافذة الإبلاغ عن المشاكل لهذا الحجز."
                            : "The problem-reporting window for this reservation has closed."}
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Conversation preview */}
            <div className="p-3.5 bg-stone-50 border border-stone-200 rounded-2xl space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <MessageSquare className="w-4 h-4 text-amber-800 shrink-0" />
                  <span className="text-[11px] sm:text-xs font-bold text-stone-900">
                    {t("reservationDetail.conversationNotes")}
                  </span>
                  <span className="text-[10px] sm:text-[11px] bg-stone-200 text-stone-700 font-semibold px-2 py-0.5 rounded-full">
                    {adminMessages.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={focusChat}
                  className="text-[11px] sm:text-xs font-bold text-amber-900 flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <span className="hidden sm:inline">
                    {t("reservationDetail.openFullChat")}
                  </span>
                  <ArrowIcon className="w-3.5 h-3.5" />
                </button>
              </div>

              {adminMessages.length === 0 ? (
                canManageReservation ? (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab("chat");
                      setTimeout(() => chatInputRef.current?.focus(), 80);
                    }}
                    className="w-full p-2.5 bg-white rounded-xl border border-stone-200 text-[11px] sm:text-xs text-stone-500 italic cursor-pointer"
                  >
                    {t("reservationDetail.noMessages")}
                  </button>
                ) : (
                  <div className="w-full p-2.5 bg-white rounded-xl border border-stone-200 text-[11px] sm:text-xs text-stone-500 italic text-center">
                    {t("reservationDetail.noMessages")}
                  </div>
                )
              ) : (
                (() => {
                  const lastMsg = adminMessages[adminMessages.length - 1];
                  const isUser = lastMsg.sender_role === "user";
                  return (
                    <button
                      type="button"
                      onClick={focusChat}
                      className="w-full text-left bg-white p-2.5 rounded-xl border border-stone-200 text-[11px] sm:text-xs space-y-1 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] sm:text-[11px]">
                        <span className="font-bold flex items-center gap-1.5">
                          {isUser ? (
                            <User className="w-3 h-3 text-stone-500" />
                          ) : (
                            <Shield className="w-3 h-3 text-amber-800" />
                          )}
                          {lastMsg.sender_name ||
                            (isUser
                              ? t("reservationDetail.member")
                              : t("reservationDetail.churchAdministration"))}
                        </span>
                        <span className="text-[10px] font-bold text-stone-500 bg-stone-100 px-1.5 py-0.5 rounded-md shrink-0">
                          {formatRelativeMessageTime(
                            lastMsg.created_at || lastMsg.createdAt,
                            isRTL,
                          )}
                        </span>
                      </div>
                      <p className="text-stone-700 line-clamp-2 italic">
                        "{lastMsg.content}"
                      </p>
                    </button>
                  );
                })()
              )}
            </div>

            {/* Series breakdown */}
            {reservation.series_id && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs font-bold text-stone-800">
                  <div className="flex items-center gap-2">
                    <Repeat className="w-4 h-4 text-amber-800" />
                    {t("reservationDetail.partOfRecurringSeries")}
                  </div>
                  <span className="text-[10px] sm:text-[11px] text-stone-500 font-normal">
                    {t("reservationDetail.occurrencesTotal", {
                      count: seriesOccurrences.length,
                    })}
                  </span>
                </div>

                <div className="border border-stone-200 rounded-2xl divide-y divide-stone-100 max-h-48 overflow-y-auto bg-stone-50/50">
                  {seriesOccurrences.map((occ, idx) => {
                    const occStart = new Date(occ.start_time || occ.startTime);
                    const occEnd = new Date(occ.end_time || occ.endTime);
                    const isCurrent = occ.id === reservation.id;
                    const isPastOcc = occEnd < new Date();
                    const isCancelledOcc =
                      occ.status === "cancelled" || occ.status === "rejected";
                    const isOccCompleted = occ.status === "completed";

                    return (
                      <div
                        key={occ.id}
                        onClick={() =>
                          !isCurrent && onNavigateToReservation?.(occ.id)
                        }
                        className={`p-2.5 sm:p-3 text-[11px] sm:text-xs flex items-center justify-between gap-2 ${
                          isCurrent
                            ? "bg-amber-100/50 font-bold border-l-4 border-l-amber-800"
                            : "hover:bg-stone-100 cursor-pointer"
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-md bg-stone-200 text-stone-700 flex items-center justify-center text-[10px] font-bold shrink-0">
                            {idx + 1}
                          </span>
                          <div className="flex flex-col min-w-0">
                            <span className="text-stone-900 font-semibold truncate">
                              {getCairoDateString(occStart)}
                            </span>
                            <span className="text-stone-500 text-[10px] truncate">
                              {t("reservationDetail.at")}{" "}
                              {getCairoTimeString(occStart)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase whitespace-nowrap ${getStatusColor(occ.status)}`}
                          >
                            {statusLabel(occ.status)}
                          </span>

                          {/* 🚫 Edit pencil — hidden for read-only viewers, completed, or cancelled occurrence */}
                          {canManageReservation &&
                            (!isPastOcc || isAdminViewer) &&
                            !isCancelledOcc &&
                            !isOccCompleted && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onClose();
                                  onEdit({
                                    ...occ,
                                    _initialScope: "single",
                                  });
                                }}
                                className="p-1 rounded-md hover:bg-stone-200 text-stone-600 hover:text-stone-900 transition cursor-pointer"
                                title={t("myReservations.editSessionTooltip", {
                                  defaultValue: "Edit this session",
                                })}
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* 🚫 Edit Entire Series — hidden for read-only viewers, completed, or cancelled/rejected */}
                {canManageReservation &&
                  (!isPast || isAdminViewer) &&
                  !isCancelled &&
                  !isCompleted && (
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onEdit({
                          ...reservation,
                          _initialScope: "series",
                        });
                      }}
                      className="inline-flex items-center gap-1.5 text-[11px] text-amber-800 font-bold hover:underline cursor-pointer"
                    >
                      <Repeat className="w-3.5 h-3.5" />
                      <span>
                        {t("myReservations.editEntireSeries", {
                          defaultValue: "Edit Entire Series",
                        })}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCancelPrompt("series")}
                      className="inline-flex items-center gap-1.5 text-[11px] text-red-700 font-semibold hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{t("reservationDetail.cancelEntireSeries")}</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : activeTab === "history" ? (
          <div className="flex-1 min-h-0 overflow-y-auto bg-stone-50/60 p-4 sm:p-6">
            <div className="mx-auto max-w-2xl">
              <div className="mb-5">
                <h3 className="text-sm sm:text-base font-bold text-stone-900">
                  {t("reservationDetail.history.title")}
                </h3>
                <p className="mt-1 text-[11px] sm:text-xs text-stone-500">
                  {t("reservationDetail.history.description")}
                </p>
              </div>

              {historyLoading ? (
                <div className="flex items-center justify-center gap-2 py-12 text-sm text-stone-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t("reservationDetail.history.loading")}
                </div>
              ) : historyError ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  <p>{historyError}</p>
                  <button
                    type="button"
                    onClick={() => setHistoryReloadKey((key) => key + 1)}
                    className="mt-2 font-bold underline"
                  >
                    {t("reservationDetail.history.retry")}
                  </button>
                </div>
              ) : reservationHistory.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-stone-300 bg-white px-5 py-10 text-center">
                  <History className="mx-auto mb-3 h-8 w-8 text-stone-300" />
                  <p className="text-sm font-semibold text-stone-700">
                    {t("reservationDetail.history.empty")}
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    {t("reservationDetail.history.emptyHint")}
                  </p>
                </div>
              ) : (
                <ol className="space-y-3">
                  {reservationHistory.map((entry, index) => {
                    const reason =
                      entry.action === "reassigned" && entry.reason
                        ? t(`reassignment.reasons.${entry.reason}`, {
                            defaultValue: entry.reason,
                          })
                        : entry.reason;
                    const changes = Object.entries(
                      (entry.changes || {}) as Record<
                        string,
                        { from?: string | null; to?: string | null }
                      >,
                    );
                    return (
                      <li
                        key={entry.id}
                        className="relative rounded-2xl border border-stone-200 bg-white p-4 shadow-sm"
                      >
                        {index < reservationHistory.length - 1 && (
                          <span className="absolute -bottom-3 left-[22px] h-3 border-l border-stone-300" />
                        )}
                        <div className="flex items-start gap-3">
                          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-800">
                            <History className="h-4 w-4" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                              <h4 className="text-sm font-bold text-stone-900">
                                {t(
                                  `reservationDetail.history.actions.${entry.action}`,
                                  { defaultValue: entry.action },
                                )}
                              </h4>
                              <time className="text-[10px] text-stone-500">
                                {formatMessageTime(entry.createdAt)}
                              </time>
                            </div>
                            <p className="mt-1 text-xs text-stone-500">
                              {entry.actorName ||
                                t(
                                  `reservationDetail.history.roles.${entry.actorRole}`,
                                  { defaultValue: entry.actorRole },
                                )}
                            </p>
                            {reason && (
                              <p className="mt-3 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-700">
                                <span className="font-semibold">
                                  {t("reservationDetail.history.reason")}:
                                </span>{" "}
                                {reason}
                              </p>
                            )}
                            {changes.length > 0 && (
                              <dl className="mt-3 space-y-2">
                                {changes.map(([field, change]) => (
                                  <div
                                    key={field}
                                    className="rounded-lg border border-stone-100 bg-stone-50/70 px-3 py-2"
                                  >
                                    <dt className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                                      {t(
                                        `reservationDetail.history.fields.${field}`,
                                        { defaultValue: field },
                                      )}
                                    </dt>
                                    <dd className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-stone-800">
                                      {field === "status" && change.from
                                        ? statusLabel(change.from)
                                        : (change.from ?? "—")}
                                      <ArrowIcon className="h-3 w-3 text-stone-400" />
                                      {field === "status" && change.to
                                        ? statusLabel(change.to)
                                        : (change.to ?? "—")}
                                    </dd>
                                  </div>
                                ))}
                              </dl>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
        ) : (
          /* Chat */
          <div className="flex-1 min-h-0 flex flex-col bg-stone-50/50">
            <div className="bg-white px-3.5 py-2.5 border-b border-stone-200 shrink-0">
              <div className="font-bold text-[11px] sm:text-xs text-stone-900 truncate">
                {reservation.service_name || t("reservationDetail.reservation")}{" "}
                • {reservation.instrument_name}
              </div>
              <div className="text-[10px] sm:text-[11px] text-stone-500 truncate">
                {dateStr} ({timeStr})
              </div>
            </div>

            {reservation.rejection_reason && (
              <div className="mx-3 mt-3 p-2.5 rounded-xl bg-red-50 border border-red-200 flex items-start gap-2.5 shrink-0">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <p className="text-red-900 leading-relaxed text-[11px] sm:text-xs break-words">
                  {reservation.rejection_reason}
                </p>
              </div>
            )}

            <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 space-y-3">
              {adminMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-2">
                  <MessageSquare className="w-8 h-8 text-amber-800" />
                  <p className="text-[11px] text-stone-500 max-w-xs">
                    {isAdminViewer
                      ? t("reservationDetail.noMessagesAdmin")
                      : t("reservationDetail.noMessagesUser")}
                  </p>
                </div>
              ) : (
                <>
                  {adminMessages.map((msg) => {
                    const isUserMsg = msg.sender_role === "user";
                    const isMe = isAdminViewer ? !isUserMsg : isUserMsg;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMe ? "items-end" : "items-start"}`}
                      >
                        <div
                          className={`rounded-2xl p-2.5 text-[11px] sm:text-xs space-y-1 max-w-[85%] ${
                            isMe
                              ? "bg-amber-900 text-white rounded-tr-sm"
                              : "bg-white border border-stone-200 text-stone-800 rounded-tl-sm"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3 text-[10px]">
                            <span
                              className={`font-bold ${isMe ? "text-amber-200" : "text-stone-700"}`}
                            >
                              {isMe
                                ? t("reservationDetail.you")
                                : msg.sender_name ||
                                  (isUserMsg
                                    ? t("reservationDetail.member")
                                    : t(
                                        "reservationDetail.churchAdministration",
                                      ))}
                            </span>
                            <span
                              className={
                                isMe ? "text-amber-300/80" : "text-stone-400"
                              }
                            >
                              {formatMessageTime(
                                msg.created_at || msg.createdAt,
                              )}
                            </span>
                          </div>
                          <p className="leading-relaxed whitespace-pre-wrap break-words">
                            {msg.content}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </>
              )}
            </div>

            {canManageReservation ? (
              <form
                onSubmit={handleSendMessage}
                className="p-3 bg-white border-t border-stone-200 shrink-0 space-y-2"
              >
                <textarea
                  ref={chatInputRef}
                  rows={2}
                  value={replyContent}
                  onChange={(e) => setReplyContent(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={
                    isAdminViewer
                      ? t("reservationDetail.adminPlaceholder")
                      : t("reservationDetail.userPlaceholder")
                  }
                  className="w-full px-3 py-2 text-[13px] bg-stone-50 border border-stone-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-700/30 resize-none"
                  disabled={sendingReply}
                />
                {replyError && (
                  <p className="text-[11px] text-red-600">{replyError}</p>
                )}
                <button
                  type="submit"
                  disabled={!replyContent.trim() || sendingReply}
                  className="w-full h-9 bg-amber-800 hover:bg-amber-900 disabled:opacity-40 text-white text-[13px] font-bold rounded-lg flex items-center justify-center gap-2 cursor-pointer"
                >
                  {sendingReply ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  {t("reservationDetail.sendMessageButton")}
                </button>
              </form>
            ) : (
              <div className="p-3 bg-stone-100 border-t border-stone-200 shrink-0 text-center text-[11px] text-stone-500">
                {t("reservationDetail.readOnlyChatNotice", {
                  defaultValue:
                    "Read-only view — messaging is restricted to the booking owner and church administration.",
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "details" && showFooter && (
          <div className="shrink-0 border-t border-stone-200 bg-white">
            {isAdminViewer &&
              canStep &&
              onToggleAutoAdvance &&
              (showApprove || showReject) && (
                <div className="px-3.5 sm:px-5 pt-2 flex items-center justify-between gap-2 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-stone-600 hover:text-stone-900 font-semibold">
                    <input
                      type="checkbox"
                      checked={autoAdvanceEnabled}
                      onChange={(e) => onToggleAutoAdvance(e.target.checked)}
                      className="w-3.5 h-3.5 rounded border-stone-300 text-emerald-700 focus:ring-emerald-600/30 cursor-pointer"
                    />
                    <SkipForward className="w-3 h-3 text-stone-500 shrink-0" />
                    <span>
                      {t("common.modalNav.autoAdvance", {
                        defaultValue: "Auto-open next after approve / reject",
                      })}
                    </span>
                  </label>
                  {stepState.hasNext && (
                    <button
                      type="button"
                      onClick={handleStepNext}
                      className="text-[11px] font-bold text-amber-800 hover:text-amber-900 cursor-pointer whitespace-nowrap"
                    >
                      {t("common.modalNav.skip", { defaultValue: "Skip" })}
                    </button>
                  )}
                </div>
              )}
            <div className="flex items-center gap-2 sm:gap-2.5 px-3.5 sm:px-5 pt-2.5 pb-[max(12px,env(safe-area-inset-bottom))]">
            {showReject && (
              <button
                type="button"
                onClick={() => setIsRejectOpen(true)}
                disabled={isApproving || isRejecting}
                className="py-2 sm:py-2.5 px-3.5 sm:px-4 bg-stone-100 hover:bg-stone-200 active:bg-stone-300 text-stone-700 text-[11px] sm:text-xs font-bold rounded-2xl transition cursor-pointer touch-manipulation disabled:opacity-50 flex items-center justify-center gap-2 shrink-0"
              >
                <XCircle className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {t("reservationDetail.reject")}
                </span>
              </button>
            )}

            {showCancel && (
              <button
                type="button"
                onClick={() => setCancelPrompt("single")}
                disabled={isCancelling}
                className="py-2 sm:py-2.5 px-3.5 sm:px-4 bg-stone-100 hover:bg-stone-200 active:bg-stone-300 text-stone-700 text-[11px] sm:text-xs font-bold rounded-2xl transition cursor-pointer touch-manipulation disabled:opacity-50 flex items-center justify-center gap-2 shrink-0"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {t("reservationDetail.cancelReservation")}
                </span>
              </button>
            )}

            {showAssign && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onAssignInstrument?.(reservation);
                }}
                className="flex-1 py-2 sm:py-2.5 px-4 sm:px-5 rounded-2xl text-[11px] sm:text-xs font-bold text-white transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation bg-purple-700 hover:bg-purple-800 active:scale-[0.99] shadow-md"
              >
                <Music2 className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {isRTL ? "تخصيص آلة" : "Assign Instrument"}
                </span>
              </button>
            )}

            {showApprove && (
              <button
                type="button"
                onClick={() => handleAdminApprove("single")}
                disabled={isApproving || isRejecting}
                className={`flex-1 py-2 sm:py-2.5 px-4 sm:px-5 rounded-2xl text-[11px] sm:text-xs font-bold text-white transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation ${
                  isApproving || isRejecting
                    ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                    : "bg-emerald-700 hover:bg-emerald-800 active:scale-[0.99] shadow-md"
                }`}
              >
                {isApproving ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">
                  {reservation.series_id
                    ? t("reservationDetail.approveEntireSeries", {
                        count: seriesOccurrences.length,
                      })
                    : t("reservationDetail.approve")}
                </span>
              </button>
            )}

            {showSavePayment && (
              <button
                type="button"
                onClick={handleConfirmPaid}
                disabled={
                  isConfirmingPaid ||
                  isDeletingScreenshot ||
                  (!reservation.payment_screenshot_url && !pendingScreenshot)
                }
                className={`flex-1 py-2 sm:py-2.5 px-4 sm:px-5 rounded-2xl text-[11px] sm:text-xs font-bold text-white transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation ${
                  isConfirmingPaid ||
                  isDeletingScreenshot ||
                  (!reservation.payment_screenshot_url && !pendingScreenshot)
                    ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                    : paidConfirmedThisSession
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 shadow-none"
                      : "bg-amber-800 hover:bg-amber-900 active:scale-[0.99] shadow-md"
                }`}
              >
                {isConfirmingPaid ? (
                  <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin shrink-0" />
                ) : paidConfirmedThisSession ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <Check className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">
                  {paidConfirmedThisSession
                    ? t("reservationDetail.paidSaved") || "Saved"
                    : t("common.save") || "Save"}
                </span>
              </button>
            )}

            {showNoShowToggle && (
              <button
                type="button"
                onClick={
                  canUnmarkNoShow ? handleUnmarkNoShow : handleMarkNoShow
                }
                disabled={isNoShowProcessing}
                className={`flex-1 py-2 sm:py-2.5 px-4 sm:px-5 rounded-2xl text-[11px] sm:text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer touch-manipulation ${
                  isNoShowProcessing
                    ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                    : canUnmarkNoShow
                      ? "bg-stone-100 hover:bg-stone-200 active:bg-stone-300 text-stone-700"
                      : "bg-rose-600 hover:bg-rose-700 active:scale-[0.99] text-white shadow-md"
                }`}
              >
                {isNoShowProcessing ? (
                  <div className="w-4 h-4 border-2 border-stone-500 border-t-transparent rounded-full animate-spin shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span className="truncate">
                  {canUnmarkNoShow
                    ? t("common.unmarkNoShow")
                    : t("common.markNoShow")}
                </span>
              </button>
            )}
            </div>
          </div>
        )}
      </div>

      {/* More actions sheet */}
      {canManageReservation && showMoreMenu && (
        <div
          className="absolute inset-0 z-30 bg-stone-900/50 flex items-end"
          onClick={() => setShowMoreMenu(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-4 pb-[max(16px,env(safe-area-inset-bottom))] space-y-1"
            onClick={(e) => e.stopPropagation()}
            dir={isRTL ? "rtl" : "ltr"}
          >
            <div className="w-10 h-1 rounded-full bg-stone-300 mx-auto mb-3" />

            {isAdminViewer &&
              !isFullDay &&
              !isPast &&
              !isCancelled &&
              !isCompleted && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setFullDayConfirmOpen(true);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-stone-100 flex items-center gap-3 cursor-pointer"
                >
                  <Sun className="w-4 h-4 text-amber-700" />
                  <span className="text-sm font-semibold text-stone-900">
                    {t("reservationDetail.transformToFullDay")}
                  </span>
                </button>
              )}

            {reservation.series_id &&
              !isPast &&
              !isCancelled &&
              !isCompleted && (
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    setCancelPrompt("series");
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-red-50 flex items-center gap-3 cursor-pointer"
                >
                  <Repeat className="w-4 h-4 text-red-700" />
                  <span className="text-sm font-semibold text-red-700">
                    {t("reservationDetail.cancelEntireSeries")}
                  </span>
                </button>
              )}
          </div>
        </div>
      )}

      {/* Cancel Confirmation — centered modal */}
      {cancelPrompt && (
        <div
          className="absolute inset-0 z-40 bg-stone-900/60 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => !isCancelling && setCancelPrompt(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-stone-200 overflow-hidden animate-in zoom-in-95 duration-150"
            dir={isRTL ? "rtl" : "ltr"}
          >
            <div className="px-4 pt-4 pb-3 flex items-start gap-3">
              <div className="w-10 h-10 rounded-full bg-red-100 text-red-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="text-[13px] sm:text-sm font-bold text-stone-900 leading-tight">
                  {cancelPrompt === "series"
                    ? t("reservationDetail.confirmCancelSeries")
                    : t("reservationDetail.confirmCancelSingle")}
                </h3>
                <p className="text-[11px] sm:text-xs text-stone-600 leading-relaxed mt-1">
                  {cancelPrompt === "series"
                    ? t("reservationDetail.cancelSeriesDesc")
                    : t("reservationDetail.cancelSingleDesc")}
                </p>
              </div>
            </div>

            {isAdminViewer && (
              <div className="px-4 pb-3 space-y-2">
                <label className="block text-[10px] font-bold uppercase tracking-wide text-stone-500">
                  {t("reservationDetail.reasonOptional")}
                </label>
                <select
                  value={cancelReasonPreset}
                  onChange={(e) => setCancelReasonPreset(e.target.value)}
                  className="w-full h-9 px-3 bg-stone-50 border border-stone-300 rounded-xl text-[13px] text-stone-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                >
                  {CANCELLATION_REASON_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
                {cancelReasonPreset === "Other" && (
                  <textarea
                    rows={2}
                    value={cancelReasonCustom}
                    onChange={(e) => setCancelReasonCustom(e.target.value)}
                    placeholder={t("reservationDetail.describeReason")}
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-300 rounded-xl text-[13px] resize-none focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500"
                  />
                )}
              </div>
            )}

            <div className="px-4 py-3 bg-stone-50 border-t border-stone-200 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setCancelPrompt(null)}
                disabled={isCancelling}
                className="flex-1 h-10 bg-white hover:bg-stone-100 active:bg-stone-200 text-stone-700 border border-stone-300 text-[13px] font-bold rounded-xl transition cursor-pointer disabled:opacity-50 touch-manipulation"
              >
                {t("reservationDetail.keepReservation")}
              </button>
              <button
                type="button"
                disabled={isCancelling}
                onClick={() => handleCancelExecution(cancelPrompt)}
                className="flex-1 h-10 bg-red-600 hover:bg-red-700 active:bg-red-800 text-white text-[13px] font-bold rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 shadow-xs touch-manipulation"
              >
                {isCancelling ? (
                  <>
                    <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin shrink-0" />
                    <span>{t("reservationDetail.cancelling")}</span>
                  </>
                ) : (
                  t("reservationDetail.yesCancelNow")
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {showPolicyExplainer && (
        <PolicyExplainerModal
          isOpen={showPolicyExplainer}
          onClose={() => setShowPolicyExplainer(false)}
        />
      )}

      {isConditionModalOpen && reservation && (
        <ConditionCheckModal
          isOpen={isConditionModalOpen}
          onClose={() => setIsConditionModalOpen(false)}
          reservation={reservation}
          onSaved={(updated) => {
            setReservation((prev: any) => ({ ...prev, ...updated }));
          }}
        />
      )}
    </div>
  );
};
