# Church Instrument Reservation Platform — System Architecture & Context Map

> **Vibe Coder Instructions:** Feed this document alongside `Doc/AI_CONTEXT.md` into your AI prompt context for a complete, token-efficient map of the project's structure, schemas, business rules, and conventions.

---

## 1. Tech Stack & Environment
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4 (`@import "tailwindcss";`), Lucide React icons, Motion, Recharts.
- **Backend:** Node.js, Express 4.x, TypeScript (`tsx server.ts`), PostgreSQL (`pg` Pool). Also includes Vercel serverless adapter (`api/index.ts`, `vercel.json`).
- **ORM & Migrations:** Drizzle ORM (`drizzle-orm`, `drizzle-kit`), declarative SQL migrations in `/drizzle/`.
- **Localization:** `i18next` + `react-i18next` (`/src/locales/ar.json`, `/src/locales/en.json`), default Arabic (`dir="rtl"`).
- **Timezone:** Strict Cairo Time (`Africa/Cairo`, UTC+2 / UTC+3 DST) via `/src/lib/date-utils.ts`.
- **Notifications & PWA:** Web Push API (VAPID, Service Worker `/public/sw.js`), Web App Manifest (`/public/manifest.json`), PWA install prompt (`InstallAppPrompt.tsx`), Gmail SMTP (`nodemailer`).
- **Exports:** ExcelJS for key-holder sheets (XLSX/CSV/Print), Web Share API / WhatsApp Web URLs.

---

## 2. Directory Tree & File Purpose Index

