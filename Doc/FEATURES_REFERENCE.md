# Church Instrument Reservation Platform — Complete Features Reference

> **Documentation Purpose:** This document serves as the comprehensive, authoritative feature catalog for the platform. It is structured with zero fluff and maximum technical precision, allowing engineers and AI models to understand all business workflows, user journeys, admin controls, and edge cases.

---

## 1. Authentication & Role-Based Access Control (RBAC)

### 1.1 Account Registration & Approval Workflow
- **Identifiers & Credentials:** Registration collects **Full Name, Email Address (unique across `users` and `admins`), Egyptian/mobile Phone Number, and Password**. Login authenticates using **Email Address + Password**.
- **Approval Gate:** Newly registered members start in `approval_status = 'pending'`. They cannot log in or reserve instruments until an Admin or Super Admin approves their registration via the Admin Portal (`ApprovalsTab`).
- **Email Notifications on Registration:**
  - Upon registration, automated emails are dispatched to church administrators alerting them of the new registration (and Web Push alerts sent to admins with `notifyNewRegistrations` enabled).
  - Registration and reservation request email alerts can be muted/unmuted globally in Notification Settings (Super Admin).
  - Upon approval by admin, the member receives an automated confirmation email welcoming them.

### 1.2 Security & Rate Limiting
- **Password Storage:** Salted and hashed using `bcryptjs` (cost factor 10).
- **Login Lockout:** 5 consecutive failed login attempts trigger an automatic 15-minute lockout tracked by email in `failed_login_attempts`.
- **Password Reset Flow (Email OTP):**
  - Member enters registered email → system generates a 6-digit cryptographic OTP.
  - OTP is hashed and stored in `password_reset_otps` with a 10-minute expiry.
  - Rate-limited to max 3 OTP requests per rolling hour (with 60-second resend cooldown) and 5 verification attempts before a 15-minute lockout.
  - Dispatched via Gmail SMTP with church-branded email styling.
- **Server-Side Session Store:** Custom database-backed `sessions` table supporting sliding-window activity expiry (`lastActiveAt` updated on requests). Rejecting/deleting a user atomically revokes all active sessions via `withRetry`.

### 1.3 Role Hierarchy & Permissions
| Role / Flag | Capabilities | Unique Privileges & Restrictions |
|---|---|---|
| **Member (`user`)** | Browse catalog, check calendar, submit single/recurring bookings, chat on reservations, condition checks (within window), view Ministry Profile, use Quick Re-Book. | Standard fair usage rules apply. Can submit Category Type Requests for enabled categories. |
| **Musician (`is_musician`)** | Independent boolean flag on `users`, managed exclusively by Super Admin. | **Direct Access:** Can see and directly book `musician`-tier instruments on the calendar. Standard fair usage applies unless also Trusted. |
| **Trusted (`is_trusted`)** | Independent boolean flag on `users`, managed exclusively by Super Admin. | **Auto-approval bypass:** Direct reservations are instantly approved on both Manual and Instant instruments and bypass limits 1–6 (slot conflicts still apply; Type Requests remain `pending`). |
| **Room Servant (`room_servant`)** | Stored in `admins` table with `role = 'room_servant'`. Room Schedule operator with open/close duty volunteering. | Opens directly to `Room Schedule` (`DashboardTab`: Today / Upcoming / Past approved reservations) showing read-only access/duty badges (`Access: ...`, `Opens: ...`, `Closes: ...`, or `No access set`) with no codes or fingerprint notes, plus inline `"I will open"` / `"I will close"` checkboxes on single non-ended `approved`/`ongoing` rows. Can volunteer `open` only when unset, `close` only when nobody else is closing, and untick only their own tick. Tapping a row opens no detail modal. No stat cards, no missing-access chip, no Passcodes/Review/Settings tabs, no handover export, no calendar slot details (`canViewCalendarDetails = false`), and no admin email/push alerts. Backend allows `GET /api/admin/reservations`, `GET /api/admin/reservations/:id`, and `PUT /api/admin/reservations/:id/door-duty` (`scope: "single"` only) while returning `403` on `/api/admin/door-passcodes*`, `PUT /api/admin/reservations/:id/door-access`, and `/api/push/preferences`. |
| **Admin (`admin`)** | Full operational console: review requests, assign/reassign instruments, edit/cancel/full-day-transform bookings, manage instruments & services, approve/manage members, chat with members, export handover sheets, view analytics. | Can book on behalf of members (admin recorded via `booked_by_admin`); self-bookings auto-approve. Account actions protected by transactional retry logic (`withRetry`). |
| **Super Admin (`super_admin`)** | Full admin powers + create/promote/demote/delete Admin & Room Servant accounts, configure Hard Limits & Policy Explainer visibility, set Instapay payment info, configure email mutes, bulk delete reservations, grant/revoke Trusted & Musician status. | Idempotently seeded at startup; protected from deletion or demotion. Sole role permitted to grant/revoke Trusted and Musician status. |

