import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  Mail,
  MessageCircle,
  Music2,
  Phone,
  RefreshCw,
  User,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { adminFetch } from "../../../lib/auth-helpers";
import { formatDisplayDate, formatHhmmTo12Hour } from "../../../lib/date-utils";
import { CONDITION_TAG_OPTIONS } from "../../ConditionCheckModal";
import { SearchInput } from "../../shared/SearchInput";
import { useSessionState } from "../../../hooks/useSessionState";
import { useLongPressMultiSelect } from "../../../hooks/useLongPressMultiSelect";
import {
  UniversalBulkBar,
  type UniversalBulkAction,
} from "../../shared/UniversalBulkBar";

export type IssueReportResolutionStatus =
  | "open"
  | "acknowledged"
  | "resolved"
  | "dismissed";

export interface IssueReportRow {
  id: string;
  user_id?: string | null;
  admin_id?: string | null;
  instrument_id?: string | null;
  instrument_name?: string | null;
  instrument_alias?: string | null;
  instrument_type?: string | null;
  instrument_photo_url?: string | null;
  instrument_is_out_of_service?: boolean | null;
  instrument_is_removed?: boolean | null;
  service_name?: string | null;
  musician_name?: string | null;
  reservation_status?: string | null;
  reservation_date?: string | null;
  start_hhmm?: string | null;
  end_hhmm?: string | null;
  condition_tags?: string | null;
  condition_notes?: string | null;
  condition_photo_url?: string | null;
  condition_checked_at?: string | null;
  condition_checked_by?: string | null;
  condition_resolution_status: IssueReportResolutionStatus;
  condition_admin_notes?: string | null;
  condition_resolved_at?: string | null;
  condition_resolved_by?: string | null;
  reporter_name?: string | null;
  reporter_phone?: string | null;
  reporter_email?: string | null;
}

interface IssueReportCounts {
  open: number;
  acknowledged: number;
  resolved: number;
  dismissed: number;
  total: number;
}

export interface IssueReportsTabProps {
  onOpenReservationDetail?: (reservationId: string) => void;
  onOpenUserProfile?: (userId: string) => void;
  onInspectInstrumentImpact?: (instrument: {
    id: string;
    name: string;
    type?: string;
    isOutOfService?: boolean;
  }) => void;
  onStatsChanged?: () => void;
}

function isSafeImageSrc(value?: string | null): boolean {
  if (!value || typeof value !== "string") return false;
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(value)) {
    return true;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function buildSafeWhatsappUrl(rawPhone?: string | null, msg?: string): string | null {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  const digits = rawPhone.replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  const normalized = digits.startsWith("0") ? `20${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}${msg ? `?text=${encodeURIComponent(msg)}` : ""}`;
}

function buildSafeTelUrl(rawPhone?: string | null): string | null {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/[^\d]/g, "");
  if (digits.length < 5) return null;
  return `tel:${hasPlus ? "+" : ""}${digits}`;
}

function buildSafeMailtoUrl(rawEmail?: string | null, subject?: string): string | null {
  if (!rawEmail || typeof rawEmail !== "string") return null;
  const email = rawEmail.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const query = subject ? `?subject=${encodeURIComponent(subject)}` : "";
  return `mailto:${encodeURIComponent(email)}${query}`;
}

function getResolutionBadgeStyle(status: string): string {
  switch (status) {
    case "resolved":
      return "bg-emerald-100 text-emerald-900 border-emerald-200";
    case "acknowledged":
      return "bg-sky-100 text-sky-900 border-sky-200";
    case "dismissed":
      return "bg-stone-100 text-stone-700 border-stone-200";
    default:
      return "bg-amber-100 text-amber-900 border-amber-300";
  }
}