```
/
├── server.ts                                 # Main server entry: Express + Vite middleware / dist static
├── api/
│   └── index.ts                              # Vercel serverless entry point exporting Express app
├── scripts/
│   └── generate-ai-context.ts                # Auto-scans /src and generates Doc/AI_CONTEXT.md signature & route index
├── Doc/
│   ├── AI_CONTEXT.md                         # Auto-generated codebase signatures & Express routes index
│   ├── ARCHITECTURE.md                       # System architecture, DB tables & core invariants
│   ├── Design Baseline & Contract Agreements.md # UI design tokens, modal contracts & behavioral guards
│   ├── Door Access.md                        # Concise behavioral summary of room door access & passcode manager
│   ├── FEATURES_REFERENCE.md                 # Authoritative end-to-end feature reference
│   ├── description.md                        # Product & operational specification
│   ├── feature.md                            # Feature changelog & behavior guide
│   └── hard_limits.md                        # Fair usage limits, soft/hard caps & bypass rules
├── src/
│   ├── server-app.ts                         # Express app factory: middleware, /api/* routers, 404 & error handlers
│   ├── env-loader.ts                         # Environment variable bootstrap
│   ├── main.tsx                              # Client entry: React DOM root & strict render
│   ├── App.tsx                               # Master client layout: navigation header/bottom bar, modals host, role-based landing view
│   ├── constants/
│   │   ├── instruments.ts                    # INSTRUMENT_CATEGORIES ("Piano", "Drums", "Percussion", "Violin", "Audio Equipment"), BOOKING_MODES
│   │   ├── reservationPresets.ts             # Service & cancellation/rejection preset options
│   │   └── reservationTimes.ts               # Working hours & time-slot constants
│   ├── hooks/
│   │   ├── useAppModalSequence.ts            # Sequential onboarding modal coordinator (PolicyExplainer -> InstallAppPrompt -> PushNotificationPrompt)
│   │   ├── useInstallPrompt.ts               # PWA beforeinstallprompt & iOS/Android manual install state
│   │   └── useWindowExpiryTimer.ts           # Live timer for condition-check / no-show time windows
│   ├── contexts/
│   │   └── AuthContext.tsx                   # Session token, user/admin/room_servant profile state & auth actions
│   │
│   ├── components/
│   │   ├── AdminPortal.tsx                   # Admin & Room Servant portal host (header, 6 stat cards, active tab view, bulk bar, modals)
│   │   ├── AnalyticsTab.tsx                  # Recharts admin analytics (7/30/90/custom date range, KPIs, bar/pie/weekday/hour/heatmap/dailyTrend/topUsers)
│   │   ├── AssignInstrumentModal.tsx         # Admin modal: candidate assignment & reassignment (Room Stock -> Musician -> Public)
│   │   ├── AuthScreen.tsx                    # Auth view: Email+Password login, Email+Phone+Password registration, Email OTP reset
│   │   ├── AvailabilityCalendar.tsx          # Master timetable: interactive slots, role-based visibility, out-of-service states, QuickRebookCard host
│   │   ├── ConditionCheckModal.tsx           # Pre-handover equipment condition inspection (30-min window from start, inspector, status, tags, notes, max 8MB photo)
│   │   ├── EditReservationModal.tsx          # Member/Admin single & recurring series edit (direct series view, weekday-only shift, completed lock, admin Full Day)
│   │   ├── ErrorBoundary.tsx                 # React error boundary preventing blank screen crashes
│   │   ├── HandoverSheetModal.tsx            # Key-holder handover export (XLSX, CSV, Print, WhatsApp broadcast)
│   │   ├── InstallAppPrompt.tsx              # PWA Install prompt modal (native Chromium install + iOS/Android manual instructions)
│   │   ├── InstrumentDetailModal.tsx         # Instrument catalog view: specs, photo, outside fee, Daily/Weekly/Monthly availability, booking trigger
│   │   ├── LanguageProfileDropdown.tsx       # Header dropdown: language toggle (AR/EN) & user/ministry profile links
│   │   ├── MemberRoomAccessCard.tsx          # Owner-only room door access card inside ReservationDetailModal (fingerprint/passcode/temp code/preparing)
│   │   ├── MusicianMinistryProfileModal.tsx  # Musician ministry stats, 3 honor badges, Psalm 150:4, WhatsApp celebration card
│   │   ├── MyReservations.tsx                # Member portal: Active/Past bookings, grouped series cards, payment receipt upload & confirmation
│   │   ├── NotificationsModal.tsx            # Bell notification dropdown modal with inline approve/reject & deep-linking
│   │   ├── PolicyExplainerModal.tsx          # Manual-trigger bilingual RTL/LTR 6-section feature & policy guide
│   │   ├── PushNotificationPrompt.tsx        # Native browser Web Push notification permission & subscription prompt
│   │   ├── QuickRebookCard.tsx               # 1-Tap Quick Re-Book routine suggestion card above the calendar
│   │   ├── ReservationChatView.tsx           # Two-pane desktop / single-pane mobile reservation messenger with 48h post-event grace period
│   │   ├── ReservationDetailModal.tsx        # Unified reservation sheet: metadata, edit/cancel, Full-Day transform, chat tab, condition check, Instapay & Confirm Paid
│   │   ├── ReservationFiltersPopover.tsx     # Reusable filter popover & active-filter bar (owner, instrument, category, status, date range)
│   │   ├── ReservationFormModal.tsx          # Unified direct/category booking & recurring weekly series form (with 1-click Skip Conflicting Dates)
│   │   ├── ReservationUsageTypeSelector.tsx  # In-church (free) vs Outside-church (paid) selector with fee notice
│   │   ├── UserChatView.tsx                  # Dedicated Chat tab wrapper around ReservationChatView
│   │   ├── UserDetailModal.tsx               # Admin member/admin profile modal: standing stats, no-shows, Trusted toggle, Promote, Service assignments
│   │   ├── shared/                           # Reusable UI primitives
│   │   │   ├── EmptyStateCard.tsx
│   │   │   ├── LoadingSpinner.tsx
│   │   │   ├── ModalActionButtons.tsx
│   │   │   ├── ModalShell.tsx
│   │   │   ├── ReservationStatusBadge.tsx
│   │   │   └── StalePill.tsx                 # Red "Stale" pill badge for passcodes with only finished reservations
│   │   └── admin/                            # Modular AdminPortal state, tabs & modals
│   │       ├── useAdminPortalData.ts         # Central admin controller hook (stats, tabs, filters, approvals, bulk actions, push/email prefs, audit logs)
│   │       ├── useDoorPasscodes.ts           # Hook managing /api/admin/door-passcodes CRUD via adminFetch
│   │       ├── AdminModalsHost.tsx           # Centralized host for admin confirmation, reject, cancel, assign, handover, promote & user detail modals
│   │       ├── AdminStatCards.tsx            # 6 clickable summary cards (Pending, Account Approvals, Today, Upcoming, Instruments, Active Users)
│   │       ├── BulkSelectionBottomBar.tsx    # Mobile-friendly sticky bulk cancel/delete bar for Review tab
│   │       ├── AdminAccountsTab.tsx          # Super Admin: Admins & Room Servants list, create, change role, remove
│   │       ├── AdminConfirmModal.tsx         # Reusable confirm dialog (destructive/amber actions)
│   │       ├── BookOnBehalfModal.tsx         # Admin modal: book and auto-approve on behalf of church member
│   │       ├── CancelReasonModal.tsx         # Single/bulk cancellation modal with presets & custom reason
│   │       ├── DeleteInstrumentModal.tsx     # Permanent instrument deletion confirmation dialog
│   │       ├── DoorPasscodeLabelInput.tsx    # Inline blur/Enter label input for door passcodes
│   │       ├── DoorPasscodeLinkedReservations.tsx # Linked reservation list for a door passcode
│   │       ├── DoorPasscodeRow.tsx           # Single door passcode card row
│   │       ├── HardLimitsTab.tsx             # Super Admin: System limits & global bypass editor with inline explainers
│   │       ├── InstrumentFormModal.tsx       # Add/Edit instrument modal (category, alias, visibility level incl. service, out-of-service toggle)
│   │       ├── NewAdminModal.tsx             # Provision Admin or Room Servant account modal
│   │       ├── NotificationSettingsTab.tsx   # Per-admin Web Push preferences + Super Admin email notification mutes
│   │       ├── PaymentSettingsTab.tsx        # Super Admin: Instapay number & payment link settings
│   │       ├── PromoteUserModal.tsx          # Super Admin role & Musician toggle modal (Member / Musician / Room Servant / Admin / Super Admin)
│   │       ├── RejectReasonModal.tsx         # Rejection dialog with single vs. series scope toggle and pre-formatted slot metadata
│   │       ├── RetireInstrumentModal.tsx     # Mark instrument unavailable (soft-remove) & cancel future reservations
│   │       ├── RoomAccessCard.tsx            # Admin-only room access selector card inside ReservationDetailModal (fingerprint, passcode, temp code)
│   │       ├── ServiceUsersModal.tsx         # Assign/revoke church members on a service (cascades future reservation cancellations on revoke)
│   │       ├── TrustedStatusTab.tsx          # Super Admin: 3-sub-tab sortable audit logs (Trusted Logs, Musician Logs, Service Assignments)
│   │       └── tabs/
│   │           ├── DashboardTab.tsx          # Default admin & Room Servant tab: Today / Upcoming / Past schedule + filters
│   │           ├── DoorPasscodesTab.tsx      # Admin-only tab: 10-slot smart lock passcode generator & manager
│   │           ├── ReviewTab.tsx             # Reservation queue (All / Today / Pending quick tabs, series cards, assign/reassign, approve/reject, no-show 48h, bulk)
│   │           ├── ApprovalsTab.tsx          # Pending/Approved/Rejected/All member registration review
│   │           ├── InstrumentsTab.tsx        # Inventory management list & CRUD triggers
│   │           ├── ServicesTab.tsx           # Church services/ministries management (create, rename, archive/restore, delete guard, assign users)
│   │           ├── UsersTab.tsx              # Member directory, search, profile modal, Book on Behalf, role actions
│   │           └── MessagingTab.tsx          # Legacy/deep-linked admin messaging view (main navigation uses UserChatView)
│   │
│   ├── server/
│   │   ├── admin.ts                          # /api/admin: RBAC (room_servant GET /reservations, GET /reservations/:id, and PUT /reservations/:id/door-duty only; admin/super_admin manage /door-passcodes*, /reservations/:id/door-access, stats, analytics, approvals, services, instruments, full-day transform, no-show)
│   │   ├── auth.ts                           # /api/auth: Email+Password login, lock check, Email+Phone+Password register, Email OTP reset, logout, me
│   │   ├── dev-flags.ts                      # Server-side dev-only feature flags (disabled when NODE_ENV=production)
│   │   ├── error-response.ts                 # Standardized error classification, JSON response helper & door-access log key redaction
│   │   ├── instruments.ts                    # /api/instruments: visibility-filtered catalog listings, type settings & availability slots
│   │   ├── notifications.ts                  # /api/notifications: in-app notification list, mark read, unread counts
│   │   ├── push.ts                           # /api/push: VAPID public key, subscribe/unsubscribe, per-admin push preferences, test notifications
│   │   ├── reservations.ts                   # /api/reservations: submit, series, edit, cancel, condition-check, payment-screenshot, confirm-paid, chat, ministry-stats, quick-rebook
│   │   └── session-manager.ts                # Server-side DB sessions with inactivity sliding-window expiry
│   │
│   ├── services/
│   │   ├── door-access-logic.ts              # Validation & transactional persistence for reservation room access & open/close door duties (single & series)
│   │   ├── door-passcode-logic.ts            # 6–12 digit door passcode generation, weak-code check, slot allocation & Cairo staleness check
│   │   └── reservation-logic.ts              # Core engine: conflict detection, hard/soft limits, service+instant bypass, status transitions, notifications, no-show & assignment
│   │
│   ├── lib/
│   │   ├── auth-helpers.ts                   # Client session storage, normalization/validation helpers, adminFetch API wrapper
│   │   ├── date-utils.ts                     # Cairo timezone math: getCairoParts, formatCairoDateTime, slot overlaps, 48h no-show window check
│   │   ├── dev-flags.ts                      # Client-side dev-only feature flags (disabled when import.meta.env.DEV is false) & flexible-time helpers
│   │   ├── door-access.ts                    # Pure shared getDoorAccessState helper and reservation payload field sanitizer
│   │   ├── door-passcode.ts                  # Shared client types for door passcodes & linked reservations
│   │   ├── email.ts / mailer.ts              # Gmail SMTP transport: approval, rejection, paid confirmation, chat & OTP email dispatch
│   │   ├── firebase.ts                       # Optional Firebase client helpers
│   │   ├── handover-export.ts                # ExcelJS generation & styling for key-holder handover sheets
│   │   ├── handover-templates.ts             # WhatsApp message formatter with directional Unicode isolation
│   │   ├── hard-limits.ts                    # Client limit parsing and payload normalization
│   │   ├── i18n.ts                           # i18next configuration, RTL/LTR body direction controller
│   │   ├── instrument-display.ts             # Centralized instrument name, alias, and dropdown option label formatters
│   │   ├── push-client.ts                    # Browser PushManager subscription & service worker registration
│   │   ├── push-service.ts                   # Web-push server payload delivery with dead subscription cleanup
│   │   ├── push-vapid.ts                     # VAPID keys loader and WebPush initialization
│   │   ├── reservant-colors.ts               # Dynamic deterministic color hashing for calendar reservation blocks
│   │   ├── reservation-owner.ts              # Reservation ownership & display name helpers
│   │   ├── safe-fetch.ts                     # Safe JSON response parsing (`parseJsonSafe`) & cold-boot retry wrapper (`fetchJsonWithRetry`)
│   │   └── status-colors.ts                  # Status badges (pending, approved, rejected, auto_rejected, cancelled, ongoing, completed, expired)
│   │
│   ├── db/
│   │   ├── index.ts                          # PostgreSQL pg.Pool connection, Drizzle instance & withRetry<T> transaction wrapper
│   │   ├── schema.ts                         # Master PostgreSQL schema: tables, enums, relations, check constraints
│   │   └── seed-super-admin.ts               # Idempotent super admin seed script
│   │
│   └── locales/
│       ├── ar.json                           # Comprehensive Arabic translations
│       └── en.json                           # English translations
```

