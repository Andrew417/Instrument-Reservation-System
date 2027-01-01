import React, { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Search,
  CalendarDays,
  BookmarkCheck,
  MessageSquare,
  Bell,
  Shield,
  Guitar,
  Calendar,
  CornerDownLeft,
  X,
  LayoutDashboard,
} from "lucide-react";
import type { Instrument } from "../AvailabilityCalendar";
import type { AppView, NavAdminTab } from "../../lib/url-nav";
import {
  addDaysToDateString,
  formatDisplayDate,
  getTodayDateString,
} from "../../lib/date-utils";
import { getInstrumentDisplayName } from "../../lib/instrument-display";

export interface QuickJumpAdminTab {
  id: string;
  label: string;
  Icon?: React.ComponentType<{ className?: string }>;
  count?: number;
  section: "operations" | "super_admin";
}

interface QuickJumpItem {
  key: string;
  group: "views" | "admin" | "dates" | "instruments";
  title: string;
  subtitle?: string;
  badge?: string | number;
  Icon: React.ComponentType<{ className?: string }>;
  keywords: string;
  onSelect: () => void;
}

export interface QuickJumpPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  hasAdminTabAccess: boolean;
  isAdminOrSuperAdmin: boolean;
  isRoomServant: boolean;
  adminTabs: QuickJumpAdminTab[];
  instruments: Instrument[];
  onNavigateView: (view: AppView, opts?: { adminTab?: NavAdminTab }) => void;
  onSelectAdminTab: (tabId: NavAdminTab) => void;
  onSelectInstrument: (instrument: Instrument) => void;
  onJumpToDate: (dateStr: string) => void;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const QuickJumpPalette: React.FC<QuickJumpPaletteProps> = ({
  isOpen,
  onClose,
  hasAdminTabAccess,
  isAdminOrSuperAdmin,
  isRoomServant,
  adminTabs,
  instruments,
  onNavigateView,
  onSelectAdminTab,
  onSelectInstrument,
  onJumpToDate,
}) => {
  const { t, i18n } = useTranslation();
  const isRTL = i18n.language === "ar";
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setActiveIndex(0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen]);

  const allItems = useMemo<QuickJumpItem[]>(() => {
    const items: QuickJumpItem[] = [];
    const today = getTodayDateString();
    const tomorrow = addDaysToDateString(today, 1);
    const nextWeek = addDaysToDateString(today, 7);

    // Core screens
    items.push(
      {
        key: "view-calendar",
        group: "views",
        title: t("nav.availabilityCalendar"),
        subtitle: t("quickJump.screenLabel", { defaultValue: "Screen" }),
        Icon: CalendarDays,
        keywords: "calendar schedule availability تقويم جدول",
        onSelect: () => onNavigateView("calendar"),
      },
      {
        key: "view-my-reservations",
        group: "views",
        title: t("nav.myReservations"),
        subtitle: t("quickJump.screenLabel", { defaultValue: "Screen" }),
        Icon: BookmarkCheck,
        keywords: "my reservations bookings حجوزاتي",
        onSelect: () => onNavigateView("my_reservations"),
      },
      {
        key: "view-chat",
        group: "views",
        title: t("nav.chat", { defaultValue: "Chat" }),
        subtitle: t("quickJump.screenLabel", { defaultValue: "Screen" }),
        Icon: MessageSquare,
        keywords: "chat messages محادثة رسائل",
        onSelect: () => onNavigateView("chat"),
      },
      {
        key: "view-notifications",
        group: "views",
        title: t("nav.alerts"),
        subtitle: t("quickJump.screenLabel", { defaultValue: "Screen" }),
        Icon: Bell,
        keywords: "notifications alerts إشعارات تنبيهات",
        onSelect: () => onNavigateView("notifications"),
      },
    );

    if (hasAdminTabAccess) {
      items.push({
        key: "view-admin",
        group: "views",
        title: isRoomServant
          ? t("admin.roomServantTitle", { defaultValue: "Room Schedule" })
          : t("nav.adminPortal"),
        subtitle: t("quickJump.screenLabel", { defaultValue: "Screen" }),
        Icon: Shield,
        keywords: "admin portal console إدارة",
        onSelect: () =>
          onNavigateView("admin_portal", { adminTab: "dashboard" }),
      });
    }

    // Admin tabs
    if (hasAdminTabAccess && adminTabs.length > 0) {
      for (const tab of adminTabs) {
        items.push({
          key: `admin-tab-${tab.id}`,
          group: "admin",
          title: tab.label,
          subtitle:
            tab.section === "super_admin"
              ? t("common.superAdmin")
              : t("common.admin"),
          badge: tab.count && tab.count > 0 ? tab.count : undefined,
          Icon: tab.Icon || LayoutDashboard,
          keywords: `${tab.label} ${tab.id.replace(/_/g, " ")} admin tab`,
          onSelect: () => onSelectAdminTab(tab.id as NavAdminTab),
        });
      }
    }

    // Quick calendar dates
    const trimmed = query.trim();
    if (ISO_DATE_RE.test(trimmed)) {
      items.push({
        key: `date-custom-${trimmed}`,
        group: "dates",
        title: t("quickJump.jumpToDateValue", {
          date: formatDisplayDate(trimmed),
          defaultValue: `Go to ${formatDisplayDate(trimmed)}`,
        }),
        subtitle: trimmed,
        Icon: Calendar,
        keywords: `${trimmed} date jump calendar`,
        onSelect: () => onJumpToDate(trimmed),
      });
    }

    items.push(
      {
        key: "date-today",
        group: "dates",
        title: `${t("common.today")} — ${formatDisplayDate(today)}`,
        subtitle: t("quickJump.calendarDate", { defaultValue: "Calendar date" }),
        Icon: Calendar,
        keywords: `today ${today} اليوم`,
        onSelect: () => onJumpToDate(today),
      },
      {
        key: "date-tomorrow",
        group: "dates",
        title: `${t("quickJump.tomorrow", { defaultValue: "Tomorrow" })} — ${formatDisplayDate(tomorrow)}`,
        subtitle: t("quickJump.calendarDate", { defaultValue: "Calendar date" }),
        Icon: Calendar,
        keywords: `tomorrow ${tomorrow} غدا`,
        onSelect: () => onJumpToDate(tomorrow),
      },
      {
        key: "date-next-week",
        group: "dates",
        title: `${t("quickJump.inOneWeek", { defaultValue: "Next Week" })} — ${formatDisplayDate(nextWeek)}`,
        subtitle: t("quickJump.calendarDate", { defaultValue: "Calendar date" }),
        Icon: Calendar,
        keywords: `next week ${nextWeek} الأسبوع القادم`,
        onSelect: () => onJumpToDate(nextWeek),
      },
    );

    // Instruments
    for (const inst of instruments) {
      const displayName = getInstrumentDisplayName(inst, isAdminOrSuperAdmin);
      items.push({
        key: `inst-${inst.id}`,
        group: "instruments",
        title: displayName,
        subtitle: inst.type,
        badge:
          isAdminOrSuperAdmin && inst.alias
            ? inst.alias
            : inst.isOutOfService
              ? t("common.outOfService")
              : undefined,
        Icon: Guitar,
        keywords: `${inst.name} ${inst.alias || ""} ${inst.type} ${displayName}`,
        onSelect: () => onSelectInstrument(inst),
      });
    }

    return items;
  }, [
    t,
    query,
    hasAdminTabAccess,
    isAdminOrSuperAdmin,
    isRoomServant,
    adminTabs,
    instruments,
    onNavigateView,
    onSelectAdminTab,
    onSelectInstrument,
    onJumpToDate,
  ]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show compact starter list: views + admin tabs + dates + first 6 instruments
      const nonInst = allItems.filter((i) => i.group !== "instruments");
      const firstInst = allItems
        .filter((i) => i.group === "instruments")
        .slice(0, 6);
      return [...nonInst, ...firstInst];
    }
    return allItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle || "").toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q),
    );
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!isOpen) return;
    const activeEl = listRef.current?.querySelector<HTMLElement>(
      `[data-qjp-index="${activeIndex}"]`,
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, isOpen]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredItems.length === 0 ? 0 : (prev + 1) % filteredItems.length,
      );
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        filteredItems.length === 0
          ? 0
          : (prev - 1 + filteredItems.length) % filteredItems.length,
      );
      return;
    }
    if (e.key === "Enter" && filteredItems[activeIndex]) {
      e.preventDefault();
      const chosen = filteredItems[activeIndex];
      onClose();
      chosen.onSelect();
    }
  };

  if (!isOpen) return null;

  const groupLabels: Record<QuickJumpItem["group"], string> = {
    views: t("quickJump.groups.views", { defaultValue: "Screens" }),
    admin: t("quickJump.groups.admin", { defaultValue: "Admin Tabs" }),
    dates: t("quickJump.groups.dates", { defaultValue: "Calendar Dates" }),
    instruments: t("quickJump.groups.instruments", {
      defaultValue: "Instruments",
    }),
  };

  const groupedOrder: QuickJumpItem["group"][] = [
    "views",
    "admin",
    "dates",
    "instruments",
  ];

  let runningIndex = -1;

  return (
    <div
      className="fixed inset-0 z-[160] bg-stone-950/55 backdrop-blur-xs flex items-start justify-center p-4 pt-[12vh] animate-in fade-in duration-100"
      onClick={onClose}
      dir={isRTL ? "rtl" : "ltr"}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("quickJump.title", { defaultValue: "Quick Jump" })}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="glass-modal w-full max-w-lg rounded-2xl border overflow-hidden shadow-2xl animate-in zoom-in-95 duration-150"
      >
        {/* Search Input */}
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-stone-200/90">
          <Search className="w-4 h-4 text-amber-800 shrink-0" />
          <input
            ref={inputRef}
            id="quick-jump-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("quickJump.placeholder", {
              defaultValue: "Jump to a tab, instrument, or YYYY-MM-DD date…",
            })}
            className="flex-1 min-w-0 bg-transparent text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none !border-0 !bg-transparent"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-pointer"
              aria-label={t("common.clear")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <input
            type="date"
            aria-label={t("quickJump.pickDate", { defaultValue: "Pick a date" })}
            onChange={(e) => {
              if (e.target.value) {
                onClose();
                onJumpToDate(e.target.value);
              }
            }}
            className="hidden sm:block h-7 px-2 rounded-lg border border-stone-200 bg-stone-50 text-[11px] font-semibold text-stone-700 cursor-pointer shrink-0"
            title={t("quickJump.pickDate", { defaultValue: "Jump to date" })}
          />
          <button
            type="button"
            onClick={onClose}
            className="px-1.5 py-0.5 rounded-md border border-stone-200 bg-stone-100 text-[10px] font-bold text-stone-500 hover:text-stone-800 cursor-pointer shrink-0"
          >
            Esc
          </button>
        </div>

        {/* Results */}
        <div
          ref={listRef}
          className="max-h-[55vh] overflow-y-auto overscroll-contain p-2 space-y-2"
        >
          {filteredItems.length === 0 ? (
            <div className="py-10 text-center text-xs text-stone-500">
              {t("common.noResults")}
            </div>
          ) : (
            groupedOrder.map((groupKey) => {
              const groupItems = filteredItems.filter(
                (i) => i.group === groupKey,
              );
              if (groupItems.length === 0) return null;
              return (
                <div key={groupKey} className="space-y-0.5">
                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    {groupLabels[groupKey]}
                  </div>
                  {groupItems.map((item) => {
                    runningIndex += 1;
                    const idx = runningIndex;
                    const isHighlighted = idx === activeIndex;
                    const Icon = item.Icon;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        data-qjp-index={idx}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => {
                          onClose();
                          item.onSelect();
                        }}
                        className={`w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded-xl text-start transition cursor-pointer ${
                          isHighlighted
                            ? "bg-amber-100/85 text-amber-950"
                            : "text-stone-700 hover:bg-stone-100"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                              isHighlighted
                                ? "bg-amber-800 text-white"
                                : "bg-stone-100 text-stone-600 border border-stone-200"
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">
                              {item.title}
                            </div>
                            {item.subtitle && (
                              <div className="text-[10px] text-stone-500 truncate">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.badge !== undefined && (
                            <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-200/80 text-[10px] font-bold tabular-nums">
                              {item.badge}
                            </span>
                          )}
                          {isHighlighted && (
                            <CornerDownLeft className="w-3.5 h-3.5 text-amber-800 shrink-0" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        {/* Footer hints */}
        <div className="hidden sm:flex items-center justify-between px-4 py-2 border-t border-stone-200/80 bg-stone-50/70 text-[10px] text-stone-500">
          <div className="flex items-center gap-3">
            <span>↑↓ {t("quickJump.hintNavigate", { defaultValue: "Navigate" })}</span>
            <span>↵ {t("quickJump.hintOpen", { defaultValue: "Open" })}</span>
            <span>Esc {t("common.close")}</span>
          </div>
          <span>
            / {t("quickJump.hintSearch", { defaultValue: "Focus search" })}
          </span>
        </div>
      </div>
    </div>
  );
};
