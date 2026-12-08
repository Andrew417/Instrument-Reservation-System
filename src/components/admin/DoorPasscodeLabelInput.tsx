import React, { useState, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Loader2 } from "lucide-react";

export interface DoorPasscodeLabelInputProps {
  initialLabel: string | null;
  onSave: (nextLabel: string) => Promise<boolean>;
  disabled?: boolean;
}

export const DoorPasscodeLabelInput: React.FC<DoorPasscodeLabelInputProps> = ({
  initialLabel,
  onSave,
  disabled = false,
}) => {
  const { t } = useTranslation();
  const normalizedInitial = initialLabel ?? "";
  const [value, setValue] = useState<string>(normalizedInitial);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const skipNextBlurRef = useRef<boolean>(false);

  useEffect(() => {
    setValue(initialLabel ?? "");
  }, [initialLabel]);

  const commitSave = async () => {
    const trimmedNext = value.trim();
    const trimmedPrev = normalizedInitial.trim();
    if (trimmedNext === trimmedPrev) {
      if (value !== normalizedInitial) {
        setValue(normalizedInitial);
      }
      return;
    }

    setIsSaving(true);
    try {
      const ok = await onSave(trimmedNext);
      if (ok) {
        setValue(trimmedNext);
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleBlur = () => {
    if (skipNextBlurRef.current) {
      skipNextBlurRef.current = false;
      return;
    }
    void commitSave();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      skipNextBlurRef.current = true;
      e.currentTarget.blur();
      void commitSave();
    } else if (e.key === "Escape") {
      e.preventDefault();
      skipNextBlurRef.current = true;
      setValue(normalizedInitial);
      e.currentTarget.blur();
    }
  };

  return (
    <div className="relative w-full">
      <input
        type="text"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        disabled={disabled || isSaving}
        maxLength={80}
        placeholder={t("admin.doorPasscodes.labelPlaceholder")}
        aria-label={t("admin.doorPasscodes.labelPlaceholder")}
        className="w-full px-2.5 py-1.5 pe-7 text-xs sm:text-[13px] font-medium rounded-xl bg-stone-50 border border-stone-300 text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-amber-800/40 focus:border-amber-800 focus:bg-white transition disabled:opacity-60"
      />
      {isSaving && (
        <Loader2 className="w-3.5 h-3.5 text-amber-800 animate-spin absolute end-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
      )}
    </div>
  );
};
