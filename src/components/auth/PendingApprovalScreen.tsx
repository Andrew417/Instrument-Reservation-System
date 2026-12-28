import React from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Clock } from "lucide-react";

interface PendingApprovalScreenProps {
  pushSubscriptionSaved: boolean;
  pushPrompt?: React.ReactNode;
  onBackToLogin: () => void;
}

export const PendingApprovalScreen: React.FC<PendingApprovalScreenProps> = ({
  pushSubscriptionSaved,
  pushPrompt,
  onBackToLogin,
}) => {
  const { t } = useTranslation();

  return (
    <section
      id="auth-pending-screen"
      aria-labelledby="auth-pending-title"
      className="mx-auto w-full max-w-lg"
    >
      <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-800">
        <Clock className="h-5 w-5" aria-hidden="true" />
      </div>
      <h2
        id="auth-pending-title"
        className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl"
      >
        {t("auth.regSubmittedTitle")}
      </h2>
      <p className="mt-2 text-sm leading-6 text-stone-600">
        {t("auth.pendingApprovalBody")}
      </p>

      {pushSubscriptionSaved && (
        <p className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium leading-relaxed text-emerald-900">
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700"
            aria-hidden="true"
          />
          <span>{t("auth.pendingPushSaved")}</span>
        </p>
      )}

      {pushPrompt && <div className="mt-4">{pushPrompt}</div>}

      <button
        type="button"
        onClick={onBackToLogin}
        className="mt-4 min-h-10 w-full rounded-2xl border border-stone-300 bg-white px-4 py-2 text-xs font-bold text-stone-700 transition hover:bg-stone-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-800/50"
      >
        {t("auth.backToLogin")}
      </button>
    </section>
  );
};
