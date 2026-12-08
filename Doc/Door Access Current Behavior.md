# Door Access Current Behavior

> **Purpose:** Comprehensive, authoritative description of the Door Access and Open/Close Duty feature as it exists in the codebase right now. Written in plain language for church administrators, based strictly on the real code, database schema, server routes, and automated test suite.

---

## 1. Overview

The Door Access feature provides secure, flexible entry management for the church instrument room across single bookings and recurring series. It allows administrators to assign door entry instructions to reservations, manage up to 10 smart lock passcodes, and lets staff volunteer for open and close duties directly from the schedule.

**Roles Involved:**
- **Member (Owner):** The person who booked the instrument. Can view their assigned door access details on approved or ongoing reservations (or see an "Access is being prepared" notice), but never sees staff closing volunteers or secret codes on cancelled/rejected bookings.
- **Other Member:** Any other church member. Has zero visibility into door access, passcodes, temp codes, or staff opening/closing names.
- **Room Servant (`room_servant`):** A key-holder staff member. Restricted to viewing the read-only Room Schedule Dashboard and holding **one narrow write permission**: volunteering to open or close single non-ended approved/ongoing reservations. Cannot view secret codes, manage passcodes, or alter other door access types.
- **Admin (`admin`):** Full operational control. Can generate passcodes, set any door access type (Fingerprint, Passcode, Temp code, or "I will open"), tick open/close duties, filter by missing access, and manage reservations.
- **Super Admin (`super_admin`):** Full admin privileges plus system-wide configuration, push notification preferences, and account management.

---

## 2. Access options on a reservation

Admins and Super Admins configure door access inside `ReservationDetailModal` (`RoomAccessCard`); staff can also volunteer via Dashboard quick checkboxes.

### 1. Fingerprint (`doorAccessType = 'fingerprint'`)
- **What it does & who sets it:** Stores a bilingual descriptive note instructing the member on fingerprint enrollment or verification. Set by Admins and Super Admins.
- **When allowed:** Editable on `pending`, `approved`, and `ongoing` reservations. Blocked once completed, cancelled, rejected, auto-rejected, or expired (`409`).
- **What it clears:** Overwrites any previously assigned passcode, temp code, or opener ID, while preserving independent closing duty (`doorCloserAdminId`).
- **What counts as "access set":** Requires a non-empty trimmed message (1–300 characters).
- **Series behavior:** Can be applied to a single reservation or propagated to all future active occurrences in a recurring series (`scope: "series"`).

### 2. Passcode (`doorAccessType = 'passcode'` + `doorPasscodeId`)
- **What it does & who sets it:** Links a reservation to a confirmed 6–12 digit passcode from the 10-slot smart lock passcode pool. Set by Admins and Super Admins.
- **When allowed:** Editable on `pending`, `approved`, and `ongoing` reservations, provided the selected passcode slot is marked **Confirmed on lock**. Blocked on completed or finished statuses (`409`).
- **What it clears:** Clears previous fingerprint messages, temp codes, or opener IDs while keeping closing duty intact.
- **What counts as "access set":** Requires a valid referenced passcode UUID pointing to an existing passcode row.
- **Series behavior:** Can be applied to a single reservation or an entire recurring series (`scope: "series"`).

### 3. Temp code (`doorAccessType = 'temp_code'` + `doorTempCode`)
- **What it does & who sets it:** Stores a temporary, single-use numeric PIN (digits only, 1–32 characters). Set by Admins and Super Admins.
- **When allowed:** **Strictly allowed only on `approved` or `ongoing`** reservations. Attempting to set a temp code on a `pending` reservation or finished status returns `409` / `400`.
- **What it clears:** Clears previous fingerprint notes, passcode links, or opener IDs while preserving closing duty.
- **What counts as "access set":** Requires a non-empty string of digits (1–32 chars).
- **Series behavior:** **Single reservation scope only.** The series toggle is hidden in the UI, and the server strictly rejects any temp code update submitted with `scope: "series"` (`400`).

