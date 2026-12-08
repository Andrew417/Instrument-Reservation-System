# Church Instrument Reservation System — Project Description

---

## Overview

A mobile-first, bilingual (Arabic RTL / English LTR) web platform and PWA for managing the reservation of musical instruments owned by a church. Members and musicians can browse visible instruments, inspect real-time availability in Cairo time (`Africa/Cairo`), and submit single bookings, Category Type Requests, or weekly recurring series. The system supports two usage types: **In-Church** (free) and **Outside-Church** (paid with Instapay). Requests and operations are managed in a role-scoped Admin Portal with automated Gmail SMTP emails, Web Push notifications, handover exports, and analytics.

Two primary portals exist:

- **User Portal** — for registered church members and musicians
- **Admin Portal** — for Admins, Super Admins, and read-only Room Servants (`Room Schedule`)

---

## Actors & Roles

### Member (`user`)

A church member or musician who reserves instruments. Registers once with **Name, Email Address (unique), Phone Number, and Password** and requires admin approval (`approval_status = 'approved'`) before logging in with **Email + Password**. May optionally hold **Musician** (`is_musician`) and/or **Trusted** (`is_trusted`) flags.

### Musician Status (`is_musician`)

An independent per-user boolean flag, granted or revoked only by the Super Admin (audited in `musician_status_audit_log`). Grants visibility and direct booking access to `musician`-tier instruments on the calendar.

### Trusted User Status (`is_trusted`)

A per-user privilege flag, independent of instrument mode and `is_musician`, granted or revoked only by the Super Admin (audited in `trusted_status_audit_log`).

- **Booking effect:** Direct reservations by a Trusted user are always auto-approved on both Manual and Instant instruments, and bypass hard limits 1–6. *(Note: Category Type Requests still start in `pending` so admins can allocate a physical unit.)*
- **Not bypassed:** Conflict with an existing `approved` reservation for the same physical instrument and working hours (`09:00–22:00`).
- **Deactivation:** Persists across deactivation/reactivation. Grants no Admin Portal privileges.

### Room Servant (`room_servant`)

A key-holder / room schedule staff role stored in `admins` (`role = 'room_servant'`).

- Sees **only** the **Room Schedule** (`DashboardTab`: `Today` / `Upcoming` / `Past` approved/ongoing/completed reservations) inside `AdminPortal`, with read-only access badges (`Access: ...`, `Opens: ...`, `Closes: ...`, or `No access set`), no row-tap detail opening, and inline **"I will open"** / **"I will close"** volunteer checkboxes on single non-ended `approved`/`ongoing` rows.
- Can volunteer **"I will open"** only when door access is unset, **"I will close"** only when nobody else is closing, and untick only their own open/close tick.
- Does not see admin stat cards, the header missing-access chip, Door Passcodes, Review, or Settings tabs; cannot export handover sheets; cannot open reservation details from the main calendar (`canViewCalendarDetails = false`); and does not receive admin email or Web Push alerts.
- Enforced server-side via `requireAdminAuth` and `requireFullAdminRole`: permits `GET /api/admin/reservations`, `GET /api/admin/reservations/:id`, and `PUT /api/admin/reservations/:id/door-duty` (`scope: "single"` only), returns `403` on `/api/admin/door-passcodes*`, `PUT /api/admin/reservations/:id/door-access`, and `/api/push/preferences`, and strips all secret codes and fingerprint messages from reservation payloads.

### Admin (`admin`)

A privileged operator who manages the instrument catalog, church services, member approvals, and reservation reviews; assigns/reassigns instruments to Category Type Requests; transforms bookings to Full Day; marks No-Shows; chats with members; views Recharts analytics; and exports key-holder handover sheets. Admins can also book on behalf of members (`booked_by_admin = true`) or under their own account — always auto-approved if no conflict exists.

### Super Admin (`super_admin`)

Idempotently seeded at startup and protected from deletion/demotion. Has all Admin capabilities plus exclusive access to:

- Create, promote, demote, and delete Admin and Room Servant accounts (`AdminAccountsTab`)
- Grant/revoke **Trusted** and **Musician** status on member accounts (`PromoteUserModal`, `UserDetailModal`)
- View sortable audit logs (`TrustedStatusTab`: Trusted, Musician, Service Assignments)
- Edit global **Hard Limits** and **Policy Explainer** visibility (`HardLimitsTab`)
- Configure **Instapay** payment settings (`PaymentSettingsTab`)
- Mute/unmute global registration & reservation emails (`NotificationSettingsTab`)
- Permanently bulk-delete reservations

---

## Booking Evaluation Matrix

