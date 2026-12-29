import { relations, sql } from "drizzle-orm";
import {
  boolean,
  check,
  customType,
  bigint,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
  index,
} from "drizzle-orm/pg-core";

// Custom type for PostgreSQL tstzrange
export const tstzrange = customType<{ data: string; driverData: string }>({
  dataType() {
    return "tstzrange";
  },
});

// 1. Users Table
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phoneNumber: text("phone_number").notNull(),
    passwordHash: text("password_hash").notNull(),
    isTrusted: boolean("is_trusted").default(false).notNull(),
    isMusician: boolean("is_musician").default(false).notNull(),
    isActive: boolean("is_active").default(false).notNull(),
    approvalStatus: text("approval_status").default("pending").notNull(), // 'pending' | 'approved' | 'rejected'
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("users_email_key").on(table.email),
    index("users_status_created_at_idx").on(
      table.approvalStatus,
      table.isActive,
      table.createdAt,
    ),
    check(
      "user_approval_status_check",
      sql`${table.approvalStatus} IN ('pending', 'approved', 'rejected')`,
    ),
  ],
);

// 2. Admins Table
export const admins = pgTable(
  "admins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phoneNumber: text("phone_number").notNull(),
    passwordHash: text("password_hash").notNull(),
    isSuperAdmin: boolean("is_super_admin").default(false).notNull(),
    role: text("role").default("admin").notNull(),
    approvalStatus: text("approval_status").default("approved").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [unique("admins_email_key").on(table.email)],
);

// 2.5 Services Table
export const services = pgTable("services", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull().unique(),
  isArchived: boolean("is_archived").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 2.6 User Services Join Table (Many-to-Many)
export const userServices = pgTable(
  "user_services",
  {
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    serviceId: uuid("service_id")
      .references(() => services.id, { onDelete: "cascade" })
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.serviceId] }),
    index("user_services_service_id_idx").on(table.serviceId),
  ],
);

// 3. Instruments Table
export const instruments = pgTable(
  "instruments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    alias: text("alias"),
    type: text("type").notNull(),
    photoUrl: text("photo_url"),
    description: text("description"),
    outsideFeePerDay: numeric("outside_fee_per_day").default("0").notNull(),
    bookingMode: text("booking_mode").notNull(), // 'manual' | 'instant'
    visibilityLevel: text("visibility_level").default("public").notNull(), // 'public' | 'musician' | 'room_stock' | 'service'
    serviceId: uuid("service_id").references(() => services.id, {
      onDelete: "set null",
    }),
    isOutOfService: boolean("is_out_of_service").default(false).notNull(),
    isRemoved: boolean("is_removed").default(false).notNull(),
    isReservePool: boolean("is_reserve_pool").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("instruments_service_removed_idx").on(
      table.serviceId,
      table.isRemoved,
    ),
    check(
      "booking_mode_check",
      sql`${table.bookingMode} IN ('manual', 'instant')`,
    ),
    check(
      "instrument_visibility_level_check",
      sql`${table.visibilityLevel} IN ('public', 'musician', 'room_stock', 'service')`,
    ),
    check(
      "service_visibility_check",
      sql`(${table.visibilityLevel} = 'service' AND ${table.serviceId} IS NOT NULL) OR (${table.visibilityLevel} <> 'service' AND ${table.serviceId} IS NULL)`,
    ),
  ],
);

