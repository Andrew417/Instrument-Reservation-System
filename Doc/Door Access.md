# Door Access & Smart Lock Passcodes

> **Purpose:** Concise reference of final implemented Door Access behavior across database, backend, notifications, and UI.

---

## 1. Access Methods per Reservation

Admins and Super Admins configure door access inside `ReservationDetailModal` (`RoomAccessCard`); Admins, Super Admins, and Room Servants can also volunteer via Dashboard quick checkboxes:

| Option | Stored Fields | Editable On | Series Scope |
|---|---|---|---|
| **Fingerprint** | `doorAccessType = 'fingerprint'`, `doorAccessMessage` (1–300 chars) | `pending`, `approved`, `ongoing` | Single or Entire Series |
| **Passcode** | `doorAccessType = 'passcode'`, `doorPasscodeId` (lock-confirmed slot) | `pending`, `approved`, `ongoing` | Single or Entire Series |
| **Temp code** | `doorAccessType = 'temp_code'`, `doorTempCode` (trimmed digits, 1–32 chars) | `approved`, `ongoing` only | **Single only** (series toggle hidden; server rejects `scope: "series"`) |
| **I will open (`opener`)** | `doorAccessType = 'opener'`, `doorOpenerAdminId` (nullable FK to `admins.id`, `ON DELETE SET NULL`) | `approved`, `ongoing` only (before end time) | Admin: Single or Series · Room Servant: Single only |

- **Independent closing duty (`I will close`):** `doorCloserAdminId` (nullable FK to `admins.id`, `ON DELETE SET NULL`) can be ticked alongside any access method (`fingerprint`, `passcode`, `temp_code`, `opener`, or unset) on non-ended `approved` or `ongoing` reservations without replacing door access.
- Switching access types or clicking Clear access clears `doorOpenerAdminId` (along with passcode/message/temp code) while leaving `doorCloserAdminId` intact.
- Finished or ended reservations (`completed`, `cancelled`, `rejected`, `auto_rejected`, `expired`, or past Cairo end time for open/close duties) are read-only.
- Fingerprint default text pre-fills in the viewer's language (EN/AR) using `musicianName` (falling back to owner name); whatever the admin saves is stored verbatim.
- Passcode suggestions highlight and sort first any confirmed passcode whose label matches the owner or musician full name (case-insensitive exact match).

---

## 2. 10-Slot Passcode Pool (`DoorPasscodesTab`)

- Manages slots `1..10` in `door_passcodes` (`^[0-9]{6,12}$`).
- Generator selects a length from `6..12` (default `6`), rejects weak codes (all repeated digits, strictly ascending/descending sequences, existing duplicates), allocates the lowest missing slot, and returns `409` (`AllSlotsUsedError`) when all 10 slots exist.
- Newly generated passcodes start with `confirmedOnLock = false` and cannot be assigned to reservations until the admin marks them confirmed on the physical door lock.
- Labels update inline on blur or Enter (up to 80 chars).
- Linked reservation chips show reservation status, formatted Cairo date/time, and musician/owner name.
- **Stale badge (`StalePill`):** Appears when a passcode has at least 1 linked reservation and every linked reservation is either in a finished status (`completed`, `cancelled`, `rejected`, `auto_rejected`, `expired`) or ended more than **30 minutes ago** in `Africa/Cairo` time. Passcodes with 0 links (free) or an upcoming/recent link are not stale.

---

## 3. Visibility, Dashboard & Notifications

- **Member View (`MemberRoomAccessCard`):**
  - Visible **only to the reservation owner** (never to other members; admins see `RoomAccessCard`).
  - Fingerprint displays the message; Passcode displays the code + *"Works from 15 minutes before the start until 30 minutes after the end."*; Temp code displays the code + *"Works once only."*; **I will open** displays *"{name} will open the door for you."*
  - Closing duty (`doorCloserAdminId` / closer name) is **never** exposed to members.
  - `approved` or `ongoing` reservations without configured access show *"Access is being prepared"*.
  - Pre-assigned codes remain visible on `pending` bookings; hidden completely on `cancelled`, `rejected`, `auto_rejected`, and `expired`.
- **Dashboard, Filter & Header Chip:**
  - `DashboardTab` shows green badges (`Access: Fingerprint / Code / Temp code`, or opener variants: `Opens: {name}`, `Opens and closes: {name}`, `Opens: {A} · Closes: {B}`) or amber `No access set` on `approved`/`ongoing` rows under **Today** and **Upcoming** (`Past` and inactive rows omit badges and duty checkboxes). When a closer is set alongside a non-opener method or unset access, a companion `Closes: {name}` badge appears.
  - Today and Upcoming non-ended `approved`/`ongoing` rows render click-isolated `"I will open"` and `"I will close"` checkboxes (`PUT /api/admin/reservations/:id/door-duty`) so toggling duty does not open the detail modal.
  - Admin tap opens `ReservationDetailModal` with **Door access** expanded.
  - `ReservationFiltersPopover` supports **"Access missing"** (client-side filter using `doorAccessSet` from the list payload).
  - Portal header displays the clickable `accessMissingCount` chip (counting active `approved`/`ongoing` reservations whose end time is in the future and have no valid access set; closing duty alone does not clear missing access).
- **Room Servant & Privacy:**
  - Room Servants see Dashboard badges and `Opens` / `Closes` names read-only for other staff, plus **one narrow write permission**: `PUT /api/admin/reservations/:id/door-duty` on single non-ended `approved`/`ongoing` bookings (tick `"I will open"` only when access is unset; tick `"I will close"` only when nobody else is closing; untick only their own tick). Row tap still opens nothing; `/api/admin/door-passcodes*`, `/api/admin/reservations/:id/door-access`, and `/api/push/preferences` return `403`.
  - Secret codes, temp codes, and fingerprint messages are stripped from all list endpoints, non-owner responses, Room Servant responses, notifications, push alerts, emails, and error logs (`redactErrorForLog`). Staff IDs are ignored in request bodies (`door-duty` derives the acting user solely from the verified session).
- **Auto-Approved Admin Notifications:**
  - New instant-instrument auto-approved member submissions (excluding edits and `bookedByAdmin`) send **one** bell (`msgAutoApprovedAdmin` / `msgAutoApprovedSeriesAdmin`), **one** push (`notifyAutoApproved`, default on for Admin/Super Admin), and **one** email to admins per booking or series.