### 4. "I will open" (`doorAccessType = 'opener'` + `doorOpenerAdminId`)
- **What it does & who sets it:** Voluntarily assigns an Admin, Super Admin, or Room Servant as the physical door opener (`door_opener_admin_id`). Set by Admins, Super Admins, and Room Servants.
- **When allowed:** Allowed only on non-ended `approved` or `ongoing` reservations (`OPENER_ALLOWED_STATUSES`). Blocked once ended or in finished statuses.
- **What it clears:** Replaces other access methods with the opener record. Clearing access or switching types clears `doorOpenerAdminId`.
- **What counts as "access set":** Requires a valid staff ID and active staff record.
- **Series behavior:** Admins can apply opener duty across an entire series; Room Servants are restricted to single-booking updates only (`403` on series duty).

### Independent Closing Duty (`doorCloserAdminId`)
- **What it does & who sets it:** Tracks an independent staff closing volunteer (`doorCloserAdminId`) compatible with any of the 4 access options or even an unset reservation ("No access set").
- **When allowed:** Non-ended `approved` or `ongoing` reservations.
- **What it clears:** Ticking or unticking closing duty never modifies `doorAccessType`, fingerprint messages, passcode links, temp codes, or opener records.
- **What counts as "access set":** Closing duty **does not** count as door access. A reservation with a closer and no access method still shows **"No access set"**, remains in the **"Access missing"** filter, and increments the missing-access header chip.
- **Series behavior:** Admins can toggle close duty across a series; Room Servants operate on single bookings.

---

## 3. Door Passcodes list (admin)

Managed in the **Door Passcodes** admin tab (`DoorPasscodesTab`):
- **Slot Capacity & Generation:** Manages exactly 10 persistent slots (`1` through `10`). Generating selects a length from `6` to `12` digits (default `6`), rejects weak codes (all repeated digits, strictly ascending or descending sequences, or duplicates already in use), and allocates the lowest missing slot number. If all 10 slots are occupied, generating returns `409` (`AllSlotsUsedError`).
- **Confirmation Gate:** Newly generated passcodes start with `confirmedOnLock = false` and **cannot be assigned** to any reservation until the admin manually marks them confirmed on the physical door lock (`400` validation error if assigned unconfirmed).
- **Labels & Inline Editing:** Passcode labels save inline on blur or Enter (up to 80 characters). Passcode rows in the reservation detail card highlight with a green **"Suggested"** badge and sort first when the label matches the reservation owner or musician full name (case-insensitive exact match).
- **Linked Reservations & Stale Pill (`StalePill`):** Each passcode row displays chips showing linked reservations (status, Cairo time, musician/owner name). A red **"Stale"** pill appears when a passcode has at least 1 linked reservation and every linked reservation is either finished (`completed`, `cancelled`, `rejected`, `auto_rejected`, `expired`) or ended more than **30 minutes ago** in Cairo time (`Africa/Cairo`). Passcodes with 0 links (free) or active/recent upcoming links are not stale.
- **Deletion:** Deleting a passcode sets `doorPasscodeId = null` on all linked reservations (`ON DELETE SET NULL`), showing a warning to remove the code from the physical lock first. Deleting slot 10 and generating a new code automatically reuses slot 10.

---

## 4. Dashboard (admin and room servant)

- **Badges & Colors:** Today and Upcoming approved/ongoing rows display green or amber badges:
  - **Access Set (Green):** `"Access: Fingerprint"`, `"Access: Code"`, `"Access: Temp code"`, or opener variants (`"Opens: {name}"`, `"Opens and closes: {name}"`, `"Opens: {A} · Closes: {B}"`).
  - **Access Unset (Amber):** `"No access set"`.
  - **Closer Companion Badge (Neutral Stone):** When a closer is assigned alongside a non-opener access state or unset access, a companion badge (`"Closes: {name}"`) renders right beside the primary badge.
  - **Omission:** Past rows and inactive statuses (`pending`, `cancelled`, `rejected`, etc.) omit badges entirely.
