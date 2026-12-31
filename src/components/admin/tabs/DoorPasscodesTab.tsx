import React, { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  KeyRound,
  Plus,
  Trash2,
  AlertTriangle,
  Check,
  ChevronRight,
  Loader2,
  Lock,
  Sparkles,
  Keyboard,
  Copy,
  Calendar,
} from "lucide-react";
import { adminFetch } from "../../../lib/auth-helpers";
import { formatDisplayDate, formatHhmmTo12Hour } from "../../../lib/date-utils";
import { getStatusColor } from "../../../lib/status-colors";
import {
  notifyDoorPasscodesChanged,
  onDoorPasscodesChanged,
} from "../../../lib/door-passcodes-sync";
import { LoadingSpinner } from "../../shared/LoadingSpinner";
import { EmptyStateCard } from "../../shared/EmptyStateCard";
import type { ConfirmModalState } from "../AdminConfirmModal";

export interface DoorPasscodeLinkedReservation {
  id: string;
  serviceName: string;
  musicianName: string;
  ownerName: string | null;
  instrumentName: string;
  status: string;
  reservationDate: string;
  startHhmm: string;
  endHhmm: string;
}

export interface DoorPasscodeItem {
  id: string;
  slotNumber: number;
  code: string;
  label: string | null;
  confirmedOnLock: boolean;
  createdAt: string;
  isStale?: boolean;
  linkedReservations?: DoorPasscodeLinkedReservation[];
}

export interface DoorPasscodesTabProps {
  sessionToken?: string | null;
  onRequestConfirm: React.Dispatch<
    React.SetStateAction<ConfirmModalState | null>
  >;
  onOpenReservationDetail?: (reservationId: string) => void;
}

const LENGTH_OPTIONS = [6, 7, 8, 9, 10, 11, 12] as const;
const MAX_SLOTS = 10;
const SLOT_NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