---

## 3. Data Flow Architecture

```
[User / Admin UI Action]
        │
        ▼
[Component State / Modal] (e.g. ReservationFormModal / QuickRebookCard)
        │
        ▼
[HTTP Client Fetch] (passes Bearer Session Token in Authorization header)
        │
        ▼
[Express Server (/api/*)] (routes in src/server/*.ts with sessionAuth middleware)
        │
        ▼
[Business Services] (src/services/reservation-logic.ts)
  ├── 1. Conflict Scan: Check PostgreSQL tstzrange overlaps against APPROVED slots
  ├── 2. Role / Service+Instant Check: Trusted Users, Admins, and service+instant bypass booking mode & limits
  ├── 3. Mode Evaluation: Instant instrument -> Approved | Manual instrument -> Pending
  ├── 4. Limits Evaluation: Soft limits (1-4) -> Downgrade to Pending | Hard limits (5-6) -> Reject
  └── 5. Side Effects: Web Push dispatch + Gmail SMTP emails + In-app bell notifications
        │
        ▼
[Drizzle ORM & PostgreSQL DB] (Atomic transactions & queries)
```

---

## 4. Key Database Tables & Enums (`src/db/schema.ts`)

| Table | Primary Purpose | Critical Columns & Enums |
|---|---|---|
| `users` | Church members / musicians | `id`, `name`, `email` (unique), `phoneNumber`, `passwordHash`, `isTrusted` (bool), `isMusician` (bool), `isActive` (bool), `approvalStatus` (`pending`\|`approved`\|`rejected`), `createdAt` |
| `admins` | Church admins & room servants | `id`, `name`, `email` (unique), `phoneNumber`, `passwordHash`, `isSuperAdmin` (bool), `role` (`admin`\|`super_admin`\|`room_servant`), `approvalStatus`, `createdAt` |
| `services` | Church services/ministries | `id`, `name` (unique), `isArchived` (bool), `createdAt` |
| `user_services` | Member-to-service assignments | `userId` (FK users), `serviceId` (FK services), composite PK |
| `service_assignment_audit_log` | Audit history of service assignments/revocations | `id`, `targetUserId`, `serviceId`, `grantedByAdminId`, `action` (`granted`\|`revoked`), `createdAt` |
| `instruments` | Individual physical musical gear | `id`, `name`, `alias`, `type` (`Piano`, `Drums`, `Percussion`, `Violin`, `Audio Equipment`), `photoUrl`, `description`, `outsideFeePerDay`, `bookingMode` (`manual`\|`instant`), `visibilityLevel` (`public`\|`musician`\|`room_stock`\|`service`), `serviceId` (FK services; required iff `visibilityLevel='service'`), `isOutOfService` (bool), `isRemoved` (bool), `isReservePool` (bool, legacy flag kept `false` in API) |
| `instrument_type_settings` | Category requests & flat fee config | `type` (PK), `canBeRequested` (bool), `flatFeeOutside` (numeric), `updatedAt` |
| `reservations` | Individual booked slots & type requests | `id`, `seriesId`, `userId`, `adminId`, `instrumentId` (nullable for unassigned type requests), `isTypeRequest` (bool), `requestedType` (text), `serviceName`, `serviceLocation`, `musicianName`, `timeRange` (`tstzrange`), `reservationType` (`in_church`\|`outside_church`), `feeSnapshot`, `status` (`pending`\|`approved`\|`rejected`\|`auto_rejected`\|`cancelled`\|`ongoing`\|`completed`\|`expired`), `rejectionReason`, `cancellationReason`, `bandPackId` (legacy optional field; Band Pack UI removed), `bookedByAdmin` (bool), `conditionStatus` (`uninspected`\|`pristine`\|`reported_issues`), `conditionNotes`, `conditionPhotoUrl`, `conditionTags`, `conditionCheckedAt`, `conditionCheckedBy`, `paymentScreenshotUrl`, `isNoShow`, `noShowMarkedAt`, `noShowAdminId`, `exceededLimits`, `doorPasscodeId` (nullable FK to `door_passcodes.id`, `ON DELETE SET NULL`), `doorAccessType` (`fingerprint`\|`passcode`\|`temp_code`\|`opener`), `doorAccessMessage`, `doorTempCode`, `doorOpenerAdminId` (nullable FK to `admins.id`, `ON DELETE SET NULL`), `doorCloserAdminId` (nullable FK to `admins.id`, `ON DELETE SET NULL`) |
| `door_passcodes` | Smart lock 10-slot passcodes | `id`, `slotNumber` (unique int 1–10), `code` (unique 6–12 digit plain text `^[0-9]{6,12}$`), `label` (nullable), `confirmedOnLock` (bool), `createdAt` |
| `reservation_series` | Recurring series header | `id`, `userId`, `adminId`, `instrumentId`, `isTypeRequest` (bool), `requestedType`, `patternType` (`weekly`\|`custom`), `serviceLocation`, `note`, `exceededLimits` |
| `messages` | Reservation-scoped chat | `id`, `reservationId`, `userId`, `adminId`, `senderRole` (`user`\|`admin`), `senderName`, `content`, `isRead`, `createdAt` |
| `notifications` | In-app notification bell | `id`, `userId`, `adminId`, `reservationId`, `type`, `message`, `isRead`, `createdAt` |
| `hard_limits` | System fair usage & explainer toggle (1 row) | `maxActiveReservations` (5), `maxReservationsPerDay` (5), `maxDurationHours` (5), `maxConcurrentPerType` (2), `maxSeriesOccurrences` (8), `maxSubmissionsPerHour` (10), `bypassHardLimits` (bool), `showPolicyExplainerToUsers` (bool) |
| `payment_settings` | Instapay configuration (1 row) | `instapayNumber`, `instapayLink` |
| `notification_settings` | Super Admin email mutes (1 row) | `muteAccountApprovalEmails` (bool), `muteReservationRequestEmails` (bool) |
| `push_subscriptions` | Web Push endpoints | `id`, `userId`, `adminId`, `endpoint`, `p256dh`, `auth`, `userAgent`, `language` |
| `admin_push_preferences` | Per-admin push notification category toggles | `id`, `adminId` (unique), `notifyNewRegistrations`, `notifyNewRequests`, `notifyMemberMessages`, `notifyAutoApproved` |
| `sessions` | Server-managed auth sessions | `id`, `token`, `userId`, `adminId`, `role` (`user`\|`room_servant`\|`admin`\|`super_admin`), `lastActiveAt`, `expiresAt` |
| `failed_login_attempts` | Login brute-force lockout tracking | `email` (PK), `consecutiveFailures`, `lockedUntil`, `lastAttemptAt` |
| `password_reset_otps` | Email OTP reset tokens & rate limits | `id`, `email` (unique), `otpHash`, `attempts`, `verified`, `lockedUntil`, `requestCount`, `windowStartAt`, `expiresAt` |
| `trusted_status_audit_log` | Super Admin audit log for trusted status | `id`, `targetUserId`, `grantedByAdminId`, `action` (`granted`\|`revoked`), `createdAt` |
| `musician_status_audit_log` | Super Admin audit log for musician status | `id`, `targetUserId`, `grantedByAdminId`, `action` (`granted`\|`revoked`), `createdAt` |
| `role_audit_log` | Super Admin promote/demote/delete role audit | `id`, `actorAdminId`, `actorAdminName`, `targetEmail`, `targetName`, `oldRole`, `newRole`, `action`, `notes`, `createdAt` |

