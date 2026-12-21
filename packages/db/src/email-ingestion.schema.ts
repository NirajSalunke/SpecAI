import { sql } from "drizzle-orm"
import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgRole,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"
import { projects } from "./workspace.schema.js"

const owner = pgRole("specai_ingestion_db").existing()
const lifecycle = pgRole("specai_email_lifecycle").existing()
const instant = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3 })
const workspaceScope = sql`workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid`

export const projectEmailAliases = pgTable(
  "project_email_aliases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    address: text("address").notNull(),
    isPrimary: boolean("is_primary").notNull().default(false),
    disabledAt: instant("disabled_at"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (alias) => [
    foreignKey({
      name: "project_email_alias_project_fk",
      columns: [alias.workspaceId, alias.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    unique("project_email_alias_address_unique").on(alias.address),
    unique("project_email_alias_tenant_id_unique").on(
      alias.workspaceId,
      alias.projectId,
      alias.id
    ),
    uniqueIndex("project_email_alias_one_primary")
      .on(alias.workspaceId, alias.projectId)
      .where(sql`${alias.isPrimary}`),
    check(
      "project_email_alias_active_primary",
      sql`not ${alias.isPrimary} or ${alias.disabledAt} is null`
    ),
    check(
      "project_email_alias_canonical_address",
      sql`${alias.address} = lower(btrim(${alias.address})) and char_length(${alias.address}) between 3 and 254`
    ),
    pgPolicy("ingestion_exact_alias_lookup", {
      to: owner,
      for: "select",
      using: sql`address = current_setting('app.ingest_recipient', true) and disabled_at is null`,
    }),
    pgPolicy("email_lifecycle_alias_access", {
      to: lifecycle, for: "all", using: workspaceScope, withCheck: workspaceScope,
    }),
  ]
).enableRLS()

export const projectEmailAliasEvents = pgTable(
  "project_email_alias_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    previousAliasId: uuid("previous_alias_id"),
    nextAliasId: uuid("next_alias_id"),
    action: text("action").notNull(),
    source: text("source").notNull(),
    sourceId: text("source_id"),
    actorId: text("actor_id"),
    recordedAt: instant("recorded_at").notNull().defaultNow(),
  },
  (event) => [
    pgPolicy("email_lifecycle_event_append", {
      to: lifecycle, for: "insert", withCheck: workspaceScope,
    }),
    foreignKey({
      name: "project_email_alias_event_project_fk",
      columns: [event.workspaceId, event.projectId],
      foreignColumns: [projects.workspaceId, projects.id],
    }),
    foreignKey({
      name: "project_email_alias_event_previous_fk",
      columns: [event.workspaceId, event.projectId, event.previousAliasId],
      foreignColumns: [
        projectEmailAliases.workspaceId,
        projectEmailAliases.projectId,
        projectEmailAliases.id,
      ],
    }),
    foreignKey({
      name: "project_email_alias_event_next_fk",
      columns: [event.workspaceId, event.projectId, event.nextAliasId],
      foreignColumns: [
        projectEmailAliases.workspaceId,
        projectEmailAliases.projectId,
        projectEmailAliases.id,
      ],
    }),
    index("project_email_alias_event_project_history").on(
      event.workspaceId,
      event.projectId,
      event.recordedAt
    ),
  ]
).enableRLS()

export type InboundEmailMetadata = {
  subject?: string
  messageId?: string
  from?: string[]
  to?: string[]
  cc?: string[]
  replyTo?: string[]
  sentAt?: string
  inReplyTo?: string
  references?: string[]
  text?: string
  html?: string
}

export const inboundEmails = pgTable(
  "inbound_emails",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id").notNull(),
    projectId: uuid("project_id").notNull(),
    aliasId: uuid("alias_id").notNull(),
    provider: text("provider").notNull(),
    deliveryId: text("delivery_id").notNull(),
    status: text("status", { enum: ["processing", "complete"] })
      .notNull()
      .default("processing"),
    metadata: jsonb("metadata").$type<InboundEmailMetadata>(),
    rawObjectPath: text("raw_object_path"),
    receivedAt: instant("received_at").notNull().defaultNow(),
    completedAt: instant("completed_at"),
  },
  (email) => [
    foreignKey({
      name: "inbound_email_alias_tenant_fk",
      columns: [email.workspaceId, email.projectId, email.aliasId],
      foreignColumns: [
        projectEmailAliases.workspaceId,
        projectEmailAliases.projectId,
        projectEmailAliases.id,
      ],
    }),
    unique("inbound_email_delivery_unique").on(
      email.provider,
      email.deliveryId,
      email.aliasId
    ),
    index("inbound_email_project_received").on(
      email.workspaceId,
      email.projectId,
      email.receivedAt
    ),
    check(
      "inbound_email_delivery_identity",
      sql`char_length(btrim(${email.provider})) between 1 and 80 and char_length(btrim(${email.deliveryId})) between 1 and 256`
    ),
    check(
      "inbound_email_capture_state",
      sql`
    (${email.status} = 'processing' and ${email.completedAt} is null and ${email.rawObjectPath} is null and ${email.metadata} is null)
    or
    (${email.status} = 'complete' and ${email.completedAt} is not null and ${email.rawObjectPath} is not null and jsonb_typeof(${email.metadata}) = 'object' and ${email.metadata} is not null)
  `
    ),
    pgPolicy("ingestion_email_workspace", {
      to: owner,
      for: "all",
      using: workspaceScope,
      withCheck: workspaceScope,
    }),
  ]
).enableRLS()

export const inboundEmailAttachments = pgTable(
  "inbound_email_attachments",
  {
    emailId: uuid("email_id")
      .notNull()
      .references(() => inboundEmails.id),
    partIndex: integer("part_index").notNull(),
    objectPath: text("object_path").notNull(),
    fileName: text("file_name"),
    contentType: text("content_type").notNull(),
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    contentId: text("content_id"),
    disposition: text("disposition"),
  },
  (part) => [
    primaryKey({
      name: "inbound_email_attachment_part_pk",
      columns: [part.emailId, part.partIndex],
    }),
    check(
      "inbound_email_attachment_bounds",
      sql`${part.partIndex} >= 0 and ${part.byteSize} >= 0 and length(btrim(${part.contentType})) > 0`
    ),
    pgPolicy("ingestion_attachment_workspace", {
      to: owner,
      for: "all",
      using: sql`exists (select 1 from public.inbound_emails where id = inbound_email_attachments.email_id)`,
      withCheck: sql`exists (select 1 from public.inbound_emails where id = inbound_email_attachments.email_id)`,
    }),
  ]
).enableRLS()
