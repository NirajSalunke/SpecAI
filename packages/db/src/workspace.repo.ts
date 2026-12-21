import { and, eq, isNull, or, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { workspaceMemberships, workspaces, workspaceWebhookEvents } from "./workspace.schema.js"

type Transaction = Parameters<Parameters<PostgresJsDatabase["transaction"]>[0]>[0]

export type OrgSnapshot = Pick<typeof workspaces.$inferInsert,
  "clerkOrgId" | "name" | "slug" | "imageUrl" | "createdByClerkUserId" | "clerkUpdatedAt" | "clerkEventAt">
export type MembershipSnapshot = Pick<typeof workspaceMemberships.$inferInsert,
  "clerkMembershipId" | "clerkUserId" | "role" | "clerkUpdatedAt" | "clerkEventAt">

export type WorkspaceChange = {
  svixId: string
  clerkOrgId: string
  clerkSubjectId: string
  eventAt: Date
} & (
  | { eventType: "organization.created" | "organization.updated"; org: OrgSnapshot }
  | { eventType: "organization.deleted" | "organizationMembership.deleted" }
  | { eventType: "organizationMembership.created" | "organizationMembership.updated"; org: OrgSnapshot; membership: MembershipSnapshot }
)

export async function lockWorkspaceOrg(tx: Transaction, clerkOrgId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${clerkOrgId}, 0))`)
}

async function isDeleted(
  tx: PostgresJsDatabase | Transaction,
  clerkOrgId: string,
  clerkSubjectId: string,
  type: "organization.deleted" | "organizationMembership.deleted",
) {
  const [receipt] = await tx.select({ id: workspaceWebhookEvents.svixId }).from(workspaceWebhookEvents)
    .where(and(
      eq(workspaceWebhookEvents.clerkOrgId, clerkOrgId),
      eq(workspaceWebhookEvents.clerkSubjectId, clerkSubjectId),
      eq(workspaceWebhookEvents.eventType, type),
      eq(workspaceWebhookEvents.status, "processed"),
    )).limit(1)
  return Boolean(receipt)
}

// Call under the org transaction lock, including when hydrating from Clerk.
export async function upsertWorkspaceSnapshot(tx: Transaction, org: OrgSnapshot) {
  if (await isDeleted(tx, org.clerkOrgId, org.clerkOrgId, "organization.deleted")) return
  await tx.insert(workspaces).values(org).onConflictDoUpdate({
    target: workspaces.clerkOrgId,
    set: { ...org, updatedAt: sql`now()` },
    setWhere: and(isNull(workspaces.deletedAt), sql`
      (${workspaces.clerkUpdatedAt}, ${workspaces.clerkEventAt}) <
      (excluded.clerk_updated_at, excluded.clerk_event_at)`),
  })
  const [workspace] = await tx.select({ id: workspaces.id }).from(workspaces)
    .where(and(eq(workspaces.clerkOrgId, org.clerkOrgId), isNull(workspaces.deletedAt)))
  return workspace?.id
}

export async function upsertMembershipSnapshot(
  tx: Transaction,
  org: OrgSnapshot,
  membership: MembershipSnapshot,
  replaceActive = false,
) {
  if (await isDeleted(tx, org.clerkOrgId, membership.clerkMembershipId, "organizationMembership.deleted")) return
  const workspaceId = await upsertWorkspaceSnapshot(tx, org)
  if (!workspaceId) return
  const activeForUser = and(
    eq(workspaceMemberships.workspaceId, workspaceId),
    eq(workspaceMemberships.clerkUserId, membership.clerkUserId),
    isNull(workspaceMemberships.deletedAt),
  )
  const rows = await tx.select({
    clerkMembershipId: workspaceMemberships.clerkMembershipId,
    clerkUserId: workspaceMemberships.clerkUserId,
    workspaceId: workspaceMemberships.workspaceId,
    deletedAt: workspaceMemberships.deletedAt,
    clerkUpdatedAt: workspaceMemberships.clerkUpdatedAt,
    clerkEventAt: workspaceMemberships.clerkEventAt,
  }).from(workspaceMemberships).where(or(
    eq(workspaceMemberships.clerkMembershipId, membership.clerkMembershipId),
    activeForUser,
  ))
  const same = rows.find(row => row.clerkMembershipId === membership.clerkMembershipId)
  if (same && (same.deletedAt || same.workspaceId !== workspaceId || same.clerkUserId !== membership.clerkUserId)) return
  const current = rows.find(row => row.clerkMembershipId !== membership.clerkMembershipId)
  if (current) {
    const newer = +membership.clerkUpdatedAt > +current.clerkUpdatedAt ||
      (+membership.clerkUpdatedAt === +current.clerkUpdatedAt && +membership.clerkEventAt > +current.clerkEventAt)
    // Updates may be delayed across a rejoin. Only a newer create can replace a different ID.
    if (!replaceActive || !newer) return
    await tx.update(workspaceMemberships)
      .set({ deletedAt: membership.clerkEventAt, updatedAt: sql`now()` })
      .where(and(activeForUser, eq(workspaceMemberships.clerkMembershipId, current.clerkMembershipId)))
  }
  await tx.insert(workspaceMemberships).values({ ...membership, workspaceId }).onConflictDoUpdate({
    target: workspaceMemberships.clerkMembershipId,
    set: { ...membership, updatedAt: sql`now()` },
    setWhere: and(eq(workspaceMemberships.workspaceId, workspaceId), isNull(workspaceMemberships.deletedAt), sql`
      (${workspaceMemberships.clerkUpdatedAt}, ${workspaceMemberships.clerkEventAt}) <
      (excluded.clerk_updated_at, excluded.clerk_event_at)`),
  })
  return workspaceId
}

async function applyWorkspaceChange(tx: Transaction, change: WorkspaceChange) {
  switch (change.eventType) {
    case "organization.created":
    case "organization.updated":
      await upsertWorkspaceSnapshot(tx, change.org)
      break
    case "organizationMembership.created":
    case "organizationMembership.updated":
      await upsertMembershipSnapshot(tx, change.org, change.membership, change.eventType === "organizationMembership.created")
      break
    case "organization.deleted":
      await tx.update(workspaces).set({ deletedAt: change.eventAt, updatedAt: sql`now()` })
        .where(and(eq(workspaces.clerkOrgId, change.clerkOrgId), isNull(workspaces.deletedAt)))
      break
    case "organizationMembership.deleted":
      await tx.update(workspaceMemberships).set({ deletedAt: change.eventAt, updatedAt: sql`now()` })
        .where(and(
          eq(workspaceMemberships.clerkMembershipId, change.clerkSubjectId),
          isNull(workspaceMemberships.deletedAt),
          sql`exists (select 1 from ${workspaces} where ${workspaces.id} = ${workspaceMemberships.workspaceId}
            and ${workspaces.clerkOrgId} = ${change.clerkOrgId})`,
        ))
      break
  }
}

export async function processWorkspaceChange(db: PostgresJsDatabase, change: WorkspaceChange) {
  const { svixId, eventType, clerkOrgId, clerkSubjectId, eventAt } = change
  const delivery = { svixId, eventType, clerkOrgId, clerkSubjectId, eventAt }
  try {
    await db.transaction(async (tx) => {
      await lockWorkspaceOrg(tx, clerkOrgId)
      const [claim] = await tx.insert(workspaceWebhookEvents).values({ ...delivery, status: "pending" })
        .onConflictDoUpdate({
          target: workspaceWebhookEvents.svixId,
          set: { status: "pending", error: null },
          setWhere: eq(workspaceWebhookEvents.status, "failed"),
        }).returning({ id: workspaceWebhookEvents.svixId })
      if (!claim) return
      await tx.execute(sql`select set_config('app.alias_source', 'clerk_webhook', true),
        set_config('app.alias_source_id', ${svixId}, true)`)
      await applyWorkspaceChange(tx, change)
      await tx.update(workspaceWebhookEvents).set({ status: "processed", processedAt: sql`now()` })
        .where(eq(workspaceWebhookEvents.svixId, svixId))
    })
  } catch (error) {
    await db.insert(workspaceWebhookEvents).values({
      ...delivery, status: "failed", error: "Workspace transaction failed",
    }).onConflictDoNothing()
    throw error
  }
}

// Role is deliberately absent: this read establishes identity and liveness only.
async function activeWorkspace(db: PostgresJsDatabase | Transaction, orgId: string, userId: string) {
  const [row] = await db.select({ id: workspaces.id }).from(workspaces)
    .innerJoin(workspaceMemberships, eq(workspaceMemberships.workspaceId, workspaces.id))
    .where(and(eq(workspaces.clerkOrgId, orgId), eq(workspaceMemberships.clerkUserId, userId),
      isNull(workspaces.deletedAt), isNull(workspaceMemberships.deletedAt))).limit(1)
  return row?.id
}

const workspaceFlights = new WeakMap<PostgresJsDatabase, Map<string, Promise<string | undefined>>>()

export async function resolveWorkspace(
  db: PostgresJsDatabase, orgId: string, userId: string,
  lookup: () => Promise<{ org: OrgSnapshot; membership: MembershipSnapshot } | null>,
) {
  const existing = await activeWorkspace(db, orgId, userId)
  if (existing) return existing
  const flights = workspaceFlights.get(db) ?? new Map<string, Promise<string | undefined>>()
  workspaceFlights.set(db, flights)
  // The Clerk response is specific to one member. Do not share it with another user in this org.
  const key = JSON.stringify([orgId, userId])
  const pending = flights.get(key)
  if (pending) return pending
  const hydration = (async () => {
    // Avoid an upstream lookup for a known tombstone, then check again under the write lock.
    if (await isDeleted(db, orgId, orgId, "organization.deleted")) return
    const snapshot = await lookup()
    if (!snapshot || snapshot.org.clerkOrgId !== orgId || snapshot.membership.clerkUserId !== userId) return
    return db.transaction(async tx => {
      await lockWorkspaceOrg(tx, orgId)
      const current = await activeWorkspace(tx, orgId, userId)
      if (current) return current
      await tx.execute(sql`select set_config('app.alias_source', 'clerk_snapshot', true),
        set_config('app.alias_source_id', ${orgId + ":" + snapshot.org.clerkUpdatedAt.toISOString()}, true)`)
      await upsertMembershipSnapshot(tx, snapshot.org, snapshot.membership)
      return activeWorkspace(tx, orgId, userId)
    })
  })().finally(() => flights.delete(key))
  flights.set(key, hydration)
  return hydration
}
