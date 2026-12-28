import React from "react";
import { CalendarCheck, Music2 } from "lucide-react";
import { useTranslation } from "react-i18next";

export const AuthBrandPanel: React.FC = () => {
  const { t } = useTranslation();

  return (
    <aside className="relative overflow-hidden bg-stone-900 px-4 py-3.5 text-white sm:px-6 sm:py-5 lg:flex lg:flex-col lg:justify-between lg:px-8 lg:py-9">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-24 -top-28 hidden h-80 w-80 rounded-full border border-amber-100/10 lg:block"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -end-12 -top-16 hidden h-56 w-56 rounded-full border border-amber-100/10 lg:block"
      />

      <div className="relative flex items-center gap-3 lg:items-start lg:gap-4">
        <img
          src="/logo.png"
          alt=""
          aria-hidden="true"
          className="h-10 w-10 shrink-0 rounded-2xl border border-white/15 object-cover shadow-md sm:h-11 sm:w-11"
        />
        <div className="min-w-0">
          <h1 className="text-sm font-bold tracking-tight text-white sm:text-base lg:text-lg">
            {t("auth.appName")}
          </h1>
          <p className="mt-0.5 text-[11px] leading-snug text-stone-300 sm:text-xs">
            {t("auth.appSubtitle")}
          </p>
        </div>
      </div>

      <div className="relative mt-7 hidden lg:block">
        <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-300/25 bg-amber-400/10 text-amber-200">
          <Music2 className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="max-w-sm text-[13px] leading-6 text-stone-300">
          {t("auth.appSubtitle")}
        </p>
      </div>

      <div className="relative mt-4 hidden items-center gap-2 text-[11px] font-medium text-stone-300 lg:flex">
        <CalendarCheck
          className="h-4 w-4 text-amber-300"
          aria-hidden="true"
        />
        <span>{t("auth.securityFooter")}</span>
      </div>
    </aside>
  );
};
