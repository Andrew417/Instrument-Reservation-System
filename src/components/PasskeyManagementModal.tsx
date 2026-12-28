import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Fingerprint, LoaderCircle, Trash2, X } from "lucide-react";
import {
  getPasskeyAvailability,
  listPasskeys,
  registerPasskey,
  removePasskey,
  type PasskeyAvailability,
  type PasskeyRecord,
} from "../lib/passkey-client";
import { useAuth } from "../contexts/AuthContext";

interface PasskeyManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PasskeyManagementModal: React.FC<
  PasskeyManagementModalProps
> = ({ isOpen, onClose }) => {
  const { t, i18n } = useTranslation();
  const { sessionToken } = useAuth();
  const [passkeys, setPasskeys] = useState<PasskeyRecord[]>([]);
  const [availability, setAvailability] = useState<PasskeyAvailability | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isMutating, setIsMutating] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const refreshPasskeys = async (token: string) => {
    setLoadError(false);
    const result = await listPasskeys(token);
    if (result.success) {
      setPasskeys(result.passkeys);
    } else {
      setLoadError(true);
    }
  };

  useEffect(() => {
    if (!isOpen || !sessionToken) return;
    let active = true;
    setIsLoading(true);
    setErrorCode(null);
    setLoadError(false);

    Promise.all([
      getPasskeyAvailability(),
      listPasskeys(sessionToken),
    ])
      .then(([support, result]) => {
        if (!active) return;
        setAvailability(support);
        if (result.success) {
          setPasskeys(result.passkeys);
        } else {
          setLoadError(true);
        }
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isOpen, sessionToken]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const getErrorMessage = (code: string) => {
    if (code === "cancelled") return t("passkeys.cancelled");
    if (code === "passkey_already_registered") {
      return t("passkeys.alreadyRegistered");
    }
    if (code === "unsupported") return t("passkeys.unsupportedDevice");
    if (code === "passkey_not_found") return t("passkeys.notFound");
    if (code === "network_error") return t("passkeys.networkError");
    return t("passkeys.actionFailed");
  };

  const handleAdd = async () => {
    if (!sessionToken || isMutating) return;
    setIsMutating(true);
    setErrorCode(null);
    const result = await registerPasskey(
      sessionToken,
      t("passkeys.thisDevice"),
    );
    setIsMutating(false);
    if (result.success === false) {
      setErrorCode(result.errorCode);
      return;
    }
    await refreshPasskeys(sessionToken);
  };

  const handleRemove = async (passkey: PasskeyRecord) => {
    if (
      !sessionToken ||
      isMutating ||
      !window.confirm(t("passkeys.confirmRemove", { name: passkey.deviceName }))
    ) {
      return;
    }

    setIsMutating(true);
    setErrorCode(null);
    const result = await removePasskey(sessionToken, passkey.id);
    setIsMutating(false);
    if (result.success === false) {
      setErrorCode(result.errorCode);
      return;
    }
    setPasskeys((current) =>
      current.filter((entry) => entry.id !== passkey.id),
    );
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-stretch justify-center bg-black/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        dir={i18n.language === "ar" ? "rtl" : "ltr"}
        role="dialog"
        aria-modal="true"
        aria-labelledby="passkey-management-title"
        className="h-full max-h-[100dvh] w-full max-w-lg overflow-y-auto rounded-none border border-stone-200 bg-white p-3.5 shadow-2xl sm:h-auto sm:max-h-[90dvh] sm:rounded-3xl sm:p-5"
        style={{
          paddingTop: "max(0.875rem, env(safe-area-inset-top))",
          paddingBottom: "max(0.875rem, env(safe-area-inset-bottom))",
        }}
      >
        <header className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
            <Fingerprint className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2
              id="passkey-management-title"
              className="text-base font-bold text-stone-900"
            >
              {t("passkeys.manageTitle")}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-stone-600">
              {t("passkeys.manageDescription")}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {errorCode && (
          <p
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
            role="alert"
          >
            {getErrorMessage(errorCode)}
          </p>
        )}

        {availability?.supported === false && (
          <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950">
            {availability.reason === "in_app"
              ? t("passkeys.inAppFallback")
              : t("passkeys.unsupportedFallback")}
          </p>
        )}

        <div className="mt-4 space-y-2">
          {isLoading ? (
            <div className="flex justify-center py-6" aria-label={t("common.loading")}>
              <LoaderCircle
                className="h-5 w-5 animate-spin text-amber-800"
                aria-hidden="true"
              />
            </div>
          ) : loadError ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {t("passkeys.loadFailed")}
            </div>
          ) : passkeys.length === 0 ? (
            <p className="rounded-xl border border-dashed border-stone-300 bg-stone-50 p-4 text-center text-xs text-stone-600">
              {t("passkeys.empty")}
            </p>
          ) : (
            passkeys.map((passkey) => (
              <div
                key={passkey.id}
                className="flex items-center gap-3 rounded-xl border border-stone-200 p-3"
              >
                <Fingerprint
                  className="h-4 w-4 shrink-0 text-amber-800"
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-stone-900">
                    {passkey.deviceName}
                  </p>
                  <p className="mt-0.5 text-[11px] text-stone-500">
                    {t("passkeys.addedOn", {
                      date: new Date(passkey.createdAt).toLocaleDateString(
                        i18n.language,
                      ),
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemove(passkey)}
                  disabled={isMutating}
                  aria-label={t("passkeys.removeNamed", {
                    name: passkey.deviceName,
                  })}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-red-700 transition hover:bg-red-50 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700/50"
                >
                  {isMutating ? (
                    <LoaderCircle
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            ))
          )}
        </div>

        {availability?.supported && !loadError && (
          <button
            type="button"
            onClick={handleAdd}
            disabled={isLoading || isMutating}
            className="mt-4 flex min-h-10 w-full items-center justify-center gap-2 rounded-xl bg-amber-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isMutating && (
              <LoaderCircle
                className="h-4 w-4 animate-spin"
                aria-hidden="true"
              />
            )}
            {t("passkeys.addButton")}
          </button>
        )}
      </section>
    </div>
  );
};
