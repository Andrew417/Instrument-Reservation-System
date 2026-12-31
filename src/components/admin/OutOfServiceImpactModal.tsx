import React from "react";
import { useTranslation } from "react-i18next";
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  RefreshCw,
  Repeat,
  User,
  Wrench,
} from "lucide-react";
import { ModalShell } from "../shared/ModalShell";
import { formatHhmmTo12Hour } from "../../lib/date-utils";

export interface AffectedReservation {
  id: string;
  user_id?: string | null;
  admin_id?: string | null;
  instrument_id?: string | null;
  instrument_name?: string | null;
  requested_type?: string | null;
  series_id?: string | null;
  service_name?: string | null;
  musician_name?: string | null;
  status: string;
  reservation_type?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  reservation_date?: string | null;
  start_hhmm?: string | null;
  end_hhmm?: string | null;
  user_name?: string | null;
  user_phone?: string | null;
  user_email?: string | null;
}

export interface OutOfServiceImpactState {
  isOpen: boolean;
  instrument: {
    id: string;
    name: string;
    type?: string;
  } | null;
  pendingForm: any | null;
  bookings: AffectedReservation[];
  loading: boolean;
  submitting: boolean;
  error?: string | null;
  isPreviewOnly?: boolean;
}

interface OutOfServiceImpactModalProps {
  state: OutOfServiceImpactState | null;
  onClose: () => void;
  onConfirmOutOfService: () => void;
  onReassignBooking: (booking: AffectedReservation) => void;
  onMessageBooking?: (booking: AffectedReservation) => void;
  onRefresh?: () => void;
}

function buildSafeWhatsappUrl(
  rawPhone?: string | null,
  message?: string,
): string | null {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  const digits = rawPhone.replace(/[^\d]/g, "");
  if (digits.length < 7) return null;
  const normalized = digits.startsWith("0") ? `20${digits.slice(1)}` : digits;
  const encodedText = message ? `?text=${encodeURIComponent(message)}` : "";
  return `https://wa.me/${normalized}${encodedText}`;
}

function buildSafeTelUrl(rawPhone?: string | null): string | null {
  if (!rawPhone || typeof rawPhone !== "string") return null;
  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/[^\d]/g, "");
  if (digits.length < 5) return null;
  return `tel:${hasPlus ? "+" : ""}${digits}`;
}

function buildSafeMailtoUrl(
  rawEmail?: string | null,
  subject?: string,
  body?: string,
): string | null {
  if (!rawEmail || typeof rawEmail !== "string") return null;
  const email = rawEmail.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  const params = new URLSearchParams();
  if (subject) params.set("subject", subject);
  if (body) params.set("body", body);
  const query = params.toString();
  return `mailto:${encodeURIComponent(email)}${query ? `?${query}` : ""}`;
}

function getStatusBadgeClasses(status: string): string {
  switch (status) {
    case "ongoing":
      return "bg-sky-100 text-sky-900 border-sky-200";
    case "approved":
      return "bg-emerald-100 text-emerald-900 border-emerald-200";
    case "pending":
      return "bg-amber-100 text-amber-900 border-amber-200";
    default:
      return "bg-stone-100 text-stone-700 border-stone-200";
  }
}

export const OutOfServiceImpactModal: React.FC<
  OutOfServiceImpactModalProps