- **Tap Behavior:** Admin tap opens `ReservationDetailModal` with the **Door access** card already expanded. Room Servant tap opens **nothing** (row detail modal opening is disabled for room servants).
- **Quick Checkboxes:** Today and Upcoming non-ended `approved`/`ongoing` rows render click-isolated **"I will open"** and **"I will close"** checkboxes (`PUT /api/admin/reservations/:id/door-duty`). Admins can toggle anyone; Room Servants can volunteer open only when unset, close only when nobody else is closing, and untick only their own tick.
- **"Access missing" Filter:** `ReservationFiltersPopover` includes an **"Access missing"** filter option using `doorAccessSet` from the list payload, filtering upcoming/ongoing unconfigured rows.
- **Header Count Chip:** The portal header displays a clickable `accessMissingCount` chip (counting active `approved`/`ongoing` future reservations without valid access set). Closing duty alone does not reduce this count. Clicking the chip activates the Dashboard filter.

---

## 5. Member view (`MemberRoomAccessCard`)

Rendered inside `ReservationDetailModal` exclusively for the verified reservation owner (never for other members; admins see `RoomAccessCard`):
- **When Hidden:** Hidden entirely on `cancelled`, `rejected`, `auto_rejected`, and `expired` bookings.
- **Fingerprint State:** Displays the fingerprint note verbatim in a green-bordered card.
- **Passcode State:** Displays the numeric code in an isolated LTR mono font (`dir="ltr"`) with the timing note:
  - *English:* `"Works from 15 minutes before the start until 30 minutes after the end."`
  - *Arabic:* `"يعمل من 15 دقيقة قبل الموعد وحتى 30 دقيقة بعد انتهائه."`
- **Temp Code State:** Displays the temp code in an isolated LTR mono font with the once-only note:
  - *English:* `"Works once only."`
  - *Arabic:* `"يُستخدم مرة واحدة فقط."`
- **Opener State ("I will open"):** Displays the green notice card:
  - *English:* `"{Name} will open the door for you."`
  - *Arabic:* `"سيقوم {Name} بفتح الباب لك."`
- **Closing Duty Privacy:** Closing volunteer names (`doorCloserAdminId`) are **never** shown to members.
- **Unset State ("Access is being prepared"):** Approved or ongoing bookings without access configured display an amber/stone preparing card:
  - *English:* `"Access is being prepared — Entry instructions for the instrument room will appear here once set by the administration."`
  - *Arabic:* `"جارٍ تجهيز بيانات الدخول — ستظهر تعليمات الدخول لغرفة الآلات هنا فور تجهيزها من قِبل الإدارة."`
- **Pending Reservations:** Pre-assigned codes or opener notes remain visible to the owner while a booking is pending.

---

## 6. Notifications

- **Bell Notifications (In-App):** Stored as structured text keys with parameters, dynamically translating into the viewer's current language (English or Arabic). New instant-instrument auto-approved member submissions (excluding edits and `bookedByAdmin`) send **one** bell notification to admins.
- **Web Push Notifications:** Dispatched via VAPID and Service Worker (`/public/sw.js`). Admin push preferences include an **"Auto-Approved Reservations"** category toggle (default `ON` for Admin/Super Admin; Room Servants never receive admin push alerts). Push bodies say room access needs preparation or is ready.
- **Emails:** Dispatched via Gmail SMTP in English. Explain that room access is being prepared or ready.
- **Strict Privacy Guarantee:** Bell notifications, push alerts, emails, and server logs **never** contain passcode digits, temporary codes, or fingerprint messages (`redactErrorForLog` masks all `code`, `tempCode`, `message` keys).

---

## 7. Permissions table

| Action | Owner (Member) | Other Member | Room Servant | Admin | Super Admin |
|---|---|---|---|---|---|
| List passcodes | Not Allowed | Not Allowed | Not Allowed | Allowed | Allowed |
| Create / delete / edit passcode | Not Allowed | Not Allowed | Not Allowed | Allowed | Allowed |
| Set room access (Fingerprint / Passcode / Temp code) | Not Allowed | Not Allowed | Not Allowed | Allowed | Allowed |
| Tick "I will open" / "I will close" (Duty) | Not Allowed | Not Allowed | **Allowed** (Single, non-ended) | Allowed | Allowed |
| Untick another person's open/close duty | Not Allowed | Not Allowed | **Not Allowed** | Allowed | Allowed |
| Series scope door access or duty | Not Allowed | Not Allowed | **Not Allowed** | Allowed | Allowed |
| See passcode digits / temp code / fingerprint note | **Allowed** (If status allows) | Not Allowed | Not Allowed | Allowed | Allowed |
| See opener name | **Allowed** (Opener notice) | Not Allowed | Read-Only | Allowed | Allowed |
| See closer name | **Not Allowed** (Hidden) | Not Allowed | Read-Only | Allowed | Allowed |