---

## 5. Core Business Rules & Invariants

1. **Working Hours & Timezone:** Strictly **9:00 AM – 10:00 PM** Africa/Cairo time (`09:00–22:00`). No booking can start before 9 AM or end after 10 PM in production. *(In local dev only, `isFlexibleTimeEnabled()` allows minute-precision and off-hours booking on the same Cairo date while preserving conflict checks and production enforcement.)*
2. **Conflict Invariant:** No user (including Admins, Trusted users, and `service` + `instant` bookings) can ever book or overlap an already **Approved** reservation on the same physical instrument.
3. **Instrument Categories:** Standardized in `src/constants/instruments.ts` as **Piano** (default, replaced legacy `Keyboard` in migration `0010`), **Drums**, **Percussion**, **Violin**, and **Audio Equipment**.
4. **Instrument Visibility Levels & Out-of-Service Flag:**
   - `public`: Everyone sees and books directly.
   - `musician`: Visible and bookable directly by Musicians (`isMusician`) and Admins/Super Admins only. Regular users cannot see them anywhere (filtered at DB query level).
   - `room_stock`: Visible to Admins/Super Admins only. Nobody books directly; admins assign them to type requests.
   - `service`: Dedicated to a church service (`serviceId` non-null constraint). Visible and bookable only by assigned members of that service (`user_services`) + Admins/Super Admins. Hidden from booking for everyone if the service is archived (`services.isArchived = true`). Excluded from type request assignment candidates. When paired with `bookingMode = 'instant'`, bypasses all hard limits 1–6 and auto-approves immediately (including `outside_church`).
   - `isOutOfService` (boolean flag, separate from `visibilityLevel`): Marks broken/unavailable instruments; disabled across calendar, booking, and assignment workflows.
