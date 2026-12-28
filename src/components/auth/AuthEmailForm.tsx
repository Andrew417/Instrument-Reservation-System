import React from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { AuthTextField } from "./AuthTextField";

export type AuthMode = "login" | "register";

interface AuthEmailFormProps {
  mode: AuthMode;
  name: string;
  email: string;
  phoneNumber: string;
  password: string;
  showPassword: boolean;
  submitting: boolean;
  isLocked: boolean;
  passkeyError: string | null;
  onModeChange: (mode: AuthMode) => void;
  onNameChange: (value: string) => void;
  onEmailChange: (value: string) => void;
  onPhoneNumberChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onShowPasswordChange: (value: boolean) => void;
  onSubmit: (event: React.FormEvent) => void;
  onGoogle: () => void;
  onForgotPassword: () => void;
}

export const AuthEmailForm: React.FC<AuthEmailFormProps> = ({
  mode,
  name,
  email,
  phoneNumber,
  password,
  showPassword,
  submitting,
  isLocked,
  passkeyError,
  onModeChange,
  onNameChange,
  onEmailChange,
  onPhoneNumberChange,
  onPasswordChange,
  onShowPasswordChange,
  onSubmit,
  onGoogle,
  onForgotPassword,
}) => {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "ar";
  const direction = rtl ? "rtl" : "ltr";
  const ForwardArrow = rtl ? ArrowLeft : ArrowRight;

  return (
    <>
      <header className="mb-4">
        <div className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-amber-800">
          {mode === "login" ? t("auth.signIn") : t("auth.newRegistration")}
        </div>
        <h2 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">
          {mode === "login" ? t("auth.signIn") : t("auth.createAccount")}
        </h2>
        <p className="mt-1 text-[11px] leading-snug text-stone-600 sm:text-xs">
          {mode === "login" ? t("auth.signInDesc") : t("auth.registerDesc")}
        </p>
      </header>

      <div
        id="auth-mode-tabs"
        role="tablist"
        aria-label={t("auth.newRegistration")}
        className="mb-4 grid grid-cols-2 rounded-xl bg-stone-100 p-1"
      >
        {(["login", "register"] as const).map((tab) => (
          <button
            key={tab}
            id={`tab-btn-${tab}`}
            type="button"
            role="tab"
            aria-selected={mode === tab}
            onClick={() => onModeChange(tab)}
            className={`min-h-9 rounded-lg px-2 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50 ${
              mode === tab
                ? "bg-white text-stone-900 shadow-sm"
                : "text-stone-600 hover:text-stone-900"
            }`}
          >
            {tab === "login" ? t("auth.signIn") : t("auth.newRegistration")}
          </button>
        ))}
      </div>

      <form id="auth-form" onSubmit={onSubmit} className="space-y-3">
        {mode === "register" && (
          <AuthTextField
            id="register-name-input"
            label={t("auth.fullName")}
            type="text"
            value={name}
            placeholder={t("auth.fullNamePlaceholder")}
            autoComplete="name"
            direction={direction}
            icon={<UserRound className="h-4 w-4" />}
            onChange={onNameChange}
          />
        )}

        <AuthTextField
          id="auth-email-input"
          label={t("auth.emailAddress")}
          type="email"
          value={email}
          placeholder={t("auth.emailPlaceholder")}
          autoComplete={mode === "login" ? "username webauthn" : "email"}
          direction={direction}
          icon={<Mail className="h-4 w-4" />}
          helpText={mode === "register" ? t("auth.emailHelp") : undefined}
          onChange={onEmailChange}
        />

        {mode === "register" && (
          <AuthTextField
            id="register-phone-input"
            label={t("auth.phoneNumber")}
            type="tel"
            value={phoneNumber}
            placeholder={t("auth.phonePlaceholder")}
            autoComplete="tel"
            direction={direction}
            icon={<Phone className="h-4 w-4" />}
            helpText={t("auth.phoneHelp")}
            onChange={onPhoneNumberChange}
          />
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="auth-password-input"
              className="block text-[11px] font-bold uppercase tracking-wide text-stone-600 sm:text-xs"
            >
              {t("auth.password")}
            </label>
            {mode === "login" && (
              <button
                id="btn-forgot-password"
                type="button"
                onClick={onForgotPassword}
                className="text-xs font-semibold text-amber-800 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
              >
                {t("auth.forgotPassword")}
              </button>
            )}
          </div>
          <AuthTextField
            id="auth-password-input"
            label=""
            type={showPassword ? "text" : "password"}
            value={password}
            placeholder={t("auth.passwordPlaceholder")}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            direction={direction}
            icon={<Lock className="h-4 w-4" />}
            onChange={onPasswordChange}
            trailing={
              <button
                type="button"
                onClick={() => onShowPasswordChange(!showPassword)}
                aria-label={
                  showPassword ? t("auth.hidePassword") : t("auth.showPassword")
                }
                title={
                  showPassword ? t("auth.hidePassword") : t("auth.showPassword")
                }
                className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            }
          />
          {mode === "register" && (
            <p className="mt-1 text-[10px] leading-snug text-stone-500">
              {t("auth.errPasswordMin")}
            </p>
          )}
        </div>

        <button
          id="auth-submit-btn"
          type="submit"
          disabled={submitting || isLocked}
          className="mt-1 flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl bg-amber-800 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-900 active:bg-amber-950 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800 focus-visible:ring-offset-2"
        >
          {submitting ? (
            <span
              aria-label={t("common.loading")}
              className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
            />
          ) : (
            <>
              <span>
                {mode === "login"
                  ? t("auth.signIn")
                  : t("auth.completeRegistration")}
              </span>
              <ForwardArrow className="h-4 w-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <div className="my-3 flex items-center gap-2 text-[11px] text-stone-400">
        <span className="h-px flex-1 bg-stone-200" />
        <span>{t("auth.orContinueWith")}</span>
        <span className="h-px flex-1 bg-stone-200" />
      </div>

      <button
        type="button"
        onClick={onGoogle}
        disabled={submitting || isLocked}
        className="flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl border border-stone-300 bg-white px-4 py-2 text-xs font-semibold text-stone-800 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
      >
        {submitting ? (
          <span
            aria-hidden="true"
            className="h-4 w-4 animate-spin rounded-full border-2 border-stone-300 border-t-stone-700"
          />
        ) : (
          <span
            aria-hidden="true"
            className="text-base font-bold leading-none text-blue-600"
          >
            G
          </span>
        )}
        {t("auth.continueWithGoogle")}
      </button>

      {mode === "login" && passkeyError && (
        <p className="mt-2 text-center text-xs text-red-700" role="alert">
          {passkeyError}
        </p>
      )}

      <footer className="mt-4 hidden items-center justify-center gap-2 border-t border-stone-200 pt-3 text-[10px] text-stone-500 sm:flex">
        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
        <span>{t("auth.securityFooter")}</span>
      </footer>
    </>
  );
};