### 1.4 Trusted, Musician & Service Assignment Audit Logs
- **Audit Tracking (3 Logs in `TrustedStatusTab`):**
  - `trusted_status_audit_log`: Tracks Trusted grants/revocations by Super Admin (`target_user_id`, `granted_by_admin_id`, `action`, `created_at`).
  - `musician_status_audit_log`: Tracks Musician grants/revocations by Super Admin.
  - `service_assignment_audit_log`: Tracks Church Service grants/revocations by Admins (`service_id` displayed in a teal pill).
- **Interactive Multi-Column Sorting:** All 3 sub-tabs support ascending/descending sorting by Date & Time (`created_at`), Action (`action`), Target Member (`target_user_name`), Authorized Admin (`granted_by_admin_name`), and `service_name` / `reason`.

---

## 2. Instrument Inventory, Visibility Levels, Services & Type Requests

### 2.1 Instrument Units, Categories, Aliases & Visibility
- **Standard Categories (`src/constants/instruments.ts`):** `Piano` (default; replaced legacy `Keyboard` in migration `0010`), `Drums`, `Percussion`, `Violin`, `Audio Equipment`.
- **Instrument Alias System (`alias`):**
  - Admins can assign an optional text alias to each instrument (e.g., `"red piano"`, `"acoustic stage 1"`) in `InstrumentFormModal`.
  - **Regular Member View:** Everywhere outside calendar column headers, regular users see `${name} - ${alias}`.
  - **Admin View:** Admins see the clean inventory name (`${name}`) alongside a dedicated **violet** alias badge (`bg-violet-50 text-violet-800 border-violet-200`), visually distinct from Instant (emerald) and Manual (amber) badges.
  - **Dropdown Option Formatting:** Lists append service and alias brackets cleanly (e.g., `Grand Piano (Piano) — [Youth Fellowship] - [Alias Name]`).
- **Visibility Levels (`instruments.visibility_level` — 4 enum values):**
  - **`public`**: Visible and bookable by all approved users.
  - **`musician`**: Visible and directly bookable by Musicians (`is_musician`) and Admins/Super Admins only. Hidden from regular users at the DB query level.
  - **`room_stock`**: Visible to Admins/Super Admins only. Cannot be booked directly; reserved for administrator assignment to Type Requests.
  - **`service`**: Dedicated to a specific church ministry/service (`service_id` required by DB check constraint). Visible and bookable only by users assigned to that service (`user_services`) + Admins/Super Admins. Excluded from Type Request assignment candidates. When paired with `booking_mode = 'instant'`, bypasses all limits 1–6 and auto-approves immediately — including `outside_church` usage.