5. **Role Hierarchy (`user`, `room_servant`, `admin`, `super_admin`) & Member Flags (`isMusician`, `isTrusted`):**
   - `room_servant` (Room Servant): Stored in `admins` table with `role = 'room_servant'`. Sees only the `dashboard` schedule tab (`Today` / `Upcoming` / `Past`) in `AdminPortal` without stat cards, missing-access chip, or handover sheet export, cannot open reservation details from the calendar (`canViewCalendarDetails` is false) or by tapping Dashboard rows, and does not receive admin email/push alerts. Receives **one narrow write permission**: `PUT /api/admin/reservations/:id/door-duty` on single non-ended `approved`/`ongoing` bookings to volunteer/release **"I will open"** (only when unset, or release own) or **"I will close"** (only when nobody else is closing, or release own). Backend `requireAdminAuth` strictly permits only `GET /api/admin/reservations`, `GET /api/admin/reservations/:id` (excluding `/handover-sheet`), and `PUT /api/admin/reservations/:id/door-duty`.
   - `isMusician`: Independent boolean flag on `users`, managed only by Super Admin (`musician_status_audit_log`). Grants visibility and direct booking of `musician`-tier instruments.
   - `isTrusted`: Independent boolean flag on `users`, managed only by Super Admin (`trusted_status_audit_log`). Auto-approves direct reservations on Manual and Instant instruments and bypasses limits 1–6 (conflict checks and category type-request pending rule still apply).
