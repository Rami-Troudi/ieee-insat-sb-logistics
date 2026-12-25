import { sql } from "drizzle-orm";
import {
  blob,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const authUsers = sqliteTable(
  "user",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    phone: text("phone"),
    disabledAt: integer("disabled_at"),
    membership: text("membership", { enum: ["IEEE", "EXTERNAL"] }),
    emailVerified: integer("emailVerified", { mode: "boolean" }).notNull().default(false),
    image: text("image"),
    role: text("role", { enum: ["USER", "BOARD", "SUPERADMIN"] })
      .notNull()
      .default("USER"),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [uniqueIndex("user_email").on(table.email), index("user_role").on(table.role)]
);

export const authSessions = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expiresAt", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ipAddress"),
    userAgent: text("userAgent"),
    userId: text("userId")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
  },
  (table) => [
    uniqueIndex("session_token").on(table.token),
    index("session_user_id").on(table.userId),
  ]
);

export const authAccounts = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("accountId").notNull(),
    providerId: text("providerId").notNull(),
    userId: text("userId")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    accessToken: text("accessToken"),
    refreshToken: text("refreshToken"),
    idToken: text("idToken"),
    accessTokenExpiresAt: integer("accessTokenExpiresAt", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refreshTokenExpiresAt", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("account_user_id").on(table.userId),
    uniqueIndex("account_provider_user").on(table.userId, table.providerId),
  ]
);

export const authVerifications = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expiresAt", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("createdAt", { mode: "timestamp_ms" }),
    updatedAt: integer("updatedAt", { mode: "timestamp_ms" }),
  },
  (table) => [index("verification_identifier").on(table.identifier)]
);

export const authRateLimits = sqliteTable(
  "rateLimit",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    count: integer("count").notNull(),
    lastRequest: integer("lastRequest").notNull(),
  },
  (table) => [uniqueIndex("rate_limit_key").on(table.key)]
);

export const chapters = sqliteTable(
  "chapters",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    shortCode: text("short_code").notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("chapters_name").on(table.name),
    uniqueIndex("chapters_short_code").on(table.shortCode),
  ]
);

export const equipmentItems = sqliteTable(
  "equipment_items",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    category: text("category").notNull(),
    imageUrl: text("image_url"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("equipment_active_name").on(table.active, table.name)]
);