- **Out-of-Service Flag (`is_out_of_service`):** Independent boolean toggle (not a visibility level) for broken/unavailable units. Clearly badged across admin and calendar views; booking and assignment are disabled. (`is_reserve_pool` exists in DB schema for legacy compatibility and is hardcoded `false` in API mutations).
- **Availability Calendar Display:** Column headers show clean instrument names with violet alias badges underneath. Daily outside-fee pills are omitted from column headers to keep the timetable uncluttered; fees appear in outside-church reservation workflows and Instrument Detail specs.
- **Role-Based Default Landing View:**
  - **Regular Members & Room Servants:** Land on **My Reservations** (`my_reservations`) on launch. (Room Servants access their schedule via the Admin/Room Schedule portal tab).
  - **Admins & Super Admins:** Land on the master **Availability Calendar** (`calendar`).

### 2.2 Church Services & Access Management
- **Services System (`services`, `user_services`):**
  - Managed in `ServicesTab` (create, rename, archive, restore, delete) and assigned to members via `ServiceUsersModal` or `UserDetailModal`.
  - **Archive/Restore:** Archiving blocks new assignments and hides all instruments linked to that service from booking for everyone. Existing reservations remain intact.
  - **Delete Guard:** Deleting a service is allowed only when 0 members and 0 instruments reference it; otherwise returns exact usage counts.
  - **Revoke Cascade & Audit:** Revoking a service from a member atomically cancels all future `pending` and `approved` reservations on that service's instruments with cancellation reason `"Service access revoked"`, notifies the member (Web Push, bell, email), and logs the event in `service_assignment_audit_log`.

### 2.3 Category & Specific Instrument Selection (Unified Reservation Form)
- **Unified Form (`ReservationFormModal`):** Specific unit booking and category requests share one streamlined form with two connected dropdowns: **Category** (defaults to `Piano`) and **Instrument** (lists visible instruments in that category plus `✨ Any available [Category] (Admin will assign)` when `can_be_requested` is enabled).
- **Category Configuration (`instrument_type_settings`):**
  - **`can_be_requested`**: Admin-controlled boolean toggle per category.
  - **`flat_fee_outside`**: Fixed rental fee in EGP locked at submission time (`fee_snapshot`) for outside-church category requests.
- **Invariants:**
  - Type requests **always start in `pending` status** (even for Trusted users) and do not block calendar slots until assigned.
  - Counts toward active reservation limits (a recurring series counts as 1).
  - **Auto-Expiration:** Unassigned type requests whose start time passes are automatically marked `rejected` with `"Not assigned before the start time"` and the requester is notified.

### 2.4 Admin Assignment & Reassignment Engine (`AssignInstrumentModal`)
- **Smart Prioritization:** Candidate instruments are ranked: **1. Room Stock → 2. Musician → 3. Public** (`service` and `is_out_of_service` instruments excluded).
- **Conflict Notices & Series Support:** Conflicting or out-of-service units are disabled with clear explanations. On recurring series, admins can assign one instrument across all dates, or approve fitting dates and reject conflicting ones with an explicit reason.
- **Reassignment & Edit Reset:** Approved reservations can be reassigned to another unit. Editing date, time, or duration on an approved type request resets it to `pending` and clears `instrument_id = null`.

### 2.5 Booking Modes & Instrument Removal
- **Instant Mode:** Regular user `in_church` submissions auto-approve immediately if within limits 1–6.
- **Service + Instant Rule:** Instruments with `visibility_level = 'service'` and `booking_mode = 'instant'` bypass all limits 1–6 and auto-approve immediately for assigned service members and admins — **including `outside_church` usage** (conflict checks, working hours, and fee snapshot/acknowledgment still apply).
- **Manual Mode:** Regular user submissions (including `service` + `manual`) enter `pending` awaiting admin review unless the member is Trusted.
- **Instrument Removal Cascade:** Soft-retiring or deleting an instrument with future bookings cancels all future `pending` and `approved` reservations with reason `"Instrument retired or under maintenance"` and notifies impacted members.

---

## 3. Core Booking Engine & Fair Usage

### 3.1 Working Hours & Timezone Rules
- **Strict Working Bounds:** **9:00 AM – 10:00 PM** (`09:00–22:00`) Africa/Cairo time (`Africa/Cairo`). Full-day reservations span `09:00–22:00` (13 hours).
- No reservation can start before 09:00 or end after 22:00.

