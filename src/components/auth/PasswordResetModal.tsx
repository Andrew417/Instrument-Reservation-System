import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
  ShieldAlert,
  X,
} from "lucide-react";
import { AuthTextField } from "./AuthTextField";

type ResetStep = "request" | "verify" | "new_password" | "success";

interface PasswordResetModalProps {
  isOpen: boolean;
  initialEmail: string;
  onClose: () => void;
  onPasswordResetSuccess: (email: string) => void;
}

export const PasswordResetModal: React.FC<PasswordResetModalProps> = ({
  isOpen,
  initialEmail,
  onClose,
  onPasswordResetSuccess,
}) => {
  const { t, i18n } = useTranslation();
  const rtl = i18n.language === "ar";
  const direction = rtl ? "rtl" : "ltr";
  const ForwardArrow = rtl ? ArrowLeft : ArrowRight;
  const [step, setStep] = useState<ResetStep>("request");
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState("");
  const [testMode, setTestMode] = useState(false);
  const [simulatedCode, setSimulatedCode] = useState<string | null>(null);
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (!isOpen) return;
    setEmail(initialEmail);
    setStep("request");
    setOtp("");
    setTestMode(false);
    setSimulatedCode(null);
    setResetToken(null);
    setNewPassword("");
    setConfirmPassword("");
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setError(null);
    setResendCooldown(0);
  }, [initialEmail, isOpen]);

  useEffect(() => {
    if (!isOpen || resendCooldown <= 0) return;
    const timer = window.setTimeout(
      () => setResendCooldown((value) => Math.max(0, value - 1)),
      1000,
    );
    return () => window.clearTimeout(timer);
  }, [isOpen, resendCooldown]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleRequestCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!email.trim()) {
      setError(t("auth.errEnterEmail"));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/forgot-password/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        if (response.status === 429 && data.retryAfterSeconds) {
          setResendCooldown(data.retryAfterSeconds);
        }
        setError(data.error || t("auth.errGeneric"));
        return;
      }

      setResendCooldown(60);
      setTestMode(Boolean(data.testMode));
      setSimulatedCode(data.testOtpCode || null);
      setStep("verify");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("auth.errGeneric"),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (resendCooldown > 0 || !email || loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/forgot-password/resend-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        if (response.status === 429 && data.retryAfterSeconds) {
          setResendCooldown(data.retryAfterSeconds);
        }
        setError(data.error || t("auth.errGeneric"));
        return;
      }

      setResendCooldown(60);
      setTestMode(Boolean(data.testMode));
      setSimulatedCode(data.testOtpCode || null);
      setOtp("");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("auth.errGeneric"),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (otp.length < 6) {
      setError(t("auth.errEnterOtp"));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/forgot-password/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, otp }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        setError(data.error || t("auth.errGeneric"));
        return;
      }

      setResetToken(data.resetToken);
      setStep("new_password");
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("auth.errGeneric"),
      );
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (newPassword.length < 6) {
      setError(t("auth.errPasswordMin"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError(t("auth.errPasswordMismatch"));
      return;
    }
    if (!resetToken) {
      setError(t("auth.errGeneric"));
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/auth/forgot-password/reset-password",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, resetToken, newPassword }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data.success) {
        setError(data.error || t("auth.errGeneric"));
        return;
      }

      setStep("success");
      setNewPassword("");
      setConfirmPassword("");
      onPasswordResetSuccess(email);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : t("auth.errGeneric"),
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="password-reset-title"
      dir={direction}
      className="fixed inset-0 z-[150] flex items-center justify-center overflow-y-auto bg-stone-950/60 p-2.5 backdrop-blur-xs sm:p-4"
      style={{
        paddingTop: "max(0.75rem, env(safe-area-inset-top))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="my-auto max-h-[calc(100dvh-1.25rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-stone-200 bg-white p-3 shadow-2xl sm:p-5">
        <header className="mb-3 flex items-start justify-between gap-2 border-b border-stone-100 pb-2">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-800">
              <KeyRound className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2
                id="password-reset-title"
                className="text-[13px] font-bold text-stone-900 sm:text-sm"
              >
                {step === "success"
                  ? t("auth.resetSuccessTitle")
                  : t("auth.resetPasswordTitle")}
              </h2>
              <p className="mt-0.5 text-xs text-stone-500">
                {t("auth.resetPasswordSubtitle")}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("auth.close")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </header>

        {error && (
          <div
            role="alert"
            className="mb-3 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-900"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
            <span>{error}</span>
          </div>
        )}

        {step === "request" && (
          <form onSubmit={handleRequestCode} className="space-y-3">
            <p className="text-xs leading-relaxed text-stone-600">
              {t("auth.resetStep1Desc")}
            </p>
            <AuthTextField
              id="reset-email-input"
              label={t("auth.emailAddress")}
              type="email"
              value={email}
              placeholder={t("auth.emailPlaceholder")}
              autoComplete="email"
              direction={direction}
              icon={<Mail className="h-4 w-4" />}
              onChange={setEmail}
            />
            <button
              type="submit"
              disabled={loading || !email}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl bg-amber-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800 focus-visible:ring-offset-2"
            >
              {loading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              ) : (
                <>
                  {t("auth.sendCode")}
                  <ForwardArrow className="h-4 w-4" aria-hidden="true" />
                </>
              )}
            </button>
          </form>
        )}

        {step === "verify" && (
          <form onSubmit={handleVerifyCode} className="space-y-3">
            <p className="text-xs leading-relaxed text-stone-600">
              {t("auth.resetStep2Desc", { email })}
            </p>
            {testMode && (
              <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-950">
                <p className="font-bold">
                  {t("auth.testModeLabel")} — {t("auth.simulatedOtp")}
                </p>
                <p>{t("auth.simulatedOtpDesc", { code: simulatedCode || "123456" })}</p>
                <p className="text-center font-mono text-base font-bold tracking-widest">
                  {simulatedCode || "123456"}
                </p>
              </div>
            )}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="reset-otp-input"
                  className="text-[11px] font-bold uppercase tracking-wide text-stone-600"
                >
                  {t("auth.enterOtp")}
                </label>
                <button
                  type="button"
                  onClick={handleResendCode}
                  disabled={loading || resendCooldown > 0}
                  className="flex min-h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-semibold text-amber-800 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
                  {resendCooldown > 0
                    ? t("auth.resendIn", { seconds: resendCooldown })
                    : t("auth.resendOtp")}
                </button>
              </div>
              <input
                id="reset-otp-input"
                type="text"
                required
                maxLength={6}
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder={t("auth.otpPlaceholder")}
                value={otp}
                onChange={(event) =>
                  setOtp(event.target.value.replace(/\D/g, ""))
                }
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-2.5 py-2 text-center font-mono text-base tracking-widest text-stone-900 outline-none transition focus:border-amber-800 focus:bg-white focus:ring-2 focus:ring-amber-800/20"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setStep("request")}
                className="min-h-10 rounded-2xl bg-stone-100 px-3 py-2 text-xs font-semibold text-stone-700 transition hover:bg-stone-200"
              >
                {t("common.back")}
              </button>
              <button
                type="submit"
                disabled={loading || otp.length < 6}
                className="flex min-h-10 items-center justify-center gap-2 rounded-2xl bg-amber-800 px-3 py-2 text-xs font-bold text-white transition hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                ) : (
                  <>
                    {t("auth.verifyCode")}
                    <ForwardArrow className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {step === "new_password" && (
          <form onSubmit={handleResetPassword} className="space-y-3">
            <p className="text-xs leading-relaxed text-stone-600">
              {t("auth.resetStep3Desc")}
            </p>
            <AuthTextField
              id="reset-new-password-input"
              label={t("auth.newPassword")}
              type={showNewPassword ? "text" : "password"}
              value={newPassword}
              placeholder={t("auth.newPasswordPlaceholder")}
              autoComplete="new-password"
              direction={direction}
              icon={<Lock className="h-4 w-4" />}
              onChange={setNewPassword}
              trailing={
                <button
                  type="button"
                  onClick={() => setShowNewPassword((value) => !value)}
                  aria-label={
                    showNewPassword
                      ? t("auth.hidePassword")
                      : t("auth.showPassword")
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100"
                >
                  {showNewPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              }
            />
            <AuthTextField
              id="reset-confirm-password-input"
              label={t("auth.confirmPassword")}
              type={showConfirmPassword ? "text" : "password"}
              value={confirmPassword}
              placeholder={t("auth.confirmPasswordPlaceholder")}
              autoComplete="new-password"
              direction={direction}
              icon={<Lock className="h-4 w-4" />}
              onChange={setConfirmPassword}
              trailing={
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((value) => !value)}
                  aria-label={
                    showConfirmPassword
                      ? t("auth.hidePassword")
                      : t("auth.showPassword")
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              }
            />
            <button
              type="submit"
              disabled={loading}
              className="flex min-h-10 w-full items-center justify-center gap-2 rounded-2xl bg-amber-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {loading ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              ) : (
                t("auth.saveNewPassword")
              )}
            </button>
          </form>
        )}

        {step === "success" && (
          <div className="space-y-2.5 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <p className="text-sm leading-relaxed text-stone-600">
              {t("auth.resetSuccessDesc")}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="min-h-10 w-full rounded-2xl bg-amber-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-900"
            >
              {t("auth.backToSignIn")}
            </button>
          </div>
        )}
      </section>
    </div>
  );
};
