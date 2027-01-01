import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  X,
  User,
  Phone,
  Calendar,
  Shield,
  Sparkles,
  AlertTriangle,
  Clock,
  Music2,
  ExternalLink,
  MessageSquare,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Layers,
  ChevronRight,
  UserX,
  UserCheck,
  Trash2,
  ArrowUpCircle,
  Plus,
  Church,
} from "lucide-react";
import {
  formatDisplayDate,
  formatHhmmTo12Hour,
  getCairoDateString,
  getCairoTimeString,
} from "../lib/date-utils";
import { ErrorBoundary } from "./ErrorBoundary";
import {
  ModalNavStepper,
  resolveStepState,
  useModalSteppingShortcuts,
} from "./shared/ModalNavStepper";

export interface UserDetailModalProps {
  userId: string | null;
  entityType?: "user" | "admin";
  isOpen: boolean;
  onClose: () => void;
  onSelectReservation: (reservationId: string) => void;
  isSuperAdmin?: boolean;
  sessionToken?: string | null;
  onUserUpdated?: () => void;
  zIndexClass?: string;
  onPromoteUser?: (
    userId: string,
    name: string,
    isMusician?: boolean,
    isCurrentlyAdmin?: boolean,
    isCurrentlySuperAdmin?: boolean,
    isCurrentlyRoomServant?: boolean,
  ) => void;
  onDeleteUser?: (userId: string, name: string) => void;
  onBookOnBehalf?: (user: any) => void;
  navigationList?: string[];
  onNavigateUser?: (userId: string) => void;
}

type StatTone = "default" | "danger" | "ok";

