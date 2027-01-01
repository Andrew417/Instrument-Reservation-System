import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { X, Loader2, AlertTriangle } from "lucide-react";

export interface BulkActionModalOption {
  value: string;
  label: string;
}

export interface BulkActionModalProps {
  isOpen: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  confirmVariant?: "primary" | "success" | "warning" | "danger";
  loading?: boolean;
  warnings?: string[];
  /** Show a shared reason/note textarea. */
  showReasonField?: boolean;
  reasonRequired?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  defaultReason?: string;
  /** Optional select dropdown (e.g., pick a service for bulk assign). */
  selectOptions?: BulkActionModalOption[];
  selectLabel?: string;
  selectPlaceholder?: string;
  onConfirm: (payload: { reason: string; selectedValue: string }) => void;
  onClose: () => void;
}

const CONFIRM_STYLES = {
  primary: "bg-amber-800 hover:bg-amber-900 text-white",
  success: "bg-emerald-700 hover:bg-emerald-800 text-white",
  warning: "bg-amber-600 hover:bg-amber-700 text-white",
  danger: "bg-red-700 hover:bg-red-800 text-white",
};

export const BulkActionModal: React.FC<BulkActionModalProps> = ({
  isOpen,
  title,
  description,
  confirmLabel,
  confirmVariant = "primary",
  loading = false,
  warnings = [],
  showReasonField = false,
  reasonRequired = false,
  reasonLabel,
  reasonPlaceholder,
  defaultReason = "",
  selectOptions,
  selectLabel,
  selectPlaceholder,
  onConfirm,
  onClose,
}) => {
  const { t } = useTranslation();
  const [reason, setReason] = useState(defaultReason);
  const [selectedValue, setSelectedValue] = useState("");

  useEffect(() => {
    if (isOpen) {
      setReason(defaultReason);
      setSelectedValue(selectOptions?.[0]?.value || "");
    }
  }, [isOpen, defaultReason, selectOptions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (!loading) onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [isOpen, loading, onClose]);

  if (!isOpen || typeof document === "undefined") return null;

  const canSubmit =
    !loading &&
    (!reasonRequired || reason.trim().length > 0) &&
    (!selectOptions || selectedValue.length > 0);

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={() => !loading && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-stone-200 shadow-2xl overflow-hidden pb-[env(safe-area-inset-bottom)] sm:pb-0"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3 border-b border-stone-100">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-stone-900">{title}</h3>
            {description && (
              <p className="text-xs text-stone-600 mt-1 leading-relaxed">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            aria-label={t("common.close", { defaultValue: "Close" })}
            className="p-1.5 rounded-xl text-stone-500 hover:bg-stone-100 transition cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {warnings.length > 0 && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1.5">
              {warnings.map((w, idx) => (
                <div
                  key={idx}
                  className="flex items-start gap-2 text-xs text-amber-900 font-medium"
                >
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {selectOptions && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-stone-700">
                {selectLabel || t("bulkSelect.selectOption", { defaultValue: "Choose an option" })}
              </label>
              <select
                value={selectedValue}
                onChange={(e) => setSelectedValue(e.target.value)}
                className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-900 focus:outline-none focus:ring-2 focus:ring-amber-700/20 focus:border-amber-700"
              >
                {selectPlaceholder && (
                  <option value="">{selectPlaceholder}</option>
                )}
                {selectOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {showReasonField && (
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-stone-700">
                {reasonLabel ||
                  t("bulkSelect.reasonLabel", { defaultValue: "Shared reason / note" })}
                {!reasonRequired && (
                  <span className="text-stone-400 font-normal ms-1">
                    ({t("common.optional", { defaultValue: "optional" })})
                  </span>
                )}
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={
                  reasonPlaceholder ||
                  t("bulkSelect.reasonPlaceholder", {
                    defaultValue: "Applies to all selected items...",
                  })
                }
                className="w-full rounded-xl border border-stone-200 bg-stone-50 px-3 py-2.5 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-700/20 focus:border-amber-700 resize-none"
              />
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-stone-100 bg-stone-50/70">
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-100 text-stone-700 text-xs font-bold transition cursor-pointer min-h-[40px]"
          >
            {t("common.cancel", { defaultValue: "Cancel" })}
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onConfirm({
                reason: reason.trim(),
                selectedValue,
              })
            }
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer min-h-[40px] disabled:opacity-45 disabled:cursor-not-allowed ${CONFIRM_STYLES[confirmVariant]}`}
          >
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
