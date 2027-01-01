import React, { useState, useEffect, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  MessageSquare,
  Send,
  Search,
  X,
  Calendar,
  Music,
  Check,
  CheckCheck,
  Sparkles,
  ExternalLink,
  ArrowLeft,
  Shield,
  Clock,
  CalendarPlus,
  Repeat,
  User,
  Phone,
  Lock,
  ArrowDown,
  ChevronDown,
  Info,
  AlertCircle,
  RotateCcw,
  KeyRound,
  Copy,
  Zap,
  Archive,
  ArchiveRestore,
  MailOpen,
  Mail,
} from "lucide-react";
import { useLongPressMultiSelect } from "../hooks/useLongPressMultiSelect";
import {
  UniversalBulkBar,
  type UniversalBulkAction,
} from "./shared/UniversalBulkBar";
import { useAuth } from "../contexts/AuthContext.tsx";
import { LoadingSpinner } from "./shared/LoadingSpinner.tsx";
import { ScrollFadeStrip } from "./shared/ScrollFadeStrip.tsx";
import { CopyButton } from "./shared/CopyButton.tsx";
import { formatDisplayDate, formatHhmmTo12Hour } from "../lib/date-utils.js";
import { getStatusColor } from "../lib/status-colors.ts";
import { getReservationInstrumentDisplayName } from "../lib/instrument-display";

const CHAT_DRAFTS_STORAGE_KEY = "church_chat_drafts_v1";
const CHAT_ARCHIVED_STORAGE_PREFIX = "church_chat_archived_v1_";

