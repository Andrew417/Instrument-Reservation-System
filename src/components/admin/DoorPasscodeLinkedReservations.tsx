import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  formatReservationDate,
  formatReservationTimeRange,
} from "../../lib/date-utils";
import { ReservationStatusBadge } from "../shared/ReservationStatusBadge";
import type { LinkedReservation } from "../../lib/door-passcode";

const INITIAL_VISIBLE_COUNT = 5;

export interface DoorPasscodeLinkedReservationsProps {
  reservations: LinkedReservation[];
  onOpenReservationDetail?: (reservationId: string) => void;
}

export const DoorPasscodeLinkedReservations: React.FC<
  DoorPasscodeLinkedReservationsProps
> = ({ reservations, onOpenReservationDetail }) => {
  const { t } = useTranslation();
  const [showAll, setShowAll] = useState<boolean>(false);

  if (reservations.length === 0) {
    return (
      <p className="text-[10px] text-stone-400">
        {t("admin.doorPasscodes.noReservations")}
      </p>
    );
  }

  const visibleReservations = showAll
    ? reservations
    : reservations.slice(0, INITIAL_VISIBLE_COUNT);
  const hasMore = reservations.length > INITIAL_VISIBLE_COUNT;

  return (
    <div className="space-y-2">
      <div className="text-[11px] sm:text-xs font-bold text-stone-700">
        {t("admin.doorPasscodes.reservationsCount", {
          count: reservations.length,
        })}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
        {visibleReservations.map((res) => {
          const personName = (res.musicianName || res.userName || "").trim();
          return (
            <button
              key={res.id}
              type="button"
              onClick={() => onOpenReservationDetail?.(res.id)}
              disabled={!onOpenReservationDetail}
              className="w-full flex items-center justify-between gap-2 p-2 rounded-xl border border-stone-200 bg-stone-50/50 hover:border-amber-400 hover:bg-amber-50/40 transition text-start cursor-pointer disabled:cursor-default disabled:hover:border-stone-200 disabled:hover:bg-stone-50/50"
            >
              <div className="min-w-0 flex flex-col">
                {personName && (
                  <span className="text-[11px] sm:text-xs font-bold text-stone-900 truncate">
                    {personName}
                  </span>
                )}
                <span
                  className={
                    personName
                      ? "text-[10px] sm:text-[11px] font-semibold text-stone-700 truncate"
                      : "text-[11px] sm:text-xs font-bold text-stone-900 truncate"
                  }
                >
                  {formatReservationDate(res.startTime)}
                </span>
                <span className="text-[10px] text-stone-500 truncate">
                  {formatReservationTimeRange(res.startTime, res.endTime)}
                </span>
              </div>
              <ReservationStatusBadge status={res.status} size="sm" />
            </button>
          );
        })}
      </div>

      {hasMore && (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          className="text-[11px] font-bold text-amber-800 hover:text-amber-900 transition cursor-pointer"
        >
          {showAll
            ? t("common.collapse")
            : t("admin.doorPasscodes.showAll", { count: reservations.length })}
        </button>
      )}
    </div>
  );
};
