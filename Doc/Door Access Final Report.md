# Door Access Feature — Final Report (Stages 1–9)

This report covers the completed Door Access feature (Stages 1–8 plus Stage 9 **"I will open" and "I will close"** checkboxes) for the Church Instrument Reservation System. All nine stages have been implemented, documented, and tested end to end against the local sandbox database and live server. Production and the physical Imou smart lock have not been touched.

Labels used in this report:
- **DECIDED** — behavior explicitly confirmed in the requirements.
- **DEFAULT** — a practical choice made where exact behavior was open; documented clearly below so you can adjust later if needed.
- **UNVERIFIED** — cannot be checked without the physical smart lock hardware or a live production deployment.

---

## 1. Decision Ledger (DECIDED / DEFAULT / UNVERIFIED)

- **DECIDED** — Three room access options per reservation: Fingerprint (note shown to member), Passcode (chosen from the 10-slot lock pool), and Temp code (single-use code typed from the lock app).
- **DECIDED** — Fingerprint and Passcode remain editable on pending, approved, and ongoing reservations. Temp code is only editable on approved or ongoing reservations. Completed, cancelled, rejected, auto-rejected, and expired bookings are read-only for admins.
- **DECIDED** — Temp code validation accepts trimmed, non-empty digits only, up to 32 characters (no 4–12 digit rule).
- **DECIDED** — Temp code is always applied to a single occurrence only. The "Apply to all dates in this series" toggle is hidden in the modal when Temp code is selected, and the server explicitly rejects Temp code updates sent with series scope.
- **DECIDED** — Passcode pool holds up to 10 slots (numbered 1 to 10). Generating assigns the lowest missing slot and rejects weak patterns (all repeated digits, strictly ascending or descending sequences, or duplicates already in use). When all 10 slots are occupied, generating fails clearly with a full-pool error.
- **DECIDED** — Passcode length selector sits next to Generate and allows 6 to 12 digits (default 6). Existing slots remain editable regardless of length between 6 and 12 digits.
- **DECIDED** — Newly generated passcodes start unconfirmed and cannot be assigned to a reservation until the admin ticks Confirmed on lock.
- **DECIDED** — Passcode labels save inline on Enter or blur and accept up to 80 characters. Passcode rows inside the reservation Room access card highlight with a "Suggested" badge and sort first when the label matches the reservation owner or musician full name (case-insensitive exact match).
- **DECIDED** — Linked reservation chips under each passcode row display reservation status, formatted Cairo time, and the musician or owner name.
- **DECIDED** — Stale badge appears when a passcode has at least one linked reservation and every linked reservation is either finished (completed, cancelled, rejected, auto-rejected, expired) or ended more than 30 minutes ago in Africa/Cairo time. Passcodes with zero links or at least one active upcoming/recent link are not stale.
- **DECIDED** — Reservation detail API never embeds raw passcode digits directly on the admin reservation detail object; the Room access card looks up assigned passcodes from the Door passcodes data. Member detail only returns the assigned code/temp code/fingerprint message to the verified reservation owner when the reservation status allows it.
- **DECIDED** — Secret access details (passcode digits, temp code, fingerprint message) are stripped from all list views, other members' views, Room Servant views, bell notifications, push alerts, emails, and server error logs.
- **DECIDED** — New member auto-approved submissions (instant instruments, trusted members, or bypassed limits) send exactly one bell notification, one push alert (controlled by the Auto-Approved Reservations toggle for Admin & Super Admin, default ON), and one admin email per reservation or series. Edits and bookings created on behalf of a member by an admin skip this auto-approved admin notice.
- **DECIDED** — Dashboard Today and Upcoming tabs display green ("Access: Fingerprint", "Access: Code", "Access: Temp code") or amber ("No access set") badges alongside Approved or Ongoing rows, and omit them on Past and inactive rows. Admin tap opens the reservation modal with Room access already expanded; Room Servant sees badges read-only with no tap action, no header stat cards, and no missing-access chip.
- **DECIDED** — Portal header displays the clickable "missing access" chip next to Share, counting only Approved or Ongoing future reservations whose end time has not passed in Cairo time and whose access is unset. Selecting it filters the Dashboard via the "Access missing" option in the filter popover.
- **DEFAULT** — When an admin clicks Clear access on a reservation, all three access columns are cleared together so no stale fingerprint message or temp code remains attached.
- **DEFAULT** — Clearing access across a recurring series asks for confirmation first and only updates upcoming active occurrences in that series, leaving past or finished dates untouched.
- **DEFAULT** — Fingerprint pre-fill uses one standard English sentence and one standard Arabic sentence inserting the musician name (falling back to owner name) based on the active screen language; whatever the admin actually saves is stored as-is.
- **DEFAULT** — Passcode confirmation on the member card and Dashboard badge display short plain wording with left-to-right numeric isolation for codes inside Arabic RTL screens so numbers never flip direction.
- **UNVERIFIED** — Physical Imou smart lock keypad acceptance of generated 6–12 digit passcodes, physical enforcement of the 15-minute-before to 30-minute-after window, physical single-use behavior of temporary codes, and running the migrations against the live production database.