function readArchivedIds(mode: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(`${CHAT_ARCHIVED_STORAGE_PREFIX}${mode}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function writeArchivedIds(mode: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      `${CHAT_ARCHIVED_STORAGE_PREFIX}${mode}`,
      JSON.stringify(Array.from(new Set(ids))),
    );
  } catch {
    // ignore
  }
}

function readStoredDrafts(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const raw = sessionStorage.getItem(CHAT_DRAFTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredDrafts(drafts: Record<string, string>): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(CHAT_DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // ignore storage quota errors
  }
}

function getMessageDayKey(dateStr?: string | Date): string {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Option A (Grace Period Lifecycle):
 * - pending, approved, ongoing: open
 * - completed: open for 48 hours after end_time, then closed
 * - rejected, auto_rejected: open for 48 hours after creation, then closed
 * - cancelled, expired: closed immediately
 */
export const getThreadClosureStatus = (
  r: any,
): { isClosed: boolean; inGracePeriod: boolean; reason?: string } => {
  if (!r) return { isClosed: false, inGracePeriod: false };
  const status = r.status;
  const now = Date.now();
  const GRACE_PERIOD_MS = 48 * 60 * 60 * 1000;

  if (status === "cancelled" || status === "expired") {
    return { isClosed: true, inGracePeriod: false, reason: status };
  }

  if (status === "completed") {
    const endStr = r.end_time || r.endTime;
    const endMs = endStr ? new Date(endStr).getTime() : 0;
    if (endMs && now - endMs > GRACE_PERIOD_MS) {
      return { isClosed: true, inGracePeriod: false, reason: "completed" };
    }
    return { isClosed: false, inGracePeriod: true, reason: "completed_grace" };
  }

  if (status === "rejected" || status === "auto_rejected") {
    const createdStr = r.created_at || r.createdAt || r.reservation_created_at;
    const createdMs = createdStr ? new Date(createdStr).getTime() : 0;
    if (createdMs && now - createdMs > GRACE_PERIOD_MS) {
      return { isClosed: true, inGracePeriod: false, reason: "rejected" };
    }
    return { isClosed: false, inGracePeriod: true, reason: "rejected_grace" };
  }

  return { isClosed: false, inGracePeriod: false };
};

export interface ReservationChatViewProps {
  mode?: "user" | "admin";
  onOpenReservationDetail?: (reservationId: string) => void;
  onNavigateToCalendar?: () => void;
  onUnreadChatCountChange?: (count: number) => void;
  onOpenUserProfile?: (userId: string) => void;
  preselectedReservationId?: string | null;

  // Optional controlled props from parent admin portal hook
  conversations?: any[];
  loadingConversations?: boolean;
  activeConversationMessages?: any[];
  loadingConversationMessages?: boolean;
  unreadMessageCount?: number;
  conversationFilter?: "all" | "unread" | "active" | "closed" | "has_messages";
  setConversationFilter?: (
    filter: "all" | "unread" | "active" | "closed" | "has_messages",
  ) => void;
  selectConversation?: (conv: any) => void;
  sendChatMessage?: (customText?: string) => Promise<void> | void;
  selectedMsgReservation?: any;
  setSelectedMsgReservation?: (r: any) => void;
  messageText?: string;
  setMessageText?: (text: string) => void;
  handleSendMessage?: (e: React.FormEvent) => void;
  sendingMessage?: boolean;
  onRefreshConversations?: () => void;

  // Backwards compatibility props
  reservations?: any[];
  messagingReservations?: any[];
  loadingMessagingReservations?: boolean;
  msgReservationSearch?: string;
  setMsgReservationSearch?: (val: string) => void;
  fetchMessagingReservations?: (term: string) => void;
}

export const ReservationChatView: React.FC<ReservationChatViewProps> = ({
  mode = "user",
  onOpenReservationDetail,
  onNavigateToCalendar,
  onUnreadChatCountChange,
  onOpenUserProfile,
  preselectedReservationId,
  onRefreshConversations,

  // Controlled props (used if passed by admin portal)
  conversations: propConversations,
  loadingConversations: propLoadingConversations,
  activeConversationMessages: propActiveMessages,
  loadingConversationMessages: propLoadingMessages,
  unreadMessageCount: propUnreadCount,
  conversationFilter: propFilter,
  setConversationFilter: propSetFilter,
  selectConversation: propSelectConversation,
  sendChatMessage: propSendChatMessage,
  selectedMsgReservation: propSelectedReservation,
  setSelectedMsgReservation: propSetSelectedReservation,
  messageText: propMessageText,
  setMessageText: propSetMessageText,
  handleSendMessage: propHandleSendMessage,
  sendingMessage: propSendingMessage,
}) => {
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === "ar";
  const { sessionToken, profile } = useAuth();
  const isAdmin = mode === "admin";

  // Internal states (used as fallbacks or primary state for user mode)
  const [internalConversations, setInternalConversations] = useState<any[]>([]);
  const [internalLoadingConversations, setInternalLoadingConversations] =
    useState<boolean>(true);
  const [internalSelectedReservation, setInternalSelectedReservation] =
    useState<any | null>(null);

  const [internalActiveMessages, setInternalActiveMessages] = useState<any[]>(
    [],
  );
  const [internalLoadingMessages, setInternalLoadingMessages] =
    useState<boolean>(false);
  const [internalSendingMessage, setInternalSendingMessage] =
    useState<boolean>(false);
  const [internalMessageText, setInternalMessageText] = useState<string>("");

  const [searchTerm, setSearchTerm] = useState<string>("");
  const [internalFilter, setInternalFilter] = useState<
    "all" | "unread" | "active" | "closed" | "has_messages"
  >("all");

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isNearBottomRef = useRef<boolean>(true);
  const lastThreadIdRef = useRef<string | null>(null);
  const lastMsgCountRef = useRef<number>(0);
  const shouldScrollOnNextLoadRef = useRef<boolean>(false);
  const draftsRef = useRef<Record<string, string>>(readStoredDrafts());
  const swipeBackRef = useRef<{ x: number; y: number; active: boolean }>({
    x: 0,
    y: 0,
    active: false,
  });

  const [showScrollBottom, setShowScrollBottom] = useState<boolean>(false);
  const [newIncomingCount, setNewIncomingCount] = useState<number>(0);
  const [showTemplatesMobile, setShowTemplatesMobile] = useState<boolean>(false);
  const [showBookingInfo, setShowBookingInfo] = useState<boolean>(false);
  const [sendError, setSendError] = useState<{
    text: string;
    message: string;
  } | null>(null);
  const [pendingDraftIndicator, setPendingDraftIndicator] = useState<number>(0);
  const archiveScope = isAdmin ? "admin" : "user";
  const [archivedIds, setArchivedIds] = useState<string[]>(() =>
    readArchivedIds(isAdmin ? "admin" : "user"),
  );
  const [showArchivedFilter, setShowArchivedFilter] = useState<boolean>(false);
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);
  const archivedSet = useMemo(() => new Set(archivedIds), [archivedIds]);

  const handleScrollToBottom = (smooth = true) => {
    if (messagesEndRef.current) {
      messagesEndRef.current.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "end",
      });
    }
    setNewIncomingCount(0);
    isNearBottomRef.current = true;
  };

  const handleMessagesScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceToBottom < 140;
    isNearBottomRef.current = nearBottom;
    setShowScrollBottom(distanceToBottom > 160);
    if (nearBottom && newIncomingCount > 0) {
      setNewIncomingCount(0);
    }
  };

  // Resolved reactive values (controlled if passed, else internal)
  const conversations = propConversations ?? internalConversations;
  const loadingConversations =
    propLoadingConversations ?? internalLoadingConversations;
  const selectedReservation =
    propSelectedReservation ?? internalSelectedReservation;
  const activeMessages = propActiveMessages ?? internalActiveMessages;
  const loadingMessages = propLoadingMessages ?? internalLoadingMessages;
  const sendingMessage = propSendingMessage ?? internalSendingMessage;
  const messageText = propMessageText ?? internalMessageText;
  const filter = propFilter ?? internalFilter;

  const setFilter = (
    nextFilter: "all" | "unread" | "active" | "closed" | "has_messages",
  ) => {
    if (propSetFilter) {
      propSetFilter(nextFilter);
    } else {
      setInternalFilter(nextFilter);
    }
  };

  const setMessageText = (val: string) => {
    if (propSetMessageText) {
      propSetMessageText(val);
    } else {
      setInternalMessageText(val);
    }
  };

  const setSelectedReservation = (conv: any) => {
    if (propSetSelectedReservation) {
      propSetSelectedReservation(conv);
    } else {
      setInternalSelectedReservation(conv);
    }
  };

  // Quick inquiry chips for church members (short readable label + full text)
  const memberQuickReplies = [
    {
      key: "earlyPickup",
      label: t("userChat.quickLabelEarlyPickup", { defaultValue: "Early pickup" }),
      text: t(
        "userChat.quickReplyEarlyPickup",
        "Can we pick up the instrument 30 mins early for rehearsal?",
      ),
    },
    {
      key: "keyPickup",
      label: t("userChat.quickLabelKeyPickup", { defaultValue: "Room key" }),
      text: t(
        "userChat.quickReplyKeyPickup",
        "Where should I collect the church room/equipment key?",
      ),
    },
    {
      key: "paymentReceipt",
      label: t("userChat.quickLabelPaymentReceipt", { defaultValue: "Receipt sent" }),
      text: t(
        "userChat.quickReplyPaymentReceipt",
        "I have uploaded the outside booking payment receipt.",
      ),
    },
    {
      key: "scheduleChange",
      label: t("userChat.quickLabelScheduleChange", { defaultValue: "Adjust time" }),
      text: t(
        "userChat.quickReplyScheduleChange",
        "Can we adjust our rehearsal schedule slightly?",
      ),
    },
  ];

  // Quick reply presets for church administrators (short readable label + full text)
  const adminQuickReplies = [
    {
      key: "approved",
      label: t("userChat.adminQuickLabelApproved", { defaultValue: "Approved" }),
      text: t(
        "admin.messaging.quickReplyApproved",
        "Your reservation has been approved. You can pick up the instrument on time.",
      ),
    },
    {
      key: "outsideFee",
      label: t("userChat.adminQuickLabelOutsideFee", { defaultValue: "InstaPay receipt" }),
      text: t(
        "admin.messaging.quickReplyOutsideFee",
        "Please upload the InstaPay transfer screenshot to confirm your outside booking.",
      ),
    },
    {
      key: "instructions",
      label: t("userChat.adminQuickLabelKeyPickup", { defaultValue: "Key pickup" }),
      text: t(
        "admin.messaging.quickReplyInstructions",
        "Please collect the instrument key from the church equipment room and return it locked after usage.",
      ),
    },
    {
      key: "contactUs",
      label: t("userChat.adminQuickLabelContact", { defaultValue: "Schedule change" }),
      text: t(
        "admin.messaging.quickReplyContactUs",
        "Please contact church administration for schedule adjustments.",
      ),
    },
  ];

  const quickReplies = isAdmin ? adminQuickReplies : memberQuickReplies;

  // Fetch conversations (internal if not controlled)
  const fetchConversations = async (silent = false) => {
    if (propConversations !== undefined) return;
    if (!sessionToken) return;
    if (!silent) setInternalLoadingConversations(true);

    const endpoint = isAdmin
      ? "/api/admin/conversations"
      : "/api/reservations/user-conversations";

    try {
      const res = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.conversations)) {
        setInternalConversations(data.conversations);

        const unreadTotal = data.conversations.reduce(
          (sum: number, c: any) => sum + Number(c.unread_count || 0),
          0,
        );
        onUnreadChatCountChange?.(unreadTotal);

        if (preselectedReservationId && !selectedReservation) {
          const match = data.conversations.find(
            (c: any) => c.id === preselectedReservationId,
          );
          if (match) {
            handleSelectConversation(match);
          }
        }
      }
    } catch (err) {
      console.warn("Failed to load conversations:", err);
    } finally {
      if (!silent) setInternalLoadingConversations(false);
    }
  };

  // Fetch messages for active thread (internal if not controlled)
  const fetchMessages = async (reservationId: string, silent = false) => {
    if (propActiveMessages !== undefined && propSelectConversation) return;
    if (!reservationId || !sessionToken) return;
    if (!silent) setInternalLoadingMessages(true);
    try {
      const res = await fetch(`/api/reservations/${reservationId}/messages`, {
        headers: { Authorization: `Bearer ${sessionToken}` },
      });
      const data = await res.json();
      if (data.success && Array.isArray(data.messages)) {
        setInternalActiveMessages(data.messages);
      }
    } catch (err) {
      console.warn("Failed to load messages:", err);
    } finally {
      if (!silent) setInternalLoadingMessages(false);
    }
  };

  // Mark messages as read for active thread
  const markAsRead = async (reservationId: string) => {
    if (!reservationId || !sessionToken) return;
    try {
      const endpoint = isAdmin
        ? `/api/admin/conversations/${reservationId}/mark-read`
        : `/api/reservations/${reservationId}/mark-user-read`;

      await fetch(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${sessionToken}` },
      });

      // Optimistically update conversation unread badge
      if (propConversations === undefined) {
        setInternalConversations((prev) =>
          prev.map((c) =>
            c.id === reservationId ? { ...c, unread_count: 0 } : c,
          ),
        );
      }
    } catch {
      // non-fatal
    }
  };

  // Save current draft text before changing threads
  const persistCurrentDraft = (threadId: string | undefined, value: string) => {
    if (!threadId) return;
    const trimmed = value.trim();
    if (trimmed) {
      draftsRef.current[threadId] = value;
    } else {
      delete draftsRef.current[threadId];
    }
    writeStoredDrafts(draftsRef.current);
    setPendingDraftIndicator((n) => n + 1);
  };

  // Select a conversation item (preserving per-thread drafts)
  const handleSelectConversation = (conv: any) => {
    const prevId = selectedReservation?.id;
    const nextId = conv?.id;
    if (prevId && prevId !== nextId) {
      persistCurrentDraft(prevId, messageText);
    }
    setSendError(null);
    setShowBookingInfo(false);
    setShowTemplatesMobile(false);
    setNewIncomingCount(0);
    shouldScrollOnNextLoadRef.current = true;

    const restoredDraft = nextId ? draftsRef.current[nextId] || "" : "";

    if (propSelectConversation) {
      propSelectConversation(conv);
      if (nextId !== prevId) {
        setMessageText(restoredDraft);
      }
    } else {
      setSelectedReservation(conv);
      if (nextId !== prevId) {
        setMessageText(restoredDraft);
      }
      if (conv?.id) {
        fetchMessages(conv.id);
        if (Number(conv.unread_count || 0) > 0) {
          markAsRead(conv.id);
        }
      }
    }
  };

  const handleBackToList = () => {
    if (selectedReservation?.id) {
      persistCurrentDraft(selectedReservation.id, messageText);
    }
    setSendError(null);
    setShowBookingInfo(false);
    setShowTemplatesMobile(false);
    setSelectedReservation(null);
  };

  // Initial fetch and auto-selection of preselected reservation
  useEffect(() => {
    if (propConversations === undefined) {
      fetchConversations();
    }
  }, [sessionToken, isAdmin, propConversations]);

  // Handle dynamically changing preselectedReservationId
  useEffect(() => {
    if (preselectedReservationId && conversations.length > 0) {
      const match = conversations.find(
        (c: any) => c.id === preselectedReservationId,
      );
      if (match && selectedReservation?.id !== preselectedReservationId) {
        handleSelectConversation(match);
      }
    }
  }, [preselectedReservationId, conversations]);

  // Polling for conversations and unread status every 12 seconds
  useEffect(() => {
    if (propConversations !== undefined) return;
    const timer = setInterval(() => {
      fetchConversations(true);
    }, 12000);
    return () => clearInterval(timer);
  }, [sessionToken, isAdmin, propConversations]);

  // Polling for active thread messages every 8 seconds
  useEffect(() => {
    if (!selectedReservation?.id) return;
    if (propActiveMessages !== undefined) return;
    const msgTimer = setInterval(() => {
      fetchMessages(selectedReservation.id, true);
    }, 8000);
    return () => clearInterval(msgTimer);
  }, [selectedReservation?.id, sessionToken, propActiveMessages]);

  // Smart auto-scroll: only scroll when switching threads, sending, or already near bottom
  useEffect(() => {
    const currentThreadId = selectedReservation?.id ?? null;
    if (currentThreadId !== lastThreadIdRef.current) {
      lastThreadIdRef.current = currentThreadId;
      lastMsgCountRef.current = activeMessages.length;
      if (!loadingMessages) {
        shouldScrollOnNextLoadRef.current = false;
        handleScrollToBottom(false);
      } else {
        shouldScrollOnNextLoadRef.current = true;
      }
      return;
    }

    if (loadingMessages) return;

    if (shouldScrollOnNextLoadRef.current) {
      shouldScrollOnNextLoadRef.current = false;
      lastMsgCountRef.current = activeMessages.length;
      handleScrollToBottom(false);
      return;
    }

    const prevCount = lastMsgCountRef.current;
    const nextCount = activeMessages.length;
    lastMsgCountRef.current = nextCount;

    if (nextCount > prevCount) {
      if (isNearBottomRef.current) {
        handleScrollToBottom(true);
      } else {
        setNewIncomingCount((c) => c + (nextCount - prevCount));
      }
    }
  }, [activeMessages.length, loadingMessages, selectedReservation?.id]);

  // Dynamic auto-grow composer textarea height
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = `${Math.min(
        Math.max(textareaRef.current.scrollHeight, 40),
        120,
      )}px`;
    }
  }, [messageText, selectedReservation?.id]);

  // Send message with inline failure & retry handling
  const handleSendMessage = async (
    e?: React.FormEvent,
    overrideText?: string,
  ) => {
    if (e) e.preventDefault();
    const textToSend = (overrideText ?? messageText).trim();
    if (!textToSend || !selectedReservation?.id || sendingMessage) return;

    setSendError(null);

    if (propSendChatMessage) {
      try {
        shouldScrollOnNextLoadRef.current = true;
        await propSendChatMessage(overrideText);
        persistCurrentDraft(selectedReservation.id, "");
      } catch (err: any) {
        setSendError({
          text: textToSend,
          message:
            err?.message ||
            t("userChat.sendFailed", {
              defaultValue: "Message failed to send.",
            }),
        });
      }
      return;
    }
    if (propHandleSendMessage) {
      shouldScrollOnNextLoadRef.current = true;
      propHandleSendMessage(e || ({ preventDefault: () => {} } as any));
      persistCurrentDraft(selectedReservation.id, "");
      return;
    }

    setInternalSendingMessage(true);
    try {
      const res = await fetch(
        `/api/reservations/${selectedReservation.id}/messages`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken || ""}`,
          },
          body: JSON.stringify({
            content: textToSend,
            senderRole: isAdmin ? "admin" : "user",
            senderName:
              profile?.name ||
              (isAdmin ? "Church Administration" : "Church Member"),
          }),
        },
      );
      const data = await res.json();
      if (!res.ok || !data.success || !data.message) {
        throw new Error(
          data?.error ||
            t("userChat.sendFailed", {
              defaultValue: "Message failed to send.",
            }),
        );
      }

      setMessageText("");
      persistCurrentDraft(selectedReservation.id, "");
      setShowTemplatesMobile(false);
      shouldScrollOnNextLoadRef.current = true;
      setInternalActiveMessages((prev) => [...prev, data.message]);

      // Optimistically update latest message snippet in conversations list
      setInternalConversations((prev) =>
        prev.map((c) =>
          c.id === selectedReservation.id
            ? {
                ...c,
                latest_message_content: data.message.content,
                latest_sender_role: data.message.sender_role,
                latest_sender_name: data.message.sender_name,
                latest_message_at: data.message.created_at,
                total_messages: Number(c.total_messages || 0) + 1,
              }
            : c,
        ),
      );
    } catch (err: any) {
      console.warn("Failed to send message:", err);
      setSendError({
        text: textToSend,
        message:
          err?.message ||
          t("userChat.sendFailed", {
            defaultValue: "Message failed to send.",
          }),
      });
    } finally {
      setInternalSendingMessage(false);
      setTimeout(() => {
        textareaRef.current?.focus();
      }, 50);
    }
  };

  // Quick reply chip click — append instead of overwriting existing draft
  const handleQuickReply = (text: string) => {
    const nextValue = messageText.trim()
      ? `${messageText.trimEnd()} ${text}`
      : text;
    setMessageText(nextValue);
    if (selectedReservation?.id) {
      persistCurrentDraft(selectedReservation.id, nextValue);
    }
    setShowTemplatesMobile(false);
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  // Keyboard shortcut: Enter to send, Shift+Enter for newline
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // Filtering conversations
  const filteredConversations = useMemo(() => {
    let list = [...conversations];

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase().trim();
      list = list.filter((c) => {
        const sName = (c.service_name || "").toLowerCase();
        const iName = (c.instrument_name || c.requested_type || "").toLowerCase();
        const iAlias = (c.instrument_alias || "").toLowerCase();
        const mName = (c.musician_name || c.user_name || "").toLowerCase();
        const uPhone = (c.user_phone || "").toLowerCase();
        const uEmail = (c.user_email || "").toLowerCase();
        const content = (c.latest_message_content || "").toLowerCase();
        return (
          sName.includes(term) ||
          iName.includes(term) ||
          iAlias.includes(term) ||
          mName.includes(term) ||
          uPhone.includes(term) ||
          uEmail.includes(term) ||
          content.includes(term)
        );
      });
    }

    if (showArchivedFilter) {
      list = list.filter((c) => archivedSet.has(String(c.id)));
    } else {
      list = list.filter((c) => !archivedSet.has(String(c.id)));
      if (filter === "unread") {
        list = list.filter((c) => Number(c.unread_count || 0) > 0);
      } else if (filter === "active" || filter === "has_messages") {
        // An active reservation thread is open (lifecycle not ended)
        list = list.filter((c) => !getThreadClosureStatus(c).isClosed);
      } else if (filter === "closed") {
        // Closed reservation threads (lifecycle ended, read-only)
        list = list.filter((c) => getThreadClosureStatus(c).isClosed);
      }
    }

    list.sort((a, b) => {
      const aUnread = Number(a.unread_count || 0) > 0 ? 1 : 0;
      const bUnread = Number(b.unread_count || 0) > 0 ? 1 : 0;
      if (aUnread !== bUnread) return bUnread - aUnread;

      const aTime = new Date(
        a.sort_time || a.latest_message_at || a.reservation_created_at || a.created_at || 0,
      ).getTime();
      const bTime = new Date(
        b.sort_time || b.latest_message_at || b.reservation_created_at || b.created_at || 0,
      ).getTime();
      return bTime - aTime;
    });

    return list;
  }, [conversations, searchTerm, filter, showArchivedFilter, archivedSet]);

  const orderedConversationIds = useMemo(
    () => filteredConversations.map((c) => String(c.id)),
    [filteredConversations],
  );
  const chatLongPress = useLongPressMultiSelect({
    orderedIds: orderedConversationIds,
  });

  const handleBulkReadState = async (isRead: boolean) => {
    const ids = chatLongPress.selectedIds;
    if (ids.length === 0) return;
    setBulkBusy(isRead ? "read" : "unread");
    try {
      const endpoint = isAdmin
        ? "/api/admin/conversations/bulk-read-state"
        : "/api/reservations/bulk-read-state";
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionToken || ""}`,
        },
        body: JSON.stringify({ ids, isRead }),
      });
      const data = await res.json();
      if (data.success) {
        const idSet = new Set(ids);
        setInternalConversations((prev) =>
          prev.map((c) =>
            idSet.has(String(c.id))
              ? {
                  ...c,
                  unread_count: isRead
                    ? 0
                    : Math.max(1, Number(c.unread_count || 0)),
                }
              : c,
          ),
        );
        if (onRefreshConversations) {
          onRefreshConversations();
        } else {
          fetchConversations(true);
        }
        chatLongPress.exitSelection();
      }
    } catch {
      // ignore
    } finally {
      setBulkBusy(null);
    }
  };

  const handleBulkArchive = (archive: boolean) => {
    const ids = chatLongPress.selectedIds;
    if (ids.length === 0) return;
    const next = archive
      ? Array.from(new Set([...archivedIds, ...ids]))
      : archivedIds.filter((id) => !ids.includes(id));
    setArchivedIds(next);
    writeArchivedIds(archiveScope, next);
    chatLongPress.exitSelection();
  };

  const chatBulkActions = useMemo<UniversalBulkAction[]>(
    () => [
      {
        id: "btn-chat-bulk-read",
        label: t("bulkSelect.markRead", { defaultValue: "Mark Read" }),
        icon: <MailOpen className="w-3.5 h-3.5" />,
        variant: "success",
        disabled: chatLongPress.selectedCount === 0,
        loading: bulkBusy === "read",
        onClick: () => handleBulkReadState(true),
      },
      {
        id: "btn-chat-bulk-unread",
        label: t("bulkSelect.markUnread", { defaultValue: "Mark Unread" }),
        icon: <Mail className="w-3.5 h-3.5" />,
        variant: "warning",
        disabled: chatLongPress.selectedCount === 0,
        loading: bulkBusy === "unread",
        onClick: () => handleBulkReadState(false),
      },
      {
        id: "btn-chat-bulk-archive",
        label: showArchivedFilter
          ? t("bulkSelect.unarchive", { defaultValue: "Unarchive" })
          : t("bulkSelect.archive", { defaultValue: "Archive" }),
        icon: showArchivedFilter ? (
          <ArchiveRestore className="w-3.5 h-3.5" />
        ) : (
          <Archive className="w-3.5 h-3.5" />
        ),
        disabled: chatLongPress.selectedCount === 0,
        onClick: () => handleBulkArchive(!showArchivedFilter),
      },
    ],
    [bulkBusy, chatLongPress.selectedCount, showArchivedFilter, t],
  );

  // Overall counts for tabs
  const totalAllCount = conversations.length;
  const totalUnreadCount = useMemo(
    () =>
      conversations.reduce(
        (sum, c) => sum + (Number(c.unread_count || 0) > 0 ? 1 : 0),
        0,
      ),
    [conversations],
  );
  const totalActiveCount = useMemo(
    () =>
      conversations.reduce(
        (sum, c) => sum + (!getThreadClosureStatus(c).isClosed ? 1 : 0),
        0,
      ),
    [conversations],
  );
  const totalClosedCount = useMemo(
    () =>
      conversations.reduce(
        (sum, c) => sum + (getThreadClosureStatus(c).isClosed ? 1 : 0),
        0,
      ),
    [conversations],
  );

  // Desktop keyboard triage: Alt+ArrowUp / Alt+ArrowDown steps between visible conversations
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      if (filteredConversations.length === 0) return;
      e.preventDefault();
      const idx = selectedReservation
        ? filteredConversations.findIndex((c) => c.id === selectedReservation.id)
        : -1;
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const nextIdx =
        idx === -1
          ? delta > 0
            ? 0
            : filteredConversations.length - 1
          : (idx + delta + filteredConversations.length) %
            filteredConversations.length;
      const nextConv = filteredConversations[nextIdx];
      if (nextConv) {
        handleSelectConversation(nextConv);
        document
          .getElementById(`chat-conv-${nextConv.id}`)
          ?.scrollIntoView({ block: "nearest" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filteredConversations, selectedReservation, messageText]);

  const firstUnreadConversation = useMemo(
    () => conversations.find((c) => Number(c.unread_count || 0) > 0) ?? null,
    [conversations],
  );

  const formatDayDividerLabel = (dateStr?: string | Date) => {
    if (!dateStr) return "";
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return "";
    const now = new Date();
    const todayKey = getMessageDayKey(now);
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    const yestKey = getMessageDayKey(yest);
    const key = getMessageDayKey(d);
    if (key === todayKey) return t("common.today", { defaultValue: "Today" });
    if (key === yestKey)
      return t("notifications.groupYesterday", { defaultValue: "Yesterday" });
    return d.toLocaleDateString(isRTL ? "ar-u-nu-latn" : "en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
    });
  };

  // Time formatters
  const formatTimeAgo = (dateStr?: string | Date) => {
    if (!dateStr) return "";
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return "";

    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMins / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMins < 1)
      return t("notifications.justNow", { defaultValue: "Just now" });
    if (diffMins < 60)
      return t("notifications.minutesAgo", {
        count: diffMins,
        defaultValue: `${diffMins}m ago`,
      });
    if (diffHours < 24)
      return t("notifications.hoursAgo", {
        count: diffHours,
        defaultValue: `${diffHours}h ago`,
      });
    if (diffDays === 1)
      return t("notifications.groupYesterday", { defaultValue: "Yesterday" });
    if (diffDays < 7) return `${diffDays}d ago`;

    const dateOnly = typeof dateStr === "string" ? dateStr.split("T")[0] : "";
    if (dateOnly && /^\d{4}-\d{2}-\d{2}$/.test(dateOnly)) {
      return formatDisplayDate(dateOnly);
    }
    return date.toLocaleDateString(isRTL ? "ar-u-nu-latn" : "en-US", {
      month: "short",
      day: "numeric",
    });
  };

  const formatMessageTime = (dateStr?: string | Date) => {
    if (!dateStr) return "";
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return "";
    const now = new Date();
    const isToday =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();

    try {
      const timePart = new Intl.DateTimeFormat(
        i18n.language === "ar" ? "ar-EG" : "en-US",
        {
          hour: "numeric",
          minute: "numeric",
          hour12: true,
        },
      ).format(date);

      if (isToday) return timePart;

      const datePart = new Intl.DateTimeFormat(
        i18n.language === "ar" ? "ar-EG" : "en-US",
        {
          month: "short",
          day: "numeric",
        },
      ).format(date);

      return `${datePart}, ${timePart}`;
    } catch {
      return date.toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    }
  };

  const formatReservationSlot = (r: any) => {
    if (!r) return "";
    const startStr = r.start_time || r.startTime;
    const endStr = r.end_time || r.endTime;
    if (!startStr) return "";

    try {
      const startDate = new Date(startStr);
      const endDate = endStr ? new Date(endStr) : null;
      const datePart = formatDisplayDate(startStr.slice(0, 10));

      const startHhmm = `${String(startDate.getHours()).padStart(2, "0")}:${String(
        startDate.getMinutes(),
      ).padStart(2, "0")}`;
      const endHhmm = endDate
        ? `${String(endDate.getHours()).padStart(2, "0")}:${String(
            endDate.getMinutes(),
          ).padStart(2, "0")}`
        : "";

      const timeRange = endHhmm
        ? `${formatHhmmTo12Hour(startHhmm)} - ${formatHhmmTo12Hour(endHhmm)}`
        : formatHhmmTo12Hour(startHhmm);

      return `${datePart} • ${timeRange}`;
    } catch {
      return "";
    }
  };

  const formatReservationDateTime = (r: any) => {
    if (!r) return "";
    const startStr = r.start_time || r.startTime;
    const endStr = r.end_time || r.endTime;

    let dateFormatted = "";
    if (startStr) {
      dateFormatted = formatDisplayDate(startStr.slice(0, 10));
    } else if (r.reservation_date) {
      dateFormatted = formatDisplayDate(r.reservation_date);
    }

    let timeFormatted = "";
    if (startStr) {
      try {
        const s = new Date(startStr);
        const e = endStr ? new Date(endStr) : null;
        const sh = `${String(s.getHours()).padStart(2, "0")}:${String(
          s.getMinutes(),
        ).padStart(2, "0")}`;
        const eh = e
          ? `${String(e.getHours()).padStart(2, "0")}:${String(
              e.getMinutes(),
            ).padStart(2, "0")}`
          : "";
        timeFormatted = eh
          ? `${formatHhmmTo12Hour(sh)} - ${formatHhmmTo12Hour(eh)}`
          : formatHhmmTo12Hour(sh);
      } catch {
        timeFormatted = "";
      }
    }

    if (dateFormatted && timeFormatted) {
      return `${dateFormatted} - ${timeFormatted}`;
    }
    return dateFormatted || timeFormatted || formatReservationSlot(r);
  };

  const getStatusBadgeClass = (status?: string) => {
    return getStatusColor(status || "");
  };

  const activeId = selectedReservation?.id;
  const selectedThreadStatus = getThreadClosureStatus(selectedReservation);

  return (
    <div className="bg-white border border-stone-200 rounded-3xl shadow-xs overflow-hidden flex flex-col h-[calc(100dvh-160px)] sm:h-[calc(100dvh-144px)] min-h-[460px] sm:min-h-[540px] max-h-[920px] transition-all">
      {/* Top Header Bar — hidden on mobile when a thread is open to avoid stacked headers */}
      <div
        className={`${
          selectedReservation ? "hidden lg:flex" : "flex"
        } px-3.5 sm:px-5 py-2.5 sm:py-3.5 border-b border-stone-200/80 bg-stone-50/60 items-center justify-between gap-2 shrink-0`}
      >
        <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
          <div className="w-7 h-7 sm:w-9 sm:h-9 rounded-xl bg-amber-800 text-white flex items-center justify-center shadow-2xs shrink-0">
            <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 sm:gap-2">
              <h2 className="font-bold text-stone-900 text-xs sm:text-base leading-tight truncate">
                {t("nav.chat", "Chat")}
              </h2>
              {totalUnreadCount > 0 && (
                <span className="px-1.5 sm:px-2 py-0.2 sm:py-0.5 rounded-full text-[10px] sm:text-[11px] font-extrabold bg-yellow-400 text-yellow-950 border border-yellow-500/40 shadow-2xs shrink-0">
                  {t("admin.messaging.unreadBadge", {
                    count: totalUnreadCount,
                    defaultValue: `${totalUnreadCount} new`,
                  })}
                </span>
              )}
            </div>
            <p className="text-xs text-stone-500 mt-0.5 hidden sm:block truncate">
              {t(
                "userChat.subtitle",
                "Real-time coordination and messaging for instrument reservations.",
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 text-xs font-semibold text-stone-500 shrink-0">
          <span className="px-2 sm:px-2.5 py-0.5 sm:py-1 bg-stone-200/70 rounded-lg text-[10px] sm:text-[11px] font-bold text-stone-700 tabular-nums">
            {isAdmin
              ? t("admin.messaging.totalChatsCount", {
                  count: totalAllCount,
                  defaultValue: `${totalAllCount} conversations`,
                })
              : t("userChat.totalBookingsCount", {
                  count: totalAllCount,
                  defaultValue: `${totalAllCount} Bookings`,
                })}
          </span>
        </div>
      </div>

      {/* Main Two-Pane Messenger Layout — wider thread pane on desktop */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col lg:grid lg:grid-cols-[minmax(300px,360px)_1fr] divide-y lg:divide-y-0 lg:divide-x divide-stone-200 rtl:lg:divide-x-reverse">
        {/* Left Pane: Conversations List */}
        <div
          className={`${
            selectedReservation ? "hidden lg:flex" : "flex"
          } flex-col bg-stone-50/40 min-h-0 h-full overflow-hidden`}
        >
          {/* Search & Filter Controls */}
          <div className="p-3 border-b border-stone-200/80 bg-stone-50/40 space-y-2.5 shrink-0">
            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-stone-400 absolute start-3 top-2.5 pointer-events-none" />
              <input
                id="chat-search-input"
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={
                  isAdmin
                    ? t(
                        "admin.messaging.searchPlaceholder",
                        "Search member, phone, instrument, service...",
                      )
                    : t(
                        "userChat.searchPlaceholder",
                        "Search booking, instrument, service...",
                      )
                }
                className="w-full ps-8 pe-8 py-2 bg-stone-50 border border-stone-200 rounded-xl text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-700 focus:bg-white transition"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  className="absolute end-2.5 top-2.5 text-stone-400 hover:text-stone-600 p-0.5 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Filter Tabs with scroll-edge fade hints */}
            <ScrollFadeStrip className="flex items-center gap-1.5 pt-0.5 overflow-x-auto scrollbar-none touch-manipulation -mx-1 px-1">
              <button
                type="button"
                onClick={() => setFilter("all")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shrink-0 touch-manipulation active:scale-95 ${
                  filter === "all"
                    ? "bg-amber-800 text-white shadow-2xs"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200/80"
                }`}
              >
                <span>{t("admin.messaging.allConversations", "All")}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                    filter === "all"
                      ? "bg-amber-900/60 text-white"
                      : "bg-stone-200 text-stone-600"
                  }`}
                >
                  {totalAllCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilter("unread")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shrink-0 touch-manipulation active:scale-95 ${
                  filter === "unread"
                    ? "bg-amber-800 text-white shadow-2xs"
                    : totalUnreadCount > 0
                      ? "bg-yellow-50 text-yellow-900 border border-yellow-300 hover:bg-yellow-100"
                      : "bg-stone-100 text-stone-700 hover:bg-stone-200/80"
                }`}
              >
                <span>{t("admin.messaging.unreadOnly", "Unread")}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-black ${
                    filter === "unread"
                      ? "bg-white text-amber-900"
                      : totalUnreadCount > 0
                        ? "bg-yellow-400 text-yellow-950"
                        : "bg-stone-200 text-stone-600"
                  }`}
                >
                  {totalUnreadCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFilter("active")}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shrink-0 touch-manipulation active:scale-95 ${
                  filter === "active" || filter === "has_messages"
                    ? "bg-amber-800 text-white shadow-2xs"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200/80"
                }`}
              >
                <span>{t("admin.messaging.withMessages", "Active")}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                    filter === "active" || filter === "has_messages"
                      ? "bg-amber-900/60 text-white"
                      : "bg-stone-200 text-stone-600"
                  }`}
                >
                  {totalActiveCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowArchivedFilter(false);
                  setFilter("closed");
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shrink-0 touch-manipulation active:scale-95 ${
                  !showArchivedFilter && filter === "closed"
                    ? "bg-amber-800 text-white shadow-2xs"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200/80"
                }`}
              >
                <Lock className="w-3 h-3 text-stone-400" />
                <span>{t("admin.messaging.closedOnly", "Closed")}</span>
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                    !showArchivedFilter && filter === "closed"
                      ? "bg-amber-900/60 text-white"
                      : "bg-stone-200 text-stone-600"
                  }`}
                >
                  {totalClosedCount}
                </span>
              </button>

              {archivedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowArchivedFilter((v) => !v)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer flex items-center gap-1.5 shrink-0 touch-manipulation active:scale-95 ${
                    showArchivedFilter
                      ? "bg-amber-800 text-white shadow-2xs"
                      : "bg-stone-100 text-stone-700 hover:bg-stone-200/80"
                  }`}
                >
                  <Archive className="w-3 h-3 shrink-0" />
                  <span>{t("bulkSelect.archived", { defaultValue: "Archived" })}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${
                      showArchivedFilter
                        ? "bg-amber-900/60 text-white"
                        : "bg-stone-200 text-stone-600"
                    }`}
                  >
                    {archivedIds.length}
                  </span>
                </button>
              )}

              {loadingConversations && (
                <div className="ms-auto shrink-0">
                  <LoadingSpinner size="xs" color="amber" />
                </div>
              )}
            </ScrollFadeStrip>
          </div>

          {/* Conversations Scrollable List */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {conversations.length === 0 && !loadingConversations ? (
              <div className="py-10 px-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-800 flex items-center justify-center mx-auto mb-3 border border-amber-200 shadow-2xs">
                  <Shield className="w-6 h-6" />
                </div>
                <h3 className="text-xs sm:text-sm font-bold text-stone-800">
                  {isAdmin
                    ? t("admin.messaging.noConversations", "No conversations yet")
                    : t("userChat.noReservationsTitle", "No Reservations Yet")}
                </h3>
                <p className="text-[11px] text-stone-500 mt-1 max-w-xs mx-auto leading-relaxed">
                  {isAdmin
                    ? t(
                        "admin.messaging.emptyState",
                        "When church members submit bookings or inquiries, conversations will appear here.",
                      )
                    : t(
                        "userChat.policyExplanation",
                        "Direct chatting with Church Administration is tied to your instrument reservations. Once you submit a booking, you can coordinate pickup, access, or outside usage here.",
                      )}
                </p>
                {!isAdmin && onNavigateToCalendar && (
                  <button
                    type="button"
                    onClick={onNavigateToCalendar}
                    className="mt-4 px-4 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                  >
                    <CalendarPlus className="w-3.5 h-3.5" />
                    <span>
                      {t("userChat.bookInstrumentBtn", "Book an Instrument")}
                    </span>
                  </button>
                )}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="py-12 px-4 text-center">
                <div className="w-12 h-12 rounded-2xl bg-stone-100 text-stone-400 flex items-center justify-center mx-auto mb-3">
                  <MessageSquare className="w-6 h-6 stroke-[1.5]" />
                </div>
                <p className="text-xs font-bold text-stone-700">
                  {filter === "unread"
                    ? t(
                        "admin.messaging.noUnreadConversations",
                        "All caught up! No unread messages.",
                      )
                    : t(
                        "admin.messaging.noConversations",
                        "No matching bookings found",
                      )}
                </p>
                <p className="text-[11px] text-stone-400 mt-1 max-w-xs mx-auto">
                  {searchTerm
                    ? t(
                        "admin.approvals.emptyFilteredDesc",
                        "Try adjusting your search keyword.",
                      )
                    : t(
                        "userChat.emptyFilteredHelp",
                        "Switch filters to view all bookings.",
                      )}
                </p>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = activeId === conv.id;
                const unread = Number(conv.unread_count || 0);
                const hasUnread = unread > 0;
                const latestSnippet = conv.latest_message_content || "";
                const isLatestFromAdmin = conv.latest_sender_role === "admin";
                const sortDate =
                  conv.sort_time ||
                  conv.latest_message_at ||
                  conv.reservation_created_at;
                const isRecurring = Boolean(
                  conv.series_id ||
                    conv.seriesId ||
                    (conv.reservation_type &&
                      String(conv.reservation_type).includes("recurring")),
                );
                const serviceName =
                  conv.service_name ||
                  t(
                    "myReservations.churchServiceFallback",
                    "Church Service",
                  );
                const instrumentName =
                  getReservationInstrumentDisplayName(conv, isAdmin) ||
                  conv.requested_type ||
                  "Instrument";
                const dateTimeText = formatReservationDateTime(conv);
                const memberName =
                  conv.user_name || conv.musician_name || "Member";

                const latestMessageTimestamp = conv.latest_message_at || null;

                const hasDraft = Boolean(
                  pendingDraftIndicator >= 0 &&
                    conv.id !== activeId &&
                    draftsRef.current[conv.id]?.trim(),
                );

                const isBulkSel = chatLongPress.selectedSet.has(String(conv.id));
                return (
                  <button
                    key={conv.id}
                    id={`chat-conv-${conv.id}`}
                    type="button"
                    {...chatLongPress.getPressHandlers(String(conv.id))}
                    onClick={(e) => {
                      if (chatLongPress.interceptCardClick(String(conv.id), e))
                        return;
                      handleSelectConversation(conv);
                    }}
                    className={`w-full text-start p-2.5 sm:p-3 rounded-xl border transition cursor-pointer relative group flex items-start gap-2.5 sm:gap-3 touch-manipulation select-none active:scale-[0.99] ${
                      isBulkSel
                        ? "bg-amber-50 border-amber-400 ring-1 ring-amber-400/50 shadow-xs"
                        : isSelected
                          ? "bg-amber-50/90 border-amber-300 ring-1 ring-amber-300 shadow-xs"
                          : hasUnread
                            ? "bg-amber-50/40 border-amber-300/80 hover:border-amber-400 shadow-2xs"
                            : "bg-white border-stone-200/90 hover:bg-stone-50 hover:border-stone-300"
                    }`}
                  >
                    {chatLongPress.isSelectionMode && (
                      <input
                        type="checkbox"
                        checked={isBulkSel}
                        onChange={() =>
                          chatLongPress.toggleItem(String(conv.id))
                        }
                        onClick={(e) => e.stopPropagation()}
                        className="w-4 h-4 mt-2.5 rounded accent-amber-800 border-stone-300 shrink-0 cursor-pointer"
                        aria-label="Select conversation"
                      />
                    )}
                    {/* Status Dot / Indicator (Music icon for single, Repeat icon for recurring) */}
                    <div className="relative shrink-0 mt-0.5">
                      <div
                        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center font-bold text-xs shadow-2xs transition-colors ${
                          isSelected
                            ? "bg-amber-800 text-white"
                            : hasUnread
                              ? "bg-yellow-100 text-yellow-900 border border-yellow-300"
                              : isRecurring
                                ? "bg-amber-100/90 text-amber-900 border border-amber-300"
                                : "bg-stone-100 text-stone-700 border border-stone-200"
                        }`}
                        title={
                          isRecurring
                            ? t(
                                "myReservations.recurringSeries",
                                "Recurring Booking",
                              )
                            : t(
                                "myReservations.singleBooking",
                                "Single Booking",
                              )
                        }
                      >
                        {isRecurring ? (
                          <Repeat className="w-4 h-4" />
                        ) : (
                          <Music className="w-4 h-4" />
                        )}
                      </div>
                      <span
                        className={`absolute -top-1 -right-1 rtl:-right-auto rtl:-left-1 w-2.5 h-2.5 rounded-full border-2 border-white ${
                          hasUnread
                            ? "bg-yellow-400 animate-pulse ring-1 ring-yellow-500/50"
                            : "bg-emerald-500"
                        }`}
                      />
                    </div>

                    {/* Conversation Body */}
                    <div className="flex-1 min-w-0">
                      {/* Row 1 (Above): Service Name - Instrument Name on Left, Reservation Status Badge at Top Right */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-xs text-stone-900 truncate flex-1 min-w-0 flex items-center">
                          <span className="truncate">{serviceName}</span>
                          <span className="mx-1.5 text-stone-400 font-normal shrink-0">
                            -
                          </span>
                          <span className="truncate text-stone-700 font-semibold">
                            {instrumentName}
                          </span>
                          {isAdmin && conv.instrument_alias && (
                            <span className="ms-1.5 inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold bg-violet-50 text-violet-800 border border-violet-200 shrink-0">
                              {conv.instrument_alias}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {getThreadClosureStatus(conv).isClosed && (
                            <span
                              className="p-1 rounded font-bold bg-stone-100 text-stone-500 border border-stone-200 flex items-center justify-center shrink-0"
                              title={t("userChat.threadClosedBadge", "Closed")}
                              aria-label={t("userChat.threadClosedBadge", "Closed")}
                            >
                              <Lock className="w-2.5 h-2.5 text-stone-500" />
                            </span>
                          )}
                          {conv.status && (
                            <span
                              className={`text-[9px] px-1.5 py-0.5 rounded font-extrabold uppercase border shrink-0 ${getStatusBadgeClass(
                                conv.status,
                              )}`}
                            >
                              {String(
                                t(`common.${conv.status}`, {
                                  defaultValue: conv.status,
                                }),
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Extra Row for Admin (Between Row 1 & Row 2): Reservant Name only (without label and without phone) */}
                      {isAdmin && (
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] text-stone-700 truncate">
                          <User className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                          <span className="font-bold text-stone-900 truncate">
                            {memberName}
                          </span>
                        </div>
                      )}

                      {/* Row 2: Date - Time & Last Message Sent Recency Timestamp */}
                      <div className="flex items-center justify-between gap-1.5 mt-1 text-[11px] text-stone-500">
                        <div className="flex items-center gap-1 min-w-0 truncate">
                          <Calendar className="w-3 h-3 text-stone-400 shrink-0" />
                          <span className="font-medium truncate">
                            {dateTimeText}
                          </span>
                        </div>
                        {latestMessageTimestamp && (
                          <span className="text-[10px] font-semibold text-stone-400 shrink-0">
                            {formatTimeAgo(latestMessageTimestamp)}
                          </span>
                        )}
                      </div>

                      {/* Row 3: Snippet Preview / Draft indicator & Unread Pill Badge */}
                      {(latestSnippet || hasUnread || hasDraft) && (
                        <div className="flex items-center justify-between gap-2 mt-1.5">
                          <div className="text-[11px] text-stone-600 truncate flex-1 min-w-0">
                            {hasDraft ? (
                              <span className="truncate">
                                <span className="font-bold text-rose-700">
                                  {t("userChat.draftPrefix", {
                                    defaultValue: "Draft:",
                                  })}{" "}
                                </span>
                                {draftsRef.current[conv.id]}
                              </span>
                            ) : latestSnippet ? (
                              <span className="truncate">
                                {isAdmin ? (
                                  isLatestFromAdmin ? (
                                    <span className="font-bold text-stone-700">
                                      {t("admin.messaging.youPrefix", "You: ")}
                                    </span>
                                  ) : (
                                    <span className="font-bold text-amber-900">
                                      {memberName}:{" "}
                                    </span>
                                  )
                                ) : isLatestFromAdmin ? (
                                  <span className="font-bold text-amber-900">
                                    {t("userChat.adminPrefix", "Admin: ")}
                                  </span>
                                ) : (
                                  <span className="font-bold text-stone-700">
                                    {t("admin.messaging.youPrefix", "You: ")}
                                  </span>
                                )}
                                &ldquo;{latestSnippet}&rdquo;
                              </span>
                            ) : null}
                          </div>

                          {hasUnread && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-yellow-400 text-yellow-950 border border-yellow-500/40 shrink-0 shadow-2xs">
                              {unread}{" "}
                              {t("admin.messaging.unreadStatus", "New")}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Active Chat Window (edge-swipe back on mobile) */}
        <div
          className={`${
            selectedReservation ? "flex" : "hidden lg:flex"
          } flex-col bg-white min-h-0 h-full overflow-hidden`}
          onTouchStart={(e) => {
            if (!selectedReservation) return;
            const touch = e.touches[0];
            if (!touch) return;
            const vw = window.innerWidth;
            const nearStartEdge = isRTL
              ? touch.clientX >= vw - 44
              : touch.clientX <= 44;
            if (!nearStartEdge) return;
            swipeBackRef.current = {
              x: touch.clientX,
              y: touch.clientY,
              active: true,
            };
          }}
          onTouchEnd={(e) => {
            if (!swipeBackRef.current.active) return;
            swipeBackRef.current.active = false;
            const touch = e.changedTouches[0];
            if (!touch) return;
            const dx = touch.clientX - swipeBackRef.current.x;
            const dy = touch.clientY - swipeBackRef.current.y;
            const isBackSwipe = isRTL ? dx <= -70 : dx >= 70;
            if (isBackSwipe && Math.abs(dx) > Math.abs(dy) * 1.4) {
              handleBackToList();
            }
          }}
        >
          {selectedReservation ? (
            <div className="flex flex-col h-full min-h-0">
              {/* Single unified Chat Header (Back button embedded on mobile) */}
              <div className="px-2.5 sm:px-4 py-2 sm:py-2.5 border-b border-stone-200 bg-white sm:bg-stone-50/70 shrink-0 space-y-1.5 shadow-2xs sm:shadow-none z-10">
                <div className="flex items-center justify-between gap-1.5 sm:gap-2">
                  <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={handleBackToList}
                      className="lg:hidden w-8 h-8 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 active:bg-stone-200 text-amber-900 transition cursor-pointer flex items-center justify-center shrink-0 touch-manipulation"
                      aria-label={t("common.back", "Back")}
                      title={t("common.back", "Back")}
                    >
                      <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
                    </button>

                    <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-800 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
                      {isAdmin ? (
                        <User className="w-4 h-4" />
                      ) : (
                        <Shield className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-xs sm:text-sm text-stone-900 truncate">
                          {isAdmin
                            ? selectedReservation.user_name ||
                              selectedReservation.musician_name ||
                              "Member"
                            : t("userChat.churchAdmin", "Church Administration")}
                        </span>
                        {selectedThreadStatus.isClosed && (
                          <span
                            className="px-1.5 py-0.2 rounded text-[10px] font-bold bg-stone-100 text-stone-600 border border-stone-200 flex items-center gap-0.5 shrink-0"
                            title={t("userChat.threadClosedBadge", "Closed")}
                          >
                            <Lock className="w-2.5 h-2.5 text-stone-500" />
                            <span>{t("userChat.threadClosedBadge", "Closed")}</span>
                          </span>
                        )}
                        {selectedReservation.status && (
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-extrabold uppercase border ${getStatusBadgeClass(
                              selectedReservation.status,
                            )}`}
                          >
                            {String(
                              t(`common.${selectedReservation.status}`, {
                                defaultValue: selectedReservation.status,
                              }),
                            )}
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] sm:text-xs text-stone-500 truncate flex items-center gap-1 font-medium mt-0.5">
                        <span className="text-stone-800 font-semibold truncate">
                          {getReservationInstrumentDisplayName(
                            selectedReservation,
                            isAdmin,
                          ) || selectedReservation.requested_type}
                        </span>
                        {isAdmin && selectedReservation.instrument_alias && (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-semibold bg-violet-50 text-violet-800 border border-violet-200 shrink-0">
                            {selectedReservation.instrument_alias}
                          </span>
                        )}
                        <span>•</span>
                        <span className="truncate">
                          {selectedReservation.service_name}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Header Actions (Summary Info, Call, User Profile, View Reservation) */}
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      id="chat-toggle-booking-info-btn"
                      onClick={() => setShowBookingInfo((v) => !v)}
                      aria-expanded={showBookingInfo}
                      title={t("userChat.bookingSummaryToggle", {
                        defaultValue: "Booking summary",
                      })}
                      aria-label={t("userChat.bookingSummaryToggle", {
                        defaultValue: "Booking summary",
                      })}
                      className={`h-8 w-8 rounded-xl border transition flex items-center justify-center cursor-pointer shadow-2xs touch-manipulation ${
                        showBookingInfo
                          ? "bg-amber-100 border-amber-300 text-amber-900"
                          : "bg-stone-50 border-stone-200 hover:bg-stone-100 text-stone-600"
                      }`}
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>

                    {isAdmin && selectedReservation.user_phone && (
                      <a
                        href={`tel:${selectedReservation.user_phone}`}
                        className="h-8 px-2 rounded-xl bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 active:bg-emerald-200 text-emerald-900 font-bold text-xs transition flex items-center gap-1 shadow-2xs touch-manipulation"
                        title={t("admin.messaging.callMember", "Call")}
                        aria-label={t("admin.messaging.callMember", "Call")}
                      >
                        <Phone className="w-3.5 h-3.5 text-emerald-700" />
                        <span className="hidden md:inline">
                          {t("admin.messaging.callMember", "Call")}
                        </span>
                      </a>
                    )}

                    {isAdmin &&
                      onOpenUserProfile &&
                      selectedReservation.user_id && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenUserProfile(selectedReservation.user_id)
                          }
                          className="hidden sm:flex h-8 px-2 rounded-xl bg-stone-50 border border-stone-200 hover:bg-amber-50 hover:border-amber-300 text-stone-800 font-bold text-xs transition items-center gap-1 cursor-pointer shadow-2xs touch-manipulation"
                          title={t("admin.users.viewProfile", "Profile")}
                          aria-label={t("admin.users.viewProfile", "Profile")}
                        >
                          <User className="w-3.5 h-3.5 text-amber-800" />
                          <span className="hidden xl:inline">
                            {t("admin.users.viewProfile", "Profile")}
                          </span>
                        </button>
                      )}

                    {onOpenReservationDetail && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenReservationDetail(selectedReservation.id)
                        }
                        className="h-8 px-2 sm:px-2.5 rounded-xl bg-amber-50 border border-amber-200/80 hover:bg-amber-100 active:bg-amber-200 text-amber-950 font-bold text-xs transition flex items-center gap-1 cursor-pointer shadow-2xs touch-manipulation"
                        title={t("admin.messaging.viewReservation", "View details")}
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-amber-800" />
                        <span className="hidden sm:inline">
                          {t("admin.messaging.viewReservation", "Details")}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 2: Booking Slot Pill Info */}
                <div className="flex items-center gap-1.5 text-stone-600 text-[10.5px] sm:text-xs pt-1 border-t border-stone-200/50">
                  <Calendar className="w-3 h-3 text-amber-700 shrink-0" />
                  <span className="font-semibold text-stone-700 truncate">
                    {formatReservationSlot(selectedReservation) ||
                      t("common.active", "Active")}
                  </span>
                </div>

                {/* Expandable In-Thread Booking Summary Card */}
                {showBookingInfo && (
                  <div className="mt-1.5 p-2.5 rounded-2xl bg-stone-50 border border-stone-200/90 text-[11px] space-y-2 animate-in fade-in slide-in-from-top-1 duration-150">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-stone-500 font-semibold">
                          ID:
                        </span>
                        <span className="font-mono font-bold text-stone-800">
                          #{String(selectedReservation.id).slice(0, 8)}
                        </span>
                        <CopyButton
                          value={String(selectedReservation.id)}
                          iconOnly
                          title={t("common.copyId", {
                            defaultValue: "Copy booking ID",
                          })}
                        />
                      </div>

                      {selectedReservation.reservation_type && (
                        <span className="px-2 py-0.5 rounded-md bg-white border border-stone-200 text-[10px] font-bold text-stone-700">
                          {selectedReservation.reservation_type ===
                          "outside_church"
                            ? t("common.outsideChurch")
                            : t("common.inChurch")}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-stone-700">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Music className="w-3 h-3 text-amber-700 shrink-0" />
                        <span className="truncate font-semibold">
                          {getReservationInstrumentDisplayName(
                            selectedReservation,
                            isAdmin,
                          ) || selectedReservation.requested_type}
                        </span>
                      </div>
                      {(selectedReservation.musician_name ||
                        selectedReservation.user_name) && (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <User className="w-3 h-3 text-amber-700 shrink-0" />
                          <span className="truncate">
                            {selectedReservation.musician_name ||
                              selectedReservation.user_name}
                          </span>
                        </div>
                      )}
                      {isAdmin && selectedReservation.user_phone && (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Phone className="w-3 h-3 text-emerald-700 shrink-0" />
                          <a
                            href={`tel:${selectedReservation.user_phone}`}
                            className="font-mono font-semibold text-emerald-800 hover:underline truncate"
                            dir="ltr"
                          >
                            {selectedReservation.user_phone}
                          </a>
                          <CopyButton
                            value={selectedReservation.user_phone}
                            iconOnly
                          />
                        </div>
                      )}
                      {(selectedReservation.door_passcode_code ||
                        selectedReservation.door_passcode?.code) && (
                        <div className="flex items-center gap-1.5 min-w-0">
                          <KeyRound className="w-3 h-3 text-amber-700 shrink-0" />
                          <span className="font-mono font-bold text-stone-900">
                            {selectedReservation.door_passcode_code ||
                              selectedReservation.door_passcode?.code}
                          </span>
                          <CopyButton
                            value={String(
                              selectedReservation.door_passcode_code ||
                                selectedReservation.door_passcode?.code,
                            )}
                            iconOnly
                            title={t("common.copyCode", {
                              defaultValue: "Copy code",
                            })}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Messages History Area with Scroll-To-Bottom Floating Button */}
              <div className="relative flex-1 min-h-0">
                <div
                  ref={scrollContainerRef}
                  onScroll={handleMessagesScroll}
                  className="h-full overflow-y-auto px-3 sm:px-4 py-3 sm:py-4 space-y-2.5 sm:space-y-3 bg-stone-50/40 overscroll-contain"
                >
                  {loadingMessages ? (
                    <div className="py-16 flex flex-col items-center justify-center gap-2 text-stone-400">
                      <LoadingSpinner size="md" color="amber" />
                      <span className="text-xs font-semibold">
                        {t("notifications.loading", "Loading messages...")}
                      </span>
                    </div>
                  ) : activeMessages.length === 0 ? (
                    <div className="py-10 sm:py-16 text-center px-4 max-w-sm mx-auto">
                      <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-800 flex items-center justify-center mx-auto mb-3 border border-amber-200 shadow-2xs">
                        <Sparkles className="w-5 h-5" />
                      </div>
                      <p className="text-xs sm:text-sm font-bold text-stone-800">
                        {isAdmin
                          ? t(
                              "admin.messaging.noMessagesYet",
                              "No messages exchanged yet in this thread",
                            )
                          : t(
                              "userChat.noMessagesYetTitle",
                              "Chat with Church Administration",
                            )}
                      </p>
                      <p className="text-[11px] text-stone-500 mt-1 leading-relaxed">
                        {isAdmin
                          ? t(
                              "admin.messaging.startConversation",
                              "Send a message or special instructions regarding this reservation.",
                              {
                                name:
                                  selectedReservation.user_name ||
                                  selectedReservation.musician_name ||
                                  "the member",
                              },
                            )
                          : t(
                              "userChat.startFirstMessage",
                              "Have a question about room keys, rehearsal pickup, or outside usage for this booking? Send a message to church administration below.",
                            )}
                      </p>
                    </div>
                  ) : (
                    activeMessages.map((msg: any, index: number) => {
                      const prevMsg = index > 0 ? activeMessages[index - 1] : null;
                      const nextMsg =
                        index < activeMessages.length - 1
                          ? activeMessages[index + 1]
                          : null;

                      const isSenderUser = msg.sender_role === "user";
                      const isMe = isAdmin ? !isSenderUser : isSenderUser;

                      const dayKey = getMessageDayKey(msg.created_at);
                      const prevDayKey = prevMsg
                        ? getMessageDayKey(prevMsg.created_at)
                        : "";
                      const nextDayKey = nextMsg
                        ? getMessageDayKey(nextMsg.created_at)
                        : "";
                      const showDayDivider = Boolean(dayKey && dayKey !== prevDayKey);

                      const sameSenderAsPrev =
                        !showDayDivider &&
                        prevMsg &&
                        prevMsg.sender_role === msg.sender_role &&
                        (prevMsg.sender_name || "") === (msg.sender_name || "");
                      const sameSenderAsNext =
                        dayKey === nextDayKey &&
                        nextMsg &&
                        nextMsg.sender_role === msg.sender_role &&
                        (nextMsg.sender_name || "") === (msg.sender_name || "");

                      const roleLabel = isMe
                        ? t("admin.messaging.youPrefix", "You").replace(":", "")
                        : isAdmin
                          ? msg.sender_name ||
                            selectedReservation.user_name ||
                            t("admin.messaging.memberBadge", "Member")
                          : t("userChat.churchAdmin", "Church Administration");

                      return (
                        <React.Fragment key={msg.id}>
                          {showDayDivider && (
                            <div className="flex items-center gap-2 py-1.5 select-none">
                              <span className="flex-1 h-px bg-stone-200/80" />
                              <span className="px-2.5 py-0.5 rounded-full bg-stone-200/75 text-stone-600 text-[10px] font-bold whitespace-nowrap">
                                {formatDayDividerLabel(msg.created_at)}
                              </span>
                              <span className="flex-1 h-px bg-stone-200/80" />
                            </div>
                          )}

                          <div
                            className={`flex flex-col group/msg ${
                              isMe ? "items-end" : "items-start"
                            } ${sameSenderAsPrev ? "-mt-1.5 sm:-mt-2" : ""}`}
                          >
                            {/* Author header only on first bubble of consecutive group */}
                            {!sameSenderAsPrev && (
                              <div className="flex items-center gap-1.5 text-[10px] text-stone-400 mb-0.5 px-1.5">
                                <span
                                  className={`font-bold ${
                                    isMe ? "text-amber-900" : "text-stone-700"
                                  }`}
                                >
                                  {roleLabel}
                                </span>
                                <span>•</span>
                                <span>{formatMessageTime(msg.created_at)}</span>
                              </div>
                            )}

                            {/* Bubble + subtle hover/tap Copy action */}
                            <div
                              className={`flex items-end gap-1 max-w-[92%] sm:max-w-[78%] ${
                                isMe ? "flex-row-reverse" : "flex-row"
                              }`}
                            >
                              <div
                                className={`px-3.5 py-2 sm:px-4 sm:py-2.5 text-[12.5px] sm:text-xs whitespace-pre-wrap leading-relaxed shadow-xs break-words min-w-0 ${
                                  isMe
                                    ? "bg-amber-800 text-white rounded-2xl rounded-tr-xs rtl:rounded-tr-2xl rtl:rounded-tl-xs"
                                    : "bg-white text-stone-900 border border-stone-200/90 rounded-2xl rounded-tl-xs rtl:rounded-tl-2xl rtl:rounded-tr-xs shadow-2xs"
                                }`}
                              >
                                {msg.content}
                              </div>

                              <CopyButton
                                value={String(msg.content || "")}
                                iconOnly
                                icon={<Copy className="w-2.5 h-2.5 shrink-0" />}
                                title={t("common.copy", {
                                  defaultValue: "Copy",
                                })}
                                className="!h-5 !w-5 opacity-0 group-hover/msg:opacity-100 focus:opacity-100 transition-opacity border-stone-200/80 mb-0.5"
                              />
                            </div>

                            {/* Read receipt on last message of outgoing group */}
                            {isMe && !sameSenderAsNext && (
                              <div className="flex items-center gap-1 text-[10px] text-stone-400 mt-0.5 px-1.5">
                                {msg.is_read ? (
                                  <span className="flex items-center gap-0.5 text-emerald-700 font-semibold text-[9.5px]">
                                    <CheckCheck className="w-3 h-3" />
                                    <span>
                                      {isAdmin
                                        ? t(
                                            "admin.messaging.readStatus",
                                            "Read by Member",
                                          )
                                        : t(
                                            "admin.messaging.readStatus",
                                            "Read by Admin",
                                          )}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="flex items-center gap-0.5 text-stone-400 text-[9.5px]">
                                    <Check className="w-3 h-3" />
                                    <span>
                                      {t("admin.messaging.unreadStatus", "Sent")}
                                    </span>
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        </React.Fragment>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>

                {/* Calm floating "Scroll to bottom" button with new-message badge */}
                {(showScrollBottom || newIncomingCount > 0) && (
                  <button
                    type="button"
                    onClick={() => handleScrollToBottom(true)}
                    className="absolute bottom-3 end-4 z-10 h-8 px-2.5 min-w-[2rem] rounded-full bg-white/95 border border-stone-200 text-amber-900 shadow-md hover:bg-stone-50 active:scale-95 flex items-center justify-center gap-1 transition cursor-pointer backdrop-blur-xs"
                    title={t("userChat.scrollToLatest", "Scroll to latest")}
                    aria-label={t("userChat.scrollToLatest", "Scroll to latest")}
                  >
                    {newIncomingCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full bg-amber-800 text-white text-[10px] font-bold leading-none tabular-nums">
                        {newIncomingCount}
                      </span>
                    )}
                    <ArrowDown className="w-4 h-4 text-amber-800 shrink-0" />
                  </button>
                )}
              </div>

              {/* Quick Suggestion Chips — always visible on desktop, collapsible on mobile */}
              {!selectedThreadStatus.isClosed && quickReplies.length > 0 && (
                <ScrollFadeStrip
                  className={`${
                    showTemplatesMobile ? "flex" : "hidden sm:flex"
                  } px-2.5 sm:px-3 py-1.5 sm:py-2 bg-stone-50/90 border-t border-stone-200/70 overflow-x-auto scrollbar-none items-center gap-1.5 shrink-0 touch-manipulation`}
                >
                  <span className="text-[9.5px] sm:text-[10px] font-bold text-stone-500 uppercase tracking-wider shrink-0 me-0.5">
                    {isAdmin
                      ? t("admin.messaging.quickReplies", "Templates") + ":"
                      : t("userChat.suggestionsLabel", "Quick") + ":"}
                  </span>
                  {quickReplies.map((reply) => (
                    <button
                      key={reply.key}
                      type="button"
                      onClick={() => handleQuickReply(reply.text)}
                      title={reply.text}
                      className="px-2.5 py-1 rounded-xl bg-white border border-stone-200 hover:border-amber-400 hover:bg-amber-50/70 active:scale-95 text-[11px] font-semibold text-stone-700 transition shrink-0 cursor-pointer shadow-2xs leading-snug touch-manipulation whitespace-nowrap"
                    >
                      {reply.label}
                    </button>
                  ))}
                </ScrollFadeStrip>
              )}

              {/* Message Composer or Closed Banner */}
              {selectedThreadStatus.isClosed ? (
                <div className="p-3 sm:p-4 bg-stone-50/95 border-t border-stone-200 shrink-0 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  <div className="p-3 sm:p-3.5 bg-white border border-stone-200/90 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-2.5 sm:gap-3 shadow-2xs">
                    <div className="flex items-center gap-2.5 min-w-0 text-center sm:text-start w-full sm:w-auto">
                      <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-stone-100 text-stone-600 border border-stone-200 flex items-center justify-center shrink-0">
                        <Lock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-stone-500" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h4 className="text-xs font-bold text-stone-800">
                          {t("userChat.threadClosedTitle", "This conversation is closed")}
                        </h4>
                        <p className="text-[10.5px] sm:text-[11px] text-stone-500 mt-0.5 leading-snug">
                          {t(
                            "userChat.threadClosedDesc",
                            "This booking has concluded. New messages can no longer be sent for this reservation.",
                          )}
                        </p>
                      </div>
                    </div>

                    {!isAdmin && onNavigateToCalendar && (
                      <button
                        type="button"
                        onClick={onNavigateToCalendar}
                        className="w-full sm:w-auto px-3.5 py-2 sm:py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 active:scale-95 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-2xs shrink-0 cursor-pointer touch-manipulation"
                      >
                        <CalendarPlus className="w-3.5 h-3.5" />
                        <span>{t("userChat.goToCalendarBtn", "Book an Instrument")}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="shrink-0 bg-white border-t border-stone-200/90">
                  {/* Inline Send Failure & Retry Banner */}
                  {sendError && (
                    <div className="px-3 py-1.5 bg-red-50 border-b border-red-200 flex items-center justify-between gap-2 text-[11px] text-red-900">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <AlertCircle className="w-3.5 h-3.5 text-red-700 shrink-0" />
                        <span className="truncate font-medium">
                          {sendError.message}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleSendMessage(undefined, sendError.text)
                          }
                          disabled={sendingMessage}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-[10px] font-bold cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>
                            {t("userChat.retrySend", { defaultValue: "Retry" })}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSendError(null)}
                          className="p-0.5 text-red-500 hover:text-red-800 cursor-pointer"
                          aria-label={t("common.dismiss")}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Subtle grace period notice if applicable */}
                  {selectedThreadStatus.inGracePeriod && (
                    <div className="px-3 py-1 bg-amber-50/70 border-b border-amber-200/50 flex items-center gap-1.5 text-[10.5px] text-amber-900">
                      <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                      <span className="truncate">
                        {t(
                          "userChat.gracePeriodNotice",
                          "This thread is in a grace period and will automatically close soon.",
                        )}
                      </span>
                    </div>
                  )}

                  <form
                    onSubmit={handleSendMessage}
                    className="p-2 sm:p-3"
                  >
                    <div className="flex items-end gap-1.5 sm:gap-2">
                      {/* Mobile-only compact toggle for quick-reply templates */}
                      {quickReplies.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowTemplatesMobile((v) => !v)}
                          aria-expanded={showTemplatesMobile}
                          title={t("admin.messaging.quickReplies", "Templates")}
                          aria-label={t("admin.messaging.quickReplies", "Templates")}
                          className={`sm:hidden h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 transition cursor-pointer touch-manipulation ${
                            showTemplatesMobile
                              ? "bg-amber-100 border-amber-300 text-amber-900"
                              : "bg-stone-50 border-stone-200 text-stone-600"
                          }`}
                        >
                          <Zap className="w-4 h-4" />
                        </button>
                      )}

                      <div className="flex-1 relative">
                        <textarea
                          ref={textareaRef}
                          value={messageText}
                          onChange={(e) => {
                            const val = e.target.value;
                            setMessageText(val);
                            if (selectedReservation?.id) {
                              persistCurrentDraft(selectedReservation.id, val);
                            }
                          }}
                          onKeyDown={handleKeyDown}
                          rows={1}
                          placeholder={
                            isAdmin
                              ? t(
                                  "admin.messaging.typeMessagePlaceholder",
                                  "Type your message to the member...",
                                  {
                                    name:
                                      selectedReservation.user_name ||
                                      selectedReservation.musician_name ||
                                      "Member",
                                  },
                                )
                              : t(
                                  "userChat.typeMessagePlaceholder",
                                  "Type message to Church Administration...",
                                )
                          }
                          className="w-full min-h-[40px] max-h-[120px] px-3.5 py-2 sm:py-2.5 bg-stone-50 border border-stone-200 rounded-2xl text-sm sm:text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-amber-700 focus:bg-white resize-none transition leading-relaxed"
                          disabled={sendingMessage}
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={!messageText.trim() || sendingMessage}
                        aria-label={t("admin.messaging.send", "Send")}
                        title={t("admin.messaging.send", "Send")}
                        className="h-10 w-10 sm:w-auto sm:px-4 rounded-xl bg-amber-800 hover:bg-amber-900 active:scale-95 disabled:opacity-40 disabled:hover:bg-amber-800 disabled:active:scale-100 text-white text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer shrink-0 touch-manipulation"
                      >
                        {sendingMessage ? (
                          <LoadingSpinner size="xs" color="white" />
                        ) : (
                          <Send className="w-4 h-4 sm:w-3.5 sm:h-3.5 rtl:rotate-180" />
                        )}
                        <span className="hidden sm:inline">
                          {t("admin.messaging.send", "Send")}
                        </span>
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          ) : (
            /* Empty State when no conversation is selected (Desktop view) */
            <div className="h-full flex flex-col items-center justify-center text-center p-8 text-stone-400">
              <div className="w-14 h-14 rounded-3xl bg-amber-50 text-amber-800 flex items-center justify-center mx-auto mb-3 border border-amber-200/80 shadow-2xs">
                <MessageSquare className="w-7 h-7 stroke-[1.6]" />
              </div>
              <h3 className="text-sm font-bold text-stone-800">
                {isAdmin
                  ? t("admin.messaging.selectReservation", "Select a Reservation")
                  : t(
                      "userChat.selectBookingPrompt",
                      "Select a Booking to View Chat",
                    )}
              </h3>
              <p className="text-xs text-stone-500 mt-1 max-w-sm mx-auto leading-relaxed">
                {isAdmin
                  ? t(
                      "admin.messaging.emptyState",
                      "Select a reservation on the left to view message history, coordinate instrument pickup, and send replies.",
                    )
                  : t(
                      "userChat.selectBookingDesc",
                      "Choose an instrument booking from the list to communicate with Church Administration regarding keys, rehearsal access, or payment.",
                    )}
              </p>
              {firstUnreadConversation && (
                <button
                  type="button"
                  onClick={() =>
                    handleSelectConversation(firstUnreadConversation)
                  }
                  className="mt-4 px-4 py-2 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  <span>
                    {t("userChat.openNextUnread", {
                      count: totalUnreadCount,
                      defaultValue: `Open next unread (${totalUnreadCount})`,
                    })}
                  </span>
                </button>
              )}
              <p className="text-[10px] text-stone-400 mt-4 hidden lg:block">
                {t("userChat.keyboardHint", {
                  defaultValue: "Tip: Press / to search · Alt+↑/↓ to switch threads",
                })}
              </p>
            </div>
          )}
        </div>
      </div>

      <UniversalBulkBar
        id="chat-bulk-bar"
        isOpen={chatLongPress.isSelectionMode}
        selectedCount={chatLongPress.selectedCount}
        totalCount={orderedConversationIds.length}
        allSelected={chatLongPress.allVisibleSelected}
        someSelected={chatLongPress.someVisibleSelected}
        onToggleSelectAll={chatLongPress.toggleSelectAll}
        onExit={chatLongPress.exitSelection}
        actions={chatBulkActions}
        ariaLabel={t("userChat.title", { defaultValue: "Conversations" })}
      />
    </div>
  );
};
