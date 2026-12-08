import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  DoorOpen,
  Fingerprint,
  Hash,
  KeyRound,
  Loader2,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { adminFetch } from "../../lib/auth-helpers";
import { parseJsonSafe } from "../../lib/safe-fetch";
import { useAuth } from "../../contexts/AuthContext";
import {
  getDoorAccessBadgeDescriptor,
  getDoorAccessState,
  type DoorAccessDetail,
  type DoorAccessType,
} from "../../lib/door-access";
import type { DoorPasscode } from "../../lib/door-passcode";
import { StalePill } from "../shared/StalePill";
import { getCairoEpochMs } from "../../lib/date-utils";
import { useDoorPasscodes } from "./useDoorPasscodes";
import { DoorPasscodeLabelInput } from "./DoorPasscodeLabelInput";
import { AdminConfirmModal, type ConfirmModalState } from "./AdminConfirmModal";

export interface RoomAccessReservationData {
  id: string;
  status: string;
  end_time?: string | null;
  endTime?: string | null;
  user_id?: string | null;
  user_name?: string | null;
  userName?: string | null;
  admin_name?: string | null;
  adminName?: string | null;
  musician_name?: string | null;
  musicianName?: string | null;
  series_id?: string | null;
  doorAccessType?: string | null;
  doorAccessSet?: boolean | null;
  doorOpenerId?: string | null;
  doorOpenerName?: string | null;
  doorCloserId?: string | null;
  doorCloserName?: string | null;
  doorAccess?: DoorAccessDetail | null;
}

export interface RoomAccessSeriesOccurrence {
  id: string;
  status: string;
  end_time?: string | null;
  endTime?: string | null;
}

export interface RoomAccessCardProps {
  reservation: RoomAccessReservationData;
  seriesOccurrences?: RoomAccessSeriesOccurrence[];
  isEditable: boolean;
  initiallyExpanded?: boolean;
  onChanged: () => Promise<void> | void;
}

const EDITABLE_STATUSES = new Set(["pending", "approved", "ongoing"]);

export const RoomAccessCard: React.FC<RoomAccessCardProps> = ({
  reservation,
  seriesOccurrences = [],
  isEditable,
  initiallyExpanded,
  onChanged,
}) => {
  const access = reservation.doorAccess ?? null;
  const openerId = reservation.doorOpenerId ?? access?.openerId ?? null;
  const openerName = reservation.doorOpenerName ?? access?.openerName ?? null;
  const doorAccessState = getDoorAccessState({
    doorAccessType: access?.type ?? reservation.doorAccessType ?? null,
    doorPasscodeId: access?.passcodeId ?? null,
    doorAccessMessage: access?.message ?? null,
    doorTempCode: access?.tempCode ?? null,
    doorOpenerAdminId: openerId,
    ...(openerId ? { doorOpenerName: openerName } : {}),
  });
  const hasCloser = Boolean(
    reservation.doorCloserId && reservation.doorCloserName,
  );

  const canEditStatus =
    isEditable && EDITABLE_STATUSES.has(reservation.status);

  // Visibility matrix:
  // - Show editable on pending, approved, and ongoing reservations (even when unset)
  // - Hide on read-only reservations when neither access nor closer exists
  // - Show read-only on finished reservations when access or closer exists
  if (!doorAccessState.isSet && !hasCloser && !canEditStatus) {
    return null;
  }

  return (
    <RoomAccessCardInner
      reservation={reservation}
      seriesOccurrences={seriesOccurrences}
      isEditable={canEditStatus}
      initiallyExpanded={initiallyExpanded}
      onChanged={onChanged}
    />
  );
};

interface RoomAccessCardInnerProps {
  reservation: RoomAccessReservationData;
  seriesOccurrences: RoomAccessSeriesOccurrence[];
  isEditable: boolean;
  initiallyExpanded?: boolean;
  onChanged: () => Promise<void> | void;
}

