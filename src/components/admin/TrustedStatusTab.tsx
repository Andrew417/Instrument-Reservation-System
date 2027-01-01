import React from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, ArrowUpDown, RefreshCw } from "lucide-react";
import { getStatusColor } from "../../lib/status-colors";

export interface TrustedStatusAuditLogItem {
  id: string;
  created_at: string;
  action: string;
  target_user_name: string;
  granted_by_admin_name: string;
  service_name?: string;
  reason?: string;
}

type SortKey =
  | "created_at"
  | "action"
  | "target_user_name"
  | "granted_by_admin_name"
  | "service_name"
  | "reason";

interface SortState {
  key: SortKey;
  direction: "asc" | "desc";
}

interface TrustedStatusTabProps {
  trustedAuditLogs: TrustedStatusAuditLogItem[];
  musicianAuditLogs?: TrustedStatusAuditLogItem[];
  serviceAuditLogs?: TrustedStatusAuditLogItem[];
  loadingAuditLogs: boolean;
}

export const TrustedStatusTab: React.FC<TrustedStatusTabProps> = ({
  trustedAuditLogs,
  musicianAuditLogs = [],
  serviceAuditLogs = [],
  loadingAuditLogs,
}) => {
  const { t } = useTranslation();
  const [activeLogType, setActiveLogType] = React.useState<
    "trusted" | "musician" | "service"
  >("trusted");
  const [sort, setSort] = React.useState<SortState>({
    key: "created_at",
    direction: "desc",
  });

  const currentLogs =
    activeLogType === "trusted"
      ? trustedAuditLogs
      : activeLogType === "musician"
        ? musicianAuditLogs
        : serviceAuditLogs;

  const sortedAuditLogs = React.useMemo(() => {
    return [...currentLogs].sort((left, right) => {
      const leftValue =
        sort.key === "created_at"
          ? new Date(left.created_at).getTime()
          : (left[sort.key] || "").toLocaleLowerCase();
      const rightValue =
        sort.key === "created_at"
          ? new Date(right.created_at).getTime()
          : (right[sort.key] || "").toLocaleLowerCase();

      if (leftValue < rightValue) return sort.direction === "asc" ? -1 : 1;
      if (leftValue > rightValue) return sort.direction === "asc" ? 1 : -1;
      return 0;
    });
  }, [sort, currentLogs]);

  const handleSort = (key: SortKey) => {
    setSort((current) => ({
      key,
      direction:
        current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  const sortIcon = (key: SortKey) => {
    if (sort.key !== key) return <ArrowUpDown className="w-3 h-3 opacity-50" />;
    return sort.direction === "asc" ? (
      <ArrowUp className="w-3 h-3" />
    ) : (
      <ArrowDown className="w-3 h-3" />
    );
  };

  const sortableHeader = (key: SortKey, label: string) => (
    <button
      type="button"
      onClick={() => handleSort(key)}
      className="inline-flex items-center gap-1 text-start hover:text-stone-900 cursor-pointer"
      aria-label={t("admin.trustedStatus.sortBy", { column: label })}
    >
      {label}
      {sortIcon(key)}
    </button>
  );

  return (
    <div className="bg-white border border-stone-200 rounded-3xl p-4 sm:p-5 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-300/60 pb-3">
        <div>
          <h2 className="font-bold text-stone-900 text-sm">
            {activeLogType === "trusted"
              ? t("admin.trustedStatus.title")
              : activeLogType === "musician"
                ? t("admin.musicianStatus.title", {
                    defaultValue: "Musician Status Audit Log",
                  })
                : t("admin.trustedStatus.serviceTitle", {
                    defaultValue: "Service Assignment Audit Log",
                  })}
          </h2>
          <p className="text-xs text-stone-500">
            {activeLogType === "trusted"
              ? t("admin.trustedStatus.subtitle")
              : activeLogType === "musician"
                ? t("admin.musicianStatus.subtitle", {
                    defaultValue:
                      "Audit history of musician role grants and revocations by Super Admins.",
                  })
                : t("admin.trustedStatus.serviceSubtitle", {
                    defaultValue:
                      "Audit history of service grants and revocations by Church Administrators.",
                  })}
          </p>
        </div>

        <div className="flex p-1 bg-stone-900/[0.06] border border-stone-300/50 rounded-2xl text-xs font-semibold gap-1 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setActiveLogType("trusted")}
            className={`py-1.5 px-3 rounded-lg transition cursor-pointer ${
              activeLogType === "trusted"
                ? "bg-white text-stone-900 shadow-2xs font-bold"
                : "text-stone-500 hover:text-stone-900"
            }`}
          >
            {t("admin.trustedStatus.tabTrusted", {
              defaultValue: "Trusted Logs",
            })}
          </button>
          <button
            type="button"
            onClick={() => setActiveLogType("musician")}
            className={`py-1.5 px-3 rounded-lg transition cursor-pointer ${
              activeLogType === "musician"
                ? "bg-white text-indigo-950 shadow-2xs font-bold"
                : "text-stone-500 hover:text-stone-900"
            }`}
          >
            {t("admin.trustedStatus.tabMusician", {
              defaultValue: "Musician Logs",
            })}
          </button>
          <button
            type="button"
            onClick={() => setActiveLogType("service")}
            className={`py-1.5 px-3 rounded-lg transition cursor-pointer ${
              activeLogType === "service"
                ? "bg-white text-teal-950 shadow-2xs font-bold"
                : "text-stone-500 hover:text-stone-900"
            }`}
          >
            {t("admin.trustedStatus.tabServices", {
              defaultValue: "Service Assignments",
            })}
          </button>
        </div>
      </div>

      {loadingAuditLogs ? (
        <div className="py-12 flex flex-col items-center gap-2 text-stone-500">
          <RefreshCw className="w-4 h-4 animate-spin text-amber-700" />
          <div className="text-xs">{t("admin.trustedStatus.loading")}</div>
        </div>
      ) : currentLogs.length === 0 ? (
        <div className="py-12 text-center text-stone-400 text-xs">
          {t("admin.trustedStatus.empty")}
        </div>
      ) : (
        <>
          {/* Compact mobile cards (< md) */}
          <div className="md:hidden space-y-2">
            {sortedAuditLogs.map((log) => (
              <div
                key={log.id}
                className={`rounded-2xl border border-stone-200/90 border-s-[3px] ${
                  log.action === "granted"
                    ? "border-s-emerald-600"
                    : "border-s-rose-400"
                } bg-white p-2.5 space-y-1.5`}
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="font-bold text-stone-900 text-[13px] truncate">
                    {log.target_user_name}
                  </span>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold ${getStatusColor(
                      log.action === "granted" ? "approved" : "rejected",
                    )}`}
                  >
                    {log.action === "granted"
                      ? t("admin.trustedStatus.granted")
                      : t("admin.trustedStatus.revoked")}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-stone-600">
                  <span className="font-medium text-stone-700">
                    {t("admin.trustedStatus.colAuthorizedBy")}: {log.granted_by_admin_name}
                  </span>
                  <span className="text-stone-300">·</span>
                  <span className="font-mono text-[10px] text-stone-500 tabular-nums">
                    {new Date(log.created_at).toLocaleString([], {
                      hour12: true,
                    })}
                  </span>
                </div>

                <div className="text-[11px]">
                  {activeLogType === "service" ? (
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                      {log.service_name || "-"}
                    </span>
                  ) : (
                    <span className="text-stone-500 leading-snug">
                      {log.reason ||
                        t(
                          log.action === "granted"
                            ? "admin.trustedStatus.grantedReason"
                            : "admin.trustedStatus.revokedReason",
                        )}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table (>= md) */}
          <div className="hidden md:block overflow-x-auto rounded-2xl border border-stone-300/60">
            <table className="w-full text-start text-xs border-collapse min-w-[540px]">
              <thead>
                <tr className="border-b border-stone-300/70 bg-stone-900/[0.07] text-[11px] font-bold text-stone-700">
                  <th className="py-2.5 px-3">
                    {sortableHeader(
                      "created_at",
                      t("admin.trustedStatus.colDateTime"),
                    )}
                  </th>
                  <th className="py-2.5 px-3">
                    {sortableHeader("action", t("admin.trustedStatus.colAction"))}
                  </th>
                  <th className="py-2.5 px-3">
                    {sortableHeader(
                      "target_user_name",
                      t("admin.trustedStatus.colTargetMember"),
                    )}
                  </th>
                  <th className="py-2.5 px-3">
                    {sortableHeader(
                      "granted_by_admin_name",
                      t("admin.trustedStatus.colAuthorizedBy"),
                    )}
                  </th>
                  <th className="py-2.5 px-3">
                    {activeLogType === "service"
                      ? sortableHeader(
                          "service_name",
                          t("admin.trustedStatus.colService", {
                            defaultValue: "Service",
                          }),
                        )
                      : sortableHeader(
                          "reason",
                          t("admin.trustedStatus.colNote"),
                        )}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {sortedAuditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-stone-50/60 transition">
                    <td className="py-3 px-3 text-stone-600 font-mono text-[11px]">
                      {new Date(log.created_at).toLocaleString([], {
                        hour12: true,
                      })}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${getStatusColor(
                          log.action === "granted" ? "approved" : "rejected",
                        )}`}
                      >
                        {log.action === "granted"
                          ? t("admin.trustedStatus.granted")
                          : t("admin.trustedStatus.revoked")}
                      </span>
                    </td>
                    <td className="py-3 px-3 font-medium text-stone-900">
                      {log.target_user_name}
                    </td>
                    <td className="py-3 px-3 text-stone-700">
                      {log.granted_by_admin_name}
                    </td>
                    <td className="py-3 px-3">
                      {activeLogType === "service" ? (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200">
                          {log.service_name || "-"}
                        </span>
                      ) : (
                        <span className="text-stone-500">
                          {log.reason ||
                            t(
                              log.action === "granted"
                                ? "admin.trustedStatus.grantedReason"
                                : "admin.trustedStatus.revokedReason",
                            )}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
};
