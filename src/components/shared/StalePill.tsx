import React from "react";
import { useTranslation } from "react-i18next";

export interface StalePillProps {
  className?: string;
}

export const StalePill: React.FC<StalePillProps> = ({ className = "" }) => {
  const { t } = useTranslation();

  return (
    <span
      className={`inline-flex items-center whitespace-nowrap shrink-0 bg-red-50 text-red-700 border border-red-200 text-[10px] rounded-full px-2 py-0.5 font-bold ${className}`}
    >
      {t("admin.doorPasscodes.stale")}
    </span>
  );
};