6. **Category Type Requests:**
   - Regular users can request by category (e.g., "any Piano") for enabled types in `instrument_type_settings`.
   - Outside-church flat fee is locked (`feeSnapshot`) at submission time and acknowledged by the user.
   - **Always starts in `pending` status** (even for Trusted users), and does not occupy calendar slots until assigned.
   - Pending type requests count toward active reservations limits.
   - **Auto-Expiration:** Unassigned type requests whose start time passes are automatically rejected with `"Not assigned before the start time"` and the requester is notified.
7. **Smart Instrument Assignment Engine:**
   - Candidates are prioritized: **1. Room Stock → 2. Musician → 3. Public** (`service` and `isOutOfService` instruments excluded).
   - Conflicting and Out-of-Service instruments are disabled with clear reasons.
   - Recurring series: admin can assign one instrument for all occurrences, or approve fitting dates and reject conflicting dates with an explicit reason.
   - Approved reservations can be reassigned to another candidate.
   - Editing date, time, or duration on an approved type request resets its status to `pending` and clears `instrumentId = null`.
8. **Booking Modes & Outside-Church Use:**
   - *Instant Mode:* Regular user `in_church` submissions auto-approve if within all limits.
   - *Manual Mode:* Regular user submissions always start in `pending` awaiting admin approval (unless Trusted).
   - *Outside-Church Use:* Normally starts in `pending` for admin review regardless of Instant mode, **except** `service` + `instant` instruments (which bypass limits 1–6 and auto-approve immediately even for `outside_church`). Always snapshots daily fee (`feeSnapshot`) upon submission, requires fee acknowledgment, and enables Instapay screenshot upload + `"Save / Mark as Paid"` (`POST /api/reservations/:id/confirm-paid`) once approved.
