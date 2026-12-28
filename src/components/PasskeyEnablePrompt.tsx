import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Fingerprint, X } from "lucide-react";
import {
  getPasskeyAvailability,
  listPasskeys,
  registerPasskey,
} from "../lib/passkey-client";
import { useAuth } from "../contexts/AuthContext";

const OFFER_HANDLED_PREFIX = "passkey_enable_offer_v1:";

function wasOfferHandled(userId: string): boolean {
  try {
    return localStorage.getItem(`${OFFER_HANDLED_PREFIX}${userId}`) === "true";
  } catch {
    return false;
  }
}

function markOfferHandled(userId: string): void {
  try {
    localStorage.setItem(`${OFFER_HANDLED_PREFIX}${userId}`, "true");
  } catch {
    console.warn("[Passkeys] Could not persist enable prompt state.");
  }
}

export const PasskeyEnablePrompt: React.FC = () => {
  const { t, i18n } = useTranslation();
  const { profile, sessionToken } = useAuth();
  const userId = profile?.id;
  const [isVisible, setIsVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!userId || !sessionToken || wasOfferHandled(userId)) {
      setIsVisible(false);
      return () => {
        active = false;
      };
    }

    const prepareOffer = async () => {
      const availability = await getPasskeyAvailability();
      if (!active || !availability.supported) return;

      const result = await listPasskeys(sessionToken);
      if (!active || !result.success) return;

      markOfferHandled(userId);
      setIsVisible(result.passkeys.length === 0);
    };

    void prepareOffer();
    return () => {
      active = false;
    };
  }, [sessionToken, userId]);

  if (!isVisible) return null;

  const handleEnable = async () => {
    if (!sessionToken || isLoading) return;
    setErrorCode(null);
    setIsLoading(true);
    const result = await registerPasskey(sessionToken, t("passkeys.thisDevice"));
    setIsLoading(false);
    if (result.success === true) {
      setIsVisible(false);
    } else {
      setErrorCode(result.errorCode);
    }
  };

  const getErrorMessage = (code: string) => {
    if (code === "cancelled") return t("passkeys.cancelled");
    if (code === "passkey_already_registered") {
      return t("passkeys.alreadyRegistered");
    }
    if (code === "unsupported") return t("passkeys.unsupportedDevice");
    if (code === "network_error") return t("passkeys.networkError");
    return t("passkeys.registrationFailed");
  };

  return (
    <aside
      dir={i18n.language === "ar" ? "rtl" : "ltr"}
      aria-label={t("passkeys.enableTitle")}
      className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-800 text-white">
          <Fingerprint className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-stone-900">
            {t("passkeys.enableTitle")}
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-stone-600">
            {t("passkeys.enableDescription")}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setIsVisible(false)}
          aria-label={t("passkeys.dismiss")}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-stone-500 transition hover:bg-amber-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      {errorCode && (
        <p className="mt-3 text-xs text-red-700" role="alert">
          {getErrorMessage(errorCode)}
        </p>
      )}
      <button
        type="button"
        onClick={handleEnable}
        disabled={isLoading}
        className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-amber-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
      >
        {isLoading && (
          <span
            aria-hidden="true"
            className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
          />
        )}
        {t("passkeys.enableButton")}
      </button>
    </aside>
  );
};
