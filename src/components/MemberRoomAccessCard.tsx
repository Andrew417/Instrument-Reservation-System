import React from "react";
import { useTranslation } from "react-i18next";
import { Clock, DoorOpen, Fingerprint, Hash, KeyRound } from "lucide-react";
import {
  shouldHideMemberDoorAccess,
  type MemberDoorAccessDetail,
} from "../lib/door-access";

export interface MemberRoomAccessCardProps {
  reservation: {
    status?: string | null;
    doorAccess?: MemberDoorAccessDetail | null;
    doorAccessState?: "ready" | "preparing" | string | null;
  } | null;
}

export const MemberRoomAccessCard: React.FC<MemberRoomAccessCardProps> = ({
  reservation,
}) => {
  const { t } = useTranslation();

  if (!reservation) return null;

  const status = reservation.status ?? "";
  if (shouldHideMemberDoorAccess(status)) {
    return null;
  }

  const access = reservation.doorAccess ?? null;

  if (access?.type === "fingerprint" && access.message?.trim()) {
    return (
      <div
        data-testid="member-door-access-card"
        className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 sm:p-3.5 space-y-2 text-start"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center justify-center shrink-0">
            <Fingerprint className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
              {t("roomAccess.member.title")}
            </div>
            <div className="text-xs sm:text-[13px] font-bold text-stone-900 leading-tight">
              {t("roomAccess.member.fingerprintTitle")}
            </div>
          </div>
        </div>

        <p
          dir="auto"
          className="text-xs sm:text-[13px] text-stone-800 bg-white/90 border border-emerald-200/80 rounded-xl px-3 py-2 leading-relaxed whitespace-pre-wrap break-words"
        >
          {access.message.trim()}
        </p>
      </div>
    );
  }

  if (access?.type === "passcode" && access.code?.trim()) {
    return (
      <div
        data-testid="member-door-access-card"
        className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 sm:p-3.5 space-y-2.5 text-start"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-amber-100 text-amber-900 border border-amber-200 flex items-center justify-center shrink-0">
              <KeyRound className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">
                {t("roomAccess.member.title")}
              </div>
              <div className="text-xs sm:text-[13px] font-bold text-stone-900 leading-tight">
                {t("roomAccess.member.passcodeTitle")}
              </div>
            </div>
          </div>

          <span
            dir="ltr"
            data-testid="member-door-access-code"
            className="font-mono text-base sm:text-lg font-extrabold tracking-widest text-stone-900 bg-white border border-amber-300 px-3 py-1 rounded-xl shadow-2xs select-all shrink-0"
          >
            {access.code.trim()}
          </span>
        </div>

        <p className="text-[11px] sm:text-xs text-amber-950/90 font-medium leading-relaxed flex items-start gap-1.5">
          <Clock className="w-3.5 h-3.5 text-amber-800 shrink-0 mt-0.5" />
          <span>{t("roomAccess.member.passcodeWindowNote")}</span>
        </p>
      </div>
    );
  }

  if (access?.type === "temp_code" && access.tempCode?.trim()) {
    return (
      <div
        data-testid="member-door-access-card"
        className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 sm:p-3.5 space-y-2.5 text-start"
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-xl bg-amber-100 text-amber-900 border border-amber-200 flex items-center justify-center shrink-0">
              <Hash className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[10px] font-bold uppercase tracking-wide text-amber-800">
                {t("roomAccess.member.title")}
              </div>
              <div className="text-xs sm:text-[13px] font-bold text-stone-900 leading-tight">
                {t("roomAccess.member.tempCodeTitle")}
              </div>
            </div>
          </div>

          <span
            dir="ltr"
            data-testid="member-door-access-temp-code"
            className="font-mono text-base sm:text-lg font-extrabold tracking-widest text-stone-900 bg-white border border-amber-300 px-3 py-1 rounded-xl shadow-2xs select-all shrink-0"
          >
            {access.tempCode.trim()}
          </span>
        </div>

        <p className="text-[11px] sm:text-xs text-amber-950/90 font-medium leading-relaxed flex items-start gap-1.5">
          <Clock className="w-3.5 h-3.5 text-amber-800 shrink-0 mt-0.5" />
          <span>{t("roomAccess.member.tempCodeOnceNote")}</span>
        </p>
      </div>
    );
  }

  if (access?.type === "opener" && access.openerName?.trim()) {
    return (
      <div
        data-testid="member-door-access-card"
        className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 sm:p-3.5 space-y-2 text-start"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center justify-center shrink-0">
            <DoorOpen className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wide text-emerald-800">
              {t("roomAccess.member.title")}
            </div>
            <div className="text-xs sm:text-[13px] font-bold text-stone-900 leading-tight">
              {t("roomAccess.member.openerTitle")}
            </div>
          </div>
        </div>

        <p
          dir="auto"
          data-testid="member-door-access-opener"
          className="text-xs sm:text-[13px] font-semibold text-stone-800 bg-white/90 border border-emerald-200/80 rounded-xl px-3 py-2 leading-relaxed"
        >
          {t("roomAccess.member.openerNotice", {
            name: access.openerName.trim(),
          })}
        </p>
      </div>
    );
  }

  const isPreparing =
    reservation.doorAccessState === "preparing" ||
    status === "approved" ||
    status === "ongoing";

  if (isPreparing) {
    return (
      <div
        data-testid="member-door-access-card"
        className="rounded-2xl border border-stone-200 bg-stone-50 p-3 sm:p-3.5 flex items-start gap-2.5 text-start"
      >
        <div className="w-7 h-7 rounded-xl bg-white border border-stone-200 text-amber-800 flex items-center justify-center shrink-0 mt-0.5">
          <DoorOpen className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs sm:text-[13px] font-bold text-stone-900 leading-tight">
            {t("roomAccess.member.preparingTitle")}
          </div>
          <p className="text-[11px] sm:text-xs text-stone-600 leading-relaxed">
            {t("roomAccess.member.preparingDesc")}
          </p>
        </div>
      </div>
    );
  }

  return null;
};
