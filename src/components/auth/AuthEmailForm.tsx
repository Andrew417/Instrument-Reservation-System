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
        className="mb-4 grid grid-cols-2 rounded-xl border border-stone-900/10 bg-stone-100/65 p-1"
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
                ? "bg-white/90 text-stone-900 shadow-sm"
                : "text-stone-700 hover:text-stone-900"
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

        <div className="pt-1 flex flex-col lg:grid lg:grid-cols-2 lg:items-stretch lg:gap-3">
          <button
            id="auth-submit-btn"
            type="submit"
            disabled={submitting || isLocked}
            className="flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl bg-amber-800 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-amber-900 active:bg-amber-950 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800 focus-visible:ring-offset-2"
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
                <ForwardArrow className="h-4 w-4 shrink-0" aria-hidden="true" />
              </>
            )}
          </button>

          <div className="my-3 flex items-center gap-2 text-[11px] text-stone-400 lg:hidden">
            <span className="h-px flex-1 bg-stone-200" />
            <span>{t("auth.orContinueWith")}</span>
            <span className="h-px flex-1 bg-stone-200" />
          </div>

          <button
            type="button"
            onClick={onGoogle}
            disabled={submitting || isLocked}
            className="flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl border border-stone-900/15 bg-white/78 px-4 py-2 text-xs font-semibold text-stone-900 shadow-2xs transition hover:bg-white/95 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
          >
            {submitting ? (
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-stone-300 border-t-stone-700"
              />
            ) : (
              <svg
                aria-hidden="true"
                className="h-4 w-4 shrink-0"
                viewBox="0 0 24 24"
              >
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
            )}
            <span>{t("auth.continueWithGoogle")}</span>
          </button>
        </div>
      </form>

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
