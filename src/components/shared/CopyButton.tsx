import React, { useState, useRef, useEffect } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslation } from "react-i18next";

export interface CopyButtonProps {
  value: string;
  label?: string;
  copiedLabel?: string;
  title?: string;
  tone?: "light" | "dark" | "amber";
  iconOnly?: boolean;
  icon?: React.ReactNode;
  className?: string;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const CopyButton: React.FC<CopyButtonProps> = ({
  value,
  label,
  copiedLabel,
  title,
  tone = "light",
  iconOnly = false,
  icon,
  className = "",
}) => {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleCopy = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (!value) return;
    const ok = await copyTextToClipboard(value);
    if (!ok) return;
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCopied(false);
      timerRef.current = null;
    }, 1800);
  };

  const resolvedCopiedLabel = copiedLabel ?? t("common.copied", { defaultValue: "Copied" });
  const resolvedTitle = copied
    ? resolvedCopiedLabel
    : title ?? label ?? t("common.copy", { defaultValue: "Copy" });

  const toneClasses =
    tone === "dark"
      ? copied
        ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/40"
        : "bg-stone-800 hover:bg-stone-700 text-stone-300 hover:text-white border-stone-700"
      : tone === "amber"
        ? copied
          ? "bg-emerald-50 text-emerald-800 border-emerald-300"
          : "bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-200"
        : copied
          ? "bg-emerald-50 text-emerald-800 border-emerald-300"
          : "bg-white hover:bg-stone-100 text-stone-600 hover:text-stone-900 border-stone-200";

  return (
    <button
      type="button"
      onClick={handleCopy}
      title={resolvedTitle}
      aria-label={resolvedTitle}
      className={`inline-flex items-center justify-center gap-1 rounded-lg border font-bold transition-colors cursor-pointer touch-manipulation shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/30 ${
        iconOnly && !copied ? "h-6 w-6 px-0" : "h-6 px-1.5 text-[10px]"
      } ${toneClasses} ${className}`}
    >
      {copied ? (
        <>
          <Check className="w-3 h-3 shrink-0 stroke-[2.5]" />
          {!iconOnly || copied ? (
            <span className="whitespace-nowrap">{resolvedCopiedLabel}</span>
          ) : null}
        </>
      ) : (
        <>
          {icon ?? <Copy className="w-3 h-3 shrink-0" />}
          {!iconOnly && label && (
            <span className="whitespace-nowrap">{label}</span>
          )}
        </>
      )}
    </button>
  );
};
