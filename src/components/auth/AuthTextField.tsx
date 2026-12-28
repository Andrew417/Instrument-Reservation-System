import React from "react";

interface AuthTextFieldProps {
  id: string;
  label: string;
  type: string;
  value: string;
  placeholder: string;
  direction: "rtl" | "ltr";
  icon?: React.ReactNode;
  helpText?: string;
  autoComplete?: string;
  required?: boolean;
  trailing?: React.ReactNode;
  onChange: (value: string) => void;
}

export const AuthTextField: React.FC<AuthTextFieldProps> = ({
  id,
  label,
  type,
  value,
  placeholder,
  direction,
  icon,
  helpText,
  autoComplete,
  required = true,
  trailing,
  onChange,
}) => {
  const rtl = direction === "rtl";

  return (
    <div className="min-w-0">
      {label && (
        <label
          htmlFor={id}
          className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-stone-600 sm:text-xs"
        >
          {label}
        </label>
      )}
      <div className="relative">
        {icon && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 flex items-center text-stone-400 ${
              rtl ? "right-3" : "left-3"
            }`}
          >
            {icon}
          </span>
        )}
        <input
          id={id}
          type={type}
          value={value}
          required={required}
          placeholder={placeholder}
          autoComplete={autoComplete}
          onChange={(event) => onChange(event.target.value)}
          className={`min-h-9 w-full rounded-xl border border-stone-900/15 bg-white/70 px-2.5 py-2 text-xs font-medium text-stone-900 outline-none transition placeholder:text-stone-500/80 focus:border-amber-800 focus:bg-white/95 focus:ring-2 focus:ring-amber-800/20 disabled:cursor-not-allowed disabled:opacity-60 sm:text-[13px] ${
            icon ? (rtl ? "pr-10" : "pl-10") : "px-2.5"
          } ${trailing ? (rtl ? "pl-11" : "pr-11") : ""}`}
        />
        {trailing && (
          <span
            className={`absolute inset-y-0 flex items-center ${
              rtl ? "left-1.5" : "right-1.5"
            }`}
          >
            {trailing}
          </span>
        )}
      </div>
      {helpText && (
        <p className="mt-1 text-[10px] leading-snug text-stone-500">
          {helpText}
        </p>
      )}
    </div>
  );
};