### 3.2 In-Church (Free) vs. Outside-Church (Paid)
- **In-Church Usage:** 100% free for church liturgies, rehearsals, choir practices, and meetings.
- **Outside-Church Usage:**
  - Carries a per-day fee configured per instrument (or `flat_fee_outside` for category requests), locked at submission onto `fee_snapshot`.
  - Normally starts in `pending` for admin verification regardless of Instant mode, **except** `service` + `instant` instruments (which auto-approve immediately).
  - **Payment & Confirmation Flow:** After fee acknowledgment and approval, members view Super Admin Instapay details in `ReservationDetailModal`, upload an Instapay transfer screenshot (max 5MB, `POST /api/reservations/:id/payment-screenshot`), and click **Save / Confirm Paid** (`POST /api/reservations/:id/confirm-paid`) — which emails approved admins (`admin` / `super_admin`) and creates `reservation_paid` bell notifications. Admins can inspect or remove the screenshot.

### 3.3 Conflict Invariant
- Two `approved` reservations can never overlap on the same physical instrument, enforced in logic and via PostgreSQL `tstzrange` exclusion constraint.
- **No user—including Admins, Super Admins, Trusted users, and `service` + `instant` bookings—can override an approved slot conflict.**
- Approving a pending request automatically sets any conflicting pending requests for that slot to `auto_rejected` with `"Another reservation was approved for this time slot"`.

### 3.4 Fair Usage System (Hard Limits 1–6)
Configurable live by Super Admin in `HardLimitsTab`:
1. **`max_active_reservations` (default 5):** Combined `pending` + `approved` count (series counts as 1). *(Soft Cap → Pending)*
2. **`max_reservations_per_day` (default 5):** Same Cairo calendar day count globally. *(Soft Cap → Pending)*
3. **`max_duration_hours` (default 5):** Single reservation length cap. *(Soft Cap → Pending)*
4. **`max_concurrent_per_type` (default 2):** Overlapping active bookings in the same category (series evaluates per occurrence). *(Soft Cap → Pending)*
5. **`max_series_occurrences` (default 8):** Maximum dates in a single recurring series submission. *(Hard Cap → Blocks submission)*
6. **`max_submissions_per_hour` (default 10):** Rolling 1-hour submission rate limit. *(Hard Cap → Blocks submission)*
- **Exemptions:** Admins/Super Admins, Trusted users, global `bypass_hard_limits` toggle, and `service` + `instant` direct bookings bypass limits 1–6.

### 3.5 Floating Alert Overlay & Dynamic Form Ergonomics
- Fixed viewport overlay (`z-[220]`, `role="alert"`, `aria-live="assertive"`) displays limit/validation errors with actionable recovery instructions (`getLimitMessage(error).nextStep`) and directional alignment (`sm:right-5` / `sm:left-5`), without shifting form layout.
- Auto-expanding notes textarea, 2-column slot grid, and highlighted recurring toggle.

---

## 4. Recurring Series Booking & Edits

### 4.1 Series Builder (`ReservationFormModal`)
- Integrated directly into `ReservationFormModal` (dedicated `SeriesBuilderModal` removed).
- **Weekly Cadence UI:** User toggles Weekly repeat, sets interval (`1–4` weeks) and occurrence count at a consistent start time and duration.
- **Conflict Prevention & 1-Click Skip:** Real-time scan highlights conflicts against approved slots and working hours. Clicking **"Skip Conflicting Dates"** automatically prunes conflicts and submits internally with `patternType = 'custom'`.