---

## 2. Notification Language Verification (Part A3)

We checked all three delivery channels end to end for both admins and members:

- **In-app Bell Notifications (Admin and Member):** Stored in the notifications table as structured text keys with parameters rather than fixed English sentences. When opened in the Alerts modal, the viewer's currently selected interface language (English or Arabic) translates the notice dynamically. As a result, an Arabic user sees Arabic and an English user sees English for every auto-approved, approved, preparing, or ready bell alert. None of these alerts ever contain a passcode, temporary code, or fingerprint text.
- **Web Push Notifications (Device Screen Alerts):** Uses bilingual pairs (both an Arabic title/body and an English title/body) selected per subscribed browser or phone based on the language saved on that subscription (defaulting to Arabic). The new "Auto-Approved Reservations" preference toggle applies only to Admin and Super Admin accounts (Room Servants never receive admin push alerts or access to push preference toggles). Push alert bodies say room access needs to be prepared or is ready and never contain secret codes.
- **Emails:** Uses a different mechanism from the bell. All automated emails across the entire application are written in English only (user and admin tables do not store a separate email language preference). Instant auto-approved admin emails and member approval emails explain clearly that room access is being prepared or ready without ever exposing a passcode, temporary code, or fingerprint text.

---

## 3. Full File Inventory & Production Migration Guide

### New and Updated Application & Test Files
- **Database & Migrations:** Schema definition updated with the door passcodes table, four reservation door-access columns, and the admin auto-approved push preference column; migration files 0012 (passcodes table and reservation link column), 0013 (door access type, message, temp code columns and type check), and 0014 (6–12 digit length check update and notify auto-approved toggle column) plus their migration snapshots and journal.
- **Shared Logic & Types:** Shared door-access helper (state evaluation, badge labels, missing-access counter, list and member secret stripping) and its unit test suite; shared filter state helper ("Access missing" filter across ActiveFiltersBar and matchesFilters) and its unit test suite; shared door-passcode TypeScript interfaces.
- **Backend Services & Server Routes:** Door passcode service (6–12 digit generation, weak-code filtering, lowest-slot allocation, Cairo end+30m stale check, linked reservations with musician/owner display names) and its unit test suite; door access reservation service (fingerprint/passcode/temp-code validation, series single-only enforcement on temp code, pending vs approved rules, Room Servant sanitization) and its unit test suite; reservation creation & notification service (single bell/push/email auto-approved admin alert, localized member ready vs preparing keys); Express admin and reservation routes; push preference routes; mailer templates; server safe error-response log redaction and its unit test suite.
- **User Interface Components & Translations:** Door passcodes management tab and row/label/linked-reservation subcomponents plus shared Stale pill; Reservation detail Room access admin card and Member read-only access card; Reservation detail modal integration; Dashboard schedule badges and tap-to-open wiring; Portal header missing-access count chip and Room Servant read-only restrictions; Reservation filter popover mobile clamping and Access missing filter; Notification settings Auto-Approved Reservations toggle; Alerts modal label mapping; Arabic and English locale files (full key parity confirmed).
- **Documentation & Configuration:** Project architecture overview, features reference, feature summary, system description, design baseline contract, concise Door Access reference, auto-generated AI context file, this Final Report, and gitignore update ignoring generated screenshot artifacts.

### How to Apply Migrations on Production (Plain Language)
Do not apply changes manually inside the database console. First check which database migrations are already recorded on production before running the script:
1. Check `.env` in your deployment/admin environment: the production migration script reads `.env`, requires both `DATABASE_URL` and `DATABASE_URL_DIRECT`, prints the host name from `DATABASE_URL` as a sanity check, and actually connects and runs the SQL migrations using **`DATABASE_URL_DIRECT`**.
2. Compare the rows in production's `drizzle.__drizzle_migrations` table 1:1 against the **16 SQL files** in the `drizzle/` folder (`0000` through `0015`). Note that in the sandbox database `drizzle.__drizzle_migrations` was empty (`0` rows) because schema changes were pushed directly during development; before migrating production, confirm that `0000` through `0011` (or whichever earlier subset was already applied) are recorded 1:1 in `drizzle.__drizzle_migrations` so Drizzle applies the new migrations (`0012` through `0015`, including Stage 9 migration `0015_cuddly_namorita.sql`).
3. Run `npm run db:migrate:prod` from the project root. All door-access scripts (`0012`, `0013`, `0014`, `0015`) use safe conditional checks so existing tables and constraints are preserved.
4. After migration finishes, confirm that the door passcodes table accepts 6–12 digit codes, `reservations` has all door-access and open/close duty columns (`door_passcode_id`, `door_access_type` allowing `opener`, `door_access_message`, `door_temp_code`, `door_opener_admin_id`, `door_closer_admin_id`), `admin_push_preferences` has `notify_auto_approved` defaulting to `true`, and `drizzle.__drizzle_migrations` now matches all **16 files (`0000`–`0015`)** 1:1.
5. **Note on Existing Reservations:** Because existing approved reservations start with empty door-access fields, **every existing approved future reservation will show "No access set"** (and count toward the header missing-access chip and "Access missing" filter) until an admin configures Fingerprint, Passcode, Temp code, or **"I will open"** on each one.

