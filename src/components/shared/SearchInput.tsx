import React from "react";
import { Search, X } from "lucide-react";

export interface SearchInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  clearLabel?: string;
  onClear?: () => void;
  autoFocus?: boolean;
  className?: string;
  inputClassName?: string;
  trailing?: React.ReactNode;
}

/**
 * Reusable compact, RTL-aware search input with an inline clear button.
 * Styled with semantic Tailwind tokens so light and dark modes stay in sync.
 */
export const SearchInput: React.FC<SearchInputProps> = ({
  id,
  value,
  onChange,
  placeholder = "Search...",
  ariaLabel,
  clearLabel = "Clear search",
  onClear,
  autoFocus = false,
  className = "",
  inputClassName = "",
  trailing,
}) => {
  const handleClear = () => {
    onChange("");
    onClear?.();
  };

  return (
    <div className={`relative flex items-center min-w-0 ${className}`}>
      <Search
        aria-hidden="true"
        className="w-3.5 h-3.5 text-stone-400 pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 shrink-0"
      />
      <input
        id={id}
        type="text"
        role="searchbox"
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        className={`w-full h-8 sm:h-9 ps-8 ${
          value && trailing
            ? "pe-24"
            : trailing
              ? "pe-14"
              : value
                ? "pe-9"
                : "pe-3"
        } rounded-xl border border-stone-200 bg-stone-50 focus:bg-white focus:border-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-600/15 text-xs text-stone-900 placeholder:text-stone-400 transition ${inputClassName}`}
      />
      {(value || trailing) && (
        <div className="absolute end-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {trailing}
          {value && (
            <button
              type="button"
              onClick={handleClear}
              aria-label={clearLabel}
              title={clearLabel}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-200/70 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