const RoomAccessCardInner: React.FC<RoomAccessCardInnerProps> = ({
  reservation,
  seriesOccurrences,
  isEditable,
  initiallyExpanded,
  onChanged,
}) => {
  const { t, i18n } = useTranslation();
  const { profile } = useAuth();
  const currentStaffId = profile?.id ?? null;
  const isRTL = i18n.language === "ar";
  const access = reservation.doorAccess ?? null;
  const currentOpenerId = reservation.doorOpenerId ?? access?.openerId ?? null;
  const currentOpenerName =
    reservation.doorOpenerName ?? access?.openerName ?? null;
  const currentCloserId = reservation.doorCloserId ?? null;
  const currentCloserName = reservation.doorCloserName ?? null;

  const doorAccessState = getDoorAccessState({
    doorAccessType: access?.type ?? reservation.doorAccessType ?? null,
    doorPasscodeId: access?.passcodeId ?? null,
    doorAccessMessage: access?.message ?? null,
    doorTempCode: access?.tempCode ?? null,
    doorOpenerAdminId: currentOpenerId,
    ...(currentOpenerId ? { doorOpenerName: currentOpenerName } : {}),
  });

  const buildFingerprintDefault = (): string => {
    const memberName =
      (
        reservation.musician_name ||
        reservation.musicianName ||
        reservation.user_name ||
        reservation.userName ||
        reservation.admin_name ||
        reservation.adminName ||
        ""
      ).trim() || t("common.musician");
    return t("roomAccess.fingerprintMessage", { name: memberName }).slice(
      0,
      300,
    );
  };

  const [isExpanded, setIsExpanded] = useState<boolean>(
    initiallyExpanded ?? (isEditable && !doorAccessState.isSet),
  );
  const [selectedType, setSelectedType] = useState<DoorAccessType>(
    doorAccessState.type ?? "fingerprint",
  );
  const [scope, setScope] = useState<"single" | "series">("series");
  const [fingerprintText, setFingerprintText] = useState<string>(
    access?.type === "fingerprint" && access.message
      ? access.message
      : buildFingerprintDefault(),
  );
  const [tempCodeInput, setTempCodeInput] = useState<string>(
    access?.type === "temp_code" && access.tempCode ? access.tempCode : "",
  );
  const [isChoosingPasscode, setIsChoosingPasscode] = useState<boolean>(
    !(doorAccessState.type === "passcode" && Boolean(access?.passcodeId)),
  );
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [savingTarget, setSavingTarget] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<boolean>(false);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState | null>(
    null,
  );

  const savedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fingerprintTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const isFingerprintDirtyRef = useRef<boolean>(false);

  const {
    passcodes,
    isLoading: loadingPasscodes,
    error: passcodesLoadError,
    actionError: passcodeActionError,
    clearActionError,
    reload: reloadPasscodes,
    updateLabel,
  } = useDoorPasscodes();

  const endEpochMs = getCairoEpochMs(
    reservation.end_time ?? reservation.endTime,
  );
  const isReservationEnded = endEpochMs !== null && endEpochMs <= Date.now();
  const isApprovedOrOngoing =
    reservation.status === "approved" || reservation.status === "ongoing";
  const canUseTempCode = isApprovedOrOngoing;
  const canUseOpenerOrDuty = isApprovedOrOngoing && !isReservationEnded;

  // Sync local state when reservation changes or refreshes
  useEffect(() => {
    const nextState = getDoorAccessState({
      doorAccessType: access?.type ?? reservation.doorAccessType ?? null,
      doorPasscodeId: access?.passcodeId ?? null,
      doorAccessMessage: access?.message ?? null,
      doorTempCode: access?.tempCode ?? null,
      doorOpenerAdminId: reservation.doorOpenerId ?? access?.openerId ?? null,
      ...(reservation.doorOpenerId ?? access?.openerId
        ? {
            doorOpenerName:
              reservation.doorOpenerName ?? access?.openerName ?? null,
          }
        : {}),
    });
    if (nextState.type) {
      if (!canUseTempCode && nextState.type === "temp_code") {
        setSelectedType("fingerprint");
      } else {
        setSelectedType(nextState.type);
      }
    } else if (!canUseTempCode) {
      setSelectedType((prev) =>
        prev === "temp_code" || prev === "opener" ? "fingerprint" : prev,
      );
    }
    if (access?.type === "fingerprint" && access.message) {
      setFingerprintText(access.message);
      isFingerprintDirtyRef.current = false;
    } else if (!nextState.isSet && !isFingerprintDirtyRef.current) {
      setFingerprintText(buildFingerprintDefault());
    }
    if (access?.type === "temp_code" && access.tempCode) {
      setTempCodeInput(access.tempCode);
    } else if (!nextState.isSet) {
      setTempCodeInput("");
    }
    setIsChoosingPasscode(
      !(nextState.type === "passcode" && Boolean(access?.passcodeId)),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    reservation.id,
    reservation.status,
    canUseTempCode,
    access?.type,
    access?.passcodeId,
    access?.message,
    access?.tempCode,
    reservation.doorAccessType,
    reservation.doorOpenerId,
    reservation.doorOpenerName,
    reservation.doorCloserId,
    reservation.doorCloserName,
    i18n.language,
  ]);

  // Reset expand state when navigating to a different reservation
  useEffect(() => {
    const nextState = getDoorAccessState({
      doorAccessType: access?.type ?? reservation.doorAccessType ?? null,
      doorPasscodeId: access?.passcodeId ?? null,
      doorAccessMessage: access?.message ?? null,
      doorTempCode: access?.tempCode ?? null,
      doorOpenerAdminId: reservation.doorOpenerId ?? access?.openerId ?? null,
      ...(reservation.doorOpenerId ?? access?.openerId
        ? {
            doorOpenerName:
              reservation.doorOpenerName ?? access?.openerName ?? null,
          }
        : {}),
    });
    isFingerprintDirtyRef.current = false;
    setIsExpanded(initiallyExpanded ?? (isEditable && !nextState.isSet));
    setScope("series");
    setErrorMsg(null);
    if (access?.type === "fingerprint" && access.message) {
      setFingerprintText(access.message);
    } else if (!nextState.isSet) {
      setFingerprintText(buildFingerprintDefault());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reservation.id, initiallyExpanded]);

  // Auto-grow fingerprint textarea
  useEffect(() => {
    const el = fingerprintTextareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [fingerprintText, isExpanded, selectedType]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current) {
        clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const editableSeriesOccurrencesCount = useMemo(() => {
    if (!reservation.series_id) return 0;
    const nowMs = Date.now();
    return seriesOccurrences.filter((occ) => {
      if (
        selectedType === "opener" &&
        occ.status !== "approved" &&
        occ.status !== "ongoing"
      ) {
        return false;
      }
      if (!EDITABLE_STATUSES.has(occ.status)) return false;
      const rawEnd = occ.end_time || occ.endTime;
      const endMs = getCairoEpochMs(rawEnd);
      return endMs !== null && endMs > nowMs;
    }).length;
  }, [reservation.series_id, seriesOccurrences, selectedType]);

  const showSeriesScopeToggle =
    isEditable &&
    selectedType !== "temp_code" &&
    Boolean(reservation.series_id) &&
    editableSeriesOccurrencesCount > 1;
  const effectiveScope: "single" | "series" =
    selectedType === "temp_code"
      ? "single"
      : showSeriesScopeToggle
        ? scope
        : "single";

  const assignedPasscode = useMemo(() => {
    if (!access?.passcodeId) return null;
    return passcodes.find((p) => p.id === access.passcodeId) ?? null;
  }, [passcodes, access?.passcodeId]);

  const nameMatchCandidates = useMemo(() => {
    return [
      reservation.user_name,
      reservation.userName,
      reservation.admin_name,
      reservation.adminName,
      reservation.musician_name,
      reservation.musicianName,
    ]
      .map((s) => (s || "").trim().toLowerCase())
      .filter(Boolean);
  }, [
    reservation.user_name,
    reservation.userName,
    reservation.admin_name,
    reservation.adminName,
    reservation.musician_name,
    reservation.musicianName,
  ]);

  const isPasscodeSuggested = (p: DoorPasscode): boolean => {
    const normalizedLabel = (p.label || "").trim().toLowerCase();
    return Boolean(
      normalizedLabel && nameMatchCandidates.includes(normalizedLabel),
    );
  };

  const sortedPasscodes = useMemo(() => {
    return [...passcodes].sort((a, b) => {
      const aSuggested = isPasscodeSuggested(a) ? 0 : 1;
      const bSuggested = isPasscodeSuggested(b) ? 0 : 1;
      if (aSuggested !== bSuggested) return aSuggested - bSuggested;
      return a.slotNumber - b.slotNumber;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passcodes, nameMatchCandidates]);

  const triggerSavedFeedback = () => {
    setSavedNotice(true);
    if (savedTimerRef.current) {
      clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = setTimeout(() => {
      setSavedNotice(false);
    }, 2000);
  };

  const executeSaveRequest = async (
    payload: {
      type: DoorAccessType | null;
      message?: string;
      passcodeId?: string;
      tempCode?: string;
      scope: "single" | "series";
    },
    targetKey: string,
  ): Promise<boolean> => {
    setIsSaving(true);
    setSavingTarget(targetKey);
    setErrorMsg(null);
    clearActionError();

    try {
      const res = await adminFetch(
        `/reservations/${reservation.id}/door-access`,
        {
          method: "PUT",
          body: JSON.stringify(payload),
        },
      );
      const parsed = await parseJsonSafe<{
        success?: boolean;
        doorAccess?: DoorAccessDetail;
        error?: string;
      }>(res);

      if (!parsed.ok || !parsed.data?.success) {
        setErrorMsg(parsed.data?.error || t("roomAccess.errors.saveFailed"));
        return false;
      }

      if (payload.type === "passcode" || access?.type === "passcode") {
        await reloadPasscodes();
      }
      await onChanged();
      window.dispatchEvent(new CustomEvent("door-access:updated"));
      setIsChoosingPasscode(false);
      triggerSavedFeedback();
      return true;
    } catch {
      setErrorMsg(t("roomAccess.errors.saveFailed"));
      return false;
    } finally {
      setIsSaving(false);
      setSavingTarget(null);
    }
  };

  const executeDutyRequest = async (
    payload: {
      roles: ("open" | "close")[];
      action: "volunteer" | "release";
      scope: "single" | "series";
    },
    targetKey: string,
  ): Promise<boolean> => {
    setIsSaving(true);
    setSavingTarget(targetKey);
    setErrorMsg(null);
    clearActionError();

    try {
      const res = await adminFetch(
        `/reservations/${reservation.id}/door-duty`,
        {
          method: "PUT",
          body: JSON.stringify(payload),
        },
      );
      const parsed = await parseJsonSafe<{
        success?: boolean;
        error?: string;
      }>(res);

      if (!parsed.ok || !parsed.data?.success) {
        setErrorMsg(parsed.data?.error || t("roomAccess.errors.dutySaveFailed"));
        return false;
      }

      if (access?.type === "passcode" && payload.roles.includes("open")) {
        await reloadPasscodes();
      }
      await onChanged();
      window.dispatchEvent(new CustomEvent("door-access:updated"));
      triggerSavedFeedback();
      return true;
    } catch {
      setErrorMsg(t("roomAccess.errors.dutySaveFailed"));
      return false;
    } finally {
      setIsSaving(false);
      setSavingTarget(null);
    }
  };

  const handleOpenerCheckboxToggle = () => {
    if (isSaving) return;
    const isSomeoneOpener =
      doorAccessState.type === "opener" &&
      doorAccessState.isSet &&
      Boolean(currentOpenerId);
    const isMyOpen =
      isSomeoneOpener &&
      Boolean(currentStaffId) &&
      currentOpenerId === currentStaffId;

    if (isMyOpen) {
      if (effectiveScope === "series") {
        setConfirmModal({
          isOpen: true,
          title: t("roomAccess.duty.confirmUntickOpenTitle"),
          description: t("roomAccess.duty.confirmUntickOpenSeriesDesc", {
            name: currentOpenerName || t("common.admin"),
          }),
          confirmLabel: t("roomAccess.duty.confirmUntickBtn"),
          isDestructive: true,
          onConfirm: async () => {
            const ok = await executeDutyRequest(
              { roles: ["open"], action: "release", scope: "series" },
              "duty-open",
            );
            if (ok) setConfirmModal(null);
          },
        });
        return;
      }
      void executeDutyRequest(
        { roles: ["open"], action: "release", scope: "single" },
        "duty-open",
      );
      return;
    }

    if (isSomeoneOpener) {
      // Admin unticking another staff member's opening duty requires confirmation
      setConfirmModal({
        isOpen: true,
        title: t("roomAccess.duty.confirmUntickOpenTitle"),
        description:
          effectiveScope === "series"
            ? t("roomAccess.duty.confirmUntickOpenSeriesDesc", {
                name: currentOpenerName || t("common.admin"),
              })
            : t("roomAccess.duty.confirmUntickOpenDesc", {
                name: currentOpenerName || t("common.admin"),
              }),
        confirmLabel: t("roomAccess.duty.confirmUntickBtn"),
        isDestructive: true,
        onConfirm: async () => {
          const ok = await executeDutyRequest(
            { roles: ["open"], action: "release", scope: effectiveScope },
            "duty-open",
          );
          if (ok) setConfirmModal(null);
        },
      });
      return;
    }

    if (!canUseOpenerOrDuty) return;

    if (doorAccessState.isSet && doorAccessState.type !== "opener") {
      setConfirmModal({
        isOpen: true,
        title: t("roomAccess.duty.confirmReplaceAccessTitle"),
        description: t("roomAccess.duty.confirmReplaceAccessDesc"),
        confirmLabel: t("roomAccess.duty.confirmReplaceBtn"),
        isDestructive: false,
        onConfirm: async () => {
          const ok = await executeDutyRequest(
            { roles: ["open"], action: "volunteer", scope: effectiveScope },
            "duty-open",
          );
          if (ok) setConfirmModal(null);
        },
      });
      return;
    }

    void executeDutyRequest(
      { roles: ["open"], action: "volunteer", scope: effectiveScope },
      "duty-open",
    );
  };

  const handleTakeOverOpen = () => {
    if (isSaving || !canUseOpenerOrDuty) return;
    setConfirmModal({
      isOpen: true,
      title: t("roomAccess.duty.confirmReplaceAccessTitle"),
      description: t("roomAccess.duty.confirmReplaceOpenerDesc", {
        name: currentOpenerName || t("common.admin"),
      }),
      confirmLabel: t("roomAccess.duty.confirmReplaceBtn"),
      isDestructive: false,
      onConfirm: async () => {
        const ok = await executeDutyRequest(
          { roles: ["open"], action: "volunteer", scope: effectiveScope },
          "duty-open",
        );
        if (ok) setConfirmModal(null);
      },
    });
  };

  const handleCloserCheckboxToggle = () => {
    if (isSaving) return;
    const closerDutyScope: "single" | "series" = showSeriesScopeToggle
      ? effectiveScope
      : "single";
    const isSomeoneClosing = Boolean(currentCloserId && currentCloserName);
    const isMyClose =
      isSomeoneClosing &&
      Boolean(currentStaffId) &&
      currentCloserId === currentStaffId;

    if (isMyClose) {
      if (closerDutyScope === "series") {
        setConfirmModal({
          isOpen: true,
          title: t("roomAccess.duty.confirmUntickCloseTitle"),
          description: t("roomAccess.duty.confirmUntickCloseSeriesDesc", {
            name: currentCloserName || t("common.admin"),
          }),
          confirmLabel: t("roomAccess.duty.confirmUntickBtn"),
          isDestructive: true,
          onConfirm: async () => {
            const ok = await executeDutyRequest(
              { roles: ["close"], action: "release", scope: "series" },
              "duty-close",
            );
            if (ok) setConfirmModal(null);
          },
        });
        return;
      }
      void executeDutyRequest(
        { roles: ["close"], action: "release", scope: "single" },
        "duty-close",
      );
      return;
    }

    if (isSomeoneClosing) {
      setConfirmModal({
        isOpen: true,
        title: t("roomAccess.duty.confirmUntickCloseTitle"),
        description:
          closerDutyScope === "series"
            ? t("roomAccess.duty.confirmUntickCloseSeriesDesc", {
                name: currentCloserName || t("common.admin"),
              })
            : t("roomAccess.duty.confirmUntickCloseDesc", {
                name: currentCloserName || t("common.admin"),
              }),
        confirmLabel: t("roomAccess.duty.confirmUntickBtn"),
        isDestructive: true,
        onConfirm: async () => {
          const ok = await executeDutyRequest(
            { roles: ["close"], action: "release", scope: closerDutyScope },
            "duty-close",
          );
          if (ok) setConfirmModal(null);
        },
      });
      return;
    }

    if (!canUseOpenerOrDuty) return;
    void executeDutyRequest(
      { roles: ["close"], action: "volunteer", scope: closerDutyScope },
      "duty-close",
    );
  };

  const handleTakeOverClose = () => {
    if (isSaving || !canUseOpenerOrDuty) return;
    const closerDutyScope: "single" | "series" = showSeriesScopeToggle
      ? effectiveScope
      : "single";
    setConfirmModal({
      isOpen: true,
      title: t("roomAccess.duty.takeOverClose"),
      description: t("roomAccess.duty.confirmReplaceCloserDesc", {
        name: currentCloserName || t("common.admin"),
      }),
      confirmLabel: t("roomAccess.duty.confirmReplaceBtn"),
      isDestructive: false,
      onConfirm: async () => {
        const ok = await executeDutyRequest(
          { roles: ["close"], action: "volunteer", scope: closerDutyScope },
          "duty-close",
        );
        if (ok) setConfirmModal(null);
      },
    });
  };

  const handleSaveFingerprint = async () => {
    if (isSaving) return;
    const trimmed = fingerprintText.trim();
    if (!trimmed) {
      setErrorMsg(t("roomAccess.errors.fingerprintRequired"));
      return;
    }
    if (trimmed.length > 300) {
      setErrorMsg(t("roomAccess.errors.fingerprintTooLong"));
      return;
    }
    const saved = await executeSaveRequest(
      {
        type: "fingerprint",
        message: trimmed,
        scope: effectiveScope,
      },
      "fingerprint",
    );
    if (saved) {
      isFingerprintDirtyRef.current = false;
    }
  };

  const handleSaveTempCode = async () => {
    if (isSaving || !canUseTempCode) return;
    const trimmed = tempCodeInput.trim();
    if (!/^[0-9]{1,32}$/.test(trimmed)) {
      setErrorMsg(t("roomAccess.errors.tempCodeInvalid"));
      return;
    }
    await executeSaveRequest(
      {
        type: "temp_code",
        tempCode: trimmed,
        scope: effectiveScope,
      },
      "temp_code",
    );
  };

  const handleAssignPasscode = async (passcode: DoorPasscode) => {
    if (isSaving || !passcode.confirmedOnLock) return;
    await executeSaveRequest(
      {
        type: "passcode",
        passcodeId: passcode.id,
        scope: effectiveScope,
      },
      `passcode:${passcode.id}`,
    );
  };

  const handleClearClick = () => {
    if (isSaving) return;
    if (effectiveScope === "series") {
      setConfirmModal({
        isOpen: true,
        title: t("roomAccess.confirmClearSeriesTitle"),
        description: t("roomAccess.confirmClearSeriesDesc"),
        confirmLabel: t("roomAccess.confirmClearSeriesBtn"),
        isDestructive: true,
        onConfirm: async () => {
          const ok = await executeSaveRequest(
            { type: null, scope: "series" },
            "clear",
          );
          if (ok) {
            setConfirmModal(null);
          }
        },
      });
      return;
    }
    void executeSaveRequest({ type: null, scope: "single" }, "clear");
  };

  const badgeDescriptor = getDoorAccessBadgeDescriptor({
    status:
      reservation.status === "approved" || reservation.status === "ongoing"
        ? reservation.status
        : "approved",
    doorAccessType: doorAccessState.type,
    doorPasscodeId: access?.passcodeId ?? null,
    doorAccessMessage: access?.message ?? null,
    doorTempCode: access?.tempCode ?? null,
    doorOpenerAdminId: currentOpenerId,
    ...(currentOpenerId ? { doorOpenerName: currentOpenerName } : {}),
    doorCloserAdminId: currentCloserId,
    ...(currentCloserId ? { doorCloserName: currentCloserName } : {}),
  });

  const statusPillLabel = (() => {
    if (!doorAccessState.isSet) {
      return t("roomAccess.status.unset");
    }
    if (doorAccessState.type === "fingerprint") {
      return t("roomAccess.status.fingerprint");
    }
    if (doorAccessState.type === "passcode") {
      return assignedPasscode
        ? t("roomAccess.status.passcodeSlot", {
            slot: assignedPasscode.slotNumber,
          })
        : t("roomAccess.status.passcode");
    }
    if (doorAccessState.type === "opener" && badgeDescriptor) {
      return t(badgeDescriptor.primaryKey, badgeDescriptor.primaryParams);
    }
    return t("roomAccess.status.tempCode");
  })();

  const isDeletedPasscodeCase =
    isEditable && access?.type === "passcode" && !access?.passcodeId;

  return (
    <>
      <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-3.5 shadow-2xs space-y-2.5">
        {/* Card header */}
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className={`w-full flex items-center justify-between gap-2 text-start cursor-pointer ${
            isExpanded ? "border-b border-stone-100 pb-1.5" : ""
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <DoorOpen className="w-3.5 h-3.5 text-amber-800 shrink-0" />
            <span className="text-[11px] sm:text-xs font-bold text-stone-800 truncate">
              {t("roomAccess.title")}
            </span>
          </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
            {savedNotice && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 animate-in fade-in duration-150">
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>{t("roomAccess.saved")}</span>
              </span>
            )}

            <span
              className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                doorAccessState.isSet
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                  : "bg-amber-50 text-amber-800 border-amber-200"
              }`}
            >
              {statusPillLabel}
            </span>

            {badgeDescriptor?.closerKey && (
              <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold border bg-stone-100 text-stone-700 border-stone-200">
                {t(badgeDescriptor.closerKey, badgeDescriptor.closerParams)}
              </span>
            )}

            <ChevronRight
              className={`w-3.5 h-3.5 text-stone-400 transition-transform ${
                isExpanded ? "rotate-90" : isRTL ? "rotate-180" : ""
              }`}
            />
          </div>
        </button>

        {isExpanded && (
          <div className="space-y-2.5 animate-in fade-in duration-150">
            {/* Read-only view for finished reservations */}
            {!isEditable ? (
              <div className="rounded-xl bg-stone-50 border border-stone-200 p-2.5 space-y-2 text-[11px] sm:text-xs">
                {doorAccessState.type === "fingerprint" && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                      {t("roomAccess.readOnly.fingerprintLabel")}
                    </div>
                    <p className="text-stone-900 whitespace-pre-wrap break-words leading-relaxed">
                      {access?.message}
                    </p>
                  </div>
                )}

                {doorAccessState.type === "passcode" && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                      {t("roomAccess.readOnly.passcodeLabel")}
                    </div>
                    {assignedPasscode ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-md bg-white border border-stone-200 text-stone-700 font-mono text-[10px] font-bold">
                          {t("roomAccess.readOnly.slotPrefix", {
                            slot: assignedPasscode.slotNumber,
                          })}
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-xs sm:text-[13px] font-bold text-stone-900 tracking-wider bg-white border border-stone-200 px-2 py-0.5 rounded-lg select-all"
                        >
                          {assignedPasscode.code}
                        </span>
                        {assignedPasscode.label && (
                          <span className="text-stone-700 font-medium truncate">
                            {assignedPasscode.label}
                          </span>
                        )}
                      </div>
                    ) : loadingPasscodes ? (
                      <span className="text-stone-500">
                        {t("common.loading")}
                      </span>
                    ) : (
                      <span className="text-stone-600">
                        {t("roomAccess.status.passcode")}
                      </span>
                    )}
                  </div>
                )}

                {doorAccessState.type === "temp_code" && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                      {t("roomAccess.readOnly.tempCodeLabel")}
                    </div>
                    <div
                      dir="ltr"
                      className="inline-flex items-center font-mono text-xs sm:text-[13px] font-bold text-stone-900 tracking-wider bg-white border border-stone-200 px-2.5 py-1 rounded-lg select-all"
                    >
                      {access?.tempCode}
                    </div>
                    <p className="text-[10px] text-stone-500 leading-relaxed">
                      {t("roomAccess.tempOnceNote")}
                    </p>
                  </div>
                )}

                {doorAccessState.type === "opener" && currentOpenerName && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                      {t("roomAccess.readOnly.openerLabel")}
                    </div>
                    <div className="text-stone-900 font-semibold">
                      {currentOpenerName}
                    </div>
                  </div>
                )}

                {currentCloserName && (
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wide text-stone-500">
                      {t("roomAccess.readOnly.closerLabel")}
                    </div>
                    <div className="text-stone-900 font-semibold">
                      {currentCloserName}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              /* Editable view */
              <>
                {isDeletedPasscodeCase && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] sm:text-xs flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>{t("roomAccess.deletedPasscodeWarning")}</span>
                  </div>
                )}

                {/* Series scope toggle */}
                {showSeriesScopeToggle && (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-stone-50 border border-stone-200 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] sm:text-xs font-bold text-stone-800 leading-snug">
                        {t("roomAccess.applyToAllSeriesDates")}
                      </div>
                      <div className="text-[10px] text-stone-500 leading-snug mt-0.5">
                        {scope === "series"
                          ? t("roomAccess.scopeAllDatesHint", {
                              count: editableSeriesOccurrencesCount,
                            })
                          : t("roomAccess.scopeThisDateOnly")}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={scope === "series"}
                      aria-label={t("roomAccess.applyToAllSeriesDates")}
                      disabled={isSaving}
                      onClick={() =>
                        setScope((prev) =>
                          prev === "series" ? "single" : "series",
                        )
                      }
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 cursor-pointer disabled:opacity-50 ${
                        scope === "series" ? "bg-amber-800" : "bg-stone-300"
                      }`}
                    >
                      <span
                        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                          scope === "series"
                            ? "translate-x-5 rtl:-translate-x-5"
                            : "translate-x-0.5 rtl:-translate-x-0.5"
                        }`}
                      />
                    </button>
                  </div>
                )}

                {/* 4-option segmented type picker */}
                <div className="space-y-1">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-stone-100 p-1 rounded-xl border border-stone-200">
                    {(
                      [
                        {
                          key: "fingerprint" as const,
                          label: t("roomAccess.types.fingerprint"),
                          Icon: Fingerprint,
                          allowed: true,
                        },
                        {
                          key: "passcode" as const,
                          label: t("roomAccess.types.passcode"),
                          Icon: KeyRound,
                          allowed: true,
                        },
                        {
                          key: "temp_code" as const,
                          label: t("roomAccess.types.tempCode"),
                          Icon: Hash,
                          allowed: canUseTempCode,
                        },
                        {
                          key: "opener" as const,
                          label: t("roomAccess.types.opener"),
                          Icon: UserCheck,
                          allowed:
                            canUseOpenerOrDuty ||
                            (doorAccessState.type === "opener" &&
                              Boolean(currentOpenerId)),
                        },
                      ] as const
                    ).map(({ key, label, Icon, allowed }) => {
                      const active = selectedType === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          data-testid={`room-access-tab-${key}`}
                          onClick={() => {
                            if (!allowed) return;
                            setSelectedType(key);
                            setErrorMsg(null);
                            if (
                              key === "fingerprint" &&
                              !fingerprintText.trim()
                            ) {
                              setFingerprintText(buildFingerprintDefault());
                            }
                          }}
                          disabled={isSaving || !allowed}
                          title={
                            !allowed
                              ? isReservationEnded
                                ? t("roomAccess.duty.endedNote")
                                : t("roomAccess.tempCodeApprovedOnly")
                              : undefined
                          }
                          className={`py-1.5 px-2 rounded-lg text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition ${
                            !allowed
                              ? "text-stone-400 opacity-50 cursor-not-allowed"
                              : active
                                ? "bg-white text-amber-900 border border-stone-200 shadow-2xs cursor-pointer"
                                : "text-stone-600 hover:text-stone-900 cursor-pointer"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {!canUseTempCode && (
                    <p className="text-[10px] text-stone-500 px-1">
                      {t("roomAccess.duty.approvedOnly")}
                    </p>
                  )}
                </div>

                {/* Error banner */}
                {(errorMsg || passcodeActionError) && (
                  <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-[11px] sm:text-xs flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                    <span>{errorMsg || passcodeActionError}</span>
                  </div>
                )}

                {/* Panel A: Fingerprint */}
                {selectedType === "fingerprint" && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor={`room-access-fp-${reservation.id}`}
                        className="text-[11px] sm:text-xs font-bold text-stone-700"
                      >
                        {t("roomAccess.fingerprintLabel")}
                      </label>
                      <span className="text-[10px] font-mono text-stone-400">
                        {fingerprintText.trim().length}/300
                      </span>
                    </div>

                    <textarea
                      id={`room-access-fp-${reservation.id}`}
                      ref={fingerprintTextareaRef}
                      rows={2}
                      maxLength={300}
                      dir="auto"
                      value={fingerprintText}
                      onChange={(e) => {
                        isFingerprintDirtyRef.current = true;
                        setFingerprintText(e.target.value);
                      }}
                      disabled={isSaving}
                      className="w-full px-2.5 py-1.5 text-xs sm:text-[13px] font-medium bg-stone-50 border border-stone-300 rounded-xl text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-800/40 focus:border-amber-800 focus:bg-white transition resize-none overflow-hidden disabled:opacity-60"
                    />

                    <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                      {doorAccessState.isSet ? (
                        <button
                          type="button"
                          onClick={handleClearClick}
                          disabled={isSaving}
                          className="text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {t("roomAccess.clearAccess")}
                        </button>
                      ) : (
                        <span className="text-[10px] text-stone-400">
                          {t("roomAccess.fingerprintHint")}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={handleSaveFingerprint}
                        disabled={isSaving || !fingerprintText.trim()}
                        className={`py-2 sm:py-2.5 px-4 sm:px-5 rounded-2xl text-[11px] sm:text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer ${
                          isSaving || !fingerprintText.trim()
                            ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                            : "bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white shadow-md active:scale-[0.99]"
                        }`}
                      >
                        {savingTarget === "fingerprint" && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        )}
                        <span>
                          {savingTarget === "fingerprint"
                            ? t("roomAccess.saving")
                            : t("roomAccess.saveButton")}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Panel B: Passcode */}
                {selectedType === "passcode" && (
                  <div className="space-y-2.5">
                    {loadingPasscodes ? (
                      <div className="py-4 flex items-center justify-center gap-2 text-[11px] sm:text-xs text-stone-500">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-800" />
                        <span>{t("common.loading")}</span>
                      </div>
                    ) : passcodesLoadError ? (
                      <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-900 text-[11px] sm:text-xs flex items-center justify-between gap-2">
                        <span>{passcodesLoadError}</span>
                        <button
                          type="button"
                          onClick={() => void reloadPasscodes()}
                          className="text-[11px] font-bold underline cursor-pointer shrink-0"
                        >
                          {t("admin.doorPasscodes.retry")}
                        </button>
                      </div>
                    ) : passcodes.length === 0 ? (
                      <div className="p-3 rounded-xl bg-stone-50 border border-stone-200 text-[11px] sm:text-xs text-stone-600 text-center">
                        {t("roomAccess.noPasscodesAvailable")}
                      </div>
                    ) : !isChoosingPasscode &&
                      doorAccessState.type === "passcode" &&
                      assignedPasscode ? (
                      /* Selected passcode summary */
                      <div className="space-y-2">
                        <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-200 space-y-2">
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-6 h-6 rounded-md bg-white border border-stone-200 text-stone-700 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                {assignedPasscode.slotNumber}
                              </span>
                              <span
                                dir="ltr"
                                className="font-mono text-xs sm:text-[13px] font-bold text-stone-900 tracking-wider bg-white border border-stone-200 px-2 py-0.5 rounded-lg select-all shrink-0"
                              >
                                {assignedPasscode.code}
                              </span>
                              {assignedPasscode.isStale && <StalePill />}
                            </div>

                            <button
                              type="button"
                              onClick={() => setIsChoosingPasscode(true)}
                              disabled={isSaving}
                              className="py-1.5 px-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-[11px] font-bold border border-stone-200 transition cursor-pointer"
                            >
                              {t("roomAccess.changePasscode")}
                            </button>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex-1 min-w-[160px]">
                              <DoorPasscodeLabelInput
                                initialLabel={assignedPasscode.label}
                                onSave={(nextLabel) =>
                                  updateLabel(assignedPasscode.id, nextLabel)
                                }
                              />
                            </div>
                            <span className="text-[10px] font-semibold text-stone-500 shrink-0">
                              {t("admin.doorPasscodes.reservationsCount", {
                                count:
                                  assignedPasscode.linkedReservations.length,
                              })}
                            </span>
                          </div>
                        </div>

                        {doorAccessState.isSet && (
                          <div className="flex items-center justify-between">
                            <button
                              type="button"
                              onClick={handleClearClick}
                              disabled={isSaving}
                              className="text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              {t("roomAccess.clearAccess")}
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Passcode chooser list */
                      <div className="space-y-2">
                        {doorAccessState.type === "passcode" &&
                          assignedPasscode && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setIsChoosingPasscode(false)}
                                className="text-[11px] font-bold text-stone-600 hover:text-stone-900 hover:underline cursor-pointer"
                              >
                                {t("roomAccess.keepCurrent")}
                              </button>
                            </div>
                          )}

                        <div className="max-h-72 overflow-y-auto space-y-2 pe-0.5">
                          {sortedPasscodes.map((p) => {
                            const suggested = isPasscodeSuggested(p);
                            const isCurrent =
                              doorAccessState.type === "passcode" &&
                              access?.passcodeId === p.id;
                            const isAssigningThis =
                              savingTarget === `passcode:${p.id}`;

                            return (
                              <div
                                key={p.id}
                                className={`rounded-xl border p-2.5 space-y-2 transition ${
                                  isCurrent
                                    ? "bg-emerald-50/40 border-emerald-200"
                                    : suggested
                                      ? "bg-amber-50/40 border-amber-200"
                                      : "bg-stone-50/70 border-stone-200"
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                    <span className="w-6 h-6 rounded-md bg-white border border-stone-200 text-stone-700 font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                                      {p.slotNumber}
                                    </span>
                                    <span
                                      dir="ltr"
                                      className="font-mono text-xs sm:text-[13px] font-bold text-stone-900 tracking-wider bg-white border border-stone-200 px-2 py-0.5 rounded-lg select-all shrink-0"
                                    >
                                      {p.code}
                                    </span>
                                    {suggested && (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                                        <Sparkles className="w-2.5 h-2.5 shrink-0" />
                                        <span>{t("roomAccess.suggested")}</span>
                                      </span>
                                    )}
                                    {p.isStale && <StalePill />}
                                  </div>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <span
                                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                                        p.confirmedOnLock
                                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                          : "bg-stone-100 text-stone-500 border-stone-200"
                                      }`}
                                    >
                                      {p.confirmedOnLock ? (
                                        <Check className="w-2.5 h-2.5 shrink-0" />
                                      ) : (
                                        <Circle className="w-2.5 h-2.5 shrink-0" />
                                      )}
                                      <span>
                                        {t("admin.doorPasscodes.confirmedOnLock")}
                                      </span>
                                    </span>

                                    <button
                                      type="button"
                                      onClick={() => void handleAssignPasscode(p)}
                                      disabled={
                                        isSaving ||
                                        !p.confirmedOnLock ||
                                        isCurrent
                                      }
                                      className={`py-1.5 px-3 rounded-xl text-[11px] font-bold inline-flex items-center gap-1 transition ${
                                        isCurrent
                                          ? "bg-emerald-100 text-emerald-800 border border-emerald-200 cursor-default"
                                          : !p.confirmedOnLock || isSaving
                                            ? "bg-stone-300 text-stone-500 cursor-not-allowed shadow-none"
                                            : "bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white cursor-pointer shadow-xs"
                                      }`}
                                    >
                                      {isAssigningThis && (
                                        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                      )}
                                      <span>
                                        {isCurrent
                                          ? t("roomAccess.assigned")
                                          : t("roomAccess.assignPasscode")}
                                      </span>
                                    </button>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 flex-wrap">
                                  <div className="flex-1 min-w-[160px]">
                                    <DoorPasscodeLabelInput
                                      initialLabel={p.label}
                                      onSave={(nextLabel) =>
                                        updateLabel(p.id, nextLabel)
                                      }
                                    />
                                  </div>
                                  <span className="text-[10px] font-semibold text-stone-500 shrink-0">
                                    {t("admin.doorPasscodes.reservationsCount", {
                                      count: p.linkedReservations.length,
                                    })}
                                  </span>
                                </div>

                                {!p.confirmedOnLock && (
                                  <p className="text-[10px] text-amber-800 font-medium">
                                    {t("roomAccess.confirmOnLockFirst")}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        {doorAccessState.isSet && (
                          <div className="pt-0.5 flex justify-start">
                            <button
                              type="button"
                              onClick={handleClearClick}
                              disabled={isSaving}
                              className="text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              {t("roomAccess.clearAccess")}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Panel C: Temp code */}
                {selectedType === "temp_code" && (
                  <div className="space-y-2">
                    <label
                      htmlFor={`room-access-temp-${reservation.id}`}
                      className="block text-[11px] sm:text-xs font-bold text-stone-700"
                    >
                      {t("roomAccess.tempCodeLabel")}
                    </label>

                    {!canUseTempCode ? (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] sm:text-xs flex items-start gap-2">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                        <span>{t("roomAccess.tempCodeApprovedOnly")}</span>
                      </div>
                    ) : (
                      <>
                        <input
                          id={`room-access-temp-${reservation.id}`}
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]*"
                          maxLength={32}
                          dir="ltr"
                          value={tempCodeInput}
                          onChange={(e) =>
                            setTempCodeInput(
                              e.target.value.replace(/\D/g, "").slice(0, 32),
                            )
                          }
                          placeholder={t("roomAccess.tempCodePlaceholder")}
                          disabled={isSaving}
                          className="w-full px-2.5 py-1.5 text-xs sm:text-[13px] font-mono font-bold tracking-wider bg-stone-50 border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-800/40 focus:border-amber-800 focus:bg-white transition disabled:opacity-60"
                        />

                        <p className="text-[10px] text-stone-500 leading-relaxed">
                          {t("roomAccess.tempOnceNote")}
                        </p>

                        <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                          {doorAccessState.isSet ? (
                            <button
                              type="button"
                              onClick={handleClearClick}
                              disabled={isSaving}
                              className="text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline cursor-pointer disabled:opacity-50"
                            >
                              {t("roomAccess.clearAccess")}
                            </button>
                          ) : (
                            <span />
                          )}

                          <button
                            type="button"
                            onClick={handleSaveTempCode}
                            disabled={
                              isSaving ||
                              !/^[0-9]{1,32}$/.test(tempCodeInput.trim())
                            }
                            className={`py-2 sm:py-2.5 px-4 sm:px-5 rounded-2xl text-[11px] sm:text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer ${
                              isSaving ||
                              !/^[0-9]{1,32}$/.test(tempCodeInput.trim())
                                ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                                : "bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white shadow-md active:scale-[0.99]"
                            }`}
                          >
                            {savingTarget === "temp_code" && (
                              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                            )}
                            <span>
                              {savingTarget === "temp_code"
                                ? t("roomAccess.saving")
                                : t("roomAccess.saveButton")}
                            </span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {/* Panel D: I will open */}
                {selectedType === "opener" && (
                  <div className="space-y-2 rounded-xl bg-stone-50 border border-stone-200 p-2.5">
                    {(() => {
                      const isSomeoneOpener =
                        doorAccessState.type === "opener" &&
                        doorAccessState.isSet &&
                        Boolean(currentOpenerId);
                      const isMyOpen =
                        isSomeoneOpener &&
                        Boolean(currentStaffId) &&
                        currentOpenerId === currentStaffId;
                      const canToggleOpen = isSomeoneOpener || canUseOpenerOrDuty;

                      return (
                        <>
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <label
                              className={`inline-flex items-center gap-2 text-xs font-bold ${
                                !canToggleOpen || isSaving
                                  ? "text-stone-400 cursor-not-allowed"
                                  : "text-stone-900 cursor-pointer"
                              }`}
                            >
                              <input
                                type="checkbox"
                                data-testid="card-open-checkbox"
                                checked={isSomeoneOpener}
                                disabled={!canToggleOpen || isSaving}
                                onChange={handleOpenerCheckboxToggle}
                                className="h-4 w-4 rounded border-stone-300 text-amber-800 focus:ring-amber-800/40 accent-amber-800 cursor-pointer disabled:cursor-not-allowed"
                              />
                              <span>{t("roomAccess.duty.willOpen")}</span>
                              {savingTarget === "duty-open" && (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-800 shrink-0" />
                              )}
                            </label>

                            {isSomeoneOpener && !isMyOpen && (
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="text-[11px] font-semibold text-emerald-800">
                                  {t("roomAccess.duty.currentlyOpening", {
                                    name: currentOpenerName,
                                  })}
                                </span>
                                {canUseOpenerOrDuty && (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={handleTakeOverOpen}
                                    className="px-2.5 py-1 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                                  >
                                    {t("roomAccess.duty.takeOverOpen")}
                                  </button>
                                )}
                              </div>
                            )}

                            {isMyOpen && (
                              <span className="text-[11px] font-semibold text-emerald-700">
                                {t("roomAccess.duty.youAreOpening")}
                              </span>
                            )}
                          </div>

                          <p className="text-[10px] text-stone-500 leading-relaxed">
                            {isReservationEnded
                              ? t("roomAccess.duty.endedNote")
                              : !isApprovedOrOngoing
                                ? t("roomAccess.duty.approvedOnly")
                                : t("roomAccess.duty.openerHint")}
                          </p>
                        </>
                      );
                    })()}
                  </div>
                )}

                {/* Independent duty: I will close */}
                <div className="border-t border-stone-100 pt-2.5">
                  {(() => {
                    const isSomeoneClosing = Boolean(
                      currentCloserId && currentCloserName,
                    );
                    const isMyClose =
                      isSomeoneClosing &&
                      Boolean(currentStaffId) &&
                      currentCloserId === currentStaffId;
                    const canToggleClose = isSomeoneClosing || canUseOpenerOrDuty;

                    return (
                      <div className="rounded-xl bg-stone-50 border border-stone-200 px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
                        <label
                          className={`inline-flex items-center gap-2 text-xs font-bold ${
                            !canToggleClose || isSaving
                              ? "text-stone-400 cursor-not-allowed"
                              : "text-stone-900 cursor-pointer"
                          }`}
                        >
                          <input
                            type="checkbox"
                            data-testid="card-close-checkbox"
                            checked={isSomeoneClosing}
                            disabled={!canToggleClose || isSaving}
                            onChange={handleCloserCheckboxToggle}
                            className="h-4 w-4 rounded border-stone-300 text-amber-800 focus:ring-amber-800/40 accent-amber-800 cursor-pointer disabled:cursor-not-allowed"
                          />
                          <span>{t("roomAccess.duty.willClose")}</span>
                          {savingTarget === "duty-close" && (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-800 shrink-0" />
                          )}
                        </label>

                        {isSomeoneClosing ? (
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-semibold text-stone-700">
                              {t("roomAccess.duty.currentlyClosing", {
                                name: currentCloserName,
                              })}
                            </span>
                            {!isMyClose && canUseOpenerOrDuty && (
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={handleTakeOverClose}
                                className="px-2.5 py-1 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                              >
                                {t("roomAccess.duty.takeOverClose")}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] text-stone-500">
                            {isReservationEnded
                              ? t("roomAccess.duty.endedNote")
                              : !isApprovedOrOngoing
                                ? t("roomAccess.duty.approvedOnly")
                                : t("roomAccess.duty.nobodyClosing")}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      <AdminConfirmModal
        modal={confirmModal}
        onClose={() => setConfirmModal(null)}
      />
    </>
  );
};
