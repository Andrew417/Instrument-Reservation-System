import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Circle, Trash2 } from "lucide-react";
import { StalePill } from "../shared/StalePill";
import { DoorPasscodeLabelInput } from "./DoorPasscodeLabelInput";
import { DoorPasscodeLinkedReservations } from "./DoorPasscodeLinkedReservations";
import type { DoorPasscode } from "../../lib/door-passcode";

export interface DoorPasscodeRowProps {
  passcode: DoorPasscode;
  onUpdateLabel: (id: string, label: string) => Promise<boolean>;
  onUpdateConfirmed: (id: string, confirmedOnLock: boolean) => Promise<boolean>;
  onRequestDelete: (passcode: DoorPasscode) => void;
  onOpenReservationDetail?: (reservationId: string) => void;
}

export const DoorPasscodeRow: React.FC<DoorPasscodeRowProps> = ({
  passcode,
  onUpdateLabel,
  onUpdateConfirmed,
  onRequestDelete,
  onOpenReservationDetail,
}) => {
  const { t } = useTranslation();
  const [isUpdatingConfirmed, setIsUpdatingConfirmed] = useState<boolean>(false);

  const handleToggleConfirmed = async () => {
    if (isUpdatingConfirmed) return;
    setIsUpdatingConfirmed(true);
    try {
      await onUpdateConfirmed(passcode.id, !passcode.confirmedOnLock);
    } finally {
      setIsUpdatingConfirmed(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-stone-200 p-3 sm:p-3.5 shadow-2xs space-y-2.5 hover:border-stone-300 transition">
      {/* Main row: slot + code + label input side-by-side; actions inline on desktop, below on mobile */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2 md:gap-3">
        {/* Slot + Code + Label directly beside code */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 min-w-0 flex-1">
          <span className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-stone-100 border border-stone-200/80 text-stone-700 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
            {passcode.slotNumber}
          </span>

          <span
            dir="ltr"
            className="h-7 sm:h-8 inline-flex items-center px-2 sm:px-2.5 rounded-lg bg-stone-50 border border-stone-200 font-mono text-sm sm:text-base font-bold text-stone-900 tracking-wider sm:tracking-widest tabular-nums select-all shrink-0"
          >
            {passcode.code}
          </span>

          <div className="flex-1 min-w-[140px] md:max-w-xs lg:max-w-sm">
            <DoorPasscodeLabelInput
              initialLabel={passcode.label}
              onSave={(nextLabel) => onUpdateLabel(passcode.id, nextLabel)}
            />
          </div>
        </div>

        {/* Status & Actions */}
        <div className="flex items-center justify-between md:justify-end gap-1.5 sm:gap-2 shrink-0">
          {passcode.isStale && <StalePill />}

          <div className="flex items-center gap-1.5 ms-auto md:ms-0">
            <button
              type="button"
              onClick={handleToggleConfirmed}
              disabled={isUpdatingConfirmed}
              aria-pressed={passcode.confirmedOnLock}
              className={`h-7 inline-flex items-center gap-1 border text-[10px] font-bold rounded-full px-2.5 transition cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                passcode.confirmedOnLock
                  ? "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                  : "bg-stone-50 text-stone-600 border-stone-200 hover:bg-stone-100"
              }`}
            >
              {passcode.confirmedOnLock ? (
                <Check className="w-3 h-3 shrink-0" />
              ) : (
                <Circle className="w-3 h-3 shrink-0" />
              )}
              <span>{t("admin.doorPasscodes.confirmedOnLock")}</span>
            </button>

            <button
              type="button"
              onClick={() => onRequestDelete(passcode)}
              aria-label={t("admin.doorPasscodes.deleteTitle")}
              title={t("admin.doorPasscodes.deleteTitle")}
              className="w-7 h-7 rounded-lg bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 active:scale-[0.98] flex items-center justify-center transition cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Linked reservations */}
      <div className="border-t border-stone-100 pt-2">
        <DoorPasscodeLinkedReservations
          reservations={passcode.linkedReservations}
          onOpenReservationDetail={onOpenReservationDetail}
        />
      </div>
    </div>
  );
};