export const DoorPasscodesTab: React.FC<DoorPasscodesTabProps> = ({
  sessionToken,
  onRequestConfirm,
  onOpenReservationDetail,
}) => {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === "ar";

  const [passcodes, setPasscodes] = useState<DoorPasscodeItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [creationMode, setCreationMode] = useState<"generate" | "custom">(
    "generate",
  );
  const [selectedLength, setSelectedLength] = useState<number>(6);
  const [customCode, setCustomCode] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});
  const [labelStatus, setLabelStatus] = useState<
    Record<string, "saving" | "saved" | undefined>
  >({});
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [highlightedSlot, setHighlightedSlot] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedLinkedIds, setExpandedLinkedIds] = useState<
    Record<string, boolean>
  >({});

  const syncDraftsFromRows = (rows: DoorPasscodeItem[]) => {
    const next: Record<string, string> = {};
    for (const row of rows) {
      next[row.id] = row.label ?? "";
    }
    setLabelDrafts(next);
  };

  const fetchPasscodes = useCallback(
    async (silent = false) => {
      if (!silent) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await adminFetch("/door-passcodes", {}, sessionToken);
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || t("admin.doorPasscodes.loadError"));
        }
        const rows: DoorPasscodeItem[] = Array.isArray(data.passcodes)
          ? data.passcodes
          : [];
        setPasscodes(rows);
        syncDraftsFromRows(rows);
      } catch (err: any) {
        if (!silent) {
          setError(err?.message || t("admin.doorPasscodes.loadError"));
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [sessionToken, t],
  );

  useEffect(() => {
    fetchPasscodes();
  }, [fetchPasscodes]);

  useEffect(() => {
    return onDoorPasscodesChanged((source) => {
      if (source !== "tab") {
        void fetchPasscodes(true);
      }
    });
  }, [fetchPasscodes]);

  const allSlotsUsed = passcodes.length >= MAX_SLOTS;

  const handleJumpToSlot = useCallback((slotNumber: number) => {
    setHighlightedSlot(slotNumber);
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-slot="${slotNumber}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
    });
    setTimeout(() => {
      setHighlightedSlot((prev) => (prev === slotNumber ? null : prev));
    }, 1600);
  }, []);

  const insertCreatedPasscode = (created: DoorPasscodeItem) => {
    setPasscodes((prev) =>
      [...prev.filter((r) => r.id !== created.id), created].sort(
        (a, b) => a.slotNumber - b.slotNumber,
      ),
    );
    setLabelDrafts((prev) => ({
      ...prev,
      [created.id]: created.label ?? "",
    }));
  };

  const handleCopyCode = async (item: DoorPasscodeItem) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(item.code);
      } else {
        const ta = document.createElement("textarea");
        ta.value = item.code;
        ta.setAttribute("readonly", "");
        ta.className = "fixed -left-[9999px] opacity-0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopiedId(item.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 1500);
    } catch {
      // Clipboard blocked; fallback select-all stays available
    }
  };

  const handleGenerate = async () => {
    if (submitting || allSlotsUsed) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminFetch(
        "/door-passcodes",
        {
          method: "POST",
          body: JSON.stringify({ length: selectedLength }),
        },
        sessionToken,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || t("admin.doorPasscodes.generateError"));
      }
      if (data.passcode) {
        insertCreatedPasscode(data.passcode);
      } else {
        await fetchPasscodes();
      }
      notifyDoorPasscodesChanged("tab");
    } catch (err: any) {
      setError(err?.message || t("admin.doorPasscodes.generateError"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddCustom = async () => {
    if (submitting || allSlotsUsed) return;
    const trimmed = customCode.trim();
    if (!/^\d{6,12}$/.test(trimmed)) {
      setError(t("admin.doorPasscodes.invalidCustomCode"));
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await adminFetch(
        "/door-passcodes",
        {
          method: "POST",
          body: JSON.stringify({ code: trimmed }),
        },
        sessionToken,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || t("admin.doorPasscodes.createError"));
      }
      setCustomCode("");
      if (data.passcode) {
        insertCreatedPasscode(data.passcode);
      } else {
        await fetchPasscodes();
      }
      notifyDoorPasscodesChanged("tab");
    } catch (err: any) {
      setError(err?.message || t("admin.doorPasscodes.createError"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveLabel = async (item: DoorPasscodeItem) => {
    const draft = (labelDrafts[item.id] ?? "").trim();
    const current = (item.label ?? "").trim();
    if (draft === current) {
      if ((labelDrafts[item.id] ?? "") !== current) {
        setLabelDrafts((prev) => ({ ...prev, [item.id]: current }));
      }
      return;
    }

    setLabelStatus((prev) => ({ ...prev, [item.id]: "saving" }));
    setError(null);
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
      if (!res.ok || !data.success) {
        throw new Error(data.error || t("admin.doorPasscodes.updateError"));
      }
      const updated: DoorPasscodeItem = data.passcode;
      setPasscodes((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      setLabelDrafts((prev) => ({
        ...prev,
        [updated.id]: updated.label ?? "",
      }));
      setLabelStatus((prev) => ({ ...prev, [item.id]: "saved" }));
      notifyDoorPasscodesChanged("tab");
      setTimeout(() => {
        setLabelStatus((prev) =>
          prev[item.id] === "saved" ? { ...prev, [item.id]: undefined } : prev,
        );
      }, 2000);
    } catch (err: any) {
      setLabelStatus((prev) => ({ ...prev, [item.id]: undefined }));
      setError(err?.message || t("admin.doorPasscodes.updateError"));
    }
  };

  const handleToggleConfirmed = async (
    item: DoorPasscodeItem,
    nextValue: boolean,
  ) => {
    if (togglingId === item.id) return;
    setTogglingId(item.id);
    setError(null);
    setPasscodes((prev) =>
      prev.map((row) =>
        row.id === item.id ? { ...row, confirmedOnLock: nextValue } : row,
      ),
    );
    try {
      const res = await adminFetch(
        `/door-passcodes/${item.id}`,
        {
          method: "PUT",
          body: JSON.stringify({ confirmedOnLock: nextValue }),
        },
        sessionToken,
      );
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || t("admin.doorPasscodes.updateError"));
      }
      const updated: DoorPasscodeItem = data.passcode;
      setPasscodes((prev) =>
        prev.map((row) => (row.id === updated.id ? updated : row)),
      );
      notifyDoorPasscodesChanged("tab");
    } catch (err: any) {
      setPasscodes((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? { ...row, confirmedOnLock: item.confirmedOnLock }
            : row,
        ),
      );
      setError(err?.message || t("admin.doorPasscodes.updateError"));
    } finally {
      setTogglingId(null);
    }
  };

  const handleRequestDelete = (item: DoorPasscodeItem) => {
    onRequestConfirm({
      isOpen: true,
      title: t("admin.doorPasscodes.deleteConfirmTitle", {
        slot: item.slotNumber,
      }),
      description: t("admin.doorPasscodes.deleteConfirmDescription"),
      confirmLabel: t("common.delete"),
      isDestructive: true,
      onConfirm: async () => {
        setError(null);
        try {
          const res = await adminFetch(
            `/door-passcodes/${item.id}`,
            { method: "DELETE" },
            sessionToken,
          );
          const data = await res.json();
          if (!res.ok || !data.success) {
            throw new Error(data.error || t("admin.doorPasscodes.deleteError"));
          }
          setPasscodes((prev) => prev.filter((row) => row.id !== item.id));
          notifyDoorPasscodesChanged("tab");
          onRequestConfirm(null);
        } catch (err: any) {
          onRequestConfirm(null);
          setError(err?.message || t("admin.doorPasscodes.deleteError"));
        }
      },
    });
  };

  const passcodeBySlot = new Map<number, DoorPasscodeItem>(
    passcodes.map((p) => [p.slotNumber, p]),
  );
  const customLengthValid = customCode.length >= 6 && customCode.length <= 12;

  return (
    <div dir={isAr ? "rtl" : "ltr"} className="space-y-3 sm:space-y-3.5">
      {/* Header Card */}
      <div className="bg-white rounded-3xl border border-stone-200 p-3.5 sm:p-5 shadow-xs space-y-3">
        <div className="flex items-center gap-1.5 border-b border-stone-200/80 pb-2.5 min-w-0">
          <KeyRound className="w-3.5 h-3.5 text-amber-800 shrink-0" />
          <span className="text-xs font-bold text-stone-800 truncate">
            {t("admin.doorPasscodes.title")}
          </span>
        </div>

        <p className="text-[11px] sm:text-xs text-stone-500 leading-snug">
          {t("admin.doorPasscodes.subtitle")}
        </p>

        {/* Inline Mode Switch + Action Controls */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 pt-0.5 min-w-0">
          <div
            role="group"
            aria-label={t("admin.doorPasscodes.modeAria")}
            className="grid grid-cols-2 sm:inline-grid w-full sm:w-auto bg-stone-100 p-0.5 rounded-xl border border-stone-200"
          >
            <button
              id="btn-door-mode-generate"
              type="button"
              onClick={() => {
                setCreationMode("generate");
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 h-7 sm:h-8 px-3 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
                creationMode === "generate"
                  ? "bg-white text-stone-900 shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <Sparkles className="w-3 h-3 text-amber-800 shrink-0" />
              <span>{t("admin.doorPasscodes.modeGenerate")}</span>
            </button>
            <button
              id="btn-door-mode-custom"
              type="button"
              onClick={() => {
                setCreationMode("custom");
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 h-7 sm:h-8 px-3 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
                creationMode === "custom"
                  ? "bg-white text-stone-900 shadow-2xs"
                  : "text-stone-600 hover:text-stone-900"
              }`}
            >
              <Keyboard className="w-3 h-3 text-amber-800 shrink-0" />
              <span>{t("admin.doorPasscodes.modeCustom")}</span>
            </button>
          </div>

          {creationMode === "generate" ? (
            <div className="flex items-center gap-2 sm:gap-2.5 w-full sm:w-auto min-w-0">
              <div className="relative shrink-0">
                <select
                  id="door-passcode-length-select"
                  aria-label={t("admin.doorPasscodes.codeLength")}
                  value={selectedLength}
                  onChange={(e) => setSelectedLength(Number(e.target.value))}
                  disabled={submitting || allSlotsUsed}
                  className="appearance-none h-8 sm:h-9 px-3 pr-8 rtl:pr-3 rtl:pl-8 text-xs font-medium bg-stone-50 border border-stone-200 rounded-xl text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-600/20 focus:border-amber-600 transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {LENGTH_OPTIONS.map((len) => (
                    <option key={len} value={len}>
                      {t("admin.doorPasscodes.digitsOption", { count: len })}
                    </option>
                  ))}
                </select>
                <ChevronRight className="w-3 h-3 text-stone-500 pointer-events-none absolute top-1/2 -translate-y-1/2 right-2.5 rtl:right-auto rtl:left-2.5 rotate-90 rtl:-rotate-90" />
              </div>

              <button
                id="btn-generate-door-passcode"
                type="button"
                onClick={handleGenerate}
                disabled={submitting || allSlotsUsed}
                className={`inline-flex items-center justify-center gap-1.5 h-8 sm:h-9 px-4 rounded-xl text-xs font-bold transition flex-1 sm:flex-none min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30 ${
                  submitting || allSlotsUsed
                    ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                    : "bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white shadow-xs active:scale-[0.99] cursor-pointer"
                }`}
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {submitting
                    ? t("admin.doorPasscodes.generating")
                    : t("admin.doorPasscodes.generateButton")}
                </span>
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddCustom();
              }}
              className="flex items-center gap-2 sm:gap-2.5 w-full sm:flex-1 sm:max-w-sm min-w-0"
            >
              <div className="relative flex-1 min-w-0">
                <input
                  id="input-custom-door-passcode"
                  type="text"
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={12}
                  disabled={submitting || allSlotsUsed}
                  value={customCode}
                  aria-label={t("admin.doorPasscodes.customCodeAria")}
                  placeholder={t("admin.doorPasscodes.customCodePlaceholder")}
                  onChange={(e) => {
                    const digitsOnly = e.target.value
                      .replace(/\D/g, "")
                      .slice(0, 12);
                    setCustomCode(digitsOnly);
                    if (error) setError(null);
                  }}
                  className="w-full min-w-0 font-mono tracking-wider [unicode-bidi:isolate] px-3 pr-11 py-1.5 text-xs sm:text-[13px] font-medium bg-stone-50 border border-stone-300 rounded-xl text-stone-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-800/40 focus:border-amber-800 transition disabled:opacity-60 disabled:cursor-not-allowed"
                />
                {customCode.length > 0 && (
                  <span
                    dir="ltr"
                    className={`absolute top-1/2 -translate-y-1/2 right-2 text-[10px] font-bold px-1.5 py-0.5 rounded-full pointer-events-none ${
                      customLengthValid
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-stone-200/80 text-stone-500"
                    }`}
                  >
                    {customCode.length}
                  </span>
                )}
              </div>

              <button
                id="btn-add-custom-door-passcode"
                type="submit"
                disabled={
                  submitting || allSlotsUsed || customCode.trim().length === 0
                }
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 sm:px-5 rounded-2xl text-[11px] sm:text-xs font-bold transition shrink-0 ${
                  submitting || allSlotsUsed || customCode.trim().length === 0
                    ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                    : "bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white shadow-sm active:scale-[0.99] cursor-pointer"
                }`}
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {submitting
                    ? t("admin.doorPasscodes.addingCode")
                    : t("admin.doorPasscodes.addCodeButton")}
                </span>
              </button>
            </form>
          )}
        </div>

        {allSlotsUsed && (
          <div
            id="door-passcodes-all-used-notice"
            className="text-[11px] sm:text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 font-medium"
          >
            {t("admin.doorPasscodes.allSlotsUsed")}
          </div>
        )}
      </div>

      {/* Slim 10-Dash Visual Counter Strip */}
      <div
        id="door-passcodes-slot-strip"
        role="region"
        aria-label={t("admin.doorPasscodes.slotStripAria")}
        className="grid grid-cols-10 gap-1.5 px-1"
      >
        {SLOT_NUMBERS.map((num) => {
          const existing = passcodeBySlot.get(num);
          if (!existing) {
            return (
              <div
                key={num}
                title={t("admin.doorPasscodes.stripAvailable", { slot: num })}
                className="py-1 flex items-center"
              >
                <span className="block w-full h-1.5 sm:h-2 rounded-full bg-stone-200 transition-colors" />
              </div>
            );
          }

          const isHighlighted = highlightedSlot === num;
          return (
            <button
              key={num}
              type="button"
              onClick={() => handleJumpToSlot(num)}
              title={
                existing.confirmedOnLock
                  ? t("admin.doorPasscodes.stripConfirmed", { slot: num })
                  : t("admin.doorPasscodes.stripCreated", { slot: num })
              }
              aria-label={
                existing.confirmedOnLock
                  ? t("admin.doorPasscodes.stripConfirmed", { slot: num })
                  : t("admin.doorPasscodes.stripCreated", { slot: num })
              }
              className="py-1 flex items-center cursor-pointer group focus:outline-none"
            >
              <span
                className={`block w-full h-1.5 sm:h-2 rounded-full transition-all ${
                  existing.confirmedOnLock
                    ? "bg-emerald-600 group-hover:bg-emerald-700"
                    : "bg-amber-800 group-hover:bg-amber-900"
                } ${
                  isHighlighted
                    ? "scale-y-125 ring-2 ring-amber-800/35 ring-offset-1"
                    : ""
                }`}
              />
            </button>
          );
        })}
      </div>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 text-red-900 rounded-2xl p-3 text-[11px] sm:text-xs font-semibold flex items-center gap-2 shadow-2xs"
        >
          <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
          <span className="min-w-0 break-words">{error}</span>
        </div>
      )}

      {/* Inline Single-Row Passcode List */}
      {loading ? (
        <div className="bg-white rounded-3xl border border-stone-200 p-6 shadow-xs flex justify-center">
          <LoadingSpinner />
        </div>
      ) : passcodes.length === 0 ? (
        <EmptyStateCard
          title={t("admin.doorPasscodes.emptyTitle")}
          description={t("admin.doorPasscodes.emptyDescription")}
        />
      ) : (
        <div className="bg-white rounded-3xl border border-stone-200 shadow-xs divide-y divide-stone-200/70 overflow-hidden">
          {passcodes.map((item) => {
            const status = labelStatus[item.id];
            const isToggling = togglingId === item.id;
            const isHighlighted = highlightedSlot === item.slotNumber;
            const isCopied = copiedId === item.id;
            const linkedReservations = Array.isArray(item.linkedReservations)
              ? item.linkedReservations
              : [];
            const isLinkedExpanded = Boolean(expandedLinkedIds[item.id]);
            const visibleLinked = isLinkedExpanded
              ? linkedReservations
              : linkedReservations.slice(0, 3);
            const hiddenLinkedCount =
              linkedReservations.length - visibleLinked.length;

            return (
              <div
                key={item.id}
                data-slot={item.slotNumber}
                className={`px-2.5 sm:px-3.5 py-2.5 sm:py-3 space-y-2 transition ${
                  isHighlighted ? "bg-amber-50/70" : "hover:bg-stone-50/70"
                }`}
              >
                <div className="flex items-center gap-2 sm:gap-3 flex-nowrap">
                  {/* 1. Number Only */}
                  <span
                    aria-label={t("admin.doorPasscodes.numberAria", {
                      slot: item.slotNumber,
                    })}
                    className="w-7 h-7 sm:w-8 sm:h-8 rounded-full text-[11px] sm:text-xs font-bold bg-amber-50 text-amber-900 border border-amber-200 inline-flex items-center justify-center shrink-0 select-none"
                  >
                    {item.slotNumber}
                  </span>

                  {/* 2. One-Tap Copyable Code (always LTR monospace) */}
                  <button
                    type="button"
                    onClick={() => handleCopyCode(item)}
                    aria-label={t("admin.doorPasscodes.copyCode", {
                      code: item.code,
                    })}
                    title={
                      isCopied
                        ? t("admin.doorPasscodes.copiedCode")
                        : t("admin.doorPasscodes.copyCode", { code: item.code })
                    }
                    className={`group inline-flex items-center justify-center gap-1.5 font-mono text-xs sm:text-[13px] font-bold sm:tracking-wider rounded-lg border px-2 sm:px-3 py-1.5 sm:min-w-[124px] transition cursor-pointer shrink-0 active:scale-[0.98] ${
                      isCopied
                        ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                        : "bg-stone-50 border-stone-200 text-stone-900 hover:bg-stone-100 hover:border-stone-300"
                    }`}
                  >
                    <span dir="ltr" className="[unicode-bidi:isolate] select-all">
                      {item.code}
                    </span>
                    {isCopied ? (
                      <Check
                        className="w-3 h-3 text-emerald-700 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy
                        className="w-3 h-3 text-stone-400 group-hover:text-stone-600 hidden sm:inline-block shrink-0"
                        aria-hidden="true"
                      />
                    )}
                  </button>

                  {/* 3. Inline Name Label */}
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      maxLength={80}
                      value={labelDrafts[item.id] ?? ""}
                      aria-label={t("admin.doorPasscodes.labelAria", {
                        slot: item.slotNumber,
                      })}
                      placeholder={t("admin.doorPasscodes.labelPlaceholder")}
                      onChange={(e) =>
                        setLabelDrafts((prev) => ({
                          ...prev,
                          [item.id]: e.target.value,
                        }))
                      }
                      onBlur={() => handleSaveLabel(item)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.currentTarget.blur();
                        }
                      }}
                      className="w-full min-w-0 px-2.5 sm:px-3 py-1.5 pr-7 rtl:pr-2.5 rtl:pl-7 text-xs sm:text-[13px] font-medium bg-stone-50 border border-stone-300 rounded-xl text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-800/40 focus:border-amber-800 transition"
                    />
                    {status && (
                      <span
                        aria-live="polite"
                        title={
                          status === "saving"
                            ? t("admin.doorPasscodes.savingLabel")
                            : t("admin.doorPasscodes.savedLabel")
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

                  {/* 4. Confirmed on lock (tap to toggle) */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={item.confirmedOnLock}
                    disabled={isToggling}
                    onClick={() =>
                      handleToggleConfirmed(item, !item.confirmedOnLock)
                    }
                    aria-label={t("admin.doorPasscodes.confirmedAria", {
                      slot: item.slotNumber,
                    })}
                    title={t("admin.doorPasscodes.confirmedOnLock")}
                    className={`h-8 w-8 sm:w-auto sm:h-auto sm:px-3 sm:py-1.5 sm:gap-2 rounded-lg sm:rounded-xl border inline-flex items-center justify-center transition-colors shrink-0 active:scale-[0.98] disabled:cursor-not-allowed text-[11px] sm:text-xs font-bold select-none ${
                      isToggling ? "opacity-70" : "cursor-pointer"
                    } ${
                      item.confirmedOnLock
                        ? "bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100"
                        : "bg-stone-50 border-stone-200 text-stone-400 hover:bg-stone-100 hover:text-stone-600"
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline whitespace-nowrap">
                      {t("admin.doorPasscodes.confirmedOnLock")}
                    </span>
                  </button>

                  {/* 5. Delete */}
                  <button
                    type="button"
                    onClick={() => handleRequestDelete(item)}
                    aria-label={t("admin.doorPasscodes.deleteButton")}
                    title={t("admin.doorPasscodes.deleteButton")}
                    className="w-8 h-8 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 inline-flex items-center justify-center transition cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Linked Reservations Strip */}
                <div
                  data-linked-reservations-slot={item.slotNumber}
                  className="pl-9 rtl:pl-0 rtl:pr-9 sm:pl-11 sm:rtl:pr-11 flex flex-wrap items-center gap-1.5 min-w-0"
                >
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold text-stone-400 shrink-0">
                    <Calendar className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {t("admin.doorPasscodes.linkedReservationsLabel")}:
                    </span>
                  </span>

                  {linkedReservations.length === 0 ? (
                    <span className="text-[11px] text-stone-400">
                      {t("admin.doorPasscodes.noLinkedReservations")}
                    </span>
                  ) : (
                    <>
                      {visibleLinked.map((lr) => {
                        const dateLabel = lr.reservationDate
                          ? formatDisplayDate(lr.reservationDate)
                          : "";
                        const timeLabel = lr.startHhmm
                          ? formatHhmmTo12Hour(lr.startHhmm)
                          : "";
                        const personLabel = lr.ownerName || lr.musicianName;
                        const statusText = t(
                          `reservationDetail.${lr.status === "auto_rejected" ? "rejected" : lr.status}`,
                          { defaultValue: lr.status },
                        );
                        const chipContent = (
                          <>
                            <span className="font-semibold text-stone-800 truncate max-w-[140px]">
                              {personLabel}
                            </span>
                            <span className="text-stone-400">·</span>
                            <span className="text-stone-600 whitespace-nowrap">
                              {dateLabel}
                              {timeLabel ? ` ${timeLabel}` : ""}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold uppercase whitespace-nowrap ${getStatusColor(lr.status)}`}
                            >
                              {statusText}
                            </span>
                          </>
                        );

                        return onOpenReservationDetail ? (
                          <button
                            key={lr.id}
                            type="button"
                            onClick={() => onOpenReservationDetail(lr.id)}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-stone-50 hover:bg-amber-50 border border-stone-200 hover:border-amber-300 text-[11px] transition cursor-pointer max-w-full min-w-0"
                            title={`${lr.instrumentName} — ${lr.serviceName}`}
                          >
                            {chipContent}
                          </button>
                        ) : (
                          <span
                            key={lr.id}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-stone-50 border border-stone-200 text-[11px] max-w-full min-w-0"
                            title={`${lr.instrumentName} — ${lr.serviceName}`}
                          >
                            {chipContent}
                          </span>
                        );
                      })}

                      {hiddenLinkedCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLinkedIds((prev) => ({
                              ...prev,
                              [item.id]: true,
                            }))
                          }
                          className="text-[10px] font-bold text-amber-800 hover:underline px-1.5 py-0.5 cursor-pointer"
                        >
                          {t("admin.doorPasscodes.showMoreLinked", {
                            count: hiddenLinkedCount,
                          })}
                        </button>
                      )}

                      {isLinkedExpanded && linkedReservations.length > 3 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLinkedIds((prev) => ({
                              ...prev,
                              [item.id]: false,
                            }))
                          }
                          className="text-[10px] font-bold text-stone-500 hover:underline px-1.5 py-0.5 cursor-pointer"
                        >
                          {t("admin.doorPasscodes.showLessLinked")}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
