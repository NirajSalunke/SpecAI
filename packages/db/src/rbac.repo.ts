import { and, eq, isNull, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { workspaces, workspaceMemberships } from "./workspace.schema.js"

export type RbacMutation = "create_role" | "update_role" | "archive_role" | "create_assignment" |
  "update_assignment" | "revoke_assignment" | "grant_owner" | "revoke_owner"

export function createRbacRepository(db: PostgresJsDatabase) {
  type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0]
  async function scoped(workspaceId: string, execute: (tx: Transaction) => Promise<unknown>) {
    return db.transaction(async tx => {
      await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
      return execute(tx)
    })
  }
  return {
    async clerkOrganization(workspaceId: string) {
      const [workspace] = await db.select({ orgId: workspaces.clerkOrgId }).from(workspaces)
        .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.deletedAt))).limit(1)
      return workspace?.orgId
    },
    async membership(orgId: string, userId: string) {
      const [membership] = await db.select({
        workspaceId: workspaces.id,
        membershipId: workspaceMemberships.id,
        clerkMembershipId: workspaceMemberships.clerkMembershipId,
      }).from(workspaces).innerJoin(workspaceMemberships, eq(workspaces.id, workspaceMemberships.workspaceId))
        .where(and(eq(workspaces.clerkOrgId, orgId), eq(workspaceMemberships.clerkUserId, userId),
          isNull(workspaces.deletedAt), isNull(workspaceMemberships.deletedAt))).limit(1)
      return membership
    },
    read(workspaceId: string, actor: string, view: string, target: string | null) {
      return scoped(workspaceId, async tx => {
        const [row] = await tx.execute<{ result: unknown }>(sql`select rbac.read_management(
          ${workspaceId}::uuid, ${actor}::uuid, ${view}, ${target}::uuid) as result`)
        if (!row) throw new Error("Missing RBAC read result")
        return row.result
      })
    },
    mutate(workspaceId: string, actor: string, action: RbacMutation, member: string | null, target: string | null, input: object) {
      return scoped(workspaceId, async tx => {
        const [row] = await tx.execute<{ result: unknown }>(sql`select rbac.${sql.identifier(action)}(${workspaceId}::uuid,
          ${actor}::uuid, ${member}::uuid, ${target}::uuid, ${JSON.stringify(input)}::text::jsonb) as result`)
        if (!row) throw new Error("Missing RBAC mutation result")
        return row.result
      })
    },
  }
}
