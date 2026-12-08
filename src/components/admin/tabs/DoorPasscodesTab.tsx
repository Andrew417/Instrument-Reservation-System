import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Plus, AlertTriangle, X } from "lucide-react";
import { useDoorPasscodes } from "../useDoorPasscodes";
import { DoorPasscodeRow } from "../DoorPasscodeRow";
import { LoadingSpinner } from "../../shared/LoadingSpinner";
import { EmptyStateCard } from "../../shared/EmptyStateCard";
import type { ConfirmModalState } from "../AdminConfirmModal";
import type { DoorPasscode } from "../../../lib/door-passcode";

export interface DoorPasscodesTabProps {
  onOpenReservationDetail?: (reservationId: string) => void;
  onRequestConfirm: (modal: ConfirmModalState | null) => void;
}

export const DoorPasscodesTab: React.FC<DoorPasscodesTabProps> = ({
  onOpenReservationDetail,
  onRequestConfirm,
}) => {
  const { t } = useTranslation();
  const [codeLength, setCodeLength] = useState<number>(6);
  const {
    passcodes,
    isLoading,
    isGenerating,
    error,
    actionError,
    clearActionError,
    reload,
    generate,
    updateLabel,
    updateConfirmed,
    remove,
    usedCount,
    isFull,
  } = useDoorPasscodes();

  const handleRequestDelete = (passcode: DoorPasscode) => {
    onRequestConfirm({
      isOpen: true,
      title: t("admin.doorPasscodes.deleteTitle"),
      description: t("admin.doorPasscodes.deleteBody"),
      confirmLabel: t("admin.doorPasscodes.deleteConfirm"),
      isDestructive: true,
      onConfirm: async () => {
        const ok = await remove(passcode.id);
        if (ok) {
          onRequestConfirm(null);
        } else {
          onRequestConfirm(null);
        }
      },
    });
  };

  return (
    <div className="w-full space-y-2.5 sm:space-y-3 pb-[calc(3.5rem+env(safe-area-inset-bottom,0px))] lg:pb-2">
      {/* Header Section Card */}
      <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-3.5 shadow-2xs space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-50 border border-amber-200/70 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4 text-amber-800" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-[13px] font-bold text-stone-900 truncate">
                {t("admin.doorPasscodes.title")}
              </h2>
              <p className="text-[10px] sm:text-[11px] text-stone-500 font-medium">
                {t("admin.doorPasscodes.usedCount", { count: usedCount })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ms-auto">
            <label htmlFor="door-passcode-length" className="sr-only">
              {t("admin.doorPasscodes.codeLengthLabel")}
            </label>
            <select
              id="door-passcode-length"
              value={codeLength}
              onChange={(e) => setCodeLength(Number(e.target.value))}
              disabled={isFull || isGenerating}
              aria-label={t("admin.doorPasscodes.codeLengthLabel")}
              className="h-9 sm:h-10 px-2.5 rounded-xl border border-stone-200 bg-stone-50 text-stone-800 text-[11px] sm:text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:opacity-50 cursor-pointer"
            >
              {[6, 7, 8, 9, 10, 11, 12].map((len) => (
                <option key={len} value={len}>
                  {t("admin.doorPasscodes.digitsOption", { count: len })}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void generate(codeLength)}
              disabled={isFull || isGenerating}
              className={`text-[11px] sm:text-xs font-bold py-2 sm:py-2.5 px-3.5 sm:px-5 rounded-2xl transition inline-flex items-center gap-1.5 shrink-0 ${
                isFull || isGenerating
                  ? "bg-stone-300 cursor-not-allowed text-stone-500 shadow-none"
                  : "bg-amber-800 hover:bg-amber-900 active:bg-amber-950 text-white shadow-md active:scale-[0.99] cursor-pointer"
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t("admin.doorPasscodes.generate")}</span>
            </button>
          </div>
        </div>

        {/* 10-slot capacity indicator */}
        <div className="grid grid-cols-10 gap-1" aria-hidden="true">
          {Array.from({ length: 10 }, (_, idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-colors ${
                idx < usedCount ? "bg-amber-800" : "bg-stone-200"
              }`}
            />
          ))}
        </div>

        {isFull && (
          <p className="text-[10px] text-stone-500 font-medium">
            {t("admin.doorPasscodes.allSlotsUsed")}
          </p>
        )}
      </div>

      {/* Load error banner */}
      {error && (
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-3 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void reload()}
            className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100 text-[11px] font-bold transition cursor-pointer"
          >
            {t("admin.doorPasscodes.retry")}
          </button>
        </div>
      )}

      {/* Mutation / generate error banner */}
      {actionError && (
        <div className="bg-red-50 border border-red-200 text-red-900 rounded-xl p-3 text-xs font-semibold flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-3.5 h-3.5 text-red-700 shrink-0" />
            <span className="truncate">{actionError}</span>
          </div>
          <button
            type="button"
            onClick={clearActionError}
            aria-label={t("common.dismiss")}
            className="shrink-0 p-1 rounded-lg text-red-700 hover:bg-red-100 transition cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Body states */}
      {isLoading ? (
        <LoadingSpinner centered label={t("common.loading")} />
      ) : !error && passcodes.length === 0 ? (
        <EmptyStateCard
          dashed
          icon={<KeyRound className="w-6 h-6" />}
          title={t("admin.doorPasscodes.noPasscodes")}
        />
      ) : (
        <div className="space-y-2.5 sm:space-y-3">
          {passcodes.map((passcode) => (
            <DoorPasscodeRow
              key={passcode.id}
              passcode={passcode}
              onUpdateLabel={updateLabel}
              onUpdateConfirmed={updateConfirmed}
              onRequestDelete={handleRequestDelete}
              onOpenReservationDetail={onOpenReservationDetail}
            />
          ))}
        </div>
      )}
    </div>
  );
};
