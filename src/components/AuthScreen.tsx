import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
} from "firebase/auth";
import { Globe, AlertTriangle, ShieldAlert, Clock, Moon, Sun } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { auth } from "../lib/firebase";
import {
  getCurrentSubscription,
  markPushPromptHandled,
} from "../lib/push-client";
import { useAppModalSequence } from "../hooks/useAppModalSequence";
import type { InstallPromptState } from "../hooks/useInstallPrompt";
import { InstallAppPrompt } from "./InstallAppPrompt";
import { PushNotificationPrompt } from "./PushNotificationPrompt";
import { AuthBrandPanel } from "./auth/AuthBrandPanel";
import { AuthEmailForm, type AuthMode } from "./auth/AuthEmailForm";
import { ChristmasGlassBackdrop } from "./ChristmasGlassBackdrop.tsx";
import { GoogleProfileCompletionForm } from "./auth/GoogleProfileCompletionForm";
import { PasswordResetModal } from "./auth/PasswordResetModal";
import { PendingApprovalScreen } from "./auth/PendingApprovalScreen";
import {
  cancelPasskeyAuthentication,
  getPasskeyAvailability,
} from "../lib/passkey-client";

const PENDING_APPROVAL_STORAGE_KEY = "pending_account_approval_v1";

interface PendingApprovalState {
  email: string;
  pushSubscriptionSaved: boolean;
  pendingPushToken: string | null;
  pendingPushTokenExpiresAt: string | null;
}

function readPendingApproval(): PendingApprovalState | null {
  try {
    const stored = localStorage.getItem(PENDING_APPROVAL_STORAGE_KEY);
    if (!stored) return null;
    const value = JSON.parse(stored) as Partial<PendingApprovalState>;
    if (typeof value.email !== "string") return null;

    const expiresAt = value.pendingPushTokenExpiresAt || null;
    const tokenExpired =
      typeof expiresAt === "string" &&
      (!Number.isFinite(Date.parse(expiresAt)) ||
        Date.parse(expiresAt) <= Date.now());
    return {
      email: value.email,
      pushSubscriptionSaved: value.pushSubscriptionSaved === true,
      pendingPushToken:
        tokenExpired || typeof value.pendingPushToken !== "string"
          ? null
          : value.pendingPushToken,
      pendingPushTokenExpiresAt: expiresAt,
    };
  } catch {
    return null;
  }
}

function persistPendingApproval(value: PendingApprovalState): void {
  try {
    localStorage.setItem(PENDING_APPROVAL_STORAGE_KEY, JSON.stringify(value));
  } catch {
    console.warn("[Auth] Could not persist pending approval screen state.");
  }
}

function clearPendingApproval(): void {
  try {
    localStorage.removeItem(PENDING_APPROVAL_STORAGE_KEY);
  } catch {
    console.warn("[Auth] Could not clear pending approval screen state.");
  }
}

function getFirebaseAuthErrorCode(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    typeof error.code === "string"
  ) {
    return error.code;
  }
  return "";
}