// 4. Instrument Type Settings Table (Configured by admin)
export const instrumentTypeSettings = pgTable("instrument_type_settings", {
  type: text("type").primaryKey(),
  canBeRequested: boolean("can_be_requested").default(false).notNull(),
  flatFeeOutside: numeric("flat_fee_outside").default("0.00").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 5. Reservation Series Table
export const reservationSeries = pgTable(
  "reservation_series",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    adminId: uuid("admin_id").references(() => admins.id, {
      onDelete: "set null",
    }),
    instrumentId: uuid("instrument_id").references(() => instruments.id, {
      onDelete: "cascade",
    }),
    patternType: text("pattern_type").notNull(), // 'weekly' | 'custom'
    serviceLocation: text("service_location"),
    note: text("note"),
    isTypeRequest: boolean("is_type_request").default(false).notNull(),
    requestedType: text("requested_type"),
    exceededLimits: text("exceeded_limits"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "pattern_type_check",
      sql`${table.patternType} IN ('weekly', 'custom')`,
    ),
  ],
);

// 6. Reservations Table
export const reservations = pgTable(
  "reservations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seriesId: uuid("series_id").references(() => reservationSeries.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    adminId: uuid("admin_id").references(() => admins.id, {
      onDelete: "set null",
    }),
    instrumentId: uuid("instrument_id").references(() => instruments.id, {
      onDelete: "cascade",
    }),
    serviceName: text("service_name").notNull(),
    serviceLocation: text("service_location"),
    musicianName: text("musician_name").notNull(),
    timeRange: tstzrange("time_range").notNull(),
    reservationType: text("reservation_type").notNull(), // 'in_church' | 'outside_church'
    feeSnapshot: numeric("fee_snapshot"),
    status: text("status").default("pending").notNull(), // 'pending' | 'approved' | 'rejected' | 'auto_rejected' | 'cancelled' | 'ongoing' | 'completed' | 'expired'
    rejectionReason: text("rejection_reason"),
    cancellationReason: text("cancellation_reason"), // admin-provided reason, only set on admin-initiated cancellations
    paymentScreenshotUrl: text("payment_screenshot_url"),
    bandPackId: text("band_pack_id"),
    conditionStatus: text("condition_status").default("uninspected"), // 'uninspected' | 'pristine' | 'reported_issues'
    conditionNotes: text("condition_notes"),
    conditionPhotoUrl: text("condition_photo_url"),
    conditionTags: text("condition_tags"),
    conditionCheckedAt: timestamp("condition_checked_at", {
      withTimezone: true,
    }),
    conditionCheckedBy: text("condition_checked_by"),
    conditionResolutionStatus: text("condition_resolution_status")
      .default("open")
      .notNull(), // 'open' | 'acknowledged' | 'resolved' | 'dismissed'
    conditionAdminNotes: text("condition_admin_notes"),
    conditionResolvedAt: timestamp("condition_resolved_at", {
      withTimezone: true,
    }),
    conditionResolvedBy: text("condition_resolved_by"),
    note: text("note"),
    isNoShow: boolean("is_no_show").default(false),
    noShowMarkedAt: timestamp("no_show_marked_at", { withTimezone: true }),
    noShowAdminId: uuid("no_show_admin_id").references(() => admins.id, {
      onDelete: "set null",
    }),
    bookedByAdmin: boolean("booked_by_admin").default(false).notNull(),
    isTypeRequest: boolean("is_type_request").default(false).notNull(),
    requestedType: text("requested_type"),
    exceededLimits: text("exceeded_limits"),
    doorPasscodeId: uuid("door_passcode_id").references(
      () => doorPasscodes.id,
      { onDelete: "set null" },
    ),
    doorAccessType: text("door_access_type"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("reservations_instrument_status_idx").on(
      table.instrumentId,
      table.status,
    ),
    index("reservations_user_status_idx").on(table.userId, table.status),
    index("reservations_condition_queue_idx").on(
      table.conditionStatus,
      table.conditionResolutionStatus,
    ),
    check(
      "reservation_type_check",
      sql`${table.reservationType} IN ('in_church', 'outside_church')`,
    ),
    check(
      "status_check",
      sql`${table.status} IN ('pending','approved','rejected','auto_rejected','cancelled','ongoing','completed','expired')`,
    ),
    check(
      "reservations_door_access_type_check",
      sql`${table.doorAccessType} IN ('fingerprint', 'passcode', 'temp_code', 'opener')`,
    ),
    check(
      "reservations_condition_resolution_status_check",
      sql`${table.conditionResolutionStatus} IN ('open', 'acknowledged', 'resolved', 'dismissed')`,
    ),
  ],
);

// Reservation History Table
export const reservationHistory = pgTable(
  "reservation_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    reservationId: uuid("reservation_id")
      .references(() => reservations.id, { onDelete: "cascade" })
      .notNull(),
    action: text("action").notNull(),
    actorRole: text("actor_role").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorAdminId: uuid("actor_admin_id").references(() => admins.id, {
      onDelete: "set null",
    }),
    reason: text("reason"),
    changes: jsonb("changes")
      .$type<Record<string, { from?: string | null; to?: string | null }>>()
      .default({})
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("reservation_history_reservation_created_idx").on(
      table.reservationId,
      table.createdAt,
    ),
    check(
      "reservation_history_action_check",
      sql`${table.action} IN ('created', 'approved', 'rejected', 'cancelled', 'reassigned', 'edited', 'auto_rejected', 'status_changed')`,
    ),
    check(
      "reservation_history_actor_role_check",
      sql`${table.actorRole} IN ('user', 'admin', 'room_servant', 'system')`,
    ),
  ],
);

