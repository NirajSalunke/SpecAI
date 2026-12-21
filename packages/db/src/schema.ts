import { sql } from "drizzle-orm"
import {
  check,
  index,
  pgPolicy,
  pgRole,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core"

export * from "./changelog.schema.js"
export * from "./email-ingestion.schema.js"
export * from "./workspace.schema.js"

// The migration provisions this group. Only the auth service login inherits it.
const writer = pgRole("specai_auth_writer").existing()
const instant = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3 })
const authPolicy = (name: string) =>
  pgPolicy(name, {
    to: writer,
    for: "all",
    using: sql`true`,
    withCheck: sql`true`,
  })

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkUserId: text("clerk_user_id").unique().notNull(),
    email: text("email").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    username: text("username"),
    imageUrl: text("image_url"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    lastSignInAt: instant("last_sign_in_at"),
    deletedAt: instant("deleted_at"),
    clerkUpdatedAt: instant("clerk_updated_at").notNull(),
    clerkEventAt: instant("clerk_event_at").notNull(),
  },
  () => [authPolicy("auth_user_access")]
).enableRLS()

export const webhookEvents = pgTable(
  "webhook_events",
  {
    svixId: text("svix_id").primaryKey(),
    eventType: text("event_type").notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    eventAt: instant("event_at").notNull(),
    receivedAt: instant("received_at").notNull().defaultNow(),
    processedAt: instant("processed_at"),
    status: text("status", {
      enum: ["pending", "processed", "failed"],
    }).notNull(),
    error: text("error"),
  },
  (events) => [
    authPolicy("auth_delivery_access"),
    check(
      "valid_delivery_status",
      sql`${events.status} in ('pending','processed','failed')`
    ),
    index("processed_clerk_deletions")
      .on(events.clerkUserId)
      .where(sql`event_type = 'user.deleted' and status = 'processed'`),
  ]
).enableRLS()