| Submitter / Case | `Instant` Instrument (Public/Musician) | `Manual` Instrument | `service` + `instant` Instrument | Category Type Request |
|---|---|---|---|---|
| **Regular Member (under limits, In-Church)** | Auto-approved | Pending | Auto-approved (assigned service members) | Pending |
| **Regular Member (over soft limits 1–4)** | Pending | Pending | **Auto-approved** (limits 1–6 bypassed) | Pending |
| **Regular Member (Outside-Church)** | Pending | Pending | **Auto-approved** (limits 1–6 bypassed) | Pending |
| **Trusted User (Direct / Outside-Church)** | Auto-approved | Auto-approved | Auto-approved | Pending |
| **Admin / Super Admin** | Auto-approved | Auto-approved | Auto-approved | Pending (until assigned) |

*(Approved-slot conflicts and `09:00–22:00` Cairo working hours are never bypassed by any user or mode.)*

---

## Instruments, Categories, Services & Visibility

Each instrument is an individually bookable unit with:

- Unique ID and name (e.g., `"Yamaha E09"`, `"Pearl Drum Kit #1"`)
- Optional **Alias** (`alias`) — shown to regular members as `${name} - ${alias}` outside calendar headers, while admins see the clean inventory name plus a violet alias badge (`bg-violet-50 text-violet-800 border-violet-200`)
- Standardized Category (`src/constants/instruments.ts`): **`Piano`** (default; replaced `Keyboard`), **`Drums`**, **`Percussion`**, **`Violin`**, **`Audio Equipment`**
- Photo, description, and outside-church daily fee (`outside_fee_per_day`)
- Booking mode: **`instant`** or **`manual`**
- Visibility level (`visibility_level`):
  - **`public`**: Visible and bookable by all approved users
  - **`musician`**: Visible and bookable directly by Musicians (`is_musician`) and Admins only
  - **`room_stock`**: Visible to Admins only; reserved for allocation to Category Type Requests
  - **`service`**: Dedicated to a specific church service (`service_id` required by DB constraint). Visible and bookable only by assigned members of that service (`user_services`) + Admins; excluded from Type Request candidates; hidden for booking when the service is archived.
- Out-of-service flag (`is_out_of_service`): Disables booking and assignment across the app without deleting historical data.

**Default Landing Screen on Launch:**
- Regular members (and Room Servants on initial portal load) open directly on **My Reservations** (`my_reservations`).
- Admins and Super Admins open directly on **Availability Calendar** (`calendar`).

---

## Reservation Types & Outside-Church Payment Flow

| Type | Location | Cost & Approval |
|---|---|---|
| `in_church` | Inside the church | Free |
| `outside_church` | External venue | Per-day instrument fee (or `flat_fee_outside` for Type Requests), snapshotted at submission (`fee_snapshot`) |

Outside-church fees appear inside outside-church booking/edit forms and Instrument Detail specs (kept off Availability Calendar column headers). Members must check the fee acknowledgment box before submitting.

1. User submits outside-church reservation (no payment upfront).
2. Reservation enters `pending` (unless Trusted, Admin, or `service` + `instant`, which auto-approve).
3. Once `approved`, user opens `ReservationDetailModal` to view Super Admin Instapay details, upload an Instapay screenshot (max 5MB), and click **Save / Confirm Paid** (`POST /api/reservations/:id/confirm-paid`) — triggering email + `reservation_paid` bell alerts to approved admins.

---

## Working Hours & Billing Days

- Strictly **9:00 AM – 10:00 PM** (`09:00–22:00`) Africa/Cairo time.
- Full-Day bookings span `09:00–22:00` (13 hours). Admins can convert eligible single bookings via **Transform to Full Day** (`POST /api/admin/reservations/:id/transform-full-day`).
- Outside-church billing unit is the church working day (1 continuous session = 1 billing day).

---

## Hard Limits (Fairness Rules)

Editable in `HardLimitsTab` by Super Admin (`hard_limits` table):

| Limit | Field | Default | Type & Scope |
|---|---|---|---|
| Max active reservations | `max_active_reservations` | 5 | Soft Cap (Pending + Approved; series = 1) → Pending |
| Max reservations per day | `max_reservations_per_day` | 5 | Soft Cap (global per Cairo calendar day) → Pending |
| Max duration per reservation | `max_duration_hours` | 5 | Soft Cap (hours per session) → Pending |
| Max concurrent same-type | `max_concurrent_per_type` | 2 | Soft Cap (overlapping active bookings per category) → Pending |
| Max occurrences per series | `max_series_occurrences` | 8 | Hard Cap (dates per series submission) → Blocked |
| Submission rate limit | `max_submissions_per_hour` | 10 | Hard Cap (rolling 1h requests) → Blocked |