9. **Hard Limits Structure:**
   - *Soft Caps (1–4):* (Active count, Day count, Max duration, Concurrent same-type) → Exceeding downgrades status to `pending`, never blocks submission.
   - *Hard Caps (5–6):* (Series occurrence cap, hourly rate limit) → Exceeding blocks submission with user-facing validation error.
   - *Exemptions:* Trusted users, Admins, global `bypassHardLimits`, and `service` + `instant` instruments bypass limits 1–6 (approved-slot conflict checks and working hours still apply).
10. **Recurring Series & Edits:**
    - Creation (`ReservationFormModal`) presents a Weekly cadence selector (`1–4` weeks interval) with real-time conflict scanning and a 1-click **"Skip Conflicting Dates"** action (which converts the payload internally to `patternType = 'custom'`).
    - Editing (`EditReservationModal`) opens directly in the series editor for series occurrences, supports **weekday-only** date shifting (`shiftType = 'weekday'`), allows Admins to set Full Day (`13h`, `09:00–22:00`), and locks `completed` reservations on both client and server.
    - Admin Full-Day Transform: `POST /api/admin/reservations/:id/transform-full-day` converts an eligible single reservation to `09:00–22:00` approved and auto-rejects conflicting pending requests.
11. **Pre-Handover Condition Check & No-Show Windows:**
    - *Condition Check:* Open before the reservation starts and for **30 minutes after start time** (`status IN ('approved', 'ongoing') AND NOW() < lower(time_range) + INTERVAL '30 minutes'`); locked on `completed`. Supports inspector name, `pristine` vs `reported_issues`, quick tags, notes, and up to 8MB photo evidence.
    - *No-Show Marking:* Admins can mark or unmark `completed` reservations as No-Show within **48 hours** after `end_time` (`NO_SHOW_WINDOW_HOURS = 48`).