// 6. Messages Table
export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  reservationId: uuid("reservation_id")
    .references(() => reservations.id, { onDelete: "cascade" })
    .notNull(),
  adminId: uuid("admin_id").references(() => admins.id, {
    onDelete: "cascade",
  }),
  userId: uuid("user_id").references(() => users.id, {
    onDelete: "cascade",
  }),
  senderRole: text("sender_role").default("admin").notNull(), // 'admin' | 'user'
  senderName: text("sender_name"),
  content: text("content").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 7. Notifications Table
export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  adminId: uuid("admin_id").references(() => admins.id, {
    onDelete: "cascade",
  }),
  reservationId: uuid("reservation_id").references(() => reservations.id, {
    onDelete: "cascade",
  }),
  type: text("type").notNull(),
  message: text("message").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});
// 8. Hard Limits Table (Single row, editable by super admin only)
export const hardLimits = pgTable("hard_limits", {
  id: uuid("id").primaryKey().defaultRandom(),
  maxActiveReservations: integer("max_active_reservations")
    .default(5)
    .notNull(),
  maxReservationsPerDay: integer("max_reservations_per_day")
    .default(5)
    .notNull(),
  maxDurationHours: integer("max_duration_hours").default(5).notNull(),
  maxConcurrentPerType: integer("max_concurrent_per_type").default(2).notNull(),
  maxSeriesOccurrences: integer("max_series_occurrences").default(8).notNull(),
  showPolicyExplainerToUsers: boolean("show_policy_explainer_to_users")
    .default(true)
    .notNull(),
  maxSubmissionsPerHour: integer("max_submissions_per_hour")
    .default(10)
    .notNull(),
  bypassHardLimits: boolean("bypass_hard_limits").default(false).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 9. Payment Settings Table (Single row, super admin only)
export const paymentSettings = pgTable("payment_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  instapayNumber: text("instapay_number"),
  instapayLink: text("instapay_link"),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const notificationSettings = pgTable("notification_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  muteAccountApprovalEmails: boolean("mute_account_approval_emails")
    .default(false)
    .notNull(),
  muteReservationRequestEmails: boolean("mute_reservation_request_emails")
    .default(false)
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 10. Trusted Status Audit Log Table
export const trustedStatusAuditLog = pgTable(
  "trusted_status_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    targetUserId: uuid("target_user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    grantedByAdminId: uuid("granted_by_admin_id")
      .references(() => admins.id, { onDelete: "cascade" })
      .notNull(),
    action: text("action").notNull(), // 'granted' | 'revoked'
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check("audit_action_check", sql`${table.action} IN ('granted', 'revoked')`),
  ],
);

// 11. Musician Status Audit Log Table (Super Admin Only)
export const musicianStatusAuditLog = pgTable(
  "musician_status_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    targetUserId: uuid("target_user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    grantedByAdminId: uuid("granted_by_admin_id")
      .references(() => admins.id, { onDelete: "cascade" })
      .notNull(),
    action: text("action").notNull(), // 'granted' | 'revoked'
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "musician_audit_action_check",
      sql`${table.action} IN ('granted', 'revoked')`,
    ),
  ],
);

// 12. Service Assignment Audit Log Table
export const serviceAssignmentAuditLog = pgTable(
  "service_assignment_audit_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    targetUserId: uuid("target_user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    serviceId: uuid("service_id")
      .references(() => services.id, { onDelete: "cascade" })
      .notNull(),
    grantedByAdminId: uuid("granted_by_admin_id")
      .references(() => admins.id, { onDelete: "cascade" })
      .notNull(),
    action: text("action").notNull(), // 'granted' | 'revoked'
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    check(
      "service_assignment_action_check",
      sql`${table.action} IN ('granted', 'revoked')`,
    ),
  ],
);

