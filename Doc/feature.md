# Church Instruments Reservation Platform — Comprehensive Feature Documentation

## Booking Core

- **Unified reservation form (Category & Specific Instrument in one view)** — `ReservationFormModal` combines specific instrument booking and category requests with two connected dropdowns: Category (defaults to **Piano**; categories are `Piano`, `Drums`, `Percussion`, `Violin`, `Audio Equipment`) and Instrument (including `✨ Any available [Category] (Admin will assign)` when `can_be_requested` is enabled). Selecting "Any available" submits `isTypeRequest: true`, `instrumentId: null` in `pending` status without blocking calendar slots until assigned.
- **Instrument visibility levels & out-of-service flag** — four DB `visibility_level` values: `public` (everyone), `musician` (visible & directly bookable by Musicians and Admins only; filtered out for regular users), `room_stock` (Admins only, assigned to type requests), and `service` (dedicated to a linked church service via non-null `service_id`; visible/bookable only by assigned service members + Admins, excluded from type-request assignment, and hidden from booking when the service is archived). Separately, `is_out_of_service` marks broken/unavailable units and disables booking and assignment.
- **`service` + `instant` booking rule** — instruments configured with `visibility_level = 'service'` and `booking_mode = 'instant'` bypass all hard limits 1–6 (including submission rate and series occurrence limits) and auto-approve immediately for authorized service members and admins, **including `outside_church` usage** (approved-slot conflicts, `09:00–22:00` Cairo hours, and fee snapshot/acknowledgment still apply).
- **Instrument alias system & display rules** — optional `alias` field editable in `InstrumentFormModal`. Regular users see `${name} - ${alias}` outside calendar column headers, while admins see the clean inventory name with a dedicated violet alias badge (`bg-violet-50 text-violet-800 border-violet-200`).
- **Availability Calendar pricing display** — daily fee pills are omitted from Availability Calendar column headers; outside-church fees appear in outside booking workflows, payment settings, and `InstrumentDetailModal`.
- **Role-based default landing view** — on launch/login, regular members open on **My Reservations** (`my_reservations`), while Admins and Super Admins open on the **Availability Calendar** (`calendar`). Room Servants navigate to the read-only **Room Schedule** view.
- **Church Services (`services` & `user_services`)** — Admins create, rename, archive/restore, and safely delete services (`ServicesTab`) and assign/revoke members (`ServiceUsersModal` / `UserDetailModal`). Revoking a member's service atomically cancels future `pending` and `approved` bookings on that service's instruments (`"Service access revoked"`), notifies the member, and writes to `service_assignment_audit_log`.
- **Musician user role (`is_musician`) & Trusted user status (`is_trusted`)** — independent flags on `users`, managed exclusively by Super Admin via `UserDetailModal` / `PromoteUserModal` and logged in `musician_status_audit_log` and `trusted_status_audit_log`. Trusted users auto-approve direct bookings on Manual and Instant instruments and bypass limits 1–6 (conflicts and Category Type Request `pending` status still apply).
- **Category request settings & auto-expiration** — `instrument_type_settings` controls `can_be_requested` and `flat_fee_outside` (locked at submission). Unassigned type requests whose start time passes auto-reject with `"Not assigned before the start time"`.
- **Smart instrument assignment engine (`AssignInstrumentModal`)** — prioritizes **Room Stock → Musician → Public** (excluding `service` and `is_out_of_service`), supports single bookings, series batch/partial assignment, and reassigning approved bookings. Editing date/time/duration on an approved type request resets it to `pending` and clears `instrument_id = null`.
- **Fair usage (hard limits 1–6)** — Soft caps 1–4 (active count, per-day count, max duration, concurrent same-type) downgrade to `pending`; Hard caps 5–6 (max series occurrences, hourly rate limit) block submission. Bypassed by Admins, Trusted users, global `bypass_hard_limits`, and `service` + `instant` instruments.
- **Outside-church usage & Instapay confirmation** — snaps `fee_snapshot` at submission, requires fee acknowledgment, and enables Instapay screenshot upload (max 5MB) plus **Save / Confirm Paid** (`POST /api/reservations/:id/confirm-paid`) in `ReservationDetailModal`, emailing approved admins and inserting `reservation_paid` notifications.
- **Recurring series** — Weekly cadence UI (`1–4` weeks interval) integrated directly inside `ReservationFormModal` (dedicated `SeriesBuilderModal` removed) with real-time conflict scanning and 1-click **"Skip Conflicting Dates"** (which prunes conflicts and submits with `patternType = 'custom'`).
- **Editing reservations (`EditReservationModal`) & Full-Day Transform** — Series edits open directly on the series view offering **weekday-only** date shifting (`shiftType = 'weekday'`). `completed` reservations are locked across all UI entry points and backend routes. Admins can edit duration up to Full Day (`13h`, `09:00–22:00`) or use **Transform to Full Day** (`POST /api/admin/reservations/:id/transform-full-day`).
- **Legacy Band Pack Compatibility** — Multi-instrument Band Pack UI creation, Pack Roster views, and the Band Collaborator ministry badge were removed from the frontend; `reservations.band_pack_id` and `band_pack_items` lookup remain on the backend strictly for historical records.

