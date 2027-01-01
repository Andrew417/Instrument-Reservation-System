import React from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { X, Loader2 } from "lucide-react";
import { ScrollFadeStrip } from "./ScrollFadeStrip.tsx";

export type UniversalBulkActionVariant =
  | "default"
  | "primary"
  | "success"
  | "warning"
  | "danger";

export interface UniversalBulkAction {
  id: string;
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  variant?: UniversalBulkActionVariant;
  disabled?: boolean;
  loading?: boolean;
  title?: string;
}

export interface UniversalBulkBarProps {
  id?: string;
  isOpen: boolean;
  selectedCount: number;
  totalCount: number;
  allSelected: boolean;
  someSelected: boolean;
  onToggleSelectAll: () => void;
  onExit: () => void;
  actions: UniversalBulkAction[];
  /** Optional compact status or warning chip inside the bar header. */
  hint?: React.ReactNode;
  ariaLabel?: string;
  /** "viewport" portals above the mobile bottom nav; "inline" stays sticky inside modals/panels. */
  position?: "viewport" | "inline";
  /** Optional extra classes on the outer container. */
  className?: string;
}

const VARIANT_CLASSES: Record<UniversalBulkActionVariant, string> = {
  default:
    "bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200",
  primary:
    "bg-amber-800 hover:bg-amber-900 text-white border border-amber-800 shadow-xs",
  success:
    "bg-emerald-700 hover:bg-emerald-800 text-white border border-emerald-700 shadow-xs",
  warning:
    "bg-amber-600 hover:bg-amber-700 text-white border border-amber-600 shadow-xs",
  danger:
    "bg-red-700 hover:bg-red-800 text-white border border-red-700 shadow-xs",
};

export const UniversalBulkBar: React.FC<UniversalBulkBarProps> = ({
  id = "universal-bulk-bar",
  isOpen,
  selectedCount,
  totalCount,
  allSelected,
  someSelected,
  onToggleSelectAll,
  onExit,
  actions,
  hint,
  ariaLabel,
  position = "viewport",
  className = "",
}) => {
  const { t } = useTranslation();

  if (!isOpen) return null;

  const content = (
    <div
      id={id}
      role="toolbar"
      data-selection-mode="true"
      aria-label={
        ariaLabel || t("bulkSelect.actionsLabel", { defaultValue: "Bulk actions" })
      }
      style={
        position === "viewport"
          ? { bottom: "var(--mobile-bottom-nav-height, 0px)" }
          : undefined
      }
      className={
        position === "viewport"
          ? `fixed inset-x-0 lg:inset-x-auto lg:start-1/2 lg:-translate-x-1/2 lg:rtl:translate-x-1/2 lg:bottom-5 lg:w-[min(calc(100vw-2rem),820px)] z-[85] border-t lg:border border-stone-200 bg-white lg:rounded-2xl shadow-[0_-8px_28px_-8px_rgba(0,0,0,0.18)] lg:shadow-2xl px-3 pt-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom))] lg:pb-2.5 ${className}`
          : `sticky bottom-0 inset-x-0 z-20 border-t border-stone-200 bg-white shadow-[0_-6px_20px_-8px_rgba(0,0,0,0.14)] px-3 py-2.5 ${className}`
      }
    >
      <div className="max-w-5xl mx-auto flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <label className="flex items-center gap-2 cursor-pointer min-h-[34px] pe-1 shrink-0 select-none">
              <input
                type="checkbox"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected;
                }}
                onChange={onToggleSelectAll}
                aria-label={t("bulkSelect.selectAll", {
                  defaultValue: "Select all visible",
                })}
                className="w-4 h-4 rounded accent-amber-800 border-stone-300 cursor-pointer"
              />
              <span className="text-xs font-extrabold text-amber-900 whitespace-nowrap">
                {selectedCount > 0
                  ? t("bulkSelect.selectedCount", {
                      count: selectedCount,
                      total: totalCount,
                      defaultValue: "{{count}} of {{total}} selected",
                    })
                  : t("bulkSelect.selectAll", {
                      defaultValue: "Select all",
                    })}
              </span>
            </label>
            {hint && <div className="min-w-0 truncate">{hint}</div>}
          </div>

          <button
            type="button"
            onClick={onExit}
            aria-label={t("bulkSelect.done", { defaultValue: "Done" })}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold transition cursor-pointer min-h-[34px]"
          >
            <X className="w-3.5 h-3.5" />
            <span>{t("bulkSelect.done", { defaultValue: "Done" })}</span>
          </button>
        </div>

        <ScrollFadeStrip className="w-full flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
          {actions.map((action) => {
            const variant = action.variant || "default";
            return (
              <button
                key={action.id}
                id={action.id}
                type="button"
                disabled={action.disabled || action.loading}
                onClick={action.onClick}
                title={action.title || action.label}
                className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer min-h-[38px] whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${VARIANT_CLASSES[variant]}`}
              >
                {action.loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <span className="shrink-0 flex items-center">{action.icon}</span>
                )}
                <span>{action.label}</span>
              </button>
            );
          })}
        </ScrollFadeStrip>
      </div>
    </div>
  );

  if (position === "viewport" && typeof document !== "undefined") {
    return createPortal(content, document.body);
  }
  return content;
};