### 4.2 Series Editing & `completed` Lock (`EditReservationModal`)
- Opening an edit on a series jumps directly into the `"series"` editor view (intermediate chooser removed).
- **Date Shifting:** Supports **weekday-only shifting** (`shiftType = 'weekday'` via 7-column weekday picker with date-only preview highlighting past shifts).
- **Admin Full-Day Duration:** Admins editing a reservation can select Full Day (`13h`, `09:00–22:00`), or use **Transform to Full Day** (`POST /api/admin/reservations/:id/transform-full-day`) from `ReservationDetailModal`.
- **Completed Lock:** `status === 'completed'` reservations are locked across all UI buttons (`MyReservations`, `ReservationDetailModal`, `EditReservationModal`) and rejected server-side (`editReservation` / `editReservationSeries`).

### 4.3 Series Admin Management & Structured Rejection
- `ReviewTab` groups series occurrences into expandable cards with **Approve All**, **Reject All**, and per-occurrence actions.
- `RejectReasonModal` includes formatted Cairo date/time metadata, preset reasons, custom text, and a single-date vs. entire-remaining-series scope toggle.

---

## 5. Legacy Band Pack Compatibility Note

- Multi-instrument Band Pack UI creation, Pack Roster cards, and the "Band Collaborator" badge in `MusicianMinistryProfileModal` have been **removed** from the user interface.
- The `reservations.band_pack_id` database column, optional `bandPackId` parameter in `createReservation`, and `band_pack_items` lookup in `GET /api/reservations/:id` remain on the backend strictly for backward compatibility with historical data.

---

## 6. ⚡ 1-Tap Quick Re-Book (`QuickRebookCard`)

- **Availability:** Shown above `AvailabilityCalendar` for authenticated members and admins based on their own 90-day personal booking history (`GET /api/reservations/quick-rebook-suggestion`).
- **Intelligent Routine Detection:** Identifies recurring weekly service/instrument/time patterns, calculates the next upcoming Cairo date, checks live availability, and flags if already booked.
- **Customization & Sharing:** Compact inline `<select>` to switch routines, **"Change Details"** button to prefill `ReservationFormModal`, dismiss/restore toggle, and 1-tap WhatsApp group share receipt upon confirmation.

---

## 7. 📸 Pre-Handover Condition & Damage Check (`ConditionCheckModal`)

- **Inspection Window:** Available before the reservation starts and during the **first 30 minutes after start time** (`status IN ('approved', 'ongoing') AND NOW() < lower(time_range) + INTERVAL '30 minutes'`). Closed on `completed` or past the 30-minute cutoff.
- **Fields Captured:** Inspector name (`condition_checked_by`, pre-filled), Condition Status (`pristine` vs `reported_issues`), quick condition tags, notes (`condition_notes`), photo proof (up to **8MB**), and Cairo timestamp (`condition_checked_at`).

---

## 8. 🌟 Musician Ministry Profile (`MusicianMinistryProfileModal`)

- Accessible from the header user menu for regular members (hidden for admins/room servants or inside `AdminPortal`).
- Centered on Psalm 150:4 (*«سَبِّحُوا الرَّبَّ... سَبِّحُوهُ بِأَوْتَارٍ وَمِزْمَارٍ»*).
- **Metrics:** Worship hours served, services/rehearsals attended, reliability score (no-shows vs services), documented condition checks, and top instruments distribution.
- **3 Active Ministry Badges (`GET /api/reservations/ministry-stats`):**
  1. 🌟 **Faithful & Reliable Servant (خادم أمين وموثوق):** 0 no-shows and 2+ services.
  2. 🎵 **Dedicated Musician (عازف تسبيح مكرّس):** 6+ hours served.
  3. 🛡️ **Asset Caretaker (حارس أمانة الآلات):** 1+ documented condition checks.
- **1-Click WhatsApp Sharing:** Copy or share ministry summary card to WhatsApp.

---

## 9. 🔑 Key-Holder Handover Sheet & WhatsApp Broadcast (`HandoverSheetModal`)

- **Scope:** `approved` reservations only (excluding Room Servants from export access), recurring series unrolled into individual rows sorted chronologically.
- **Formats:** Styled **XLSX** (ExcelJS, navy headers, merged same-day Date/Day cells, status highlights), **CSV** (UTF-8 BOM, RFC 4180), **Print/PDF**, and **WhatsApp Broadcast** (uses Unicode directional isolation `\u2066phone\u2069`). Supports Day or 7-day Week view.