// 13. Failed Login Attempts Table
export const failedLoginAttempts = pgTable("failed_login_attempts", {
  email: text("email").primaryKey(),
  consecutiveFailures: integer("consecutive_failures").default(0).notNull(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 12. Sessions Table (Custom Server-Side Session Store with Inactivity Expiry)
export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  token: text("token").notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  adminId: uuid("admin_id").references(() => admins.id, {
    onDelete: "cascade",
  }),
  role: text("role").notNull(), // 'user' | 'admin' | 'super_admin'
  lastActiveAt: timestamp("last_active_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 13. Password Reset OTPs Table (Email OTP Reset Flow via Gmail SMTP)
export const passwordResetOtps = pgTable(
  "password_reset_otps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").notNull(),
    otpHash: text("otp_hash").notNull(),
    attempts: integer("attempts").default(0).notNull(),
    verified: boolean("verified").default(false).notNull(),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    requestCount: integer("request_count").default(1).notNull(),
    windowStartAt: timestamp("window_start_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastRequestedAt: timestamp("last_requested_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [unique("password_reset_otps_email_key").on(table.email)],
);

// 14. Role Audit Log Table (For tracking Super Admin promote/demote/delete actions)
export const roleAuditLog = pgTable("role_audit_log", {
  id: uuid("id").primaryKey().defaultRandom(),
  actorAdminId: uuid("actor_admin_id"),
  actorAdminName: text("actor_admin_name"),
  targetEmail: text("target_email").notNull(),
  targetName: text("target_name").notNull(),
  oldRole: text("old_role").notNull(), // 'user' | 'admin' | 'super_admin'
  newRole: text("new_role").notNull(), // 'user' | 'admin' | 'super_admin' | 'deleted'
  action: text("action").notNull(), // 'promote' | 'demote' | 'delete'
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 15. Push Subscriptions Table (Web Push multi-device subscriptions)
export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  adminId: uuid("admin_id").references(() => admins.id, {
    onDelete: "cascade",
  }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  language: text("language").default("ar").notNull(), // 'ar' | 'en'
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 16. Short-lived capability tokens for linking pending-account push subscriptions
export const pendingPushTokens = pgTable(
  "pending_push_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("pending_push_tokens_user_id_key").on(table.userId),
    unique("pending_push_tokens_token_hash_key").on(table.tokenHash),
  ],
);

// 17. Member passkeys
export const passkeys = pgTable(
  "passkeys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .references(() => users.id, { onDelete: "cascade" })
      .notNull(),
    credentialId: text("credential_id").notNull(),
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).default(0).notNull(),
    transports: jsonb("transports").$type<string[]>().default([]).notNull(),
    deviceName: text("device_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (table) => [
    unique("passkeys_credential_id_key").on(table.credentialId),
    index("passkeys_user_id_idx").on(table.userId),
  ],
);

// 18. Hashed, single-use WebAuthn challenges
export const passkeyChallenges = pgTable(
  "passkey_challenges",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    challengeHash: text("challenge_hash").notNull(),
    purpose: text("purpose").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("passkey_challenges_challenge_hash_key").on(table.challengeHash),
    index("passkey_challenges_expires_at_idx").on(table.expiresAt),
    check(
      "passkey_challenges_purpose_check",
      sql`${table.purpose} IN ('registration', 'authentication')`,
    ),
  ],
);

// 19. Persistent per-IP rate limits for passkey authentication routes
export const passkeyAuthRateLimits = pgTable("passkey_auth_rate_limits", {
  ipHash: text("ip_hash").primaryKey(),
  attempts: integer("attempts").default(0).notNull(),
  windowStartedAt: timestamp("window_started_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 20. Admin Push Preferences Table (Per-admin notification category toggles)
export const adminPushPreferences = pgTable("admin_push_preferences", {
  id: uuid("id").primaryKey().defaultRandom(),
  adminId: uuid("admin_id")
    .references(() => admins.id, { onDelete: "cascade" })
    .notNull()
    .unique(),
  notifyNewRegistrations: boolean("notify_new_registrations")
    .default(true)
    .notNull(),
  notifyNewRequests: boolean("notify_new_requests").default(true).notNull(),
  notifyMemberMessages: boolean("notify_member_messages")
    .default(true)
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

// 17. Door Passcodes Table (Admin-managed smart door slots 1..10)
export const doorPasscodes = pgTable(
  "door_passcodes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    slotNumber: integer("slot_number").notNull(),
    code: text("code").notNull(),
    label: text("label"),
    confirmedOnLock: boolean("confirmed_on_lock").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    unique("door_passcodes_slot_number_key").on(table.slotNumber),
    unique("door_passcodes_code_key").on(table.code),
    check(
      "door_passcodes_slot_number_check",
      sql`${table.slotNumber} >= 1 AND ${table.slotNumber} <= 10`,
    ),
    check(
      "door_passcodes_code_check",
      sql`${table.code} ~ '^[0-9]{6,12}$'`,
    ),
  ],
);

// Drizzle Relations
export const servicesRelations = relations(services, ({ many }) => ({
  instruments: many(instruments),
  userServices: many(userServices),
  auditLogs: many(serviceAssignmentAuditLog),
}));

export const userServicesRelations = relations(userServices, ({ one }) => ({
  user: one(users, {
    fields: [userServices.userId],
    references: [users.id],
  }),
  service: one(services, {
    fields: [userServices.serviceId],
    references: [services.id],
  }),
}));

export const usersRelations = relations(users, ({ many }) => ({
  reservations: many(reservations),
  series: many(reservationSeries),
  notifications: many(notifications),
  auditLogs: many(trustedStatusAuditLog),
  musicianAuditLogs: many(musicianStatusAuditLog),
  serviceAuditLogs: many(serviceAssignmentAuditLog),
  userServices: many(userServices),
  messages: many(messages),
  history: many(reservationHistory),
  pushSubscriptions: many(pushSubscriptions),
  passkeys: many(passkeys),
}));

export const adminsRelations = relations(admins, ({ one, many }) => ({
  reservations: many(reservations),
  series: many(reservationSeries),
  messages: many(messages),
  history: many(reservationHistory),
  grantedAudits: many(trustedStatusAuditLog),
  grantedMusicianAudits: many(musicianStatusAuditLog),
  grantedServiceAudits: many(serviceAssignmentAuditLog),
  pushSubscriptions: many(pushSubscriptions),
  pushPreferences: one(adminPushPreferences, {
    fields: [admins.id],
    references: [adminPushPreferences.adminId],
  }),
}));

export const instrumentsRelations = relations(instruments, ({ one, many }) => ({
  service: one(services, {
    fields: [instruments.serviceId],
    references: [services.id],
  }),
  reservations: many(reservations),
  series: many(reservationSeries),
}));

export const reservationSeriesRelations = relations(
  reservationSeries,
  ({ one, many }) => ({
    user: one(users, {
      fields: [reservationSeries.userId],
      references: [users.id],
    }),
    admin: one(admins, {
      fields: [reservationSeries.adminId],
      references: [admins.id],
    }),
    instrument: one(instruments, {
      fields: [reservationSeries.instrumentId],
      references: [instruments.id],
    }),
    reservations: many(reservations),
  }),
);

export const reservationsRelations = relations(
  reservations,
  ({ one, many }) => ({
    series: one(reservationSeries, {
      fields: [reservations.seriesId],
      references: [reservationSeries.id],
    }),
    user: one(users, { fields: [reservations.userId], references: [users.id] }),
    admin: one(admins, {
      fields: [reservations.adminId],
      references: [admins.id],
    }),
    instrument: one(instruments, {
      fields: [reservations.instrumentId],
      references: [instruments.id],
    }),
    doorPasscode: one(doorPasscodes, {
      fields: [reservations.doorPasscodeId],
      references: [doorPasscodes.id],
    }),
    messages: many(messages),
    history: many(reservationHistory),
  }),
);

export const reservationHistoryRelations = relations(
  reservationHistory,
  ({ one }) => ({
    reservation: one(reservations, {
      fields: [reservationHistory.reservationId],
      references: [reservations.id],
    }),
    user: one(users, {
      fields: [reservationHistory.actorUserId],
      references: [users.id],
    }),
    admin: one(admins, {
      fields: [reservationHistory.actorAdminId],
      references: [admins.id],
    }),
  }),
);

export const messagesRelations = relations(messages, ({ one }) => ({
  reservation: one(reservations, {
    fields: [messages.reservationId],
    references: [reservations.id],
  }),
  admin: one(admins, { fields: [messages.adminId], references: [admins.id] }),
  user: one(users, { fields: [messages.userId], references: [users.id] }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const trustedStatusAuditLogRelations = relations(
  trustedStatusAuditLog,
  ({ one }) => ({
    targetUser: one(users, {
      fields: [trustedStatusAuditLog.targetUserId],
      references: [users.id],
    }),
    grantedByAdmin: one(admins, {
      fields: [trustedStatusAuditLog.grantedByAdminId],
      references: [admins.id],
    }),
  }),
);

export const musicianStatusAuditLogRelations = relations(
  musicianStatusAuditLog,
  ({ one }) => ({
    targetUser: one(users, {
      fields: [musicianStatusAuditLog.targetUserId],
      references: [users.id],
    }),
    grantedByAdmin: one(admins, {
      fields: [musicianStatusAuditLog.grantedByAdminId],
      references: [admins.id],
    }),
  }),
);

export const serviceAssignmentAuditLogRelations = relations(
  serviceAssignmentAuditLog,
  ({ one }) => ({
    targetUser: one(users, {
      fields: [serviceAssignmentAuditLog.targetUserId],
      references: [users.id],
    }),
    service: one(services, {
      fields: [serviceAssignmentAuditLog.serviceId],
      references: [services.id],
    }),
    grantedByAdmin: one(admins, {
      fields: [serviceAssignmentAuditLog.grantedByAdminId],
      references: [admins.id],
    }),
  }),
);