export const IssueReportsTab: React.FC<IssueReportsTabProps> = ({
  onOpenReservationDetail,
  onOpenUserProfile,
  onInspectInstrumentImpact,
  onStatsChanged,
}) => {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === "ar";

  const [reports, setReports] = useState<IssueReportRow[]>([]);
  const [counts, setCounts] = useState<IssueReportCounts>({
    open: 0,
    acknowledged: 0,
    resolved: 0,
    dismissed: 0,
    total: 0,
  });
  const [statusFilter, setStatusFilter] = useSessionState<
    "all" | IssueReportResolutionStatus
  >("admin.state.issueReportsStatus", "open");
  const [searchQuery, setSearchQuery] = useSessionState(
    "admin.state.issueReportsSearch",
    "",
  );
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);

  const fetchReports = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await adminFetch(`/issue-reports?status=${statusFilter}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.error ||
            t("admin.issueReports.loadError", {
              defaultValue: "Failed to load issue reports.",
            }),
        );
      }
      setReports(Array.isArray(data.reports) ? data.reports : []);
      if (data.counts) {
        setCounts(data.counts);
      }
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          t("admin.issueReports.loadError", {
            defaultValue: "Failed to load issue reports.",
          }),
      );
    } finally {
      setLoading(false);
    }
  }, [statusFilter, t]);

  useEffect(() => {
    fetchReports();
  }, [fetchReports]);

  const handleUpdateReport = async (
    reportId: string,
    nextStatus: IssueReportResolutionStatus,
    adminNotes?: string,
  ) => {
    setUpdatingId(reportId);
    setErrorMsg(null);
    try {
      const body: Record<string, any> = { resolutionStatus: nextStatus };
      if (adminNotes !== undefined) {
        body.adminNotes = adminNotes;
      }
      const res = await adminFetch(`/issue-reports/${reportId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(
          data.error ||
            t("admin.issueReports.updateError", {
              defaultValue: "Failed to update issue report.",
            }),
        );
      }
      setEditingNoteId(null);
      await fetchReports();
      if (onStatsChanged) onStatsChanged();
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          t("admin.issueReports.updateError", {
            defaultValue: "Failed to update issue report.",
          }),
      );
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return reports;
    return reports.filter((r) =>
      [
        r.instrument_name,
        r.instrument_alias,
        r.instrument_type,
        r.reporter_name,
        r.service_name,
        r.condition_notes,
        r.condition_admin_notes,
      ]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q)),
    );
  }, [reports, searchQuery]);

  const orderedReportIds = useMemo(
    () => filteredReports.map((r) => String(r.id)),
    [filteredReports],
  );
  const [bulkBusy, setBulkBusy] = useState<string | null>(null);

  const longPress = useLongPressMultiSelect({
    orderedIds: orderedReportIds,
    disableEscape: Boolean(lightboxPhoto),
  });

  const handleBulkStatus = async (nextStatus: IssueReportResolutionStatus) => {
    if (longPress.selectedIds.length === 0) return;
    setBulkBusy(nextStatus);
    setErrorMsg(null);
    try {
      const res = await adminFetch("/issue-reports/bulk-status", {
        method: "POST",
        body: JSON.stringify({
          ids: longPress.selectedIds,
          resolutionStatus: nextStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to update issue reports.");
      }
      longPress.exitSelection();
      await fetchReports();
      if (onStatsChanged) onStatsChanged();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to update issue reports.");
    } finally {
      setBulkBusy(null);
    }
  };

  const bulkActions = useMemo<UniversalBulkAction[]>(
    () => [
      {
        id: "btn-issues-bulk-ack",
        label: t("admin.issueReports.markAcknowledged", {
          defaultValue: "In Review",
        }),
        icon: <Clock className="w-3.5 h-3.5" />,
        variant: "primary",
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy === "acknowledged",
        onClick: () => handleBulkStatus("acknowledged"),
      },
      {
        id: "btn-issues-bulk-resolve",
        label: t("admin.issueReports.markResolved", {
          defaultValue: "Resolve",
        }),
        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
        variant: "success",
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy === "resolved",
        onClick: () => handleBulkStatus("resolved"),
      },
      {
        id: "btn-issues-bulk-dismiss",
        label: t("admin.issueReports.dismiss", {
          defaultValue: "Dismiss",
        }),
        icon: <XCircle className="w-3.5 h-3.5" />,
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy === "dismissed",
        onClick: () => handleBulkStatus("dismissed"),
      },
      {
        id: "btn-issues-bulk-reopen",
        label: t("admin.issueReports.reopen", {
          defaultValue: "Reopen",
        }),
        icon: <RefreshCw className="w-3.5 h-3.5" />,
        variant: "warning",
        disabled: longPress.selectedCount === 0,
        loading: bulkBusy === "open",
        onClick: () => handleBulkStatus("open"),
      },
    ],
    [bulkBusy, longPress.selectedCount, t],
  );

  const statusLabel = (s: string) => {
    switch (s) {
      case "open":
        return t("admin.issueReports.statusOpen", { defaultValue: "Open" });
      case "acknowledged":
        return t("admin.issueReports.statusAcknowledged", {
          defaultValue: "In Review",
        });
      case "resolved":
        return t("admin.issueReports.statusResolved", {
          defaultValue: "Resolved",
        });
      case "dismissed":
        return t("admin.issueReports.statusDismissed", {
          defaultValue: "Dismissed",
        });
      default:
        return t("admin.issueReports.statusAll", { defaultValue: "All" });
    }
  };

  const filterPills: Array<{
    key: "all" | IssueReportResolutionStatus;
    count: number;
  }> = [
    { key: "open", count: counts.open },
    { key: "acknowledged", count: counts.acknowledged },
    { key: "resolved", count: counts.resolved },
    { key: "dismissed", count: counts.dismissed },
    { key: "all", count: counts.total },
  ];

  return (
    <div id="admin-issue-reports-tab" className="space-y-4">
      {/* Header card */}
      <div className="bg-white border border-stone-200 rounded-3xl p-3.5 sm:p-5 shadow-xs space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-stone-200/80 pb-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-800 border border-amber-200 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div>
              <h2 className="text-sm sm:text-base font-bold text-stone-900">
                {t("admin.issueReports.title", {
                  defaultValue: "Instrument Issue Reports",
                })}
              </h2>
              <p className="text-xs text-stone-500 mt-0.5">
                {t("admin.issueReports.subtitle", {
                  defaultValue:
                    "Review problems flagged by members, add notes, track resolution, or inspect upcoming bookings for affected instruments.",
                })}
              </p>
            </div>
          </div>

          <button
            type="button"
            id="btn-refresh-issue-reports"
            onClick={fetchReports}
            disabled={loading}
            className="self-start sm:self-center h-8 sm:h-9 px-3 rounded-xl bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{t("common.refresh", { defaultValue: "Refresh" })}</span>
          </button>
        </div>

        {/* Status pills + Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterPills.map((pill) => {
              const active = statusFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  id={`btn-issue-filter-${pill.key}`}
                  onClick={() => setStatusFilter(pill.key)}
                  className={`h-8 px-3 rounded-xl text-xs font-bold border transition inline-flex items-center gap-1.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600/25 ${
                    active
                      ? "bg-amber-800 text-white border-amber-800 shadow-2xs"
                      : "bg-stone-50 hover:bg-stone-100 text-stone-700 border-stone-200"
                  }`}
                >
                  <span>{statusLabel(pill.key)}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-stone-200/80 text-stone-700"
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          <SearchInput
            id="issue-reports-search-input"
            value={searchQuery}
            onChange={setSearchQuery}
            className="w-full md:w-64"
            placeholder={t("admin.issueReports.searchPlaceholder", {
              defaultValue: "Search instrument, reporter, notes...",
            })}
            clearLabel={t("admin.review.clearSearch", {
              defaultValue: "Clear search",
            })}
          />
        </div>
      </div>

      {/* Error */}
      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs text-red-900 font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="bg-white border border-stone-200 rounded-3xl p-12 text-center text-xs text-stone-500 space-y-2 shadow-xs">
          <RefreshCw className="w-5 h-5 animate-spin mx-auto text-amber-700" />
          <p>
            {t("admin.issueReports.loading", {
              defaultValue: "Loading issue reports...",
            })}
          </p>
        </div>
      ) : filteredReports.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-3xl p-12 text-center space-y-2 shadow-xs">
          <CheckCircle2 className="w-8 h-8 mx-auto text-emerald-600" />
          <p className="text-sm font-bold text-stone-800">
            {t("admin.issueReports.emptyTitle", {
              defaultValue: "No issue reports found",
            })}
          </p>
          <p className="text-xs text-stone-500 max-w-md mx-auto">
            {t("admin.issueReports.emptyDesc", {
              defaultValue:
                "No instrument problems match this filter right now.",
            })}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReports.map((report) => {
            const tags = report.condition_tags
              ? report.condition_tags
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean)
              : [];
            const photoSafe = isSafeImageSrc(report.condition_photo_url);
            const isEditingNote = editingNoteId === report.id;
            const draftNote =
              noteDrafts[report.id] !== undefined
                ? noteDrafts[report.id]
                : report.condition_admin_notes || "";
            const isBusy = updatingId === report.id;
            const timeLabel =
              report.start_hhmm && report.end_hhmm
                ? `${formatHhmmTo12Hour(report.start_hhmm)} – ${formatHhmmTo12Hour(report.end_hhmm)}`
                : "";
            const whatsappUrl = buildSafeWhatsappUrl(
              report.reporter_phone,
              isAr
                ? `مرحباً ${report.reporter_name || ""}، بخصوص البلاغ الخاص بآلة "${report.instrument_name || ""}".`
                : `Hello ${report.reporter_name || ""}, following up on the issue you reported for "${report.instrument_name || ""}".`,
            );
            const telUrl = buildSafeTelUrl(report.reporter_phone);
            const mailtoUrl = buildSafeMailtoUrl(
              report.reporter_email,
              isAr
                ? `بلاغ مشكلة في الآلة: ${report.instrument_name || ""}`
                : `Instrument issue report: ${report.instrument_name || ""}`,
            );

            const isSel = longPress.selectedSet.has(String(report.id));
            return (
              <div
                key={report.id}
                id={`issue-report-card-${report.id}`}
                {...longPress.getPressHandlers(String(report.id))}
                onClick={(e) => {
                  if (longPress.interceptCardClick(String(report.id), e)) return;
                }}
                className={`bg-white border rounded-3xl p-4 sm:p-5 shadow-xs space-y-3 select-none sm:select-auto transition ${
                  isSel
                    ? "border-amber-400 bg-amber-50/40 ring-1 ring-amber-400/40"
                    : "border-stone-200"
                } ${longPress.isSelectionMode ? "cursor-pointer" : ""}`}
              >
                {/* Top row: Instrument + status */}
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0">
                    {longPress.isSelectionMode && (
                      <input
                        type="checkbox"
                        checked={isSel}
                        onChange={() => longPress.toggleItem(String(report.id))}
                        onClick={(e) => e.stopPropagation()}
                        className="w-4 h-4 mt-2.5 rounded accent-amber-800 border-stone-300 shrink-0 cursor-pointer"
                        aria-label={`Select issue report for ${report.instrument_name || "instrument"}`}
                      />
                    )}
                    <div className="w-10 h-10 rounded-xl bg-stone-100 border border-stone-200 flex items-center justify-center shrink-0 overflow-hidden">
                      {isSafeImageSrc(report.instrument_photo_url) ? (
                        <img
                          src={report.instrument_photo_url!}
                          alt={report.instrument_name || "Instrument"}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Music2 className="w-5 h-5 text-amber-800" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-bold text-sm text-stone-900 truncate">
                          {report.instrument_name ||
                            t("common.instrument", { defaultValue: "Instrument" })}
                        </h3>
                        {report.instrument_alias && (
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-violet-50 text-violet-800 border border-violet-200">
                            {report.instrument_alias}
                          </span>
                        )}
                        {report.instrument_is_out_of_service && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-100 text-red-900 border border-red-200">
                            {t("admin.instruments.outOfServiceBadge", {
                              defaultValue: "Out of Service",
                            })}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-500 mt-0.5">
                        {report.reporter_name && (
                          <button
                            type="button"
                            disabled={!report.user_id || !onOpenUserProfile}
                            onClick={() => {
                              if (report.user_id && onOpenUserProfile) {
                                onOpenUserProfile(report.user_id);
                              }
                            }}
                            className={`inline-flex items-center gap-1 ${
                              report.user_id && onOpenUserProfile
                                ? "text-stone-700 hover:text-amber-800 hover:underline cursor-pointer font-semibold"
                                : "font-medium"
                            }`}
                          >
                            <User className="w-3 h-3 shrink-0" />
                            <span>{report.reporter_name}</span>
                          </button>
                        )}
                        {report.service_name && (
                          <span className="truncate">{report.service_name}</span>
                        )}
                        {report.reservation_date && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 shrink-0" />
                            <span>{report.reservation_date}</span>
                          </span>
                        )}
                        {timeLabel && (
                          <span className="inline-flex items-center gap-1 font-medium text-stone-700">
                            <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                            <span>{timeLabel}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border ${getResolutionBadgeStyle(
                        report.condition_resolution_status,
                      )}`}
                    >
                      {statusLabel(report.condition_resolution_status)}
                    </span>
                    {report.condition_checked_at && (
                      <span className="text-[10px] text-stone-400">
                        {formatDisplayDate(report.condition_checked_at)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Tags */}
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((tagId) => {
                      const opt = CONDITION_TAG_OPTIONS.find(
                        (item) => item.id === tagId,
                      );
                      return (
                        <span
                          key={tagId}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-950 border border-amber-200"
                        >
                          {opt ? (isAr ? opt.ar : opt.en) : tagId}
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Note + Photo */}
                {(report.condition_notes || photoSafe) && (
                  <div className="flex flex-col sm:flex-row gap-3">
                    {report.condition_notes && (
                      <div className="flex-1 p-3 rounded-2xl bg-stone-50 border border-stone-200 text-xs text-stone-800 leading-relaxed break-words">
                        {report.condition_notes}
                      </div>
                    )}
                    {photoSafe && (
                      <button
                        type="button"
                        onClick={() => setLightboxPhoto(report.condition_photo_url!)}
                        className="shrink-0 w-full sm:w-32 h-24 rounded-2xl overflow-hidden border border-stone-200 bg-stone-100 cursor-pointer hover:opacity-90 transition"
                        title={t("admin.issueReports.viewPhoto", {
                          defaultValue: "View attached photo",
                        })}
                      >
                        <img
                          src={report.condition_photo_url!}
                          alt={t("admin.issueReports.photoAlt", {
                            defaultValue: "Reported issue photo",
                          })}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    )}
                  </div>
                )}

                {/* Admin note display / editor */}
                {isEditingNote ? (
                  <div className="p-3 rounded-2xl bg-sky-50/70 border border-sky-200 space-y-2">
                    <label className="block text-[11px] font-bold text-sky-900">
                      {t("admin.issueReports.adminNoteLabel", {
                        defaultValue: "Admin resolution note (visible to member)",
                      })}
                    </label>
                    <textarea
                      rows={2}
                      maxLength={1500}
                      value={draftNote}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [report.id]: e.target.value,
                        }))
                      }
                      placeholder={t("admin.issueReports.adminNotePlaceholder", {
                        defaultValue: "e.g. Replaced cable, sent for repair...",
                      })}
                      className="w-full px-3 py-2 rounded-xl bg-white border border-sky-200 text-xs text-stone-900 focus:outline-none focus:border-sky-600"
                    />
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(null)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-stone-200 text-stone-700 text-[11px] font-semibold cursor-pointer"
                      >
                        {t("common.cancel", { defaultValue: "Cancel" })}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleUpdateReport(
                            report.id,
                            report.condition_resolution_status,
                            draftNote,
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {t("admin.issueReports.saveNote", {
                          defaultValue: "Save Note",
                        })}
                      </button>
                    </div>
                  </div>
                ) : report.condition_admin_notes ? (
                  <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-950 flex items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-sky-800">
                        {t("admin.issueReports.adminNoteBadge", {
                          defaultValue: "Admin Note",
                        })}
                        {report.condition_resolved_by
                          ? ` • ${report.condition_resolved_by}`
                          : ""}
                      </div>
                      <p className="leading-relaxed break-words">
                        {report.condition_admin_notes}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNoteDrafts((prev) => ({
                          ...prev,
                          [report.id]: report.condition_admin_notes || "",
                        }));
                        setEditingNoteId(report.id);
                      }}
                      className="text-[11px] font-semibold text-sky-800 hover:underline shrink-0 cursor-pointer"
                    >
                      {t("common.edit", { defaultValue: "Edit" })}
                    </button>
                  </div>
                ) : null}

                {/* Footer actions */}
                <div className="pt-2.5 border-t border-stone-100 flex flex-wrap items-center justify-between gap-2">
                  {/* Left: contact + shortcuts */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {onOpenReservationDetail && (
                      <button
                        type="button"
                        onClick={() => onOpenReservationDetail(report.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200 text-[11px] font-semibold cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {t("admin.issueReports.viewReservation", {
                            defaultValue: "Reservation",
                          })}
                        </span>
                      </button>
                    )}
                    {report.instrument_id &&
                      !report.instrument_is_removed &&
                      onInspectInstrumentImpact && (
                        <button
                          type="button"
                          onClick={() =>
                            onInspectInstrumentImpact({
                              id: report.instrument_id!,
                              name: report.instrument_name || "Instrument",
                              type: report.instrument_type || undefined,
                              isOutOfService: Boolean(
                                report.instrument_is_out_of_service,
                              ),
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-semibold cursor-pointer"
                        >
                          <Wrench className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("admin.issueReports.impactPreview", {
                              defaultValue: "Check Impact",
                            })}
                          </span>
                        </button>
                      )}
                    {!isEditingNote && !report.condition_admin_notes && (
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(report.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[11px] font-semibold cursor-pointer"
                      >
                        <span>
                          {t("admin.issueReports.addNote", {
                            defaultValue: "Add Note",
                          })}
                        </span>
                      </button>
                    )}
                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200"
                        title="WhatsApp"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {telUrl && (
                      <a
                        href={telUrl}
                        className="p-1.5 rounded-lg bg-stone-50 hover:bg-stone-100 text-stone-700 border border-stone-200"
                        title="Call"
                      >
                        <Phone className="w-3.5 h-3.5" />
                      </a>
                    )}
                    {mailtoUrl && (
                      <a
                        href={mailtoUrl}
                        className="p-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200"
                        title="Email"
                      >
                        <Mail className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  {/* Right: triage status actions */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {report.condition_resolution_status === "open" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleUpdateReport(report.id, "acknowledged")
                        }
                        className="px-2.5 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {t("admin.issueReports.markAcknowledged", {
                          defaultValue: "In Review",
                        })}
                      </button>
                    )}
                    {report.condition_resolution_status !== "resolved" && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateReport(report.id, "resolved")}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {t("admin.issueReports.markResolved", {
                            defaultValue: "Resolve",
                          })}
                        </span>
                      </button>
                    )}
                    {report.condition_resolution_status !== "dismissed" &&
                      report.condition_resolution_status !== "resolved" && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            handleUpdateReport(report.id, "dismissed")
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 border border-stone-200 text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("admin.issueReports.dismiss", {
                              defaultValue: "Dismiss",
                            })}
                          </span>
                        </button>
                      )}
                    {(report.condition_resolution_status === "resolved" ||
                      report.condition_resolution_status === "dismissed") && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleUpdateReport(report.id, "open")}
                        className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {t("admin.issueReports.reopen", {
                          defaultValue: "Reopen",
                        })}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox photo preview modal */}
      {lightboxPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxPhoto(null)}
          className="fixed inset-0 z-[160] bg-stone-950/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-3xl max-h-[88vh] bg-white rounded-2xl overflow-hidden shadow-2xl border border-stone-200"
          >
            <button
              type="button"
              onClick={() => setLightboxPhoto(null)}
              aria-label="Close photo preview"
              className="absolute top-3 end-3 w-8 h-8 rounded-full bg-stone-900/75 text-white hover:bg-stone-900 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={lightboxPhoto}
              alt="Issue report full photo"
              className="max-h-[84vh] w-auto object-contain"
            />
          </div>
        </div>
      )}

      <UniversalBulkBar
        id="issue-reports-bulk-bar"
        isOpen={longPress.isSelectionMode}
        selectedCount={longPress.selectedCount}
        totalCount={orderedReportIds.length}
        allSelected={longPress.allVisibleSelected}
        someSelected={longPress.someVisibleSelected}
        onToggleSelectAll={longPress.toggleSelectAll}
        onExit={longPress.exitSelection}
        actions={bulkActions}
        ariaLabel={t("admin.issueReports.title", { defaultValue: "Issue Reports" })}
      />
    </div>
  );
};