---

## 10. 💬 Two-Way In-System Messaging (`ReservationChatView`) & Gmail SMTP

- **Surfaces:** Accessible via the dedicated top/bottom navigation **Chat** tab (`UserChatView`) for both members and admins, and inside `ReservationDetailModal` ("Conversation & Notes" tab). (`AdminPortal` also supports `?adminTab=messaging` routing).
- **Layout & Features:** Two-pane 5:7 split on desktop, single-pane on mobile with decoupled top Back button, filter tabs (`All`, `Unread`, `Active`, `Closed`), multi-attribute search, `tel:` call button, quick inquiry chips, auto-expanding composer (`text-sm sm:text-xs`), date-aware Cairo timestamps, read receipts (`Check` / `CheckCheck`), floating scroll-to-latest button, and **48-hour post-event grace period** (completed: 48h after end; rejected/auto-rejected: 48h after creation; cancelled/expired: immediate lock).
- **Email & Push Alerts:** Messages trigger Gmail SMTP emails and OS Web Push alerts (respecting admin `notifyMemberMessages` preferences) alongside real-time unread badges.

---

## 11. 🔔 Multi-Device Web Push Notifications & Deep Linking

- Powered by `web-push`, VAPID keys, and `/public/sw.js` with `PushNotificationPrompt.tsx` onboarding.
- **Triggers:** Approvals, rejections, cancellations, auto-expirations, admin chat replies (for members); new registrations, new requests, payment confirmations (`reservation_paid`), and member chat replies (for `admin` / `super_admin` roles, excluding `room_servant`).
- **Deep Linking:** Notification clicks open targeted reservation modals, chat threads (`?reservationId=...&tab=chat`), or admin tabs, synced with `NotificationsModal.tsx` (which also supports inline admin approve/reject).

---

## 12. 📋 Admin Portal & Management System (`AdminPortal.tsx`)

### 12.1 Navigation & Role Scoping
- Desktop collapsible sidebar and mobile drawer managed via `App.tsx` event bus (`admin-tabs:update`), with full RTL support.
- **Room Servants (`room_servant`)** see **only** the read-only `Room Schedule` (`DashboardTab`) with no stat cards and no handover sheet export.

### 12.2 6 Clickable Admin Stat Cards (`AdminStatCards.tsx`)
2-column summary grid linking directly into filtered queues:
1. **Pending Requests** → jumps to `ReviewTab` (`pending` quick filter).
2. **Account Approvals** → jumps to `ApprovalsTab`.
3. **Today's Bookings** → jumps to `DashboardTab` (`Today`).
4. **Upcoming Approved Bookings** → jumps to `DashboardTab` (`Upcoming`).
5. **Total Instruments** → jumps to `InstrumentsTab`.
6. **Active Users** → jumps to `UsersTab`.