export const assets = sqliteTable(
  "assets",
  {
    id: text("id").primaryKey(),
    equipmentItemId: text("equipment_item_id")
      .notNull()
      .references(() => equipmentItems.id, { onDelete: "restrict" }),
    assetCode: text("asset_code").notNull(),
    qrToken: text("qr_token").notNull(),
    serialNumber: text("serial_number"),
    state: text("state", {
      enum: ["AVAILABLE", "RESERVED", "BORROWED", "OUT_OF_SERVICE", "RETIRED"],
    })
      .notNull()
      .default("AVAILABLE"),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    lastScanAt: integer("last_scan_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("assets_code").on(table.assetCode),
    uniqueIndex("assets_qr_token").on(table.qrToken),
    uniqueIndex("assets_serial_number").on(table.serialNumber),
    index("assets_item_state").on(table.equipmentItemId, table.state, table.active),
  ]
);

export const reservations = sqliteTable(
  "reservations",
  {
    id: text("id").primaryKey(),
    requestedByUserId: text("requested_by_user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "restrict" }),
    borrowerType: text("borrower_type", { enum: ["PERSON", "CHAPTER"] }).notNull(),
    borrowerUserId: text("borrower_user_id").references(() => authUsers.id, {
      onDelete: "restrict",
    }),
    chapterId: text("chapter_id").references(() => chapters.id, { onDelete: "restrict" }),
    pickupAt: integer("pickup_at").notNull(),
    returnAt: integer("return_at").notNull(),
    note: text("note"),
    pickupClosedAt: integer("pickup_closed_at"),
    status: text("status", {
      enum: ["PENDING", "APPROVED", "DECLINED", "CANCELLED", "COMPLETED"],
    })
      .notNull()
      .default("PENDING"),
    approvedByUserId: text("approved_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("reservations_pickup").on(table.pickupAt),
    index("reservations_return").on(table.returnAt),
    index("reservations_status").on(table.status),
    index("reservations_requester_created").on(table.requestedByUserId, table.createdAt),
    check("reservation_time_range", sql`${table.pickupAt} < ${table.returnAt}`),
    check(
      "reservation_borrower_party",
      sql`(${table.borrowerType} = 'PERSON' AND ${table.borrowerUserId} IS NOT NULL AND ${table.chapterId} IS NULL) OR (${table.borrowerType} = 'CHAPTER' AND ${table.borrowerUserId} IS NULL AND ${table.chapterId} IS NOT NULL)`
    ),
  ]
);

export const reservationLines = sqliteTable(
  "reservation_lines",
  {
    id: text("id").primaryKey(),
    reservationId: text("reservation_id")
      .notNull()
      .references(() => reservations.id, { onDelete: "cascade" }),
    equipmentItemId: text("equipment_item_id")
      .notNull()
      .references(() => equipmentItems.id, { onDelete: "restrict" }),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    uniqueIndex("reservation_line_equipment").on(table.reservationId, table.equipmentItemId),
    index("reservation_lines_equipment").on(table.equipmentItemId),
    check("reservation_line_quantity", sql`${table.quantity} > 0`),
  ]
);

export const reservationAssets = sqliteTable(
  "reservation_assets",
  {
    id: text("id").primaryKey(),
    reservationId: text("reservation_id")
      .notNull()
      .references(() => reservations.id, { onDelete: "restrict" }),
    reservationLineId: text("reservation_line_id")
      .notNull()
      .references(() => reservationLines.id, { onDelete: "restrict" }),
    assetId: text("asset_id")
      .notNull()
      .references(() => assets.id, { onDelete: "restrict" }),
    state: text("state", { enum: ["RESERVED", "BORROWED", "RETURNED", "RELEASED"] })
      .notNull()
      .default("RESERVED"),
    actualPickupAt: integer("actual_pickup_at"),
    checkedOutByUserId: text("checked_out_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    actualReturnAt: integer("actual_return_at"),
    checkedInByUserId: text("checked_in_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("reservation_asset_once").on(table.reservationId, table.assetId),
    uniqueIndex("reservation_assets_one_borrowed")
      .on(table.assetId)
      .where(sql`${table.state} = 'BORROWED'`),
    index("reservation_assets_asset").on(table.assetId),
    index("reservation_assets_reservation").on(table.reservationId),
    index("reservation_assets_line").on(table.reservationLineId),
  ]
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    message: text("message").notNull(),
    reservationId: text("reservation_id").references(() => reservations.id, {
      onDelete: "set null",
    }),
    readAt: integer("read_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("notifications_user_created").on(table.userId, table.createdAt)]
);

export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").references(() => authUsers.id, { onDelete: "restrict" }),
    actorType: text("actor_type", { enum: ["USER", "SYSTEM"] })
      .notNull()
      .default("USER"),
    actorId: text("actor_id"),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action").notNull(),
    createdAt: integer("created_at").notNull(),
    data: text("data", { mode: "json" }).notNull().default("{}"),
  },
  (table) => [
    index("audit_entity_time").on(table.entityType, table.entityId, table.createdAt),
    index("audit_actor_time").on(table.actorUserId, table.createdAt),
  ]
);

export const idempotencyKeys = sqliteTable(
  "idempotency_keys",
  {
    actorId: text("actor_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    operation: text("operation").notNull(),
    key: text("key").notNull(),
    response: text("response", { mode: "json" }).notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.actorId, table.operation, table.key] }),
    index("idempotency_created").on(table.createdAt),
  ]
);

export const rateLimitBuckets = sqliteTable("rate_limit_buckets", {
  keyHash: text("key_hash").primaryKey(),
  windowStart: integer("window_start").notNull(),
  count: integer("count").notNull(),
});

export const notificationEmails = sqliteTable(
  "notification_emails",
  {
    notificationId: text("notification_id")
      .primaryKey()
      .references(() => notifications.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["PENDING", "SENDING", "SENT", "SKIPPED"] })
      .notNull()
      .default("PENDING"),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull().default(0),
    sentAt: integer("sent_at"),
  },
  (table) => [
    index("notification_emails_pending").on(table.status, table.nextAttemptAt),
    check(
      "notification_email_status",
      sql`${table.status} IN ('PENDING','SENDING','SENT','SKIPPED')`
    ),
  ]
);

export const extensionRequests = sqliteTable(
  "extension_requests",
  {
    id: text("id").primaryKey(),
    reservationId: text("reservation_id")
      .notNull()
      .references(() => reservations.id, { onDelete: "cascade" }),
    previousReturnAt: integer("previous_return_at").notNull(),
    requestedReturnAt: integer("requested_return_at").notNull(),
    status: text("status", { enum: ["PENDING", "APPROVED", "DECLINED", "CLOSED"] })
      .notNull()
      .default("PENDING"),
    reason: text("reason"),
    answeredByUserId: text("answered_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    answeredAt: integer("answered_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("extension_requests_reservation").on(table.reservationId, table.createdAt),
    uniqueIndex("extension_requests_one_pending")
      .on(table.reservationId)
      .where(sql`${table.status} = 'PENDING'`),
  ]
);

export const damagePhotos = sqliteTable("damage_photos", {
  id: text("id").primaryKey(),
  data: blob("data", { mode: "buffer" }).notNull(),
  createdAt: integer("created_at").notNull(),
});

export const damageReports = sqliteTable(
  "damage_reports",
  {
    id: text("id").primaryKey(),
    assetId: text("asset_id")
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),
    reservationId: text("reservation_id")
      .notNull()
      .references(() => reservations.id, { onDelete: "restrict" }),
    reportedByUserId: text("reported_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
    note: text("note").notNull(),
    photoId: text("photo_id").references(() => damagePhotos.id, { onDelete: "set null" }),
    createdAt: integer("created_at").notNull(),
    resolvedAt: integer("resolved_at"),
    resolvedByUserId: text("resolved_by_user_id").references(() => authUsers.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    uniqueIndex("damage_report_once").on(table.reservationId, table.assetId),
    index("damage_reports_asset").on(table.assetId, table.resolvedAt),
  ]
);

export const kits = sqliteTable("kits", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const kitItems = sqliteTable(
  "kit_items",
  {
    kitId: text("kit_id")
      .notNull()
      .references(() => kits.id, { onDelete: "cascade" }),
    equipmentItemId: text("equipment_item_id")
      .notNull()
      .references(() => equipmentItems.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.kitId, table.equipmentItemId] }),
    index("kit_items_equipment").on(table.equipmentItemId),
  ]
);

export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => authUsers.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("push_subscriptions_user").on(table.userId)]
);

export const notificationPushes = sqliteTable(
  "notification_pushes",
  {
    notificationId: text("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    subscriptionId: text("subscription_id")
      .notNull()
      .references(() => pushSubscriptions.id, { onDelete: "cascade" }),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: integer("next_attempt_at").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.notificationId, table.subscriptionId] }),
    index("notification_pushes_due").on(table.nextAttemptAt),
  ]
);

export const authSchema = {
  user: authUsers,
  session: authSessions,
  account: authAccounts,
  verification: authVerifications,
  rateLimit: authRateLimits,
};

export const schema = {
  ...authSchema,
  chapters,
  equipmentItems,
  assets,
  reservations,
  reservationLines,
  reservationAssets,
  notifications,
  notificationEmails,
  auditEvents,
  idempotencyKeys,
  rateLimitBuckets,
  extensionRequests,
  damagePhotos,
  damageReports,
  kits,
  kitItems,
  pushSubscriptions,
  notificationPushes,
};
