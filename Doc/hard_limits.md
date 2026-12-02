All limits are configurable by the Super Admin in the **Hard Limits** tab (`hard_limits` table). Defaults are shown below.

---

### 1. Max Active Reservations (`max_active_reservations`, default 5)

Counts a user's `pending` + `approved` reservations combined, globally. A recurring series counts as **1**, regardless of how many occurrences it contains. Pending Category Type Requests also count toward this limit.

- **Under limit:** User has 4 active reservations, submits a 5th → evaluated normally against mode/other limits.
- **At/over limit:** User has 5 active reservations, submits a 6th → forced to `pending`, even on an Instant instrument.

---

### 2. Max Reservations Per Day (`max_reservations_per_day`, default 5)

Counts a user's reservations on one calendar day (Africa/Cairo), globally.

- **Under limit:** User has 3 reservations on Nov 5, submits a 4th for Nov 5 → evaluated normally.
- **At/over limit:** User has 5 reservations on Nov 5, submits a 6th for the same day → forced to `pending`.

---

### 3. Max Duration Per Reservation (`max_duration_hours`, default 5)

Applies to a single reservation's length (in hours within 9:00 AM – 10:00 PM Cairo time).

- **Under limit:** User requests a 3-hour slot → evaluated normally.
- **Over limit:** User requests a 6-hour slot → forced to `pending`.

---

### 4. Max Concurrent Same-Type Instruments (`max_concurrent_per_type`, default 2)

Counts a user's `pending` + `approved` reservations for the same instrument category (e.g., `Drums`, `Piano`) whose time ranges overlap the requested slot. A recurring series evaluates **each occurrence individually** against its own slot (unlike limit #1).

- **Under limit:** User holds 1 active overlapping Drums reservation, submits a 2nd overlapping Drums request → evaluated normally.
- **At/over limit:** User holds 2 active overlapping Drums reservations, submits a 3rd → forced to `pending`, even on an Instant Drums instrument.

---

### 5. Max Occurrences Per Series (`max_series_occurrences`, default 8)

Caps how many dates a single recurring series submission can contain.

- **Under limit:** User builds a series with 6 occurrences → submission allowed.
- **Over limit:** User builds a series with 10 occurrences → **submission blocked outright**, not downgraded — user must reduce occurrences (or prune conflicts) to proceed.

---

### 6. Submission Rate Limit (`max_submissions_per_hour`, default 10)

Counts all reservation submissions (single or series) by a user in a rolling 1-hour window.

- **Under limit:** User has submitted 6 reservations in the last hour, submits a 7th → allowed.
- **At/over limit:** User has submitted 10 reservations in the last hour, submits an 11th → **submission blocked outright**, must wait for the window to roll forward.

---

## Soft vs. Hard Caps

- Limits **1–4** (active, per-day, duration, concurrent-type) are **soft caps**: exceeding them never blocks submission — it downgrades the request to `pending` for admin review and records the reason in `exceeded_limits`.
- Limits **5–6** (series occurrences, hourly rate limit) are **hard caps**: exceeding them blocks submission entirely, since they exist to prevent spam/abuse rather than gate approval.

---

## Exemptions & Bypass Rules

All 6 limits above are bypassed in the following cases (conflict checks against existing `approved` reservations and working hours `09:00–22:00` Cairo time **still always apply**):

1. **Admins & Super Admins:** All self-bookings and Book-on-Behalf submissions bypass limits 1–6 and auto-approve.
2. **Trusted Users (`is_trusted`):** Granted by Super Admin; bypass limits 1–6 and auto-approve direct bookings on both Manual and Instant instruments (note: Category Type Requests still start in `pending`).
3. **`service` + `instant` Instruments (`visibility_level = 'service'` AND `booking_mode = 'instant'`):** Authorized service members (and admins) booking these instruments bypass all limits 1–6 (including limits #5 and #6) and auto-approve immediately — even for `outside_church` usage.
4. **System-Wide Limit Bypass Toggle (`bypass_hard_limits`):** Configurable by the Super Admin in the Hard Limits tab. When enabled, all rate limits, duration caps, active counts, and occurrence caps are bypassed system-wide for all members.

*(Note: `hard_limits.show_policy_explainer_to_users` is also stored in the `hard_limits` settings row to control whether the header `"How Booking Works?"` button is shown to users, defaulting to `true`.)*

---

## Legacy Note: `band_pack_id` Column

Multi-instrument Band Pack UI creation and roster components have been removed from the client interface. The optional `band_pack_id` column on `reservations` and backend lookup support remain solely for historical record compatibility.
