import React from "react";
import { useTranslation } from "react-i18next";

export const AuthBrandPanel: React.FC = () => {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === "ar";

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
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-stone-950/80 via-stone-950/45 to-stone-950/40"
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

      <figure className="relative mt-3.5 border-t border-white/15 pt-3 lg:mt-10 lg:border-t-0 lg:pt-0">
        <blockquote
          className={`border-s-2 border-amber-300/80 ps-3.5 text-xs leading-relaxed text-stone-50/95 drop-shadow-sm sm:text-[13px] lg:text-[15px] lg:leading-7 ${
            isAr ? "font-medium" : "italic"
          }`}
        >
          “{t("auth.bibleVerse")}”
        </blockquote>
        <figcaption className="mt-2 ps-3.5 text-[11px] font-semibold tracking-wide text-amber-200/95 sm:text-xs">
          — {t("auth.bibleVerseRef")}
        </figcaption>
      </figure>
    </aside>
  );
};