---

## 4. Admin Flow Walkthrough & Defaults

- **Door Passcodes Tab (Admin & Super Admin):**
  - Displays capacity count out of 10 slots, a Passcode length dropdown (6 to 12 digits, default 6), and a Generate code button (disables cleanly with "All 10 slots are used" at 10/10).
  - Deleting a slot opens a clear confirmation warning reminding the admin to remove the code from the physical lock first. After deletion, generating a new code automatically fills the lowest available slot (for example, deleting slot 10 and generating a 12-digit code fills slot 10 with the 12-digit code).
  - Clicking into the inline person name field saves on Enter or leaving the field; toggling Confirmed on lock enables the code for reservation assignment.
  - Linked reservation chips display booking status, Cairo date/time, and musician or owner name. Stale rows display the red "Stale" pill (or "غير مطلوب" in Arabic RTL).
  - Verified screenshots: desktop 01-admin-passcodes-desktop.png and Arabic mobile RTL 02-admin-passcodes-rtl-mobile.png.
- **Reservation Detail — Room Access Card (Admin & Super Admin):**
  - Selecting Fingerprint pre-fills the standard localized sentence with the musician's name (or owner name if no musician was entered); admin edits save verbatim. Verified in English desktop 05-admin-room-access-fingerprint-en.png and Arabic mobile RTL 06-admin-room-access-fingerprint-ar-rtl.png.
  - Selecting Passcode sorts matching full-name confirmed codes to the top with a green "Suggested" badge and displays unconfirmed codes with guidance to confirm on the lock first. Verified in 07-admin-room-access-passcode-suggestion.png.
  - Selecting Temp code shows a digits-only field (up to 32 digits), hides the series application toggle completely, and rejects Temp code on pending bookings and series scopes. Verified in 08-admin-room-access-tempcode.png.
- **Dashboard, Filter, Header Chip & Notification Settings:**
  - Today and Upcoming lists display crisp emerald access badges ("Access: Fingerprint", "Access: Code", "Access: Temp code") or amber "No access set" badges next to Approved/Ongoing statuses. Past rows show no badges.
  - Clicking the amber header "missing access" chip activates the "Access missing" filter immediately; opening a row opens Reservation Details with Room access already expanded.
  - Verified screenshots: 03-admin-dashboard-badges-desktop.png, 04-admin-dashboard-filter-mobile.png, 09-admin-notification-settings.png.

---

## 5. Member Flow Walkthrough (Exact Verified EN & AR Copy)

Verified live in desktop English and mobile Arabic RTL views as the reservation owner:
- **Approved / Ongoing with no access set (M1):**
  - English: "Access is being prepared" — "Entry instructions for the instrument room will appear here once set by the administration."
  - Arabic: "جارٍ تجهيز بيانات الدخول" — "ستظهر تعليمات الدخول لغرفة الآلات هنا فور تجهيزها من قِبل الإدارة."
  - Verified in 10-member-preparing-en.png.
- **Fingerprint set (M2):**
  - Shows card heading "Room access" / "Fingerprint access" (AR: "دخول غرفة الآلات" / "الدخول بالبصمة") and the exact saved note inside a readable text box.
  - Verified in 11-member-fingerprint-ar-rtl-mobile.png.
- **Passcode set (M3):**
  - Shows "Room passcode" (AR: "كود دخول الغرفة") with the numeric code isolated left-to-right and the note:
  - English: "Works from 15 minutes before the start until 30 minutes after the end."
  - Arabic: "يعمل من 15 دقيقة قبل الموعد وحتى 30 دقيقة بعد انتهائه."
  - Verified in 12-member-passcode-en-desktop.png and 13-member-passcode-ar-rtl-mobile.png.
- **Temp code set (M4):**
  - Shows "Temporary door code" (AR: "كود مؤقت للباب") with the numeric code isolated left-to-right and the note:
  - English: "Works once only."
  - Arabic: "يُستخدم مرة واحدة فقط."
  - Verified in 14-member-tempcode-en.png.
- **Pending booking with an already-assigned passcode (M5):** Continues displaying the Room passcode block and timing note to the owner cleanly.
- **Cancelled, Rejected, Auto-Rejected, and Expired bookings (M6):** Hides the member access card completely.
- **Non-owner member viewing any booking (M7):** Sees zero Room access card in the modal and zero secret fields in API responses.

---

## 6. Room Servant & Security Verification

