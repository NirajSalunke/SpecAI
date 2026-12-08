import { sql } from "drizzle-orm"
import {
  bigint, boolean, check, customType, index, jsonb, pgPolicy, pgRole,
  pgTable, primaryKey, text, timestamp,
} from "drizzle-orm/pg-core"
import type { ChangelogAuthor, ChangelogType } from "./contracts/changelog.js"

const writer = pgRole("specai_core_writer").existing()
const access = (name: string) => pgPolicy(name, {
  to: writer, for: "all", using: sql`true`, withCheck: sql`true`,
})
const namespace = () => text("namespace", { enum: ["dev", "prod"] }).notNull()
const instant = (name: string) => timestamp(name, { withTimezone: true, mode: "string" })
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" })

export const changelogEntries = pgTable("changelog_entries", {
  namespace: namespace(),
  sha: text("sha").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull().default(""),
  type: text("type").$type<ChangelogType>().notNull(),
  scope: text("scope"),
  isBreaking: boolean("is_breaking").notNull().default(false),
  authorName: text("author_name").notNull(),
  authorLogin: text("author_login"),
  authorAvatarUrl: text("author_avatar_url"),
  coAuthors: jsonb("co_authors").$type<ChangelogAuthor[]>().notNull().default([]),
  committedAt: instant("committed_at").notNull(),
  htmlUrl: text("html_url"),
  isVisible: boolean("is_visible").notNull().default(false),
  hiddenReason: text("hidden_reason"),
  createdAt: instant("created_at").notNull().defaultNow(),
  updatedAt: instant("updated_at").notNull().defaultNow(),
  searchDoc: tsvector("search_doc").generatedAlwaysAs(sql`to_tsvector('simple', title || ' ' || body || ' ' || coalesce(scope, ''))`),
}, (entry) => [
  primaryKey({ columns: [entry.namespace, entry.sha] }),
  check("changelog_entry_namespace", sql`${entry.namespace} in ('dev', 'prod')`),
  check("changelog_entry_sha", sql`${entry.sha} ~ '^[0-9a-f]{40}$'`),
  check("changelog_entry_lengths", sql`char_length(${entry.title}) between 1 and 160 and char_length(${entry.body}) <= 1200`),
  check("changelog_entry_type", sql`${entry.type} in ('feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert', 'other')`),
  check("changelog_co_authors_array", sql`jsonb_typeof(${entry.coAuthors}) = 'array'`),
  check("changelog_entry_visibility", sql`${entry.isVisible} or ${entry.hiddenReason} is not null`),
  check("changelog_entry_html_https", sql`${entry.htmlUrl} like 'https://%'`),
  check("changelog_entry_avatar_https", sql`${entry.authorAvatarUrl} like 'https://%'`),
  index("changes_date").on(entry.namespace, entry.committedAt.desc(), entry.sha.desc()).where(sql`${entry.isVisible}`),
  index("changes_type").on(entry.namespace, entry.type, entry.committedAt.desc(), entry.sha.desc()).where(sql`${entry.isVisible}`),
  index("changes_scope").on(entry.namespace, entry.scope, entry.committedAt.desc(), entry.sha.desc()).where(sql`${entry.isVisible}`),
  index("changes_author").on(entry.namespace, entry.authorLogin, entry.committedAt.desc(), entry.sha.desc()).where(sql`${entry.isVisible}`),
  index("changes_search").using("gin", entry.searchDoc).where(sql`${entry.isVisible}`),
  access("core_entries_access"),
]).enableRLS()

export const changelogSyncState = pgTable("changelog_sync_state", {
  namespace: namespace(),
  source: text("source").notNull(),
  lastSyncedSha: text("last_synced_sha"),
  etag: text("etag"),
  // Drizzle maps postgres.js decimal strings to bigint. API revisions are decimal strings.
  revision: bigint("revision", { mode: "bigint" }).notNull().default(sql`0`),
  cacheRevision: bigint("cache_revision", { mode: "bigint" }).notNull().default(sql`0`),
  lastSuccess: instant("last_success"),
  lastFailure: instant("last_failure"),
  errorCode: text("error_code"),
}, (state) => [
  primaryKey({ columns: [state.namespace, state.source] }),
  check("changelog_sync_namespace", sql`${state.namespace} in ('dev', 'prod')`),
  check("changelog_sync_sha", sql`${state.lastSyncedSha} ~ '^[0-9a-f]{40}$'`),
  check("changelog_sync_revision", sql`${state.cacheRevision} between 0 and ${state.revision}`),
  access("core_sync_access"),
]).enableRLS()

export const webhookDeliveries = pgTable("webhook_deliveries", {
  namespace: namespace(),
  deliveryId: text("delivery_id").notNull(),
  event: text("event").notNull(),
  receivedAt: instant("received_at").notNull().defaultNow(),
  status: text("status", { enum: ["pending", "processed", "failed"] }).notNull().default("pending"),
  processedAt: instant("processed_at"),
  errorCode: text("error_code"),
}, (delivery) => [
  primaryKey({ columns: [delivery.namespace, delivery.deliveryId] }),
  check("changelog_delivery_namespace", sql`${delivery.namespace} in ('dev', 'prod')`),
  check("changelog_delivery_status", sql`${delivery.status} in ('pending', 'processed', 'failed')`),
  index("changelog_delivery_status_date").on(delivery.namespace, delivery.status, delivery.receivedAt),
  access("core_delivery_access"),
]).enableRLS()
