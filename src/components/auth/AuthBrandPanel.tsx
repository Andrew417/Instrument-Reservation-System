import React from "react";
import { CalendarCheck } from "lucide-react";
import { useTranslation } from "react-i18next";

export const AuthBrandPanel: React.FC = () => {
  const { t } = useTranslation();

  return (
    <aside className="glass-brand-dark relative overflow-hidden border-b border-white/15 px-4 py-3.5 text-white sm:px-6 sm:py-5 lg:flex lg:flex-col lg:justify-between lg:border-b-0 lg:border-e lg:px-8 lg:py-9">
      <img
        src="/auth-bg.png"
        alt=""
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-80"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-stone-950/50"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-24 -top-28 hidden h-80 w-80 rounded-full border border-amber-100/15 lg:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-12 -top-16 hidden h-56 w-56 rounded-full border border-amber-100/15 lg:block"
      />

      <div className="relative flex items-center gap-3 lg:items-start lg:gap-4">
        <img
          src="/logo.png"
          alt="St. Mark Musicians"
          className="h-10 w-10 shrink-0 rounded-2xl border border-white/25 bg-white object-contain p-0.5 shadow-md sm:h-11 sm:w-11"
        />
        <div className="min-w-0">
          <h1 className="text-sm font-bold tracking-tight text-white sm:text-base lg:text-lg">
            {t("auth.appName")}
          </h1>
          <p className="mt-0.5 text-[11px] leading-snug text-stone-200 sm:text-xs">
            {t("auth.appSubtitle")}
          </p>
        </div>
      </div>
    </aside>
  );
};