- **Room Servant View:** Sees only the read-only Room Schedule Dashboard in both English desktop (15-room-servant-dashboard-desktop.png) and Arabic mobile RTL (16-room-servant-dashboard-mobile-ar.png). Access status pills appear read-only next to Approved/Ongoing bookings, all stat cards and the missing-access header chip are hidden, and tapping a row does nothing.
- **API & Log Stripping:** Room Servant receives 403 Forbidden on all door passcodes, reservation door-access editing, review action, and push settings endpoints. Every list endpoint, Room Servant detail endpoint, non-owner detail endpoint, bell notification, push payload, and email omits passcode digits, temp codes, and fingerprint messages. Error-response log sanitization masks nested `code`, `doorTempCode`, `doorAccessMessage`, and `doorAccessCode` values with a redacted placeholder.

---

## 7. Live Sandbox Verification & PASS/FAIL Table

Running against the live server and local sandbox database with headless browser automation passed all checks across admin, member, room servant, security, and cross-screen regression, capturing 16 screenshots in `scripts/output/door-access-screenshots/`. Temporary accounts, reservations, notifications, and verification scripts were cleaned up afterward, restoring the original 10 sandbox passcode rows cleanly.

| ID | Check Description | Result | Live Sandbox Note |
|---|---|---|---|
| A1 | Create 6-digit & 12-digit passcodes; 10-slot limit returns 409; lowest slot reused after delete | PASS | Slot 10 deleted, recreated with 12-digit code; 11th rejected at 409 |
| A2 | Edit passcode label inline (full name); toggle Confirmed on lock | PASS | Inline Enter/blur save verified; unconfirmed rejected at 400 on assign |
| A3 | Stale pill on Cairo end+30m boundary vs active/free passcodes; linked chips show musician/owner name | PASS | Slot 9 ended 31m ago showed Stale (AR & EN); slot 8 upcoming stayed active |
| A4 | Dashboard Today/Upcoming green & amber badges; Past shows none | PASS | Today/Upcoming rendered Fingerprint/Code/Temp code/No access set; Past 0 |
| A5 | Dashboard tap-to-open modal with Room access card already expanded + Access missing filter & header chip | PASS | Clicking header missing-access chip filtered table; row tap opened modal expanded |
| A6 | Room access Fingerprint pre-fill in EN & AR RTL using musician/owner name & editable save | PASS | EN & AR mobile RTL pre-filled musician name and persisted edits |
| A7 | Room access Passcode picker highlights & sorts matching full-name confirmed code first | PASS | Matching "Youssef Hanna" slot 8 showed Suggested badge sorted at top |
| A8 | Temp code digits-only up to 32 chars, approved/ongoing only, series toggle hidden & series rejected at 400 | PASS | Toggle hidden in UI; server returned 400 on series scope & pending status |
| A9 | Auto-approved instant/trusted/series submissions send exactly 1 admin bell, 1 push preference check, 1 email; skip bookedByAdmin | PASS | Single=1 bell, 2-date series=1 bell, admin-on-behalf=0 bells; push toggle tested |
| A10 | Notification Settings "Auto-Approved Reservations" push toggle + older push toggle save & survive reload | PASS | Auto-approved & New Member Registrations toggles persisted across reload & DB |
| A11 | Cross-screen desktop (1280px) & mobile (390px) EN/AR RTL layout & filter popover regression | PASS | Calendar, My Reservations, Requests, Settings, Instruments, Users <=2px overflow |
| M1 | Member owner sees "Access is being prepared" on unset Approved reservation | PASS | Verified EN & AR wording with no secrets in payload or modal |
| M2 | Member owner sees Fingerprint access note in Room access card | PASS | Verified AR mobile RTL & EN modal with exact admin note |
| M3 | Member owner sees Passcode + "Works from 15 minutes before the start until 30 minutes after the end." | PASS | Verified EN desktop & AR mobile RTL (`dir="ltr"` code box) |
| M4 | Member owner sees Temp code + "Works once only." | PASS | Verified EN modal & AR translations with `dir="ltr"` temp code box |
| M5 | Member owner still sees already-assigned passcode when reservation is Pending | PASS | Verified pending reservation with passcode displayed code & window note |
| M6 | Member owner sees no access card on Cancelled, Rejected, Auto-Rejected, and Expired bookings | PASS | Confirmed card omitted completely across all 4 finished statuses |
| M7 | Other member viewing same booking sees no access block and zero secret fields in API | PASS | Verified non-owner detail modal & API response contained no secrets |
| M8 | Member bell notifications and emails never leak passcodes, temp codes, or fingerprint messages | PASS | Inspected DB notification payloads & template outputs: 0 secret strings |
| R1 | Room Servant Dashboard shows read-only badges, no stat cards, no missing-access chip, row tap disabled | PASS | Verified EN desktop & AR mobile RTL: tap opened zero modals |
| R2 | Room Servant gets 403 on passcodes, door-access edits, and push settings; detail strips secrets | PASS | All 8 restricted routes returned 403; detail stripped code/tempCode/message |
| S1 | All list APIs (public, member, admin, Room Servant) strip raw passcode, temp code, and fingerprint note | PASS | Verified 9 live list/detail payloads; summary booleans only where authorized |
| S2 | Admin reservation detail never embeds raw passcode digits directly (looked up via passcodes list) | PASS | Inspected admin detail JSON: contains `doorPasscodeId`, zero raw digits |
| S3 | Error logging redacts test secrets (`code`, `doorTempCode`, `doorAccessMessage`, `doorAccessCode`) & log search clean | PASS | Live `sendSafeErrorResponse` printed `[REDACTED]`; workspace/DB search returned 0 test code matches |