Bypassed for Admins, Trusted users, global `bypass_hard_limits`, and `service` + `instant` instruments. (`hard_limits.show_policy_explainer_to_users` also toggles the header `"How Booking Works?"` guide button, default `true`).

---

## Recurring Reservations & Editing

- **Unified Form (`ReservationFormModal`):** Weekly repeat UI (interval `1–4` weeks) with live conflict simulation and 1-click **"Skip Conflicting Dates"** (which prunes conflicts and submits with `patternType = 'custom'`).
- **Editing (`EditReservationModal`):**
  - Series edits open directly in the series editor view using **weekday-only** date shifting (`shiftType = 'weekday'`).
  - `completed` reservations are strictly locked on both client UI and server routes.
  - Editing date/time/duration on an approved Type Request resets it to `pending` and clears `instrument_id = null`.
  - Editing an outside-church reservation (by non-Trusted/non-Admin on non-`service+instant`) or a Manual-mode instrument resets `approved` to `pending`.

---

## Category Type Requests & Smart Assignment

- Regular members can request `✨ Any available [Category]` for categories with `can_be_requested = true` in `instrument_type_settings`.
- Type requests always start in `pending`, do not block calendar slots until assigned, and auto-expire (`rejected`: `"Not assigned before the start time"`) if unassigned by start time.
- `AssignInstrumentModal` ranks candidates: **Room Stock → Musician → Public** (excluding `service` and `is_out_of_service`), and supports reassigning approved reservations.

---

## Reservation Statuses

`pending` · `approved` · `rejected` · `auto_rejected` · `cancelled` · `ongoing` · `completed` · `expired`

---

## Pre-Handover Condition Check & No-Show Tracking

- **Condition Check (`ConditionCheckModal`):** Open before start time and during the **first 30 minutes after start time** (`status IN ('approved', 'ongoing') AND NOW() < lower(time_range) + INTERVAL '30 minutes'`). Logs inspector name, `pristine` / `reported_issues`, quick condition tags, notes, Cairo timestamp, and up to **8MB** photo proof.
- **No-Show Tracking:** Admins can mark or unmark `completed` reservations as No-Show up to **48 hours** after `end_time` (`NO_SHOW_WINDOW_HOURS = 48`).

---

## Musician Ministry Profile

Celebrates church musicians around Psalm 150:4 with worship hours, attended services, reliability score, condition checks count, top instruments bars, WhatsApp blessing sharing, and **3 unlockable badges** (Faithful & Reliable Servant, Dedicated Musician, Asset Caretaker). *(The Band Collaborator badge and Band Pack UI were removed; `band_pack_id` remains on `reservations` for legacy compatibility.)*

---

## In-System Messaging, Web Push & Gmail SMTP

- Two-way `ReservationChatView` accessible via the dedicated **Chat** navigation tab (`UserChatView`) and inside `ReservationDetailModal`.
- Features two-pane desktop / single-pane mobile layout, 48-hour post-event grace period (completed/rejected), read receipts, quick inquiry chips, Web Push deep-linking (`/public/sw.js` + VAPID), and bidirectional Gmail SMTP emails.

---

## Admin Portal, Analytics, Services & Exports