---

## Pre-Handover Condition Check & No-Show Tracking

- **Condition Check (`ConditionCheckModal`)** — captures inspector name, `pristine` vs `reported_issues`, quick condition tags, notes, Cairo timestamp, and up to **8MB** photo proof. Open before start time and for **30 minutes after start time** (`status IN ('approved', 'ongoing') AND NOW() < lower(time_range) + INTERVAL '30 minutes'`); locked once `completed`.
- **No-Show Tracking** — Admins can mark or unmark `completed` reservations as No-Show within **48 hours** after `end_time` (`NO_SHOW_WINDOW_HOURS = 48`).

---

## Messaging (`ReservationChatView`) & Notifications

- Accessible via the dedicated top/bottom navigation **Chat** tab (`UserChatView`) and inside `ReservationDetailModal`, featuring a two-pane desktop / single-pane mobile layout with decoupled mobile header back navigation, 48-hour post-event grace period, quick inquiry chips, read receipts, intelligent Cairo timestamps, Gmail SMTP dispatch, and Web Push deep-linking (`/public/sw.js` + VAPID).

---

## Admin Portal (`AdminPortal.tsx`) & Room Servant Mode

- **6 Stat Cards (`AdminStatCards`)**: Pending Requests, Account Approvals, Today's Bookings, Upcoming Approved Bookings, Total Instruments, Active Users.
- **Dashboard Tab (Default)**: Approved/ongoing/completed schedule grouped by day with **`Today`**, **`Upcoming`**, and **`Past`** sub-tabs, `ReservationFiltersPopover` (including **"Access missing"** filter), green access/opener badges (`Access: Fingerprint / Code / Temp code`, `Opens: {name}`, `Opens and closes: {name}`, `Opens: {A} · Closes: {B}`), amber `No access set` badges, companion `Closes: {name}` badges on `approved`/`ongoing` Today & Upcoming rows, click-isolated `"I will open"` / `"I will close"` checkboxes on non-ended rows, and a portal header `accessMissingCount` chip. Tapping a Today/Upcoming/Past row opens `ReservationDetailModal` with the **Door access** card expanded for admins.
- **Door Passcodes Tab (`DoorPasscodesTab`, Admin/Super Admin only)**: 10-slot smart-lock passcode manager (`1..10`) with length selector (`6–12` digits, default `6`), weak-code filtering, lowest-slot allocation, inline labels, `confirmedOnLock` gate, linked reservation chips showing musician/owner names, and Cairo `end + 30m` `Stale` pills.
- **Room Servant (`room_servant`)**: Restricted to `Dashboard` (`Room Schedule`) with read-only access badges and other staff names, no detail modal on row tap, no stat cards, no missing-access chip, no handover export, no calendar slot details, no push/email alerts, and **one narrow write permission**: `PUT /api/admin/reservations/:id/door-duty` on single non-ended `approved`/`ongoing` bookings (open when unset, close when nobody else closing, untick own only; `403` on passcodes, door-access, series duty, and push settings).
- **Operations Tabs**: `Dashboard`, `Door Passcodes`, `Review` (`All`/`Today`/`Pending` quick tabs, series cards, assign/reassign, 48h no-show, sticky mobile `BulkSelectionBottomBar`), `Approvals`, `Instruments`, `Services`, `Users` (`UserDetailModal`, `BookOnBehalfModal`), `Analytics` (`AnalyticsTab` with Recharts date-range KPIs, bars, pie, weekday/hour charts, heatmap, daily trend, and top musicians), and `Notification Settings` (per-admin push toggles incl. `notifyAutoApproved` default on + Super Admin email mutes).
- **Super Admin Tabs**: `Admin Accounts` (Admins & Room Servants), `Trusted Status` (3 sortable audit sub-tabs: Trusted, Musician, Service Assignments), `Hard Limits`, and `Payment Settings`.
- **Key-Holder Handover Sheet (`HandoverSheetModal`)**: Day/Week approved bookings exported as styled XLSX, CSV, Print/PDF, or Arabic-formatted WhatsApp broadcast (`\u2066` phone isolation).

