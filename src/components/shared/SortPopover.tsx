import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpDown, Check, X } from "lucide-react";

export interface SortOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  icon?: React.ReactNode;
}

export interface SortPopoverProps<T extends string> {
  id?: string;
  value: T;
  defaultValue?: T;
  options: SortOption<T>[];
  onChange: (value: T) => void;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  label?: string;
  title?: string;
  resetLabel?: string;
  isAr?: boolean;
  className?: string;
}

/**
 * Reusable accessible sort dropdown popover matching ReservationFiltersPopover.
 * Supports mobile anchored sheet positioning, keyboard Escape, click-outside close,
 * RTL mirroring, and automatic dark-mode styling via existing theme tokens.
 */
export function SortPopover<T extends string>({
  id,
  value,
  defaultValue,
  options,
  onChange,
  open,
  onToggle,
  onClose,
  label = "Sort",
  title = "Sort By",
  resetLabel = "Reset",
  isAr = false,
  className = "",
}: SortPopoverProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [popoverTop, setPopoverTop] = useState<number | null>(null);

  const isNonDefault = defaultValue !== undefined && value !== defaultValue;
  const activeOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  useLayoutEffect(() => {
    if (!open) {
      setPopoverTop(null);
      return;
    }
    const updatePosition = () => {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const maxHeight = window.innerHeight * 0.65;
      const desiredTop = rect.bottom + 8;
      const clampedTop = Math.max(
        12,
        Math.min(desiredTop, window.innerHeight - maxHeight - 16),
      );
      setPopoverTop(clampedTop);
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  const handleSelect = (nextValue: T) => {
    onChange(nextValue);
    onClose();
  };

  const renderOptions = () => (
    <div role="listbox" aria-label={title} className="space-y-0.5 p-1.5">
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="option"
            aria-selected={selected}
            onClick={() => handleSelect(opt.value)}
            className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl text-start transition cursor-pointer ${
              selected
                ? "bg-amber-50 text-amber-950 border border-amber-200/90"
                : "text-stone-700 hover:bg-stone-100 border border-transparent"
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {opt.icon && (
                <span
                  className={`mt-0.5 shrink-0 ${
                    selected ? "text-amber-700" : "text-stone-400"
                  }`}
                >
                  {opt.icon}
                </span>
              )}
              <div className="min-w-0">
                <div
                  className={`text-xs leading-tight truncate ${
                    selected ? "font-bold text-amber-950" : "font-semibold"
                  }`}
                >
                  {opt.label}
                </div>
                {opt.description && (
                  <div className="text-[10px] text-stone-500 leading-snug mt-0.5">
                    {opt.description}
                  </div>
                )}
              </div>
            </div>
            {selected && (
              <Check className="w-3.5 h-3.5 text-amber-800 shrink-0 stroke-[2.5]" />
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        id={id}
        ref={buttonRef}
        type="button"
        onClick={onToggle}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={activeOption ? `${label}: ${activeOption.label}` : label}
        className={`shrink-0 h-8 sm:h-9 px-2.5 rounded-xl border transition cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
          isNonDefault
            ? "bg-amber-100 text-amber-900 border-amber-300"
            : "bg-stone-50 hover:bg-stone-100 text-stone-600 border-stone-200"
        }`}
      >
        <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{label}</span>
        {isNonDefault && (
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full bg-amber-700 shrink-0"
          />
        )}
      </button>

      {open && (
        <>
          {/* Mobile anchored popover */}
          <div
            className="solid-popover-surface sm:hidden fixed left-1/2 z-[120] box-border w-[calc(100vw-2rem)] max-w-[320px] -translate-x-1/2 max-h-[65vh] overflow-y-auto overscroll-contain rounded-2xl border border-stone-200 bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-150"
            style={{
              top: popoverTop ?? 0,
              visibility: popoverTop === null ? "hidden" : "visible",
            }}
          >
            <div className="solid-popover-surface flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-stone-100 sticky top-0 bg-white">
              <h3 className="text-xs font-extrabold text-stone-900">{title}</h3>
              <div className="flex items-center gap-2">
                {isNonDefault && defaultValue !== undefined && (
                  <button
                    type="button"
                    onClick={() => handleSelect(defaultValue)}
                    className="text-[11px] font-semibold text-amber-800 hover:text-amber-950 cursor-pointer"
                  >
                    {resetLabel}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="p-1 rounded-lg text-stone-500 hover:bg-stone-100 cursor-pointer"
                  aria-label="Close sort options"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            {renderOptions()}
          </div>

          {/* Desktop anchored popover */}
          <div
            className={`solid-popover-surface hidden sm:block absolute top-full mt-2 z-[120] w-[264px] max-h-[65vh] overflow-y-auto overscroll-contain rounded-2xl border border-stone-200 bg-white shadow-xl animate-in fade-in zoom-in-95 duration-150 ${
              isAr ? "left-0" : "right-0"
            }`}
          >
            <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-stone-100">
              <h3 className="text-xs font-extrabold text-stone-900">{title}</h3>
              {isNonDefault && defaultValue !== undefined && (
                <button
                  type="button"
                  onClick={() => handleSelect(defaultValue)}
                  className="text-[11px] font-semibold text-amber-800 hover:text-amber-950 cursor-pointer"
                >
                  {resetLabel}
                </button>
              )}
            </div>
            {renderOptions()}
          </div>
        </>
      )}
    </div>
  );
}