### 12.3 Operations & Super Admin Tabs
- **Dashboard (`DashboardTab`, Default):** Chronologically day-grouped approved/ongoing schedule with **`Today`**, **`Upcoming`**, and **`Past`** sub-tabs plus `ReservationFiltersPopover` (including **"Access missing"** filter on upcoming/ongoing unconfigured rows). On Today and Upcoming, `approved`/`ongoing` rows show emerald access/opener badges (`Access: Fingerprint / Code / Temp code`, `Opens: {name}`, `Opens and closes: {name}`, `Opens: {A} · Closes: {B}`) or amber `No access set`, plus a companion `Closes: {name}` badge when paired with non-opener or unset access, and click-isolated `"I will open"` / `"I will close"` checkboxes on non-ended rows (`Past` and inactive rows omit badges and checkboxes). Tapping a row opens `ReservationDetailModal` with the **Door access** card expanded for Admins; Room Servants can use their restricted duty checkboxes while row tapping opens nothing. Portal header shows a clickable **`accessMissingCount` chip** (not a 7th stat card) that filters Today or Upcoming by missing access.
- **Door Passcodes (`DoorPasscodesTab`, Admin/Super Admin only):** Manages up to 10 smart-lock passcode slots (`1..10`) with length selector (`6–12` digits, default `6`), weak-code filtering (blocks repeated digits, ascending/descending sequences, duplicates), lowest missing slot reuse, inline label editing, manual lock confirmation toggle (`confirmedOnLock`), linked reservation chips (with musician/owner name), and automatic red `Stale` pills once all linked reservations are finished or >30 minutes past end in Cairo time.
- **Review (`ReviewTab`):** Filterable reservation queue with `All` / `Today` / `Pending` quick tabs, `ReservationFiltersPopover`, series grouping, smart Assign/Reassign actions, Approve/Reject, No-Show toggle (within **48 hours** post-end-time via `NO_SHOW_WINDOW_HOURS = 48`), Cancel, and mobile sticky `BulkSelectionBottomBar` (with Super Admin bulk permanent delete).
- **Account Approvals (`ApprovalsTab`):** Status tabs (`Pending`, `Approved`, `Rejected`, `All`), search, approve/reject with atomic session purge, and permanent deletion.
- **Instruments (`InstrumentsTab`):** Full CRUD (`InstrumentFormModal`), alias editing, visibility (`public` / `musician` / `room_stock` / `service`), `is_out_of_service` toggle, retire (`RetireInstrumentModal`), and delete (`DeleteInstrumentModal`).
- **Services (`ServicesTab` + `ServiceUsersModal`):** Create, rename, archive/restore, delete services, and assign/revoke members.
- **Users (`UsersTab` + `UserDetailModal`):** Directory search, standing & limit stats, Book on Behalf (`BookOnBehalfModal`), deactivate/reactivate/delete, service assignment, Trusted toggle, and Role/Musician promotion (`PromoteUserModal`).
- **Analytics (`AnalyticsTab`):** Recharts dashboard with `Last 7 Days` / `Last 30 Days` / `Last 90 Days` / `Custom Range` presets, KPI summary cards, Most-Used Instruments bar chart (count/hours toggle), Category distribution pie chart, Peak Days & Peak Hours bar charts, Weekday × Hour Activity Heatmap, Daily Trend line chart, and Top Musicians table.
- **Notification Settings (`NotificationSettingsTab`):** Per-admin Web Push device subscription, test push trigger, and category toggles (`notifyNewRegistrations`, `notifyNewRequests`, `notifyMemberMessages`, and `notifyAutoApproved`, default on, Admin/Super Admin only); global registration/request email mute toggles (Super Admin only).
- **Super Admin Tabs:** `AdminAccountsTab` (Admins & Room Servants), `TrustedStatusTab` (Trusted / Musician / Service Assignment audit logs), `HardLimitsTab` (6 limits + global bypass), and `PaymentSettingsTab` (Instapay number & link).

---

## 13. 📖 Policy Explainer (`PolicyExplainerModal`)

- **Trigger & Admin Toggle:** Opens **only when manually triggered** by the user via the `"How Booking Works?"` / `"كيف تحجز؟"` header button (`#header-policy-help-btn`). Controlled globally by `hard_limits.show_policy_explainer_to_users` (default `true`).
- **Bilingual RTL/LTR:** Renders dynamically in Arabic (`dir="rtl"`) or English (`dir="ltr"`) via `t("policyExplainer.*")`.
- **6 Structured Feature Cards:**
  1. Booking Modes (Instant vs Manual + Admin/Trusted note).
  2. Request by Category (with auto-expiration warning).
  3. In-Church (Free) vs Outside-Church (Fee + Instapay).
  4. Fair Usage Limits (soft vs hard caps).
  5. Recurring Series, Quick Re-Book & Easy Edits.
  6. Communication, Alerts & Condition Check.

---