### Additional Pre-Stage-9 Live Verification Results
- **Cancelled Reservation (Admin & Member Live Browser + API):** PASS — Assigning confirmed slot 1 then cancelling preserved the passcode assignment on the admin side and rendered the Room access card read-only (zero Save/Clear buttons while displaying the slot 1 code), while completely removing door access fields and hiding the access card for the member owner (`0` cards, `0` code matches).
- **Rejected Reservation (Admin & Member Live Browser + API):** PASS — Assigning confirmed slot 1 to a pending booking then rejecting preserved the passcode assignment in the read-only admin Room access card and completely hid door access fields and the member card for the reservation owner (`0` cards, `0` code matches).
- **Edit Returning Approved Reservation to Pending (Admin & Member Live Browser + API):** PASS — After assigning confirmed slot 1 to an approved booking on a manual instrument and having the member edit the time slot so status returned to pending, the code remained assigned and editable on the admin side (showing Change and Clear access buttons while keeping Temp code disabled on pending) and remained visible in the member owner's modal (`1` card showing the slot 1 code and timing note).
- **Completed Reservation (Admin Live Browser + API):** PASS — On a completed reservation with slot 1 assigned, attempting to edit door access via the API was blocked (`409` conflict), and the admin Room access card rendered read-only (zero Save/Clear buttons) while displaying slot 1 and its passcode.
- **Stubbed Sender Check with Auto-Approved Toggle Off (Live DB + Service):** PASS — With one approved admin set to Auto-Approved push OFF (`notify_auto_approved = false`) and a second set to Auto-Approved push ON (`notify_auto_approved = true`), creating one auto-approved reservation sent **0 pushes**, **1 bell notification**, and **1 email** to the admin whose toggle was off, and **1 push**, **1 bell notification**, and **1 email** to the admin whose toggle was on.
- **Full Migration Chain `0000`–`0014` on an Empty Scratch Database (`drizzle-kit migrate`):** UNVERIFIED / BLOCKED IN SANDBOX — Could not be executed inside the sandbox because the Cloud SQL user (`ai_studio_app_user`) does not have database-creation or schema-creation permissions (`42501 permission denied to create database` and `42501 permission denied for database`), and no local PostgreSQL server binary is installed in the container. Verified instead that the migration journal lists all 15 files (`0000` through `0014`) in exact sequential order.

---

## 8. Automated Test Suite (Before vs After Part A2)

- **Before Part A2:** 24 passing tests across 5 suites.
- **After Part A2:** 40 passing tests across 5 suites (+16 new separate test blocks, 0 failures), verified alongside TypeScript type-checking and full production bundling.
- **All 16 Added Tests:**
  1. List endpoints strip passcode digits, temp code, and fingerprint message across authorized and public reservation lists.
  2. Other member detail never contains passcode digits, temp code, or fingerprint message.
  3. Member visibility hides room access completely on cancelled, rejected, auto-rejected, and expired reservations.
  4. Member visibility returns preparing state on approved and ongoing reservations without access configured.
  5. Member visibility keeps an already-assigned passcode visible when a reservation is pending.
  6. Missing-access counter includes unset approved or ongoing future bookings and excludes bookings with access set, already ended bookings, and pending bookings.
  7. Door-access input validation explicitly rejects temp code paired with series scope.
  8. Reservation door-access service rejects temp code paired with series scope before touching the database.
  9. Room Servant reservation detail strips passcode ID, temp code, and fingerprint message across fingerprint, passcode, and temp-code access types.
  10. Stale evaluator marks a passcode stale when its last reservation ended more than 30 minutes ago in Cairo time and marks it active at 29 minutes past end.
  11. Stale evaluator treats a passcode with zero linked reservations as free (not stale).
  12. Stale evaluator treats a passcode with an upcoming linked reservation as in use (not stale).
  13. Passcode creator generates 6-digit and 12-digit codes and assigns the lowest unused slot number.
  14. Passcode creator skips repeated digits, strictly ascending, strictly descending, and existing duplicate codes.
  15. Passcode creator throws the all-slots-used conflict error with a clear message when all 10 slots exist.
  16. Error logger redactor masks door-access secret keys inside nested error causes and arrays while preserving safe diagnostic fields.

---

## 9. UNVERIFIED Checks