12. **Band Pack (Legacy Backend Compatibility):** Multi-instrument Band Pack UI creation/roster views and the "Band Collaborator" ministry badge were removed from the frontend. The `reservations.band_pack_id` column, optional `bandPackId` parameter in `createReservation`, and `band_pack_items` lookup in `GET /api/reservations/:id` remain in the backend solely for historical record compatibility.
13. **⚡ Quick Re-Book:** Analyzes past 90-day booking history for routine day-of-week/time patterns; presents 1-tap confirmation with Cairo date calculation and WhatsApp group sharing.
14. **🔑 Key-Holder Handover Sheet:** Chronologically sorted list of approved bookings with Day/Week selector, exported to styled XLSX, CSV, Print/PDF, or formatted WhatsApp message using `\u2066` directional Unicode marks for phone numbers.
15. **💬 In-App Messaging Architecture (`ReservationChatView`):** Two-pane desktop / single-pane mobile layout accessed via the dedicated `Chat` navigation tab (`UserChatView`) or inside `ReservationDetailModal`. Features a decoupled mobile top back button, 48-hour post-event grace period for completed/rejected bookings, quick inquiry chips, auto-expanding composer (`text-sm sm:text-xs`), date-aware timestamps, and read receipts.
16. **🔔 Multi-Device Web Push, Deep-Linking & PWA Sequence:** Service Worker (`/public/sw.js`) with VAPID keys and click deep-linking (`reservationId`, `tab=chat`, `adminTab`). Sequential onboarding overlay coordinator (`useAppModalSequence`) manages `PolicyExplainerModal` (manual trigger via header button, controlled by `hard_limits.showPolicyExplainerToUsers`, bilingual 6-section guide) → `InstallAppPrompt` → `PushNotificationPrompt`.
17. **🚪 Door Access, Open/Close Duty & Smart Lock Passcodes (`door_passcodes`, `RoomAccessCard`, `MemberRoomAccessCard`):**
    - Four access options per reservation: **Fingerprint** (`doorAccessMessage`, default bilingual template populated from musician/owner name), **Passcode** (`doorPasscodeId` referencing a lock-confirmed 6–12 digit passcode from the 10-slot `door_passcodes` pool), **Temp code** (`doorTempCode`, trimmed digits only, 1–32 chars, **single reservation only** — `scope: "series"` is rejected, editable only on `approved`/`ongoing`), or **I will open** (`doorAccessType = 'opener'`, `doorOpenerAdminId` FK `admins.id` `ON DELETE SET NULL`, editable on non-ended `approved`/`ongoing`). Additionally, **I will close** (`doorCloserAdminId` FK `admins.id` `ON DELETE SET NULL`) tracks independent closing duty alongside any access option or unset access without changing `doorAccessType`. Fingerprint and Passcode are editable on `pending`, `approved`, and `ongoing`; finished statuses (`completed`/`cancelled`/`rejected`/`auto_rejected`/`expired`) and past end-time duty changes are read-only/blocked (`409`).
    - **Dashboard Quick Checkboxes & Badges:** Today/Upcoming non-ended `approved`/`ongoing` rows show inline click-isolated `"I will open"` / `"I will close"` checkboxes (`PUT /api/admin/reservations/:id/door-duty`, deriving the actor solely from the verified session). Dashboard badges render `Access: Fingerprint / Code / Temp code`, opener variants (`Opens: {name}`, `Opens and closes: {name}`, `Opens: {A} · Closes: {B}`), or `No access set`, plus a separate `Closes: {name}` badge when paired with non-opener or unset access. Closing duty alone does not clear `"No access set"` or reduce `accessMissingCount`.
    - **10-Slot Passcode Manager (`DoorPasscodesTab`):** Generates non-weak codes (length 6–12, default 6; rejects repeated digits, ascending/descending sequences, and duplicates) in the lowest free slot (`1..10`). Passcodes stay inactive for reservation assignment until `confirmedOnLock = true`, can be labeled inline (matching labels are highlighted/sorted first in `RoomAccessCard`), and display a red `StalePill` when all linked reservations are finished or ended more than 30 minutes ago in Cairo time (`0` links = free, not stale).
    - **Visibility, Security & Notifications:** Secret codes, temp codes, and fingerprint messages are returned only to `admin`/`super_admin` and to the owning member (`MemberRoomAccessCard`, which shows `"{name} will open the door for you."` for `opener`, is hidden on `cancelled`/`rejected`/`auto_rejected`/`expired`, shows `"Access is being prepared"` when unset on `approved`/`ongoing`, and preserves pre-assigned codes on `pending`; closing duty is never sent to members). List endpoints, non-owners, `room_servant` (`403` on `/api/admin/door-passcodes*`, `PUT /api/admin/reservations/:id/door-access`, `scope: "series"` on `door-duty`, and `/api/push/preferences`), error logs (`redactErrorForLog`), bell notifications, push alerts, and emails never expose codes or fingerprint text. New member auto-approved instant reservations dispatch one combined bell, push (`notifyAutoApproved`), and email notification to admins when not `bookedByAdmin`.

---

## 6. Development Conventions

- **Auth in Client:** Always use `adminFetch(url, options)` from `src/lib/auth-helpers.ts` which automatically attaches `Authorization: Bearer <token>` and handles 401 redirection.
- **Dates & Times:** Never use `new Date().toISOString()` directly for slot comparisons. Always use helper functions from `src/lib/date-utils.ts` (`getCairoParts`, `cairoDateTimeToDate`, `getCairoDateString`) to prevent local client timezone divergence.
- **Localization:** Wrap all user-facing text with `t('key')` from `useTranslation()`. Ensure bilingual parity in `src/locales/ar.json` and `en.json`.
- **API Boundaries:** All API routes must return JSON (`{ success: true, ... }` or `{ success: false, error: "..." }`). Never let `/api/*` fall through to Vite SPA `index.html`. On the client, use `parseJsonSafe` / `fetchJsonWithRetry` from `src/lib/safe-fetch.ts` when handling responses that may encounter HTML proxy startup pages.
- **Dev vs. Production Switching & Feature Flags:** Keep a single codebase/branch and put local overrides in `.env.local` (gitignored via `.env*`). `src/env-loader.ts` loads `.env` when `NODE_ENV=production` and `.env.local` otherwise. Gate all dev-only features behind helpers in `src/lib/dev-flags.ts` (`import.meta.env.DEV`) and `src/server/dev-flags.ts` (`NODE_ENV !== "production"`), with `.env.example` defaulting to `"false"`. Switch locally by toggling `.env.local` + restarting `npm run dev`, or test production locally via `npm run build && NODE_ENV=production npm start`.
- **AI Context Synchronization:** Keep `Doc/AI_CONTEXT.md` up to date by running `npm run ctx` (`npx tsx scripts/generate-ai-context.ts`) whenever exports, routes, or signatures change.
