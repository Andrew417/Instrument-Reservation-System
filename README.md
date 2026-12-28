# Instrument Reservation System

A comprehensive church instrument reservation and equipment management web application built with React 19, Vite, Express, PostgreSQL, and Drizzle ORM.

---

## Quick Local Setup (Under 5 Minutes)

### 1. Prerequisites
- **Node.js**: v20.x or v22.x+
- **PostgreSQL**: Local PostgreSQL server, Docker, or a hosted PostgreSQL instance (e.g. Neon)

---

### 2. Start PostgreSQL Database

#### Option A: Using Docker (Fastest)
```bash
docker run --name church-postgres -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=instrument_reservations -p 5432:5432 -d postgres:16-alpine
```

#### Option B: Using Hosted Neon DB (No Local DB install needed)
Create a free database at [neon.tech](https://neon.tech) and copy your connection string.

---

### 3. Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd <your-repo-folder>
npm install
```

---

### 4. Configure Environment Variables
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```

Open `.env.local` and set:
```env
# Local Docker or local Postgres:
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/instrument_reservations"

# Super Admin Credentials (required for initial seed)
SUPER_ADMIN_EMAIL="admin@church.org"
SUPER_ADMIN_PHONE="01000000000"
SUPER_ADMIN_NAME="Super Administrator"
SUPER_ADMIN_PASSWORD="StrongPassword123!"

# Resend API Key for Password Reset OTP emails (optional in local dev)
RESEND_API_KEY=""
RESEND_FROM_EMAIL="St. Mark Reservations <onboarding@resend.dev>"

NODE_ENV="development"

# Google sign-in (set these values from Firebase project settings and enable
# Google as a provider in Firebase Authentication)
FIREBASE_PROJECT_ID="your-firebase-project-id"
VITE_FIREBASE_API_KEY="your-firebase-web-api-key"
VITE_FIREBASE_AUTH_DOMAIN="your-firebase-project.firebaseapp.com"
VITE_FIREBASE_PROJECT_ID="your-firebase-project-id"
VITE_FIREBASE_STORAGE_BUCKET="your-firebase-project.firebasestorage.app"
VITE_FIREBASE_MESSAGING_SENDER_ID="your-sender-id"
VITE_FIREBASE_APP_ID="your-web-app-id"

# Dev-only flexible time selection (minute precision & off-hours in local dev; default false)
DEV_FLEXIBLE_TIME="false"
VITE_DEV_FLEXIBLE_TIME="false"
```

In Firebase Console, enable Google under Authentication > Sign-in method and
add the app's local and production hostnames to Authorized domains.

---

### 5. Push Database Schema & Seed Super Admin

```bash
# Push database schema to PostgreSQL
npm run db:push

# Seed the Super Admin account
npm run seed:admin
```

---

### 6. Start the Development Server

```bash
npm run dev
```

The application will start on **`http://localhost:3000`** with full Vite HMR, Express API routes, and live PostgreSQL connection.

---


## Core System Features

- **Instrument Visibility Levels**:
  - `public`: Visible and directly bookable by everyone.
  - `musician`: Visible and bookable directly by Musicians and Admins only; completely hidden from regular users.
  - `room_stock`: Visible to Admins only; dedicated inventory allocated to type requests.
  - `out_of_service`: Broken or unavailable instruments; disabled from direct booking and assignment.
- **Independent Roles**:
  - `isMusician`: Granted exclusively by Super Admins (via Promote options or User Profile); full audit logging in `musician_status_audit_log`.
  - `isTrusted`: Auto-approval and fair-usage bypass for direct bookings; logged in `trusted_status_audit_log`.
- **Category Type Requests**:
  - Regular users can request by category (e.g. "any keyboard") for enabled types in `instrument_type_settings`.
  - Locks outside flat fee at submission time. Always starts as `pending` and does not block slots until assigned.
  - Auto-expires with notification if not assigned prior to the start time.
- **Admin Assignment & Reassignment Engine**:
  - Prioritizes Room Stock first, Musician second, Public third.
  - Conflict checking and out-of-service prevention for single and recurring series.
  - Reassignment of approved bookings and automatic reset upon date/time/duration edits.
- **Real-Time & Mobile-First In-App Messaging (`ReservationChatView`)**:
  - Two-pane desktop layout (5:7 split) / seamless single-pane mobile layout with smooth transitions.
  - Mobile header with decoupled `[ < Back ]` navigation button, freeing 100% of the active thread subheader for full reservation details, member identity, status badges, and booking slot pills.
  - Quick action shortcuts: 1-tap phone dialing (`tel:`) for admins, profile modal link, and reservation details modal link.
  - Intelligent date-aware message timestamps (`10:45 AM` today vs. `Oct 28, 10:45 AM` for prior days) with emerald `CheckCheck` read receipts.
  - Horizontally swipeable quick inquiry chips for common scheduling questions (keys, early pickup, payment receipt).
  - Dynamic auto-expanding composer textarea (`min-h-[40px] max-h-[120px]`) with `text-sm sm:text-xs` preventing iOS Safari auto-zoom.
  - Floating bounce button to scroll to latest messages when reading history.
  - Grace Period Lifecycle: 48-hour post-event communication grace period for completed and rejected bookings; immediate locking for cancelled/expired bookings with a 1-tap "Book an Instrument" rebooking shortcut.
- **Multi-Device Web Push Notifications & Deep Linking**:
  - Native browser Push API integration via Service Worker (`/public/sw.js`) and VAPID keys.
  - Direct deep linking: clicking push notifications immediately opens the targeted reservation modal or switches to the active chat thread.
  - Synchronized in-app notification bell with live unread count badges and inline approval/rejection actions.
  - Independent per-admin push notification toggles for registrations, new booking requests, and member chat messages.
- **Pre-Handover Condition Inspection & Key-Holder Exports**:
  - Structured condition inspection flow capturing inspector name, condition status, quick tags, notes, photo evidence, and tamper-evident Cairo timestamps.
  - Key-holder handover sheet exports to styled XLSX, CSV, and WhatsApp formatted text with directional Unicode isolation (`\u2066`).

---

## Development vs. Production Mode & Feature Flags

Work on a **single Git branch** with environment-gated feature flags instead of maintaining separate `local` branches or duplicate files.

### How Production Stays Isolated from Local Dev Flags
- **Git-ignored local config:** `.gitignore` ignores all `.env*` files (except `.env.example`), so `.env.local` is never committed or deployed.
- **Environment file selection (`src/env-loader.ts`):** When `NODE_ENV=production`, the server loads `.env` (or hosting environment variables) and **ignores `.env.local`**. Otherwise, it loads `.env.local`.
- **Dual runtime guards:**
  - Server flags (`src/server/dev-flags.ts`, e.g., `isFlexibleTimeEnabled()`): require `process.env.NODE_ENV !== "production"` **and** the flag value `"true"`.
  - Client flags (`src/lib/dev-flags.ts`, e.g., `isFlexibleTimeEnabled()`): require Vite's `import.meta.env.DEV` **and** `VITE_* === "true"`. Running `npm run build` compiles `import.meta.env.DEV` as `false`, disabling dev-only UI even if `.env.local` exists on the machine.

### Switching Modes Locally
- **Dev mode with dev features on:** Set `DEV_FLEXIBLE_TIME="true"` and `VITE_DEV_FLEXIBLE_TIME="true"` in `.env.local`, then run `npm run dev`.
- **Dev mode with production-like behavior:** Set those flags to `"false"` in `.env.local` and restart `npm run dev`.
- **Full production simulation locally:** Run `npm run build` followed by `NODE_ENV=production npm start` (reads `.env` / shell env, never `.env.local`, and disables all dev flags).

### Convention for New Dev-Only Features
1. Add the variable to `.env.example` defaulting to `"false"`.
2. Expose a guard helper in `src/lib/dev-flags.ts` (client) and/or `src/server/dev-flags.ts` (server) checking `import.meta.env.DEV` / `NODE_ENV !== "production"`.
3. Gate all dev-only UI and validation overrides behind that helper rather than checking `import.meta.env` or `process.env` inline.

---

## Available Scripts

| Command              | Description                                                                     |
| :------------------- | :------------------------------------------------------------------------------ |
| `npm run dev`        | Starts the unified Express + Vite development server on `http://localhost:3000` |
| `npm run db:push`    | Pushes the Drizzle ORM schema changes directly to PostgreSQL                    |
| `npm run db:studio`  | Opens Drizzle Studio to inspect and edit database records visually              |
| `npm run seed:admin` | Seeds or updates the Super Admin user in PostgreSQL from environment variables  |
| `npm run lint`       | Runs TypeScript type-checking without emitting files (`tsc --noEmit`)           |
| `npm run build`      | Compiles the client SPA into `/dist` and bundles the server                     |
| `npm start`          | Starts the production server bundle                                             |

Ready for production.
