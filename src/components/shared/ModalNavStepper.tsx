import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";

export interface StepState<T = string> {
  index: number;
  total: number;
  hasPrev: boolean;
  hasNext: boolean;
  prevItem: T | null;
  nextItem: T | null;
}

export function resolveStepState<T>(
  list: readonly T[] | undefined,
  current: T | null | undefined,
  getKey: (item: T) => string = (item) => String(item),
): StepState<T> {
  if (!list || list.length <= 1 || current === null || current === undefined) {
    return {
      index: -1,
      total: list?.length ?? 0,
      hasPrev: false,
      hasNext: false,
      prevItem: null,
      nextItem: null,
    };
  }
  const currentKey = getKey(current);
  const index = list.findIndex((item) => getKey(item) === currentKey);
  if (index === -1) {
    return {
      index: -1,
      total: list.length,
      hasPrev: false,
      hasNext: false,
      prevItem: null,
      nextItem: null,
    };
  }
  const hasPrev = index > 0;
  const hasNext = index < list.length - 1;
  return {
    index,
    total: list.length,
    hasPrev,
    hasNext,
    prevItem: hasPrev ? list[index - 1] : null,
    nextItem: hasNext ? list[index + 1] : null,
  };
}

export function useModalSteppingShortcuts({
  enabled,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  isRTL = false,
}: {
  enabled: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  isRTL?: boolean;
}): void {
  useEffect(() => {
    if (!enabled || (!hasPrev && !hasNext)) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;

      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      const goPrev = isRTL ? e.key === "ArrowRight" : e.key === "ArrowLeft";
      const goNext = isRTL ? e.key === "ArrowLeft" : e.key === "ArrowRight";

      if (goPrev && hasPrev) {
        e.preventDefault();
        onPrev();
      } else if (goNext && hasNext) {
        e.preventDefault();
        onNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, hasPrev, hasNext, onPrev, onNext, isRTL]);
}

export interface ModalNavStepperProps {
  currentIndex: number;
  total: number;
  onPrev: () => void;
  onNext: () => void;
  tone?: "dark" | "light";
  isRTL?: boolean;
  disabled?: boolean;
}

export const ModalNavStepper: React.FC<ModalNavStepperProps> = ({
  currentIndex,
  total,
  onPrev,
  onNext,
  tone = "dark",
  isRTL = false,
  disabled = false,
}) => {
  const { t } = useTranslation();

  if (total <= 1 || currentIndex < 0) return null;

  const canPrev = !disabled && currentIndex > 0;
  const canNext = !disabled && currentIndex < total - 1;

  const PrevIcon = isRTL ? ChevronRight : ChevronLeft;
  const NextIcon = isRTL ? ChevronLeft : ChevronRight;

  const isDark = tone === "dark";
  const containerClass = isDark
    ? "bg-stone-800/90 border-stone-700/80 text-stone-200"
    : "bg-stone-100 border-stone-200 text-stone-700";
  const buttonClass = isDark
    ? "text-stone-200 hover:bg-stone-700 hover:text-white active:bg-stone-600 disabled:text-stone-600 disabled:hover:bg-transparent"
    : "text-stone-700 hover:bg-stone-200 hover:text-stone-900 active:bg-stone-300 disabled:text-stone-300 disabled:hover:bg-transparent";
  const counterClass = isDark ? "text-stone-300" : "text-stone-600";

  const prevLabel = t("common.modalNav.prev", { defaultValue: "Previous" });
  const nextLabel = t("common.modalNav.next", { defaultValue: "Next" });
  const counterText = t("common.modalNav.position", {
    current: currentIndex + 1,
    total,
    defaultValue: `${currentIndex + 1} of ${total}`,
  });
  const compactCounter = `${currentIndex + 1}/${total}`;

  return (
    <div
      className={`inline-flex items-center rounded-full border p-0.5 shrink-0 ${containerClass}`}
      role="group"
      aria-label={t("common.modalNav.groupLabel", {
        defaultValue: "Item navigation",
      })}
    >
      <button
        type="button"
        onClick={onPrev}
        disabled={!canPrev}
        title={`${prevLabel} (${isRTL ? "→" : "←"})`}
        aria-label={prevLabel}
        className={`w-7 h-7 sm:w-7.5 sm:h-7.5 rounded-full flex items-center justify-center transition cursor-pointer disabled:cursor-not-allowed touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 ${buttonClass}`}
      >
        <PrevIcon className="w-4 h-4" />
      </button>
      <span
        className={`px-1.5 text-[10px] sm:text-[11px] font-bold tabular-nums whitespace-nowrap select-none ${counterClass}`}
        aria-live="polite"
      >
        <span className="hidden sm:inline">{counterText}</span>
        <span className="sm:hidden">{compactCounter}</span>
      </span>
      <button
        type="button"
        onClick={onNext}
        disabled={!canNext}
        title={`${nextLabel} (${isRTL ? "←" : "→"})`}
        aria-label={nextLabel}
        className={`w-7 h-7 sm:w-7.5 sm:h-7.5 rounded-full flex items-center justify-center transition cursor-pointer disabled:cursor-not-allowed touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 ${buttonClass}`}
      >
        <NextIcon className="w-4 h-4" />
      </button>
    </div>
  );
};