---

## 8. Rules and limits in force

- **Working Hours & Timezone:** 9:00 AM – 10:00 PM Africa/Cairo time (`09:00–22:00`). Duty and access cannot be changed after a reservation's end time passes (`409`).
- **Completed & Finished Lock:** Completed, cancelled, rejected, auto_rejected, and expired reservations are locked. Server rejects all access/duty updates (`409`).
- **HTTP Status Codes on Violations:**
  - `400`: Validation errors (invalid temp code format, unconfirmed passcode, fingerprint message too long, temp code with series scope).
  - `403`: Forbidden (Room Servant attempting series duty, door passcodes access, `/door-access` put routes, or unticking another staff member's tick).
  - `404`: Reservation or passcode not found.
  - `409`: Conflict (trying to edit completed/ended reservations, setting temp code on pending booking, or passcode slot full `AllSlotsUsedError`).

---

## 9. Scenarios

### 1. Admin: Generate, Label, Confirm, and Assign Passcode
- **Starting State:** Door passcodes list has free slots; unassigned approved reservation.
- **Steps:** Admin opens Door Passcodes tab, selects length (e.g. 6 digits), clicks Generate Code, types inline label `"Youssef Hanna"`, toggles **Confirmed on lock**, opens reservation detail, expands Room access, selects Passcode tab, sees slot highlighted as Suggested, clicks **Assign Passcode**.
- **Expected Result:** Passcode assigned (`doorAccessType = 'passcode'`); Dashboard shows `"Access: Code"`; owner modal shows passcode and timing note.
- **Verification:** Covered by unit tests (`door-passcode-logic.test.ts`, `door-access-logic.test.ts`) and live verification checks `O1`–`O5`.

### 2. Room Servant: View Dashboard, Volunteer Open and Close, Untick Own
- **Starting State:** Logged in as Room Servant; unset approved Today reservation.
- **Steps:** Opens Admin Portal (lands directly on Room Schedule Dashboard). Sees `"No access set"`. Ticks **"I will open"** checkbox. Badge updates to `"Opens: [My Name]"`. Ticks **"I will close"**. Badge updates to `"Opens and closes: [My Name]"`. Unticks Open.
- **Expected Result:** Duty updates instantly via `PUT /api/admin/reservations/:id/door-duty`; row tap opens no modal; server blocks unticking another staff member (`403`).
- **Verification:** Covered by unit test `planDoorDutyMutation` and live verification checks `O2`, `O3`, `O4`.

### 3. Member: Viewing Assigned Access vs Preparing State vs Cancelled
- **Starting State:** Member logged in, viewing My Reservations.
- **Steps:** Opens modal for an approved reservation with a Passcode set, then another with no access set, then a cancelled one.
- **Expected Result:** Passcode booking shows code box and timing note; unset approved booking shows amber **"Access is being prepared"** card; cancelled booking hides the door access card entirely.
- **Verification:** Covered by `sanitizeMemberDetailWithDoorAccess` tests and live verification checks `O1`, `O5`, `O8`.

---

## 10. Gaps and risks

- **Physical Smart Lock Time Synchronization:** The server enforces Cairo timezone rules and time windows, but the physical smart lock clock must be manually set to Cairo time by an admin to match.
- **Imou Open API Omitted:** Passcodes generated in the portal must still be manually entered into the physical lock keypad or Imou mobile app; deletion relies on admin discipline.
- **Staff Renaming / Deletion:** If a staff member is deleted from `admins`, active opener/closer names immediately clear or revert because lookups join live against `admins`.
- **UNVERIFIED ITEMS:**
  - Physical keypad acceptance of generated 6–12 digit codes and single-use temp codes on the real Imou lock.
  - Production database execution of migration `0015` (`0000`–`0015` full 16-file chain on an empty database).
  - Live production environment deployment.

---

## 11. Files

| Category | File Path | Plain-Language Purpose |
|---|---|---|
| **Database & Migrations** | `src/db/schema.ts` | Master schema (`door_passcodes`, `reservations` door access + opener/closer FKs, `admin_push_preferences`). |
| | `drizzle/0012_dizzy_fixer.sql` to `0015_cuddly_namorita.sql` | Declarative SQL migrations for passcodes, access columns, push toggles, and open/close duty columns. |
| **Server Logic & Services** | `src/services/door-access-logic.ts` | Validation, conflict rules, room access updates, and open/close door duty mutation planning. |
| | `src/services/door-passcode-logic.ts` | Passcode generator, length checks, weak pattern filters, slot allocation, and Cairo end+30m stale logic. |
| **Server API Routes** | `src/server/admin.ts` | Admin endpoints for door passcodes CRUD, door access PUT, door duty PUT, stats, and Room Servant RBAC. |
| | `src/server/reservations.ts` | Member reservation detail endpoints with secure door access sanitization. |
| **Notifications & Security** | `src/lib/safe-fetch.ts` / `src/server/error-response.ts` | Error log redactor masking secret codes, temp codes, and fingerprint messages. |
| | `src/server/push.ts` / `src/server/notifications.ts` | Web Push dispatch with auto-approved preferences and localized bell alerts. |
| **Admin UI Components** | `src/components/admin/tabs/DashboardTab.tsx` | Schedule day-grouped lists, access badges, two-pill closer badges, and click-isolated duty checkboxes. |
| | `src/components/admin/RoomAccessCard.tsx` | Modal card for Admins/Super Admins to configure Fingerprint, Passcode, Temp code, and Opener. |
| | `src/components/admin/tabs/DoorPasscodesTab.tsx` | 10-slot passcode manager with length selector, generator, inline labels, lock confirmation, and Stale pills. |
| | `src/components/admin/ReservationFiltersPopover.tsx` | Filter popover supporting the "Access missing" filter and active filter chips. |
| **Member UI Components** | `src/components/MemberRoomAccessCard.tsx` | Member-facing room access card displaying fingerprint notes, LTR passcode/temp code chips, and preparing states. |
| **Locales & Tests** | `src/locales/en.json` & `ar.json` | Comprehensive bilingual Arabic RTL and English LTR translations. |
| | `src/lib/door-access.test.ts` & `src/services/door-access-logic.test.ts` | Automated unit tests covering sanitization, badge descriptors, missing access counters, and duty mutation rules. |
| **Documentation** | `Doc/Door Access.md`, `ARCHITECTURE.md`, `FEATURES_REFERENCE.md`, `feature.md`, `description.md`, `Design Baseline & Contract Agreements.md`, `Door Access Final Report.md`, `Door Access Current Behavior.md` | Authoritative project documentation and final/current behavior guides. |

---

### What Works, What You Must Do Yourself, and Top 3 Risks

1. **What works:** Passcode generation, weak pattern filtering, 10-slot management, confirmation gate, stale pill evaluation, fingerprint notes, temp code single-use rules, "I will open" / "I will close" duty checkboxes, Room Servant narrow write permissions, Dashboard green/amber badges, missing-access filter and header chip, member LTR code isolation and preparing states, auto-approved admin notifications, log sanitization, and 50/50 passing unit tests.
2. **What you must do yourself:** Run `npm run db:migrate:prod` against your production database (`DATABASE_URL_DIRECT`), change the physical Imou lock admin password from `123456`, set the lock clock to Cairo time, and enter generated passcodes into the physical keypad under church members' full names.
3. **Top 3 Risks:**
   - **Manual Lock Sync:** Because Imou Open API integration is excluded, admins must manually add and delete passcodes on the physical lock keypad or lock app; forgetting to delete a stale code leaves a live door entry method active.
   - **Hardware Clock Drift:** If the physical smart lock clock drifts away from Africa/Cairo time, time-windowed passcodes may unlock outside their intended reservation schedule.
   - **Staff Account Deletion:** Deleting an admin or room servant account that was assigned as an opener or closer clears their record, immediately reverting the reservation row to unset.