## 14. 🌐 Internationalization, Timezone & PWA Experience

- **Bilingual Arabic / English (`react-i18next`):** Arabic default (`dir="rtl"`), persistent language toggle, Egyptian church terminology, and strict Cairo wall-clock evaluation (`src/lib/date-utils.ts`).
- **PWA & Sequential Prompt Coordinator (`useAppModalSequence` & `useInstallPrompt`):**
  - Manifest (`/public/manifest.json`) + Service Worker (`/public/sw.js`).
  - Coordinates `PolicyExplainerModal` → `InstallAppPrompt` (native Chromium `beforeinstallprompt` or step-by-step iOS Safari / Android Chrome instructions) → `PushNotificationPrompt` without overlapping popups.

---

## 15. 🛡️ Database Resilience & Transaction Retry Patterns

- **`withRetry` Wrapper (`src/db/index.ts`):** Wraps critical operations (account approvals/rejections, session termination, status updates) with exponential backoff on transient pool timeouts or disconnects.
- **API Boundary Shielding (`src/server-app.ts`):** Dedicated `/api/*` 404 and error JSON handlers ensure API calls never leak SPA HTML fallbacks.

---

## 16. 🚪 Room Door Access Workflow (`RoomAccessCard` & `MemberRoomAccessCard`)

- **Four Access Options + Independent Closing Duty (`RoomAccessCard` & Dashboard checkboxes):**
  1. **Fingerprint:** Stores a bilingual-defaulted text note naming the musician (falling back to the owner) in the viewer's language; editable on `pending`, `approved`, and `ongoing`. Supports single or recurring `series` scope.
  2. **Passcode:** Links a reservation (single or `series` scope) to a confirmed passcode from the 10-slot `door_passcodes` pool. Rows whose label matches the owner or musician full name (case-insensitive) are highlighted and sorted first; unconfirmed codes cannot be assigned until marked confirmed on the real lock. Editable on `pending`, `approved`, and `ongoing`.
  3. **Temp code:** Stores a trimmed, digits-only temporary PIN (max 32 characters). Allowed **only on `approved` or `ongoing`** reservations and strictly **single reservation scope** (series toggle hidden in UI and rejected by server).
  4. **I will open (`opener`):** Voluntarily assigns an Admin, Super Admin, or Room Servant as the physical door opener (`door_opener_admin_id`). Allowed only on non-ended `approved` or `ongoing` reservations (`ON DELETE SET NULL`). Admins can assign single or series and replace/untick any opener (with confirmation); Room Servants can only tick single unset rows and untick themselves.
  - **I will close (`door_closer_admin_id`):** Independent closing volunteer checkbox compatible with all 4 access options or unset access (`ON DELETE SET NULL`). Closing duty never counts as door access (`accessMissingCount` stays unaffected if opening/access is unset).
- **Member Owner Visibility (`MemberRoomAccessCard` in `ReservationDetailModal`):**
  - Displays the fingerprint note, passcode (with *"Works from 15 minutes before the start until 30 minutes after the end."*), temp code (with *"Works once only."*), or opener notice (*"{name} will open the door for you."*). Closing duty is **never** shown or returned to members.
  - Shows *"Access is being prepared"* on `approved` or `ongoing` bookings without access set (including when a linked passcode or assigned opener account was deleted).
  - Hidden on `cancelled`, `rejected`, `auto_rejected`, and `expired`; retains pre-assigned codes on `pending` bookings. Admins viewing a reservation see the admin management card instead, never the member block.
- **Auto-Approved Notifications & Privacy:** Instant-instrument member submissions (not edits, skipped when `bookedByAdmin`) emit one admin bell notification, one push (`notifyAutoApproved`), and one email per single booking or series. Codes, temp codes, and fingerprint messages never appear in lists, non-owner views, Room Servant views, notifications, emails, or server error logs. `PUT /api/admin/reservations/:id/door-duty` always derives the actor from the authenticated session and ignores client-supplied staff IDs.