- **Physical Smart Lock Behavior (UNVERIFIED):** Because the Imou Open API is not connected and physical lock hardware is offline from this sandbox, we have not tested physically punching generated 6–12 digit passcodes or single-use temporary codes on the instrument room keypad, nor verified hardware clock enforcement of the 15-minute-before / 30-minute-after window.
- **Production Deployment & Production Database Execution (UNVERIFIED):** Production environment and production database were intentionally left untouched during sandbox verification.
- **Empty Scratch Database `0000`–`0014` Dry Run via `drizzle-kit migrate` (UNVERIFIED):** Blocked in this sandbox because the Cloud SQL app user lacks `CREATEDB` / `CREATE SCHEMA` privileges (`42501 permission denied`) and no local PostgreSQL binary exists in the container. Before migrating production, compare `drizzle.__drizzle_migrations` 1:1 with `drizzle/` (`0000`–`0014`) or run the full chain once on a database user with `CREATEDB` rights.

---

## 10. Known Limits

- Admins must still add and delete codes manually inside the Imou lock app (because Imou Open API integration is excluded); confirming on the lock and deleting from the lock before deleting in the portal relies on admin discipline.
- The door lock pool has a hard ceiling of 10 persistent user passcode slots; once all 10 slots are in use, stale or unused slots must be cleared on the lock and deleted in Door passcodes before generating new ones (or Temp codes / Fingerprint access used instead).
- Older non-door-access submission/status notification types created before Door Access continue using their legacy plain English formatting when written in the database, whereas all Door Access and auto-approved notifications use translated keys.

---

## 11. Admin Setup Checklist for the Real Door

