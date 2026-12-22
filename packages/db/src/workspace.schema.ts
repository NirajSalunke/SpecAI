import { sql } from "drizzle-orm"
import {
  check,
  index,
  pgPolicy,
  pgRole,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core"

const authWriter = pgRole("specai_auth_writer").existing()
const coreWriter = pgRole("specai_core_writer").existing()
const ingestionDb = pgRole("specai_ingestion_db").existing()
const emailLifecycle = pgRole("specai_email_lifecycle").existing()
const rbacExecutor = pgRole("specai_rbac_executor").existing()
const instant = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3 })
const ingestionScope = sql`nullif(current_setting('app.workspace_id', true), '')::uuid`
const rbacScope = sql`workspace_id = ${ingestionScope}`

const authAccess = (name: string) =>
  pgPolicy(name, {
    to: authWriter,
    for: "all",
    using: sql`true`,
    withCheck: sql`true`,
  })

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clerkOrgId: text("clerk_org_id").unique().notNull(),
    name: text("name").notNull(),
    slug: text("slug"),
    imageUrl: text("image_url"),
    createdByClerkUserId: text("created_by_clerk_user_id"),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    clerkUpdatedAt: instant("clerk_updated_at").notNull(),
    clerkEventAt: instant("clerk_event_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (workspace) => [
    check(
      "workspace_clerk_org_id",
      sql`starts_with(${workspace.clerkOrgId}, 'org_')`
    ),
    authAccess("auth_workspace_access"),
    pgPolicy("rbac_executor_workspace", {
      to: rbacExecutor,
      for: "select",
      using: sql`id = ${ingestionScope}`,
    }),
    pgPolicy("core_workspace_read", {
      to: coreWriter,
      for: "select",
      using: sql`true`,
    }),
    pgPolicy("ingestion_workspace_read", {
      to: ingestionDb,
      for: "select",
      using: sql`id = ${ingestionScope}`,
    }),
    pgPolicy("ingestion_workspace_lock", {
      to: ingestionDb,
      for: "update",
      using: sql`id = ${ingestionScope}`,
      withCheck: sql`false`,
    }),
    pgPolicy("email_lifecycle_workspace_read", {
      to: emailLifecycle,
      for: "select",
      using: sql`id = ${ingestionScope}`,
    }),
    pgPolicy("email_lifecycle_workspace_lock", {
      to: emailLifecycle,
      for: "update",
      using: sql`id = ${ingestionScope}`,
      withCheck: sql`false`,
    }),
  ]
).enableRLS()

export const workspaceMemberships = pgTable(
  "workspace_memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    clerkMembershipId: text("clerk_membership_id").unique().notNull(),
    clerkUserId: text("clerk_user_id").notNull(),
    // Mirror role for synchronization. The verified session role authorizes requests.
    role: text("role").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    clerkUpdatedAt: instant("clerk_updated_at").notNull(),
    clerkEventAt: instant("clerk_event_at").notNull(),
    deletedAt: instant("deleted_at"),
  },
  (membership) => [
    unique("workspace_memberships_workspace_id_unique").on(
      membership.workspaceId,
      membership.id
    ),
    index("workspace_memberships_workspace_user").on(
      membership.workspaceId,
      membership.clerkUserId
    ),
    uniqueIndex("workspace_memberships_active_workspace_user")
      .on(membership.workspaceId, membership.clerkUserId)
      .where(sql`${membership.deletedAt} is null`),
    authAccess("auth_workspace_membership_access"),
    pgPolicy("rbac_executor_scope", {
      to: rbacExecutor,
      using: rbacScope,
      withCheck: rbacScope,
    }),
  ]
).enableRLS()

const projectScope = sql`workspace_id = (SELECT NULLIF(current_setting('app.workspace_id', true), '')::uuid)`

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    name: text("name").notNull(),
    description: text("description"),
    createdByClerkUserId: text("created_by_clerk_user_id").notNull(),
    createdAt: instant("created_at").notNull().defaultNow(),
    updatedAt: instant("updated_at").notNull().defaultNow(),
    archivedAt: instant("archived_at"),
    emailAliasCode: text("email_alias_code"),
  },
  (project) => [
    pgPolicy("rbac_executor_scope", {
      to: rbacExecutor,
      using: rbacScope,
      withCheck: rbacScope,
    }),
    unique("projects_email_alias_code_unique").on(project.emailAliasCode),
    check(
      "project_email_alias_code_format",
      sql`${project.emailAliasCode} ~ '^[0-9a-f]{16}$'`
    ),
    pgPolicy("email_lifecycle_project_read", {
      to: emailLifecycle,
      for: "select",
      using: projectScope,
    }),
    pgPolicy("email_lifecycle_project_update", {
      to: emailLifecycle,
      for: "update",
      using: projectScope,
      withCheck: projectScope,
    }),
    unique("projects_workspace_id_id_unique").on(
      project.workspaceId,
      project.id
    ),
    check(
      "project_name_length",
      sql`char_length(${project.name}) between 1 and 80`
    ),
    check(
      "project_description_length",
      sql`char_length(${project.description}) <= 280`
    ),
    index("projects_workspace_created")
      .on(project.workspaceId, project.createdAt)
      .where(sql`${project.archivedAt} is null`),
    pgPolicy("core_project_access", {
      to: coreWriter,
      for: "all",
      using: projectScope,
      withCheck: projectScope,
    }),
    pgPolicy("ingestion_project_read", {
      to: ingestionDb,
      for: "select",
      using: sql`workspace_id = ${ingestionScope}`,
    }),
    pgPolicy("ingestion_project_lock", {
      to: ingestionDb,
      for: "update",
      using: sql`workspace_id = ${ingestionScope}`,
      withCheck: sql`false`,
    }),
  ]
).enableRLS()

export const workspaceWebhookEvents = pgTable(
  "workspace_webhook_events",
  {
    svixId: text("svix_id").primaryKey(),
    eventType: text("event_type").notNull(),
    clerkOrgId: text("clerk_org_id").notNull(),
    clerkSubjectId: text("clerk_subject_id").notNull(),
    eventAt: instant("event_at").notNull(),
    receivedAt: instant("received_at").notNull().defaultNow(),
    processedAt: instant("processed_at"),
    status: text("status", {
      enum: ["pending", "processed", "failed"],
    }).notNull(),
    error: text("error"),
  },
  (event) => [
    check(
      "workspace_webhook_status",
      sql`${event.status} in ('pending','processed','failed')`
    ),
    index("workspace_webhook_tombstones")
      .on(event.clerkOrgId, event.clerkSubjectId)
      .where(
        sql`${event.status} = 'processed' and ${event.eventType} in ('organization.deleted', 'organizationMembership.deleted')`
      ),
    authAccess("auth_workspace_webhook_access"),
  ]
).enableRLS()
