import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Phone, UserRound } from "lucide-react";
import { AuthTextField } from "./AuthTextField";

interface GoogleProfileCompletionFormProps {
  email: string;
  name: string;
  phoneNumber: string;
  submitting: boolean;
  onNameChange: (value: string) => void;
  onPhoneNumberChange: (value: string) => void;
  onSubmit: (event: React.FormEvent) => void;
  onCancel: () => void;
}

export const GoogleProfileCompletionForm: React.FC<
  GoogleProfileCompletionFormProps
> = ({
  email,
  name,
  phoneNumber,
  submitting,
  onNameChange,
  onPhoneNumberChange,
  onSubmit,
  onCancel,
}) => {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "ar";
  const ForwardArrow = rtl ? ArrowLeft : ArrowRight;

  return (
    <div>
      <header className="mb-4">
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-800">
          {t("auth.continueWithGoogle")}
        </p>
        <h2 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">
          {t("auth.googleCompleteProfile")}
        </h2>
        <p className="mt-1 text-[11px] leading-snug text-stone-600 sm:text-xs">
          {t("auth.googleProfileDesc")}
        </p>
      </header>
      <p className="mb-4 break-all rounded-xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs text-stone-600">
        {t("auth.googleAccountEmail", { email })}
      </p>
      <form onSubmit={onSubmit} className="space-y-3">
        <AuthTextField
          id="google-profile-name"
          label={t("auth.fullName")}
          type="text"
          value={name}
          placeholder={t("auth.fullNamePlaceholder")}
          autoComplete="name"
          direction={rtl ? "rtl" : "ltr"}
          icon={<UserRound className="h-4 w-4" />}
          onChange={onNameChange}
        />
        <AuthTextField
          id="google-profile-phone"
          label={t("auth.phoneNumber")}
          type="tel"
          value={phoneNumber}
          placeholder={t("auth.phonePlaceholder")}
          autoComplete="tel"
          direction={rtl ? "rtl" : "ltr"}
          icon={<Phone className="h-4 w-4" />}
          helpText={t("auth.phoneHelp")}
          onChange={onPhoneNumberChange}
        />
        <button
          type="submit"
          disabled={submitting}
          className="flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl bg-amber-800 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800 focus-visible:ring-offset-2"
        >
          {submitting ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          ) : (
            <>
              {t("auth.googleCompleteProfile")}
              <ForwardArrow className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="min-h-10 w-full rounded-2xl px-4 py-2 text-xs font-semibold text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t("common.cancel")}
        </button>
      </form>
    </div>
  );
};