const RoleBadge: React.FC<{ role?: string; isSuperAdmin?: boolean }> = ({
  role,
  isSuperAdmin,
}) => {
  const normalized = isSuperAdmin ? "super_admin" : role || "user";

  const config: Record<
    string,
    { label: string; classes: string; icon: React.ReactNode }
  > = {
    super_admin: {
      label: "Super Admin",
      classes: "bg-amber-100 text-amber-900 border-amber-300",
      icon: <Sparkles className="w-3 h-3" />,
    },
    admin: {
      label: "Admin",
      classes: "bg-purple-50 text-purple-800 border-purple-200",
      icon: <Shield className="w-3 h-3" />,
    },
    room_servant: {
      label: "Room Servant",
      classes: "bg-teal-50 text-teal-800 border-teal-200",
      icon: <Shield className="w-3 h-3" />,
    },
    user: {
      label: "Member",
      classes: "bg-stone-100 text-stone-600 border-stone-200",
      icon: <User className="w-3 h-3" />,
    },
  };

  const cfg = config[normalized] || config.user;

  return (
    <span
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${cfg.classes}`}
    >
      {cfg.icon}
      <span>{cfg.label}</span>
    </span>
  );
};

const UserDetailModalInner: React.FC<UserDetailModalProps> = ({
  userId,
  entityType = "user",
  isOpen,
  onClose,
  onSelectReservation,
  isSuperAdmin = false,
  sessionToken,
  onUserUpdated,
  zIndexClass = "z-50",
  onPromoteUser,
  onDeleteUser,
  onBookOnBehalf,
  navigationList,
  onNavigateUser,
}) => {
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === "ar";

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [userData, setUserData] = useState<any | null>(null);
  const [standing, setStanding] = useState<any | null>(null);
  const [reservations, setReservations] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [userServices, setUserServices] = useState<any[]>([]);
  const [allServices, setAllServices] = useState<any[]>([]);
  const [selectedServiceId, setSelectedServiceId] = useState<string>("");
  const [isAssigningService, setIsAssigningService] = useState<boolean>(false);
  const [serviceActionError, setServiceActionError] = useState<string | null>(null);
  const [serviceActionSuccess, setServiceActionSuccess] = useState<string | null>(null);
  const [serviceToRevoke, setServiceToRevoke] = useState<{ id: string; name: string } | null>(null);
  const [isRevokingService, setIsRevokingService] = useState<boolean>(false);

  const [isTogglingTrust, setIsTogglingTrust] = useState<boolean>(false);
  const [confirmToggleTrust, setConfirmToggleTrust] = useState<boolean>(false);
  const [isTogglingActive, setIsTogglingActive] = useState<boolean>(false);
  const [confirmToggleActive, setConfirmToggleActive] =
    useState<boolean>(false);

  const fetchUserProfile = React.useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const token =
        sessionToken ||
        localStorage.getItem("admin_session_token") ||
        localStorage.getItem("auth_token") ||
        "";

      const endpoint =
        entityType === "admin"
          ? `/api/admin/admins/${userId}`
          : `/api/admin/users/${userId}/profile`;

      const res = await fetch(endpoint, {
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });

      const data = await res.json();
      if (data.success) {
        if (entityType === "admin") {
          const a = data.admin;
          setUserData({
            id: a.id,
            name: a.name,
            email: a.email,
            phoneNumber: a.phone_number,
            isTrusted: false,
            isActive: true,
            approvalStatus: a.approval_status || "approved",
            createdAt: a.created_at,
            role: a.role,
            isSuperAdmin: a.is_super_admin,
            isAdmin: true,
          });
          setStanding(null);
          setReservations([]);
          setMessages([]);
          setUserServices([]);
        } else {
          setUserData(data.user);
          setStanding(data.standing);
          setReservations(data.reservations || []);
          setMessages(data.messages || []);
          setUserServices(data.services || []);
        }
      } else {
        setError(data.error || t("admin.userDetail.notFound"));
      }
    } catch (err: any) {
      setError(err.message || "Failed to load user profile");
    } finally {
      setLoading(false);
    }
  }, [userId, entityType, sessionToken, t]);

  useEffect(() => {
    if (!isOpen || !userId) {
      setUserData(null);
      setError(null);
      setUserServices([]);
      setServiceActionError(null);
      setServiceActionSuccess(null);
      setServiceToRevoke(null);
      return;
    }

    fetchUserProfile();

    // Fetch all active services for assignment
    const token =
      sessionToken ||
      localStorage.getItem("admin_session_token") ||
      localStorage.getItem("auth_token") ||
      "";
    fetch("/api/admin/services", {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((r) => r.json())
      .then((sData) => {
        if (sData.success && Array.isArray(sData.services)) {
          setAllServices(sData.services);
        }
      })
      .catch(() => {});
  }, [isOpen, userId, fetchUserProfile, sessionToken]);

  const stepState = React.useMemo(
    () => resolveStepState(navigationList, userId),
    [navigationList, userId],
  );
  const canStep = Boolean(
    isOpen && onNavigateUser && stepState.total > 1 && stepState.index >= 0,
  );

  const handleStepPrev = React.useCallback(() => {
    if (stepState.prevItem && onNavigateUser) {
      onNavigateUser(stepState.prevItem);
    }
  }, [stepState.prevItem, onNavigateUser]);

  const handleStepNext = React.useCallback(() => {
    if (stepState.nextItem && onNavigateUser) {
      onNavigateUser(stepState.nextItem);
    }
  }, [stepState.nextItem, onNavigateUser]);

  useEffect(() => {
    setConfirmToggleTrust(false);
    setConfirmToggleActive(false);
    setServiceToRevoke(null);
    setServiceActionError(null);
    setServiceActionSuccess(null);
  }, [userId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useModalSteppingShortcuts({
    enabled:
      canStep &&
      !confirmToggleTrust &&
      !confirmToggleActive &&
      !serviceToRevoke,
    hasPrev: stepState.hasPrev,
    hasNext: stepState.hasNext,
    onPrev: handleStepPrev,
    onNext: handleStepNext,
    isRTL,
  });

  if (!isOpen || !userId) return null;

  const handleToggleTrusted = async () => {
    if (!userData || !isSuperAdmin) return;
    setIsTogglingTrust(true);
    try {
      const token =
        sessionToken ||
        localStorage.getItem("admin_session_token") ||
        localStorage.getItem("auth_token") ||
        "";

      const targetStatus = !userData.isTrusted;
      const res = await fetch(
        `/api/admin/users/${userData.id}/trusted-status`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ isTrusted: targetStatus }),
        },
      );

      const data = await res.json();
      if (data.success) {
        setUserData((prev: any) => ({
          ...prev,
          isTrusted: targetStatus,
        }));
        setConfirmToggleTrust(false);
        if (onUserUpdated) onUserUpdated();
      } else {
        alert(data.error || "Failed to update trusted status");
      }
    } catch (err: any) {
      alert(err.message || "Failed to update trusted status");
    } finally {
      setIsTogglingTrust(false);
    }
  };

  const handleToggleActive = async () => {
    if (!userData) return;
    setIsTogglingActive(true);
    try {
      const token =
        sessionToken ||
        localStorage.getItem("admin_session_token") ||
        localStorage.getItem("auth_token") ||
        "";

      const targetActive = !userData.isActive;

      const res = await fetch(`/api/admin/users/${userData.id}/toggle-status`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ isActive: targetActive }),
      });

      const data = await res.json();
      if (data.success) {
        setUserData((prev: any) => ({ ...prev, isActive: targetActive }));
        setConfirmToggleActive(false);
        if (onUserUpdated) onUserUpdated();
      } else {
        alert(data.error || "Failed to update account status");
      }
    } catch (err: any) {
      alert(err.message || "Failed to update account status");
    } finally {
      setIsTogglingActive(false);
    }
  };

  const handleAssignService = async () => {
    if (!selectedServiceId || !userId) return;
    setIsAssigningService(true);
    setServiceActionError(null);
    setServiceActionSuccess(null);
    try {
      const token =
        sessionToken ||
        localStorage.getItem("admin_session_token") ||
        localStorage.getItem("auth_token") ||
        "";
      const res = await fetch(`/api/admin/users/${userId}/services/assign`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ serviceId: selectedServiceId }),
      });
      const data = await res.json();
      if (data.success) {
        setServiceActionSuccess(
          t("admin.userDetail.serviceAssignedSuccess", {
            defaultValue: "Service assigned successfully",
          }),
        );
        setSelectedServiceId("");
        await fetchUserProfile();
        if (onUserUpdated) onUserUpdated();
      } else {
        setServiceActionError(data.error || "Failed to assign service");
      }
    } catch (err: any) {
      setServiceActionError(err.message || "Failed to assign service");
    } finally {
      setIsAssigningService(false);
    }
  };

  const handleRevokeService = async () => {
    if (!serviceToRevoke || !userId) return;
    setIsRevokingService(true);
    setServiceActionError(null);
    setServiceActionSuccess(null);
    try {
      const token =
        sessionToken ||
        localStorage.getItem("admin_session_token") ||
        localStorage.getItem("auth_token") ||
        "";
      const res = await fetch(`/api/admin/users/${userId}/services/revoke`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ serviceId: serviceToRevoke.id }),
      });
      const data = await res.json();
      if (data.success) {
        setServiceActionSuccess(
          data.cancelledReservationsCount > 0
            ? t("admin.userDetail.serviceRevokedWithCancellations", {
                count: data.cancelledReservationsCount,
                defaultValue: `Service revoked. ${data.cancelledReservationsCount} future reservation(s) cancelled.`,
              })
            : t("admin.userDetail.serviceRevokedSuccess", {
                defaultValue: "Service revoked successfully",
              }),
        );
        setServiceToRevoke(null);
        await fetchUserProfile();
        if (onUserUpdated) onUserUpdated();
      } else {
        setServiceActionError(data.error || "Failed to revoke service");
      }
    } catch (err: any) {
      setServiceActionError(err.message || "Failed to revoke service");
    } finally {
      setIsRevokingService(false);
    }
  };

  const safeReservations = Array.isArray(reservations) ? reservations : [];
  const safeMessages = Array.isArray(messages) ? messages : [];

  const timelineItems = [
    ...safeReservations.map((r) => {
      const rawDate = r.created_at || r.start_time;
      const ts = rawDate
        ? new Date(String(rawDate).replace(" ", "T")).getTime()
        : 0;
      return {
        itemType: "reservation" as const,
        id: r.id,
        timestamp: isNaN(ts) ? 0 : ts,
        data: r,
      };
    }),
    ...safeMessages.map((m) => {
      const ts = m.created_at
        ? new Date(String(m.created_at).replace(" ", "T")).getTime()
        : 0;
      return {
        itemType: "message" as const,
        id: m.id,
        timestamp: isNaN(ts) ? 0 : ts,
        data: m,
      };
    }),
  ].sort((a, b) => b.timestamp - a.timestamp);

  const getStatusBadge = (status: string, isNoShow?: boolean) => {
    if (isNoShow) {
      return (
        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-200 flex items-center gap-1 whitespace-nowrap">
          <AlertCircle className="w-3 h-3 text-rose-700 shrink-0" />
          <span>{t("common.noShow") || "No-Show"}</span>
        </span>
      );
    }

    switch (status) {
      case "approved":
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center gap-1 whitespace-nowrap">
            <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
            <span>{t("common.approved")}</span>
          </span>
        );
      case "pending":
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200 flex items-center gap-1 whitespace-nowrap">
            <Clock className="w-3 h-3 text-amber-700 shrink-0" />
            <span>{t("common.pending")}</span>
          </span>
        );
      case "completed":
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-stone-100 text-stone-700 border border-stone-200 whitespace-nowrap">
            {t("common.completed") || "Completed"}
          </span>
        );
      case "ongoing":
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 border border-sky-200 whitespace-nowrap">
            {t("common.ongoing") || "In Progress"}
          </span>
        );
      case "rejected":
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1 whitespace-nowrap">
            <XCircle className="w-3 h-3 text-rose-600 shrink-0" />
            <span>{t("common.rejected")}</span>
          </span>
        );
      case "expired":
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-stone-100 text-stone-500 border border-stone-200 whitespace-nowrap">
            {t("common.expired") || "Expired"}
          </span>
        );
      case "cancelled":
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-stone-100 text-stone-500 border border-stone-200 whitespace-nowrap">
            {t("common.cancelled")}
          </span>
        );
      default:
        return (
          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-stone-100 text-stone-600 border border-stone-200 whitespace-nowrap">
            {status}
          </span>
        );
    }
  };

  const getAccountStatusBadge = (isActive: boolean, approvalStatus: string) => {
    if (approvalStatus === "pending") {
      return (
        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
          {t("admin.users.pendingApproval")}
        </span>
      );
    }
    if (approvalStatus === "rejected") {
      return (
        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
          {t("admin.users.rejected")}
        </span>
      );
    }
    if (!isActive) {
      return (
        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-stone-100 text-stone-600 border border-stone-200 whitespace-nowrap">
          {t("admin.users.deactivated")}
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
        {t("admin.users.active")}
      </span>
    );
  };

  const renderStatCard = (
    label: string,
    current: number,
    max?: number,
    tone: StatTone = "default",
  ) => (
    <div
      key={label}
      className={`p-2.5 rounded-xl border ${
        tone === "danger"
          ? "bg-rose-50 border-rose-200"
          : "bg-white border-stone-200"
      }`}
    >
      <div className="text-[11px] font-semibold text-stone-500 truncate">
        {label}
      </div>
      <div
        className={`text-lg font-extrabold leading-tight ${
          tone === "danger"
            ? "text-rose-700"
            : tone === "ok"
              ? "text-emerald-700"
              : "text-stone-900"
        }`}
      >
        {current}
        {max !== undefined && (
          <span className="text-xs text-stone-400 font-normal">/{max}</span>
        )}
      </div>
    </div>
  );

  const noShowCount = Number(standing?.noShowCount || 0);

  /* Count of visible action buttons for the compact row grid.
     - For "user" entity: Book, Trusted, Active toggle, Promote, Delete = up to 5
     - For "admin" entity: Promote + Delete = up to 2 (no trusted toggle, no active toggle,
       since admins can only be changed via the /admins/:id/demote route) */
  const actionCount =
    entityType === "user"
      ? [
          Boolean(onBookOnBehalf),
          isSuperAdmin,
          true,
          isSuperAdmin && !!onPromoteUser,
          isSuperAdmin && !!onDeleteUser,
        ].filter(Boolean).length
      : [
          isSuperAdmin && !!onPromoteUser,
          isSuperAdmin && !!onDeleteUser,
        ].filter(Boolean).length;

  return (
    <div
      className={`fixed inset-0 ${zIndexClass} flex items-stretch sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs`}
      role="dialog"
      aria-modal="true"
      aria-labelledby="user-detail-title"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      <div
        className="relative bg-white sm:rounded-3xl shadow-2xl sm:border sm:border-stone-200 w-full sm:max-w-2xl z-10 flex flex-col h-full sm:h-auto sm:max-h-[90vh] overflow-hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Bar */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-stone-200 bg-white/95 backdrop-blur-xs">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-bold shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="user-detail-title"
                className="text-sm sm:text-base font-bold text-stone-900 truncate"
              >
                {userData?.name || t("admin.userDetail.title")}
              </h2>
              {userData && (
                <div className="mt-0.5 flex items-center gap-1 flex-wrap">
                  <RoleBadge
                    role={userData?.role}
                    isSuperAdmin={
                      userData?.isSuperAdmin || userData?.is_super_admin
                    }
                  />
                  {userData.isMusician && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border bg-indigo-50 text-indigo-800 border-indigo-200">
                      <Music2 className="w-2.5 h-2.5" />
                      <span>{t("common.musician")}</span>
                    </span>
                  )}
                  {userData.isTrusted && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border bg-amber-50 text-amber-800 border-amber-200">
                      <Sparkles className="w-2.5 h-2.5" />
                      <span>{t("common.trusted")}</span>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {canStep && (
              <ModalNavStepper
                currentIndex={stepState.index}
                total={stepState.total}
                onPrev={handleStepPrev}
                onNext={handleStepNext}
                tone="light"
                isRTL={isRTL}
              />
            )}
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center rounded-full text-stone-500 hover:text-stone-800 hover:bg-stone-100 active:bg-stone-200 transition cursor-pointer touch-manipulation"
              aria-label={t("admin.userDetail.close")}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4">
          {loading && (
            <div className="py-16 text-center text-stone-500">
              <div className="w-8 h-8 border-2 border-amber-800 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
              <p className="text-sm font-medium">
                {t("admin.userDetail.loading")}
              </p>
            </div>
          )}

          {error && !loading && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600" />
              <span className="text-sm font-medium">{error}</span>
            </div>
          )}

          {!loading && userData && (
            <>
              {/* Profile Card Header */}
              <div className="bg-stone-50/70 border border-stone-200 rounded-2xl p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-stone-900 truncate">
                      {userData.name}
                    </h3>
                    <div className="flex items-center gap-3 mt-1 text-xs text-stone-600 font-mono flex-wrap">
                      {userData.email && (
                        <span className="truncate">{userData.email}</span>
                      )}
                      {userData.phoneNumber &&
                        (() => {
                          const whatsappNumber = String(userData.phoneNumber)
                            .replace(/[^\d]/g, "")
                            .replace(/^0/, "20");
                          return whatsappNumber ? (
                            <a
                              href={`https://wa.me/${whatsappNumber}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="flex items-center gap-1 text-emerald-700 hover:text-emerald-900 hover:underline transition"
                              title={`Chat with ${userData.name} on WhatsApp`}
                            >
                              <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              {userData.phoneNumber}
                            </a>
                          ) : (
                            <span className="flex items-center gap-1">
                              <Phone className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              {userData.phoneNumber}
                            </span>
                          );
                        })()}
                    </div>
                    <p className="text-xs text-stone-400 mt-1">
                      {t("admin.userDetail.memberSince", {
                        date: userData.createdAt
                          ? formatDisplayDate(
                              getCairoDateString(userData.createdAt),
                            )
                          : "",
                      })}
                    </p>
                  </div>
                  <div className="shrink-0">
                    {getAccountStatusBadge(
                      userData.isActive,
                      userData.approvalStatus,
                    )}
                  </div>
                </div>

                {/* Account Actions — both users AND admins get the Promote/Delete buttons */}
                {actionCount > 0 && (
                  <div className="bg-white rounded-xl border border-stone-200 p-2">
                    <div
                      className="grid gap-1.5"
                      style={{
                        gridTemplateColumns: `repeat(${Math.max(actionCount, 1)}, minmax(0, 1fr))`,
                      }}
                    >
                      {/* Book for user — users only */}
                      {entityType === "user" && onBookOnBehalf && (
                        <button
                          type="button"
                          onClick={() => onBookOnBehalf(userData)}
                          title={t("admin.users.bookForTooltip", {
                            defaultValue:
                              "Book reservation on behalf of this user",
                          })}
                          className="flex flex-col items-center justify-center gap-1 min-h-[56px] py-2 rounded-xl border bg-amber-50 border-amber-200 text-amber-900 hover:bg-amber-100 transition cursor-pointer active:scale-95 touch-manipulation"
                        >
                          <Plus className="w-5 h-5 shrink-0 text-amber-800" />
                          <span className="text-[11px] font-bold leading-none">
                            {t("admin.users.bookFor", { defaultValue: "Book" })}
                          </span>
                        </button>
                      )}

                      {/* Trusted — users only */}
                      {entityType === "user" &&
                        isSuperAdmin &&
                        (!confirmToggleTrust ? (
                          <button
                            type="button"
                            onClick={() => setConfirmToggleTrust(true)}
                            title={
                              userData.isTrusted
                                ? "Remove trusted"
                                : "Make trusted"
                            }
                            className={`flex flex-col items-center justify-center gap-1 min-h-[56px] py-2 rounded-xl border transition cursor-pointer active:scale-95 touch-manipulation ${
                              userData.isTrusted
                                ? "bg-amber-50 border-amber-200 text-amber-800"
                                : "bg-stone-50 border-stone-200 text-stone-500"
                            }`}
                          >
                            <Sparkles className="w-5 h-5 shrink-0" />
                            <span className="text-[11px] font-bold leading-none">
                              {userData.isTrusted ? "Trusted" : "Trust"}
                            </span>
                          </button>
                        ) : (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmToggleTrust(false)}
                              className="flex-1 min-h-[56px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-bold active:scale-95 touch-manipulation"
                              aria-label="Cancel"
                            >
                              ✕
                            </button>
                            <button
                              type="button"
                              onClick={handleToggleTrusted}
                              disabled={isTogglingTrust}
                              className="flex-1 min-h-[56px] rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-sm font-bold disabled:opacity-50 active:scale-95 touch-manipulation"
                              aria-label="Confirm"
                            >
                              {isTogglingTrust ? "…" : "✓"}
                            </button>
                          </div>
                        ))}

                      {/* Active / Deactivate — users only */}
                      {entityType === "user" &&
                        (!confirmToggleActive ? (
                          <button
                            type="button"
                            onClick={() => setConfirmToggleActive(true)}
                            title={
                              userData.isActive ? "Deactivate" : "Reactivate"
                            }
                            className={`flex flex-col items-center justify-center gap-1 min-h-[56px] py-2 rounded-xl border transition cursor-pointer active:scale-95 touch-manipulation ${
                              userData.isActive
                                ? "bg-stone-50 border-stone-200 text-stone-500"
                                : "bg-emerald-50 border-emerald-200 text-emerald-800"
                            }`}
                          >
                            {userData.isActive ? (
                              <UserX className="w-5 h-5 shrink-0" />
                            ) : (
                              <UserCheck className="w-5 h-5 shrink-0" />
                            )}
                            <span className="text-[11px] font-bold leading-none">
                              {userData.isActive ? "Off" : "On"}
                            </span>
                          </button>
                        ) : (
                          <div className="flex gap-1">
                            <button
                              type="button"
                              onClick={() => setConfirmToggleActive(false)}
                              className="flex-1 min-h-[56px] rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-sm font-bold active:scale-95 touch-manipulation"
                              aria-label="Cancel"
                            >
                              ✕
                            </button>
                            <button
                              type="button"
                              onClick={handleToggleActive}
                              disabled={isTogglingActive}
                              className={`flex-1 min-h-[56px] rounded-xl text-white text-sm font-bold disabled:opacity-50 active:scale-95 touch-manipulation ${
                                userData.isActive
                                  ? "bg-rose-700 hover:bg-rose-800"
                                  : "bg-emerald-700 hover:bg-emerald-800"
                              }`}
                              aria-label="Confirm"
                            >
                              {isTogglingActive ? "…" : "✓"}
                            </button>
                          </div>
                        ))}

                      {/* Promote — both user AND admin */}
                      {isSuperAdmin && onPromoteUser && (
                        <button
                          type="button"
                          onClick={() =>
                            onPromoteUser(
                              userData.id,
                              userData.name,
                              userData.isMusician,
                              entityType === "admin" ||
                                Boolean(userData.isAdmin) ||
                                userData.role === "admin" ||
                                userData.role === "super_admin" ||
                                userData.role === "room_servant",
                              Boolean(
                                userData.isSuperAdmin ||
                                userData.is_super_admin,
                              ),
                              userData.role === "room_servant",
                            )
                          }
                          title="Promote / Manage Role & Privileges"
                          className="flex flex-col items-center justify-center gap-1 min-h-[56px] py-2 rounded-xl border bg-stone-50 border-stone-200 text-amber-800 transition cursor-pointer active:scale-95 touch-manipulation"
                        >
                          <ArrowUpCircle className="w-5 h-5 shrink-0" />
                          <span className="text-[11px] font-bold leading-none">
                            Promote
                          </span>
                        </button>
                      )}

                      {/* Delete — both user AND admin */}
                      {isSuperAdmin && onDeleteUser && (
                        <button
                          type="button"
                          onClick={() =>
                            onDeleteUser(userData.id, userData.name)
                          }
                          title="Delete permanently"
                          className="flex flex-col items-center justify-center gap-1 min-h-[56px] py-2 rounded-xl border bg-stone-50 border-stone-200 text-rose-600 transition cursor-pointer active:scale-95 touch-manipulation"
                        >
                          <Trash2 className="w-5 h-5 shrink-0" />
                          <span className="text-[11px] font-bold leading-none">
                            Delete
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Assigned Church Services — users only */}
              {entityType === "user" && (
                <div className="bg-stone-50/70 border border-stone-200 rounded-2xl p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                      <Church className="w-4 h-4 text-amber-800 shrink-0" />
                      <span>{t("admin.userDetail.assignedServicesTitle")}</span>
                    </h4>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">
                      {userServices.length}{" "}
                      {t("admin.userDetail.servicesCount", {
                        defaultValue: "services",
                      })}
                    </span>
                  </div>

                  {serviceActionError && (
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                      <span>{serviceActionError}</span>
                    </div>
                  )}

                  {serviceActionSuccess && (
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                      <span>{serviceActionSuccess}</span>
                    </div>
                  )}

                  {/* Badges of current services */}
                  <div className="flex flex-wrap gap-2">
                    {userServices.length === 0 ? (
                      <p className="text-xs text-stone-500 italic">
                        {t("admin.userDetail.noServicesAssigned")}
                      </p>
                    ) : (
                      userServices.map((service) => (
                        <div
                          key={service.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-teal-200 text-teal-900 shadow-2xs"
                        >
                          <Church className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          <span>{service.name}</span>
                          <button
                            type="button"
                            onClick={() =>
                              setServiceToRevoke({
                                id: service.id,
                                name: service.name,
                              })
                            }
                            title={t("admin.userDetail.revokeServiceTitle", {
                              service: service.name,
                            })}
                            className="ml-1 w-4 h-4 rounded-full flex items-center justify-center text-stone-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Assign new service dropdown & button */}
                  {(() => {
                    const assignableServices = allServices.filter(
                      (s) =>
                        !s.isArchived &&
                        !userServices.some((us) => us.id === s.id),
                    );
                    if (assignableServices.length === 0) return null;
                    return (
                      <div className="pt-2 border-t border-stone-200/60 flex items-center gap-2">
                        <select
                          value={selectedServiceId}
                          onChange={(e) => setSelectedServiceId(e.target.value)}
                          className="flex-1 text-xs py-2 px-2.5 rounded-xl border border-stone-300 bg-white text-stone-800 focus:outline-hidden focus:ring-2 focus:ring-amber-500/20 focus:border-amber-600"
                        >
                          <option value="">
                            {t("admin.userDetail.selectServiceToAssign")}
                          </option>
                          {assignableServices.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={handleAssignService}
                          disabled={!selectedServiceId || isAssigningService}
                          className="px-3.5 py-2 rounded-xl text-xs font-bold bg-amber-800 hover:bg-amber-900 text-white transition disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer flex items-center gap-1 shrink-0"
                        >
                          {isAssigningService ? (
                            <span>...</span>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" />
                              <span>
                                {t("admin.userDetail.assignServiceBtn")}
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Standing & Limits Summary — users only */}
              {entityType === "user" && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-amber-800" />
                      <span>{t("admin.userDetail.standingTitle")}</span>
                    </h4>
                    {standing?.bypassHardLimits && (
                      <span className="text-[11px] font-medium text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                        {t("admin.userDetail.bypassedNote")}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {renderStatCard(
                      t("admin.userDetail.noShows"),
                      noShowCount,
                      undefined,
                      noShowCount > 0 ? "danger" : "ok",
                    )}
                    {renderStatCard(
                      t("admin.userDetail.activeReservations"),
                      standing?.activeReservations?.current ?? 0,
                      standing?.activeReservations?.max ?? 5,
                    )}
                    {renderStatCard(
                      t("admin.userDetail.todayBookings"),
                      standing?.todayReservations?.current ?? 0,
                      standing?.todayReservations?.max ?? 5,
                    )}
                    {renderStatCard(
                      t("admin.userDetail.hourlySubmissions"),
                      standing?.hourlySubmissions?.current ?? 0,
                      standing?.hourlySubmissions?.max ?? 10,
                    )}
                  </div>
                </div>
              )}

              {/* Merged Activity & History Timeline — users only */}
              {entityType === "user" && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between">
                    <h4 className="text-sm font-bold text-stone-900 flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-800" />
                      <span>{t("admin.userDetail.timelineTitle")}</span>
                    </h4>
                    <span className="text-xs text-stone-400 font-medium">
                      {timelineItems.length}{" "}
                      {timelineItems.length === 1 ? "item" : "items"}
                    </span>
                  </div>

                  {timelineItems.length === 0 ? (
                    <div className="p-6 text-center bg-stone-50/60 rounded-2xl border border-dashed border-stone-200 text-stone-500">
                      <Calendar className="w-7 h-7 text-stone-300 mx-auto mb-2" />
                      <p className="text-sm font-medium text-stone-600">
                        {t("admin.userDetail.emptyTimeline")}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {timelineItems.map((item) => {
                        if (item.itemType === "reservation") {
                          const res = item.data;
                          return (
                            <div
                              key={`res-${res.id}`}
                              onClick={() => onSelectReservation(res.id)}
                              className="bg-white border border-stone-200 hover:border-amber-400 hover:shadow-xs hover:bg-amber-50/15 rounded-2xl p-3 transition cursor-pointer group text-left active:scale-[0.99] touch-manipulation"
                              role="button"
                              tabIndex={0}
                              title={
                                t("admin.userDetail.clickToOpen") ||
                                "Click to view full reservation details"
                              }
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="space-y-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-bold text-stone-900 group-hover:text-amber-900 transition text-sm truncate">
                                      {res.service_name}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 text-stone-600 whitespace-nowrap">
                                      {res.reservation_type === "outside_church"
                                        ? t("common.outsideChurch")
                                        : t("common.inChurch")}
                                    </span>
                                    {res.series_id && (
                                      <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                                        Series
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex items-center gap-1.5 text-xs text-stone-600">
                                    <Music2 className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                    <span className="truncate">
                                      {res.instrument_name}
                                    </span>
                                  </div>

                                  <div className="flex items-center gap-1.5 text-xs text-stone-500 font-mono">
                                    <Calendar className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                    <span>
                                      {formatDisplayDate(
                                        getCairoDateString(res.start_time),
                                      )}
                                      {res.start_time && (
                                        <span className="text-stone-400 ml-1">
                                          ·{" "}
                                          {formatHhmmTo12Hour(
                                            getCairoTimeString(res.start_time),
                                          )}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                </div>

                                <div className="flex flex-col items-end gap-1.5 shrink-0">
                                  {getStatusBadge(res.status, res.is_no_show)}
                                  <span className="text-[10px] font-semibold text-amber-800 flex items-center gap-0.5 opacity-80 group-hover:opacity-100 group-hover:translate-x-0.5 transition">
                                    <span className="hidden sm:inline">
                                      {t("admin.userDetail.viewReservation")}
                                    </span>
                                    <ChevronRight className="w-3 h-3" />
                                  </span>
                                </div>
                              </div>
                            </div>
                          );
                        }

                        const msg = item.data;
                        return (
                          <div
                            key={`msg-${msg.id}`}
                            className="bg-amber-50/40 border border-amber-200/70 rounded-2xl p-3 space-y-1.5 text-left"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <MessageSquare className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                                <span className="text-xs font-bold text-amber-900">
                                  {t("admin.userDetail.adminMessage")}
                                </span>
                                {msg.sender_name && (
                                  <span className="text-[11px] text-stone-500 font-medium truncate">
                                    ({msg.sender_name})
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] text-stone-400 font-mono shrink-0">
                                {formatDisplayDate(
                                  getCairoDateString(msg.created_at),
                                )}
                                {msg.created_at && (
                                  <span className="ml-1">
                                    ·{" "}
                                    {formatHhmmTo12Hour(
                                      getCairoTimeString(msg.created_at),
                                    )}
                                  </span>
                                )}
                              </span>
                            </div>

                            <div className="text-xs text-stone-700 bg-white/80 p-2.5 rounded-xl border border-amber-100 italic">
                              "{msg.content}"
                            </div>

                            {msg.service_name && (
                              <div className="text-[11px] text-stone-500 flex items-center justify-between gap-2 pt-0.5">
                                <span className="truncate">
                                  {t("admin.userDetail.regarding", {
                                    service: msg.service_name,
                                  })}
                                  {msg.instrument_name &&
                                    ` (${msg.instrument_name})`}
                                </span>
                                {msg.reservation_id && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectReservation(msg.reservation_id)
                                    }
                                    className="w-9 h-9 flex items-center justify-center rounded-lg text-amber-800 hover:bg-amber-100 active:bg-amber-200 transition cursor-pointer shrink-0 touch-manipulation"
                                    aria-label="Open reservation"
                                  >
                                    <ExternalLink className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer — desktop only */}
        <div className="hidden sm:flex shrink-0 px-5 py-2.5 border-t border-stone-200 bg-stone-50/50 justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-stone-200 hover:bg-stone-300 text-stone-800 transition cursor-pointer"
          >
            {t("admin.userDetail.close")}
          </button>
        </div>
      </div>

      {/* Revoke Service Confirmation Dialog */}
      {serviceToRevoke && (
        <div className="fixed inset-0 z-60 bg-stone-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-5 border border-stone-200 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-bold text-stone-900">
                  {t("admin.userDetail.confirmRevokeTitle", {
                    service: serviceToRevoke.name,
                  })}
                </h3>
                <p className="text-xs text-stone-600 mt-1.5 leading-relaxed">
                  {t("admin.userDetail.confirmRevokeWarning", {
                    name: userData?.name,
                    service: serviceToRevoke.name,
                  })}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100">
              <button
                type="button"
                onClick={() => setServiceToRevoke(null)}
                disabled={isRevokingService}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-stone-700 hover:bg-stone-100 transition cursor-pointer"
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                onClick={handleRevokeService}
                disabled={isRevokingService}
                className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-rose-700 hover:bg-rose-800 transition cursor-pointer disabled:opacity-50"
              >
                {isRevokingService
                  ? "..."
                  : t("admin.userDetail.confirmRevokeBtn", {
                      defaultValue: "Revoke Access",
                    })}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const UserDetailModal: React.FC<UserDetailModalProps> = (props) => {
  if (!props.isOpen || !props.userId) return null;
  return (
    <ErrorBoundary
      fallbackTitle="Error displaying member profile"
      onReset={props.onClose}
      isModal
      zIndexClass={props.zIndexClass || "z-50"}
    >
      <UserDetailModalInner {...props} />
    </ErrorBoundary>
  );
};