export interface AuthScreenProps {
  installPrompt: InstallPromptState;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ installPrompt }) => {
  const { t, i18n } = useTranslation();
  const { isDark, toggleTheme } = useTheme();
  const isAr = i18n.language === "ar";
  const {
    loginWithEmail,
    loginWithPasskey,
    loginWithGoogle,
    registerWithEmail,
    error,
    clearError,
    isLocked,
    lockRemainingSeconds,
    isAuthenticated,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [pendingGoogleIdToken, setPendingGoogleIdToken] = useState<
    string | null
  >(null);
  const [googleProfileEmail, setGoogleProfileEmail] = useState("");
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [pendingApproval, setPendingApproval] =
    useState<PendingApprovalState | null>(readPendingApproval);
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const autoPasskeyAttemptRef = useRef(false);
  const passkeyAttemptIdRef = useRef(0);
  const passkeyAttemptControllerRef = useRef<AbortController | null>(null);

  const cancelAutomaticPasskey = useCallback(() => {
    passkeyAttemptIdRef.current += 1;
    passkeyAttemptControllerRef.current?.abort();
    passkeyAttemptControllerRef.current = null;
    cancelPasskeyAuthentication();
  }, []);

  const {
    isInstalled,
    canPromptNatively,
    isIOSManualInstall,
    isAndroidManualInstall,
    isInstallApplicable,
    promptInstall,
    dismiss: dismissInstallPrompt,
  } = installPrompt;
  const { showInstallPrompt, showPushPrompt, handleInstallModalClose } =
    useAppModalSequence({
      isPolicyModalOpen: false,
      isInstallApplicable,
    });

  useEffect(() => {
    if (!isAuthenticated) return;
    clearPendingApproval();
    setPendingApproval(null);
  }, [isAuthenticated]);

  useEffect(() => {
    if (mode !== "login") {
      autoPasskeyAttemptRef.current = false;
      cancelPasskeyAuthentication();
      setPasskeyError(null);
      return;
    }
    if (
      isAuthenticated ||
      isLocked ||
      pendingApproval ||
      pendingGoogleIdToken ||
      autoPasskeyAttemptRef.current
    ) {
      if (isLocked) cancelPasskeyAuthentication();
      return;
    }

    autoPasskeyAttemptRef.current = true;
    const attemptId = ++passkeyAttemptIdRef.current;
    const controller = new AbortController();
    passkeyAttemptControllerRef.current = controller;
    let active = true;
    const messageKey: Record<string, string> = {
      passkey_unknown: "passkeys.unknown",
      account_pending: "passkeys.accountPending",
      account_rejected: "passkeys.accountRejected",
      account_deactivated: "passkeys.accountDeactivated",
      challenge_expired: "passkeys.challengeExpired",
      challenge_used: "passkeys.challengeUsed",
      rate_limited: "passkeys.rateLimited",
    };

    void (async () => {
      const availability = await getPasskeyAvailability();
      if (
        !active ||
        attemptId !== passkeyAttemptIdRef.current ||
        !availability.supported
      ) {
        return;
      }

      const result = await loginWithPasskey(true, controller.signal);
      if (!active || result.success === true) return;
      if (result.success === false && result.errorCode !== "cancelled") {
        setPasskeyError(
          t(messageKey[result.errorCode] || "passkeys.signInFailed"),
        );
      }
    })();

    return () => {
      active = false;
      autoPasskeyAttemptRef.current = false;
      passkeyAttemptIdRef.current += 1;
      controller.abort();
      if (passkeyAttemptControllerRef.current === controller) {
        passkeyAttemptControllerRef.current = null;
      }
      cancelPasskeyAuthentication();
    };
  }, [
    isAuthenticated,
    isLocked,
    loginWithPasskey,
    mode,
    pendingApproval,
    pendingGoogleIdToken,
    t,
  ]);

  const toggleLanguage = () => {
    i18n.changeLanguage(isAr ? "en" : "ar");
  };

  const showPendingApproval = useCallback(
    (
      result: {
        pushSubscriptionSaved?: boolean;
        pendingPushToken?: string | null;
        pendingPushTokenExpiresAt?: string | null;
      },
      accountEmail: string,
    ) => {
      const state: PendingApprovalState = {
        email: accountEmail,
        pushSubscriptionSaved: result.pushSubscriptionSaved === true,
        pendingPushToken: result.pendingPushToken || null,
        pendingPushTokenExpiresAt:
          result.pendingPushTokenExpiresAt || null,
      };
      setPendingApproval(state);
      persistPendingApproval(state);
      setPassword("");
      setGoogleError(null);
      clearError();
    },
    [clearError],
  );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting || isLocked) return;
    cancelAutomaticPasskey();
    setPasskeyError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await loginWithEmail(email, password);
        return;
      }

      const subscription = await getCurrentSubscription();
      const result = await registerWithEmail(
        name,
        email,
        phoneNumber,
        password,
        subscription?.toJSON(),
        i18n.language,
      );
      if (result && result.pendingApproval) {
        showPendingApproval(result, email);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (submitting || isLocked) return;
    cancelAutomaticPasskey();
    setSubmitting(true);
    setGoogleError(null);
    clearError();
    try {
      const credential = await signInWithPopup(auth, new GoogleAuthProvider());
      const idToken = await credential.user.getIdToken();
      const result = await loginWithGoogle(idToken);
      if (
        result &&
        "errorCode" in result &&
        result.errorCode === "unexpected_response"
      ) {
        setGoogleError(t("auth.googleServerResponseError"));
      } else if (result && result.profileRequired) {
        setPendingGoogleIdToken(idToken);
        setGoogleProfileEmail(result.email || credential.user.email || "");
        setName(result.suggestedName || credential.user.displayName || "");
        setPhoneNumber("");
      } else if (result && result.pendingApproval) {
        showPendingApproval(
          result,
          result.email || credential.user.email || "",
        );
        await firebaseSignOut(auth).catch((signOutError) =>
          console.warn("[Auth] Could not clear Google sign-in state:", signOutError),
        );
      }
    } catch (authError) {
      const errorCode = getFirebaseAuthErrorCode(authError);
      console.error("Google sign-in failed:", errorCode || "unknown error");
      if (
        errorCode === "auth/popup-closed-by-user" ||
        errorCode === "auth/cancelled-popup-request"
      ) {
        return;
      }

      switch (errorCode) {
        case "auth/operation-not-allowed":
          setGoogleError(t("auth.googleProviderDisabled"));
          break;
        case "auth/unauthorized-domain":
          setGoogleError(t("auth.googleDomainNotAuthorized"));
          break;
        case "auth/invalid-api-key":
        case "auth/configuration-not-found":
          setGoogleError(t("auth.googleConfigInvalid"));
          break;
        case "auth/popup-blocked":
          setGoogleError(t("auth.googlePopupBlocked"));
          break;
        case "auth/network-request-failed":
          setGoogleError(t("auth.googleNetworkError"));
          break;
        default:
          setGoogleError(
            errorCode
              ? t("auth.googleSignInErrorWithCode", { code: errorCode })
              : t("auth.googleSignInError"),
          );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleProfileSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!pendingGoogleIdToken || submitting) return;
    setSubmitting(true);
    setGoogleError(null);
    try {
      const subscription = await getCurrentSubscription();
      const result = await loginWithGoogle(
        pendingGoogleIdToken,
        name,
        phoneNumber,
        subscription?.toJSON(),
        i18n.language,
      );
      if (result && result.pendingApproval) {
        showPendingApproval(result, googleProfileEmail);
        setPendingGoogleIdToken(null);
        await firebaseSignOut(auth).catch((signOutError) =>
          console.warn("[Auth] Could not clear Google sign-in state:", signOutError),
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const cancelGoogleProfile = async () => {
    setPendingGoogleIdToken(null);
    setGoogleProfileEmail("");
    setGoogleError(null);
    setName("");
    setPhoneNumber("");
    await firebaseSignOut(auth).catch((signOutError) =>
      console.warn("[Auth] Could not cancel Google sign-in:", signOutError),
    );
  };

  const handleBackToLogin = () => {
    clearPendingApproval();
    setPendingApproval(null);
    setMode("login");
    setEmail((current) => current || pendingApproval?.email || "");
    setPassword("");
    clearError();
  };

  const handlePendingPushSaved = useCallback(() => {
    setPendingApproval((current) => {
      if (!current) return current;
      const updated = {
        ...current,
        pushSubscriptionSaved: true,
        pendingPushToken: null,
      };
      persistPendingApproval(updated);
      return updated;
    });
    markPushPromptHandled("enabled");
  }, []);

  const handleModeChange = (nextMode: AuthMode) => {
    cancelAutomaticPasskey();
    clearError();
    setGoogleError(null);
    setPasskeyError(null);
    setMode(nextMode);
  };

  const formatLockTime = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return `${minutes}:${remainder < 10 ? "0" : ""}${remainder}`;
  };

  return (
    <div
      id="auth-screen-container"
      dir={isAr ? "rtl" : "ltr"}
      className="glass-app christmas-portal-root relative min-h-[100svh] flex flex-col overflow-x-hidden px-3 py-2 font-sans sm:px-5 sm:py-4"
      style={{
        paddingTop: "max(0.75rem, env(safe-area-inset-top))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
      }}
    >
      <ChristmasGlassBackdrop />
      <div className="relative mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center">
        <div className="mb-2 flex items-center justify-end gap-2">
          <button
            id="auth-theme-toggle-btn"
            type="button"
            onClick={toggleTheme}
            className="glass-chrome flex min-h-9 min-w-9 items-center justify-center rounded-xl border px-2.5 text-xs font-semibold text-stone-800 transition hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50 cursor-pointer"
            aria-label={isDark ? (isAr ? "تفعيل الوضع الفاتح" : "Switch to light mode") : (isAr ? "تفعيل الوضع الداكن" : "Switch to dark mode")}
            title={isDark ? (isAr ? "الوضع الفاتح" : "Light mode") : (isAr ? "الوضع الداكن" : "Dark mode")}
          >
            {isDark ? (
              <Sun className="h-4 w-4 text-amber-800" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-amber-800" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleLanguage}
            className="glass-chrome flex min-h-9 items-center gap-2 rounded-xl border px-3 text-xs font-semibold text-stone-800 transition hover:bg-white/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
            aria-label={
              isAr
                ? t("auth.languageSwitchToEnglish")
                : t("auth.languageSwitchToArabic")
            }
            title={
              isAr
                ? t("auth.languageSwitchToEnglish")
                : t("auth.languageSwitchToArabic")
            }
          >
            <Globe className="h-4 w-4 text-amber-800" aria-hidden="true" />
            <span>
              {isAr ? t("auth.languageEnglish") : t("auth.languageArabic")}
            </span>
          </button>
        </div>

        <div
          id="auth-card"
          className="glass-card grid w-full min-w-0 overflow-hidden rounded-2xl border sm:rounded-3xl lg:grid-cols-[minmax(0,0.82fr)_minmax(0,1.18fr)]"
        >
          <AuthBrandPanel />
          <main className="min-w-0 px-4 py-3.5 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
            {isLocked && !pendingApproval && (
              <div
                id="auth-lockout-banner"
                role="alert"
                className="mb-2 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-900"
              >
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{t("auth.lockedTitle")}</p>
                  <p className="mt-0.5 leading-snug text-red-800">
                    {t("auth.lockedDesc")}
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-100 px-2.5 py-1 font-mono font-bold text-red-950">
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("auth.lockoutExpiresIn", {
                      time: formatLockTime(lockRemainingSeconds),
                    })}
                  </p>
                </div>
              </div>
            )}

            {(error || googleError) && !isLocked && !pendingApproval && (
              <div
                id="auth-error-banner"
                role="alert"
                aria-live="polite"
                className="mb-3 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs leading-relaxed text-red-900"
              >
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-red-700" />
                <span className="min-w-0 flex-1">{error || googleError}</span>
              </div>
            )}

            {!pendingApproval && showPushPrompt && (
              <div className="mb-2">
                <PushNotificationPrompt compact />
              </div>
            )}

            {pendingApproval ? (
              <PendingApprovalScreen
                pushSubscriptionSaved={pendingApproval.pushSubscriptionSaved}
                pushPrompt={
                  showPushPrompt && pendingApproval.pendingPushToken ? (
                    <PushNotificationPrompt
                      compact
                      isPendingAccount
                      pendingPushToken={pendingApproval.pendingPushToken}
                      onSubscriptionSaved={handlePendingPushSaved}
                    />
                  ) : undefined
                }
                onBackToLogin={handleBackToLogin}
              />
            ) : pendingGoogleIdToken ? (
              <GoogleProfileCompletionForm
                email={googleProfileEmail}
                name={name}
                phoneNumber={phoneNumber}
                submitting={submitting}
                onNameChange={setName}
                onPhoneNumberChange={setPhoneNumber}
                onSubmit={handleGoogleProfileSubmit}
                onCancel={cancelGoogleProfile}
              />
            ) : (
              <AuthEmailForm
                mode={mode}
                name={name}
                email={email}
                phoneNumber={phoneNumber}
                password={password}
                showPassword={showPassword}
                submitting={submitting}
                isLocked={isLocked}
                passkeyError={passkeyError}
                onModeChange={handleModeChange}
                onNameChange={setName}
                onEmailChange={setEmail}
                onPhoneNumberChange={setPhoneNumber}
                onPasswordChange={setPassword}
                onShowPasswordChange={setShowPassword}
                onSubmit={handleSubmit}
                onGoogle={handleGoogleSignIn}
                onForgotPassword={() => setShowPasswordReset(true)}
              />
            )}
          </main>
        </div>
      </div>

      <InstallAppPrompt
        isOpen={showInstallPrompt}
        onClose={handleInstallModalClose}
        isInstalled={isInstalled}
        canPromptNatively={canPromptNatively}
        isIOSManualInstall={isIOSManualInstall}
        isAndroidManualInstall={isAndroidManualInstall}
        promptInstall={promptInstall}
        onDismiss={dismissInstallPrompt}
      />

      <PasswordResetModal
        isOpen={showPasswordReset}
        initialEmail={email}
        onClose={() => setShowPasswordReset(false)}
        onPasswordResetSuccess={(resetEmail) => {
          setEmail(resetEmail);
          setPassword("");
        }}
      />
    </div>
  );
};