1. **Change the lock's default admin passcode:** Immediately change the smart lock's master admin passcode away from the factory default `123456` inside the Imou lock app before adding reservation passcodes.
2. **Set the lock's date, time, and timezone:** Set the physical lock clock, date, and timezone to **Africa/Cairo** (matching the reservation server) so time-bound codes open and close cleanly on schedule.
3. **Run and verify production migrations:** Compare `drizzle.__drizzle_migrations` 1:1 against all **16 files** in `drizzle/` (`0000` through `0015`), run the production migration script (`DATABASE_URL_DIRECT`), and verify Door passcodes, Dashboard access & open/close badges, Dashboard quick checkboxes, and the Auto-Approved push toggle load cleanly (expect all existing approved future bookings to show **"No access set"** until configured).
4. **Audit lock slots and enter codes under full names:** In the Imou lock app, clear stale test codes so no more than 10 persistent slots are used. Generate codes in Admin > Door passcodes, add each code manually in the Imou app under the musician's/person's **full name** matching the portal label, and **set each code's schedule/window** on the lock (15 minutes before booking start through 30 minutes after end, or single-use temporary codes where needed).
5. **Tick Confirmed on lock in the portal:** After saving each passcode on the physical lock app, tick **Confirmed on lock** in Door passcodes so admins can assign it to reservations (and enroll regular musicians' fingerprints on the door).
6. **Test once on the real door:** Before announcing to church members, test one time-windowed passcode and one single-use temporary code physically on the instrument room keypad to confirm hardware acceptance and schedule timing, and confirm **Auto-Approved Reservations** push alerts are on for admins while room-monitoring staff use the **Room Servant** role.

---

## 12. Stage 9 Addendum — "I will open" and "I will close" Checkboxes

Stage 9 adds two staff duty checkboxes to reservations: **"I will open"** (acting as a 4th door-access option alongside Fingerprint, Passcode, and Temp code) and **"I will close"** (an independent closing responsibility that can be combined with any access option or even an unset reservation).

### 12.1 Stage 9 Decision Ledger (DECIDED / DEFAULT / UNVERIFIED)

- **DECIDED** — Dashboard and reservation access badges show **"Opens: {name}"**, **"Closes: {name}"**, **"Opens and closes: {name}"**, or **"Opens: {A} · Closes: {B}"** in admin, super admin, and room servant views.
- **DECIDED** — Admin, Super Admin, and Room Servant tick checkboxes strictly for themselves; the server reads the logged-in account from the session and ignores any client-supplied staff ID.
- **DECIDED** — A Room Servant receives **one** narrow write permission (updating open/close duty on a single non-ended approved or ongoing reservation) while staying strictly read-only everywhere else. A Room Servant can tick **"I will open"** only when door access is currently unset, tick **"I will close"** only when nobody else is closing, and untick only their own tick.
- **DECIDED** — An Admin or Super Admin can replace an existing access method with **"I will open"**, replace someone else's opening or closing duty, untick anyone else's duty (with confirmation), or apply ticks across a recurring series.
- **DECIDED** — Closing duty alone does not satisfy room entry: an unset reservation with only a closer still displays **"No access set"**, still stays in the **"Access missing"** filter, and still counts toward the portal header missing-access chip.
- **DEFAULT 1 (Series Untick Scope):** Unticking **"I will open"** across a recurring series removes the opener only from future active dates set to "I will open", leaving any dates in that series that already use a Passcode, Fingerprint, or Temp code untouched. Ticking **"I will open"** across a series applies it to all future active approved or ongoing dates.
- **DEFAULT 2 (Independent Closer Preservation):** Switching from "I will open" to Fingerprint, Passcode, or Temp code — or clicking **Clear access** — clears the opener cleanly while keeping **"I will close"** intact.
- **DEFAULT 3 (Removed Staff Handling):** Both opener and closer links clear automatically if an admin or room servant account is deleted, and live lookups verify the staff member still exists so missing accounts immediately revert the row to **"No access set"** (and clear the closer badge so someone else can volunteer).
- **DEFAULT 4 (Closer Hidden From Members):** Reservation owners only see their opener notice (*"{name} will open the door for you."*). Closing volunteer details are stripped from all member endpoints and UI cards.
- **DEFAULT 5 (Combined Two-Pill Display):** When **"I will open"** is active, opener and closer names render together inside one green badge (*"Opens and closes: ..."* or *"Opens: A · Closes: B"*). When paired with Fingerprint, Passcode, Temp code, or unset access, a separate neutral stone *"Closes: {name}"* badge renders right beside the primary access badge.
- **DEFAULT 6 (Cairo End-Time Cutoff & Finished Lock):** Once a reservation reaches its Cairo end time or moves into completed, cancelled, rejected, auto-rejected, or expired status, open/close checkboxes disappear on the Past tab, edits are rejected at the API level, and finished rows with no access or closer hide the admin Room access block.
- **DEFAULT 7 (Admin Override Confirmations vs Room Servant Disabled Controls):** Admins see confirmation prompts when overriding existing access with "I will open" or unticking/taking over another staff member's duty, whereas Room Servants see unavailable ticks disabled cleanly and never see takeover buttons.
- **DEFAULT 8 (Click-Isolated Dashboard Row Checkboxes):** Inline **"I will open"** and **"I will close"** checkboxes sit in a tight, click-isolated container on Today and Upcoming rows so clicking a checkbox saves duty without triggering the admin modal open action on the rest of the row.
- **UNVERIFIED** — Live production database execution of Stage 9 migration **0015** (`0000`–`0015` full 16-file chain) and physical door handoffs with church room servants on the real keypad.

### 12.2 Stage 9 Walkthrough (Plain Language)

- **Admin / Super Admin Flow:** On Dashboard Today or Upcoming, an Admin can tick **"I will open"** and/or **"I will close"** directly on any upcoming approved booking row (the badge updates immediately and reduces the header missing-access count chip when opening is set), or click the row whitespace to open the reservation modal with **Room access** expanded — where **"I will open"** sits as the 4th option tab beside Fingerprint, Passcode, and Temp code, and **"I will close"** sits cleanly underneath, including series support when multiple future occurrences exist.
- **Room Servant Flow:** Signing in as a Room Servant opens the Dashboard schedule showing green/amber badges and staff names alongside inline **"I will open"** and **"I will close"** checkboxes on Today and Upcoming active bookings. Tapping row text still opens nothing. Ticking an open slot succeeds and shows **"Opens: {Name}"**; once access is set by someone else (or a Passcode is assigned), the **"I will open"** checkbox automatically locks as disabled while **"I will close"** remains available if nobody else has claimed closing yet. Unticking another person's tick is disabled in the UI and rejected by the server.
- **Member Owner Flow:** When **"I will open"** is chosen on an approved or ongoing reservation (or an already-set reservation drops back to pending on edit), the owner opens **My Reservations** and sees a clean green card: *"{Name} will open the door for you."* (Arabic: *"سيقوم {Name} بفتح الباب لك."*). No closer name, staff phone number, or secret code is ever shown to the owner, to other church members, or on cancelled/rejected bookings.

### 12.3 Stage 9 Live Verification Results (`O1`–`O11`)

All 11 scenarios were executed live against `http://localhost:3000` and the sandbox database after all Stage 9 edits and bug fixes, across desktop English and 375px mobile Arabic RTL, with temporary test accounts, reservations, and scripts completely cleaned up afterward (`0` leftover test rows):

| ID | Scenario Verified | Result | Observed Sandbox Result |
|---|---|---|---|
| O1 | Admin ticks both "I will open" + "I will close" on Today row; header chip updates; member owner sees opener text only | PASS | Badge rendered "Opens and closes: Stage9 Admin One", header missing-access chip dropped 6 -> 5, member saw opener card with phone & closer hidden |
| O2 | Room Servant opens Dashboard, sees staff names, ticks "I will close" on unset Upcoming row, row tap opens nothing | PASS | Badge rendered "No access set · Closes: Stage9 RS One"; tapping row opened 0 modals |
| O3 | Second Room Servant sees first closer's tick disabled, can volunteer "I will open" on same row, badge combines both names | PASS | Close checkbox checked & disabled, Open checkbox enabled; badge updated to "Opens: Stage9 RS Two · Closes: Stage9 RS One" |
| O4 | Room Servant blocked from overwriting Passcode/Fingerprint access or accessing Passcodes / direct door-access APIs | PASS | Open checkbox disabled in UI; API returned 409 on duty overwrite and 403 on `/door-access` and `/door-passcodes` |
| O5 | Admin sets Passcode while Room Servant stays Closer -> combined badge on Dashboard, member sees code only (no closer) | PASS | Dashboard showed "Access: Code · Closes: Stage9 RS One"; member modal showed passcode + timing note with closer hidden |
| O6 | Unticking "I will open" restores "No access set", increases header chip, re-enters "Access missing" filter, excludes Passcode row | PASS | Unticking opener left "No access set · Closes: Stage9 RS One", header chip rose 3 -> 4, booking appeared in "Access missing" filter |
| O7 | Recurring series: series toggle works for "I will open" (propagates to 2+ future dates), hidden for Temp code | PASS | Series switch visible & checked on Opener, hidden on Temp code; both series occurrences showed "Opens and closes: Stage9 Admin One" |
| O8 | Past/ended/completed/cancelled/rejected lock rules + pending preserves opener + non-owner privacy | PASS | Past tab had 0 checkboxes/badges; ended/completed/cancelled/rejected API calls returned 409; pending kept opener for owner; non-owner saw 0 access info |
| O9 | Security: client-spoofed admin ID ignored, Room Servant series duty rejected, unticking another person rejected | PASS | Client-spoofed ID ignored in favor of session ID; Room Servant got 403 on `scope: "series"` and 403 unticking another staff member |
| O10 | Deleting assigned opener/closer admin account reverts row to "No access set" and increments missing-access count | PASS | Deleting temp admin (200) cleared opener/closer cleanly, raised missing-access count 2 -> 3, and allowed Room Servant to tick Open |
| O11 | Arabic RTL on 375px mobile + zero console errors + layout overflow check across shared admin/member views | PASS | RTL badges rendered cleanly in Arabic with 0 console errors and no horizontal overflow (`scrollWidth <= clientWidth + 2`) |

### 12.4 Stage 9 Files Created or Modified

- **Database Schema & Migration:** `src/db/schema.ts` and `src/db/index.ts` (added `doorOpenerAdminId`, `doorCloserAdminId` with `ON DELETE SET NULL`, and `'opener'` access type), plus migration **`drizzle/0015_cuddly_namorita.sql`** (`0015` in `drizzle/meta/_journal.json` and snapshot).
- **Shared Door-Access Helper & Tests:** `src/lib/door-access.ts` (badge descriptor for 4 options + closer variants, list summary preservation with `doorAccessSet`, member and list secret/closer stripping, updated `isRoomServantAdminRouteAllowed`), plus `src/lib/door-access.test.ts`.
- **Door-Access & Duty Service + Tests:** `src/services/door-access-logic.ts` (`validateDoorDutyInput`, `planDoorDutyMutation`, `updateReservationDoorDuty`, opener & closer existence resolution, series release preservation), plus `src/services/door-access-logic.test.ts`.
- **Server API Routes:** `src/server/admin.ts` (`PUT /api/admin/reservations/:id/door-duty`, updated `/dashboard-stats` `accessMissingCount` & Room Servant allowlist, opener/closer SQL joins on admin lists/detail) and `src/server/reservations.ts` (member owner opener-name lookup with closer hidden).
- **Admin, Room Servant & Member UI:** `src/components/admin/tabs/DashboardTab.tsx` (inline `"I will open"` / `"I will close"` checkboxes in click-isolated wrapper, two-pill closer badges, Room Servant disabled controls), `src/components/admin/RoomAccessCard.tsx` (4-option selector with `"I will open"`, independent `"I will close"` bar, confirmation prompts), `src/components/MemberRoomAccessCard.tsx` (green opener notice card), plus `src/locales/en.json` and `src/locales/ar.json` translations.
- **Documentation:** Updated `Doc/Door Access.md`, `Doc/ARCHITECTURE.md`, `Doc/FEATURES_REFERENCE.md`, `Doc/feature.md`, `Doc/description.md`, `Doc/Design Baseline & Contract Agreements.md`, auto-generated `Doc/AI_CONTEXT.md`, and this `Doc/Door Access Final Report.md`.

### 12.5 Automated Test Suite Progression

- **Before Stage 8 A2:** 24 passing tests across 5 suites.
- **After Stage 8 A2:** 40 passing tests across 5 suites.
- **After Stage 9 Completion:** **50 passing tests across 5 suites** (`+10` Stage 9 test blocks covering `validateDoorDutyInput`, `planDoorDutyMutation`, Room Servant open/close guards & ownership checks, opener/closer clearing on access type switch, ended/non-active blocks, list/detail sanitization with closer & opener fields, sanitized dashboard badge evaluation across all access types, and `isRoomServantAdminRouteAllowed`).

### 12.6 Stage 9 Known Limits

- No warning is shown if a staff member volunteers to open or close overlapping reservations at the exact same hour.
- If an admin or room servant changes their display name or is removed from `admins`, active badges immediately reflect the live name or revert to unset because lookups join against the live `admins` table (no separate historical opener/closer audit log is stored on finished rows after account deletion).
- Members cannot see who volunteered to close (by design) and cannot cancel or message their opener directly from the opener card.
- Because the sandbox Cloud SQL user (`ai_studio_app_user`) lacks `CREATEDB` rights and no local Postgres daemon runs inside the container, the empty-database `0000`–`0015` full migration chain check remains `UNVERIFIED` until run against a privileged database user before production deployment.