---

## Room Door Access (`RoomAccessCard` & `MemberRoomAccessCard`)

- **Four Options + Independent Closer**: **Fingerprint** (bilingual default template naming musician/owner; editable on `pending`/`approved`/`ongoing`, single or series), **Passcode** (select from confirmed 10-slot passcodes with matching-name suggestion highlight; editable on `pending`/`approved`/`ongoing`, single or series), **Temp code** (trimmed digits only up to 32 chars; editable only on `approved`/`ongoing`, **single reservation only**), and **I will open** (`door_opener_admin_id`; editable only on non-ended `approved`/`ongoing`, single or series for admins, single only for room servants), plus independent **I will close** (`door_closer_admin_id`, compatible with any option or unset access without clearing `"No access set"`). Completed, ended, and finished reservations are read-only.
- **Member Visibility**: Reservation owners see their fingerprint note, passcode (+ 15 min before / 30 min after window note), temp code (+ works once note), opener notice (*"{name} will open the door for you."*), or `"Access is being prepared"` when unset on `approved`/`ongoing` (still showing pre-assigned codes on `pending`, hidden on `cancelled`/`rejected`/`auto_rejected`/`expired`). Closer duty is never shown to members, and nothing is exposed in lists, non-owners, Room Servant secret fields, notifications, push, emails, or error logs.
- **Auto-Approved Alerts**: New instant-instrument member auto-approvals (excluding edits and `bookedByAdmin`) send one bell, one push (`notifyAutoApproved`), and one email alert per submission/series to admins without including any code.

---

## Policy Explainer & PWA Onboarding Sequence

- **Policy Explainer (`PolicyExplainerModal`)** — Opens **only when manually triggered** via the header `"How Booking Works?"` button (controlled by `hard_limits.show_policy_explainer_to_users`, default `true`). Renders bilingually (RTL Arabic / LTR English) across **6 feature cards** (Booking Modes, Category Requests, In-Church vs Outside-Church, Fair Usage Limits, Recurring/Quick Re-Book/Edits, and Chat/Alerts/Condition Check).
- **Sequential PWA Prompts (`useAppModalSequence` & `InstallAppPrompt`)** — Coordinates `PolicyExplainerModal` → `InstallAppPrompt` (Chromium native install or iOS Safari / Android Chrome instructions) → `PushNotificationPrompt`.

---

## Auth & Accounts

- **Registration & Login**: Registers with Name, **Email (unique across `users` and `admins`)**, Phone Number, and Password; logs in with **Email + Password**.
- **Lockouts & Email OTP Reset**: 5 failed logins lock the account for 15 minutes (`failed_login_attempts`). Forgot Password sends a 6-digit **Email OTP** via Gmail SMTP (`password_reset_otps`; 10-min expiry, max 3 requests/hr, 15-min lockout after 5 failed attempts).
- **Resilience**: Super Admin idempotently seeded at startup; critical user approval/rejection and session revocation wrapped in `withRetry<T>`.
