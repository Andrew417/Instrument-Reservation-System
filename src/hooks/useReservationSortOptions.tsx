import React, { useMemo } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDownAZ,
  CalendarDays,
  Clock,
  DollarSign,
  ListFilter,
  Music2,
} from "lucide-react";
import type { SortOption } from "../components/shared/SortPopover";
import type { ReservationSortKey } from "../lib/reservation-sort";

/**
 * Reusable hook returning localized SortOption metadata for reservation lists
 * (ReviewTab, DashboardTab, MyReservations). Pass `keys` to pick a tailored subset.
 */
export function useReservationSortOptions(
  keys?: ReservationSortKey[],
): SortOption<ReservationSortKey>[] {
  const { t } = useTranslation();

  return useMemo(() => {
    const all: SortOption<ReservationSortKey>[] = [
      {
        value: "newest",
        label: t("admin.review.sort.newest", {
          defaultValue: "Newest submitted",
        }),
        description: t("admin.review.sort.newestDesc", {
          defaultValue: "Most recently requested first",
        }),
        icon: <Clock className="w-3.5 h-3.5" />,
      },
      {
        value: "oldest",
        label: t("admin.review.sort.oldest", {
          defaultValue: "Oldest submitted",
        }),
        description: t("admin.review.sort.oldestDesc", {
          defaultValue: "Requests waiting longest first",
        }),
        icon: <Clock className="w-3.5 h-3.5" />,
      },
      {
        value: "soonest",
        label: t("admin.review.sort.soonest", {
          defaultValue: "Soonest booking date",
        }),
        description: t("admin.review.sort.soonestDesc", {
          defaultValue: "Upcoming reservations first",
        }),
        icon: <CalendarDays className="w-3.5 h-3.5" />,
      },
      {
        value: "latest_date",
        label: t("admin.review.sort.latestDate", {
          defaultValue: "Latest booking date",
        }),
        description: t("admin.review.sort.latestDateDesc", {
          defaultValue: "Furthest future date first",
        }),
        icon: <CalendarDays className="w-3.5 h-3.5" />,
      },
      {
        value: "pending_first",
        label: t("admin.review.sort.pendingFirst", {
          defaultValue: "Pending first",
        }),
        description: t("admin.review.sort.pendingFirstDesc", {
          defaultValue: "Unreviewed requests at the top",
        }),
        icon: <ListFilter className="w-3.5 h-3.5" />,
      },
      {
        value: "owner_az",
        label: t("admin.review.sort.ownerAz", {
          defaultValue: "Requester (A–Z)",
        }),
        description: t("admin.review.sort.ownerAzDesc", {
          defaultValue: "Alphabetical by member name",
        }),
        icon: <ArrowDownAZ className="w-3.5 h-3.5" />,
      },
      {
        value: "service_az",
        label: t("admin.review.sort.serviceAz", {
          defaultValue: "Service (A–Z)",
        }),
        description: t("admin.review.sort.serviceAzDesc", {
          defaultValue: "Alphabetical by service name",
        }),
        icon: <ArrowDownAZ className="w-3.5 h-3.5" />,
      },
      {
        value: "instrument_az",
        label: t("admin.review.sort.instrumentAz", {
          defaultValue: "Instrument (A–Z)",
        }),
        description: t("admin.review.sort.instrumentAzDesc", {
          defaultValue: "Alphabetical by instrument or type",
        }),
        icon: <Music2 className="w-3.5 h-3.5" />,
      },
      {
        value: "outside_first",
        label: t("admin.review.sort.outsideFirst", {
          defaultValue: "Outside church first",
        }),
        description: t("admin.review.sort.outsideFirstDesc", {
          defaultValue: "Prioritize outside/paid bookings",
        }),
        icon: <DollarSign className="w-3.5 h-3.5" />,
      },
    ];

    if (!keys || keys.length === 0) return all;
    const byKey = new Map(all.map((opt) => [opt.value, opt]));
    return keys
      .map((k) => byKey.get(k))
      .filter((opt): opt is SortOption<ReservationSortKey> => Boolean(opt));
  }, [t, keys ? keys.join(",") : ""]);
}