> = ({
  state,
  onClose,
  onConfirmOutOfService,
  onReassignBooking,
  onMessageBooking,
  onRefresh,
}) => {
  const { t, i18n } = useTranslation();
  const isAr = i18n.language === "ar";

  if (!state?.isOpen || !state.instrument) return null;

  const {
    instrument,
    bookings,
    loading,
    submitting,
    error,
    isPreviewOnly,
  } = state;
  const count = bookings.length;
  const seriesCount = new Set(
    bookings.map((b) => b.series_id).filter(Boolean),
  ).size;
  const hasBookings = count > 0;

  return (
    <ModalShell
      isOpen={state.isOpen}
      onClose={onClose}
      size="xl"
      zIndex="z-[115]"
      className="max-h-[90vh] flex flex-col overflow-hidden"
      titleClassName="text-sm sm:text-base"
      icon={
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            hasBookings
              ? "bg-amber-100 text-amber-800 border border-amber-200"
              : "bg-emerald-100 text-emerald-800 border border-emerald-200"
          }`}
        >
          {hasBookings ? (
            <AlertTriangle className="w-5 h-5" />
          ) : (
            <CheckCircle2 className="w-5 h-5" />
          )}
        </div>
      }
      title={t("admin.modals.outOfServiceImpact.title", {
        name: instrument.name,
        defaultValue: `Impact Preview: "${instrument.name}"`,
      })}
      subtitle={
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-stone-500">
          <Wrench className="w-3 h-3 text-amber-700 shrink-0" />
          <span>
            {t("admin.modals.outOfServiceImpact.subtitle", {
              defaultValue:
                "Review upcoming reservations before marking this instrument out of service.",
            })}
          </span>
        </span>
      }
      headerExtra={
        onRefresh ? (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-800 hover:bg-stone-100 transition cursor-pointer disabled:opacity-50"
            title={t("admin.modals.outOfServiceImpact.refresh", {
              defaultValue: "Refresh affected bookings",
            })}
            aria-label={t("admin.modals.outOfServiceImpact.refresh", {
              defaultValue: "Refresh affected bookings",
            })}
          >
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        ) : undefined
      }
    >
      <div
        id="out-of-service-impact-body"
        dir={isAr ? "rtl" : "ltr"}
        className="flex flex-col flex-1 min-h-0 space-y-3"
      >
        {/* Error state */}
        {error && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
            <span className="font-semibold leading-relaxed">{error}</span>
          </div>
        )}

        {/* Summary Banner */}
        {!loading && (
          <div
            className={`p-3.5 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 ${
              hasBookings
                ? "bg-amber-50 border-amber-200 text-amber-950"
                : "bg-emerald-50 border-emerald-200 text-emerald-950"
            }`}
          >
            <div className="space-y-0.5">
              <div className="font-bold flex items-center gap-1.5">
                {hasBookings ? (
                  <>
                    <span>
                      {t("admin.modals.outOfServiceImpact.affectedCount", {
                        count,
                        defaultValue:
                          count === 1
                            ? "1 upcoming reservation will be affected"
                            : `${count} upcoming reservations will be affected`,
                      })}
                    </span>
                  </>
                ) : (
                  <span>
                    {t("admin.modals.outOfServiceImpact.allClearTitle", {
                      defaultValue: "No upcoming reservations are affected",
                    })}
                  </span>
                )}
              </div>
              <p className="text-[11px] opacity-85 leading-relaxed">
                {hasBookings
                  ? t("admin.modals.outOfServiceImpact.affectedDesc", {
                      defaultValue:
                        "Reassign these bookings to another instrument or contact the users below. Proceeding will mark the instrument unavailable for new bookings without cancelling existing ones.",
                    })
                  : t("admin.modals.outOfServiceImpact.allClearDesc", {
                      defaultValue:
                        "All upcoming reservations have been resolved. You can safely mark this instrument out of service.",
                    })}
              </p>
            </div>

            {hasBookings && seriesCount > 0 && (
              <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-100 text-purple-900 border border-purple-200 text-[10px] font-bold self-start sm:self-center">
                <Repeat className="w-3 h-3 shrink-0" />
                <span>
                  {t("admin.modals.outOfServiceImpact.seriesCountBadge", {
                    count: seriesCount,
                    defaultValue: `${seriesCount} recurring series`,
                  })}
                </span>
              </span>
            )}
          </div>
        )}

        {/* Affected Reservations List */}
        <div className="flex-1 min-h-0 overflow-y-auto pe-1 space-y-2.5 max-h-[48vh]">
          {loading ? (
            <div className="py-12 text-center text-xs text-stone-500 space-y-2">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto text-amber-700" />
              <p>
                {t("admin.modals.outOfServiceImpact.loading", {
                  defaultValue: "Checking upcoming reservations...",
                })}
              </p>
            </div>
          ) : hasBookings ? (
            bookings.map((booking) => {
              const dateLabel =
                booking.reservation_date ||
                (booking.start_time
                  ? String(booking.start_time).substring(0, 10)
                  : "");
              const timeLabel =
                booking.start_hhmm && booking.end_hhmm
                  ? `${formatHhmmTo12Hour(booking.start_hhmm)} – ${formatHhmmTo12Hour(booking.end_hhmm)}`
                  : "";
              const displayName =
                booking.user_name ||
                booking.musician_name ||
                t("common.member", { defaultValue: "Member" });
              const serviceLabel =
                booking.service_name ||
                t("common.churchService", { defaultValue: "Church Service" });

              const contactMessage = isAr
                ? `مرحباً ${displayName}، بخصوص حجزكم لآلة "${instrument.name}" (${serviceLabel}) يوم ${dateLabel}${timeLabel ? ` الساعة ${timeLabel}` : ""}، نود إبلاغكم بأن الآلة قد تكون خارج الخدمة وسنقوم بالتنسيق معكم بشأن البديل المناسب.`
                : `Hello ${displayName}, regarding your booking for "${instrument.name}" (${serviceLabel}) on ${dateLabel}${timeLabel ? ` (${timeLabel})` : ""}, the instrument is being placed out of service and we would like to coordinate a replacement with you.`;
              const emailSubject = isAr
                ? `تحديث بخصوص حجز الآلة: ${instrument.name}`
                : `Update regarding your instrument booking: ${instrument.name}`;

              const whatsappUrl = buildSafeWhatsappUrl(
                booking.user_phone,
                contactMessage,
              );
              const telUrl = buildSafeTelUrl(booking.user_phone);
              const mailtoUrl = buildSafeMailtoUrl(
                booking.user_email,
                emailSubject,
                contactMessage,
              );

              return (
                <div
                  key={booking.id}
                  id={`impact-booking-card-${booking.id}`}
                  className="p-3.5 rounded-2xl bg-stone-50 border border-stone-200 space-y-2.5 transition hover:border-amber-300"
                >
                  {/* Top row: Service + Status + Date/Time */}
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-xs sm:text-sm text-stone-900 truncate">
                          {serviceLabel}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${getStatusBadgeClasses(booking.status)}`}
                        >
                          {t(`common.${booking.status}`, {
                            defaultValue: booking.status,
                          })}
                        </span>
                        {booking.series_id && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-purple-50 text-purple-800 border border-purple-200">
                            <Repeat className="w-2.5 h-2.5 shrink-0" />
                            <span>
                              {t("admin.modals.outOfServiceImpact.recurring", {
                                defaultValue: "Recurring",
                              })}
                            </span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-stone-600">
                        <span className="inline-flex items-center gap-1 font-medium">
                          <User className="w-3 h-3 text-stone-400 shrink-0" />
                          <span>
                            {displayName}
                            {booking.musician_name &&
                            booking.musician_name !== displayName
                              ? ` (${booking.musician_name})`
                              : ""}
                          </span>
                        </span>
                        {dateLabel && (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-stone-400 shrink-0" />
                            <span>{dateLabel}</span>
                          </span>
                        )}
                        {timeLabel && (
                          <span className="inline-flex items-center gap-1 font-semibold text-stone-800">
                            <Clock className="w-3 h-3 text-amber-700 shrink-0" />
                            <span>{timeLabel}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions row: Reassign + Contact */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-stone-200/70">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {whatsappUrl && (
                        <a
                          href={whatsappUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[11px] font-semibold transition"
                          title={t(
                            "admin.modals.outOfServiceImpact.whatsappTooltip",
                            { defaultValue: "Message on WhatsApp" },
                          )}
                        >
                          <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("admin.modals.outOfServiceImpact.whatsapp", {
                              defaultValue: "WhatsApp",
                            })}
                          </span>
                        </a>
                      )}
                      {telUrl && (
                        <a
                          href={telUrl}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 text-[11px] font-semibold transition"
                          title={t(
                            "admin.modals.outOfServiceImpact.callTooltip",
                            { defaultValue: "Call user" },
                          )}
                        >
                          <Phone className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("admin.modals.outOfServiceImpact.call", {
                              defaultValue: "Call",
                            })}
                          </span>
                        </a>
                      )}
                      {mailtoUrl && (
                        <a
                          href={mailtoUrl}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 text-[11px] font-semibold transition"
                          title={t(
                            "admin.modals.outOfServiceImpact.emailTooltip",
                            { defaultValue: "Email user" },
                          )}
                        >
                          <Mail className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("admin.modals.outOfServiceImpact.email", {
                              defaultValue: "Email",
                            })}
                          </span>
                        </a>
                      )}
                      {onMessageBooking && booking.user_id && (
                        <button
                          type="button"
                          onClick={() => onMessageBooking(booking)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-[11px] font-semibold transition cursor-pointer"
                          title={t(
                            "admin.modals.outOfServiceImpact.inAppMessageTooltip",
                            { defaultValue: "Open reservation chat" },
                          )}
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t("admin.modals.outOfServiceImpact.inAppMessage", {
                              defaultValue: "Chat",
                            })}
                          </span>
                        </button>
                      )}
                      {!whatsappUrl && !telUrl && !mailtoUrl && !booking.user_id && (
                        <span className="text-[10px] text-stone-400 italic">
                          {t("admin.modals.outOfServiceImpact.noContactInfo", {
                            defaultValue: "No contact info on file",
                          })}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      id={`btn-impact-reassign-${booking.id}`}
                      onClick={() => onReassignBooking(booking)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-[11px] font-bold transition shadow-xs cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {t("admin.modals.outOfServiceImpact.reassign", {
                          defaultValue: "Reassign",
                        })}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })
          ) : null}
        </div>

        {/* Footer Actions */}
        <div className="pt-3 border-t border-stone-200/70 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
          <button
            type="button"
            id="btn-impact-cancel"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-xl bg-stone-50 hover:bg-stone-100 text-stone-700 font-semibold border border-stone-200 cursor-pointer disabled:opacity-50"
          >
            {isPreviewOnly
              ? t("common.close", { defaultValue: "Close" })
              : t("admin.modals.outOfServiceImpact.cancel", {
                  defaultValue: "Cancel",
                })}
          </button>

          {!isPreviewOnly && (
            <button
              type="button"
              id="btn-impact-confirm-oos"
              onClick={onConfirmOutOfService}
              disabled={loading || submitting}
              className={`px-4 py-2 rounded-xl font-bold shadow-xs transition cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-1.5 ${
                hasBookings
                  ? "bg-red-700 hover:bg-red-800 text-white"
                  : "bg-amber-800 hover:bg-amber-900 text-white"
              }`}
            >
              {submitting ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    {t("admin.modals.outOfServiceImpact.saving", {
                      defaultValue: "Saving...",
                    })}
                  </span>
                </>
              ) : hasBookings ? (
                <span>
                  {t("admin.modals.outOfServiceImpact.proceedAnyway", {
                    count,
                    defaultValue: `Mark Out of Service Anyway (${count})`,
                  })}
                </span>
              ) : (
                <span>
                  {t("admin.modals.outOfServiceImpact.confirmOutOfService", {
                    defaultValue: "Mark Out of Service",
                  })}
                </span>
              )}
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
};