- **Default Tab:** `Dashboard` (`Today` / `Upcoming` / `Past` day-grouped schedule + `ReservationFiltersPopover` including **"Access missing"** filter + green/amber access & opener/closer badges + inline **"I will open" / "I will close"** checkboxes on non-ended `approved`/`ongoing` Today & Upcoming rows + tap-to-open with Door Access expanded for admins).
- **Portal Header & 6 Stat Cards:** 6 clickable stat cards (Pending Requests, Account Approvals, Today's Bookings, Upcoming Approved Bookings, Total Instruments, Active Users) plus a clickable portal header **`accessMissingCount` chip** (not a 7th stat card) that jumps directly to unset bookings.
- **Tabs:** `Dashboard`, `Door Passcodes` (10-slot 6–12 digit code generator, weak-code check, lock confirmation, inline labels, linked reservation chips with musician/owner names, Cairo `end + 30m` Stale pills), `Review` (with `All`/`Today`/`Pending` quick tabs, series grouping, assign/reassign, 48h no-show, mobile bulk bar), `Approvals`, `Instruments`, `Services`, `Users`, `Analytics` (Recharts KPIs, bars, pie, heatmap, daily trend, top users), `Notification Settings` (per-admin push toggles including `notifyAutoApproved`, default on + Super Admin email mutes), plus Super Admin tabs (`Admin Accounts`, 3-sub-tab `Trusted / Musician / Service Audit Logs`, `Hard Limits`, `Payment Settings`).
- **Handover Sheet Export (`HandoverSheetModal`):** Day/Week approved bookings exported as styled XLSX, CSV, Print/PDF, or Arabic-formatted WhatsApp broadcast.

---

## Room Door Access

- **Access Options & Duty (`RoomAccessCard` & Dashboard):** Admins choose **Fingerprint** (bilingual default note naming the musician/owner; single or series), **Passcode** (lock-confirmed slot from `door_passcodes` with matching-name suggestion highlighting; single or series), **Temp code** (trimmed digits only, max 32 chars; `approved`/`ongoing` and **single reservation only**), or **I will open** (`door_opener_admin_id`; non-ended `approved`/`ongoing`, single or series), alongside an independent **I will close** toggle (`door_closer_admin_id`) compatible with any option or unset access. Fingerprint and Passcode remain editable on `pending`; completed, ended, and cancelled/rejected bookings are read-only/blocked.
- **Member View (`MemberRoomAccessCard`):** Only the reservation owner sees access info in `ReservationDetailModal` (fingerprint note, passcode + active window note, temp code + once-only note, opener notice `"{name} will open the door for you."`, or `"Access is being prepared"` when unset on `approved`/`ongoing`; pre-assigned codes remain visible on `pending`; hidden on `cancelled`/`rejected`/`auto_rejected`/`expired`). Closer duty is never shown or returned to members.
- **Security & Auto-Approved Alerts:** Codes and fingerprint notes are never exposed in list payloads, non-owner views, Room Servant views, notifications, push, email, or error logs; duty updates always derive the staff actor from the verified session. Instant-instrument member auto-approvals (new submissions only, skipped when `bookedByAdmin`) send one combined bell, push (`notifyAutoApproved`), and email notification to admins per booking or series.

---

## User Registration, Login & Forgot Password

| Action | Fields | Notes |
|---|---|---|
| Register | Name, Email, Phone Number, Password | Email unique across `users` & `admins`; requires admin approval |
| Login | Email, Password | 15-min lockout after 5 consecutive failures (`failed_login_attempts`) |
| Forgot Password | Email → 6-digit Email OTP → New Password | Sent via Gmail SMTP (`password_reset_otps`); 10-min expiry, max 3/hr, 15-min lockout after 5 failed attempts |

---

## Database Architecture & Schema Reference (`src/db/schema.ts`)

Running on PostgreSQL using Drizzle ORM with declarative migrations in `/drizzle/`:

1. **`users`**: `id`, `name`, `email` (unique), `phone_number`, `password_hash`, `is_trusted`, `is_musician`, `is_active`, `approval_status`, `created_at`
2. **`admins`**: `id`, `name`, `email` (unique), `phone_number`, `password_hash`, `is_super_admin`, `role` (`'admin' | 'super_admin' | 'room_servant'`), `approval_status`, `created_at`
3. **`services`**, **`user_services`**, **`service_assignment_audit_log`**: Church services, member assignments, and audit log
4. **`instruments`**: `id`, `name`, `alias`, `type`, `photo_url`, `description`, `outside_fee_per_day`, `booking_mode`, `visibility_level` (`'public' | 'musician' | 'room_stock' | 'service'`), `service_id`, `is_out_of_service`, `is_removed`, `is_reserve_pool`
5. **`instrument_type_settings`**: `type`, `can_be_requested`, `flat_fee_outside`, `updated_at`
6. **`reservations`** & **`reservation_series`**: `time_range` (`tstzrange`), `status`, `reservation_type`, `fee_snapshot`, `is_type_request`, `requested_type`, `booked_by_admin`, `band_pack_id` (legacy), `condition_*`, `payment_screenshot_url`, `is_no_show`, `no_show_marked_at`, `no_show_admin_id`, `exceeded_limits`, `door_passcode_id`, `door_access_type`, `door_access_message`, `door_temp_code`, `door_opener_admin_id`, `door_closer_admin_id`
7. **`door_passcodes`**: 10 smart-lock passcode slots (`id`, `slot_number` `1..10`, `code` `^[0-9]{6,12}$`, `label`, `confirmed_on_lock`, `created_at`)
8. **Auth & Notifications:** `sessions`, `failed_login_attempts`, `password_reset_otps`, `messages`, `notifications`, `push_subscriptions`, `admin_push_preferences` (including `notify_auto_approved`)
9. **Settings & Audits:** `hard_limits` (includes `show_policy_explainer_to_users`), `payment_settings`, `notification_settings`, `trusted_status_audit_log`, `musician_status_audit_log`, `role_audit_log`
