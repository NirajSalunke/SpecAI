import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { projects, workspaces } from "./workspace.schema.js"

export class ProjectPermissionDenied extends Error {}

const fields = {
  id: projects.id,
  name: projects.name,
  description: projects.description,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
  emailAddress: sql<string | null>`public.project_primary_email(${projects.id})`,
}

type Transaction = Parameters<Parameters<PostgresJsDatabase["transaction"]>[0]>[0]
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export function createProjectsRepository(db: PostgresJsDatabase) {
  async function withWorkspace<T>(workspaceId: string, run: (tx: Transaction) => Promise<T>) {
    if (typeof workspaceId !== "string" || !uuid.test(workspaceId)) {
      throw new TypeError("Invalid workspace UUID")
    }
    return db.transaction(async tx => {
      await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`)
      return run(tx)
    })
  }

  const activeProjects = (workspaceId: string) => and(
    eq(workspaces.id, workspaceId),
    isNull(workspaces.deletedAt),
    isNull(projects.archivedAt),
  )
  const scopedProjects = (tx: Transaction, membershipId?: string) => tx.select(membershipId ? {
    ...fields,
    emailAddress: sql<string | null>`case when (rbac.evaluate_permission(
      ${projects.workspaceId}, ${membershipId}::uuid, ${projects.id}, 'project:email_intake')).allowed
      then ${fields.emailAddress} else null end`,
  } : fields).from(projects)
    .innerJoin(workspaces, eq(projects.workspaceId, workspaces.id))

  function permitted(workspaceId: string, membershipId?: string) {
    return membershipId ? sql`${projects.id} in (
      select project_id from rbac.allowed_projects(${workspaceId}::uuid, ${membershipId}::uuid, 'project:read')
    )` : undefined
  }

  async function evaluate(tx: Transaction, workspaceId: string, membershipId: string, projectId: string | null, permission: string) {
    const [decision] = await tx.execute<{ allowed: boolean; granting_assignment_id: string | null }>(
      sql`select * from rbac.evaluate_permission(${workspaceId}::uuid, ${membershipId}::uuid, ${projectId}::uuid, ${permission})`
    )
    return decision
  }

  async function projectFor(tx: Transaction, workspaceId: string, id: string, membershipId?: string) {
    const [project] = await scopedProjects(tx, membershipId)
      .where(and(activeProjects(workspaceId), eq(projects.id, id), permitted(workspaceId, membershipId))).limit(1)
    return project
  }

  async function mutate<T>(workspaceId: string, actorId: string, requestId: string | undefined,
    membershipId: string | undefined, run: (tx: Transaction) => Promise<T>) {
    return withWorkspace(workspaceId, async tx => {
      if (membershipId) {
        const [lock] = await tx.execute<{ active: boolean }>(
          sql`select rbac.lock_workspace(${workspaceId}::uuid) as active`
        )
        if (!lock?.active) return undefined
      }
      const [result] = await tx.execute<{ active: boolean }>(
        sql`select public.lock_project_email_workspace(${workspaceId}::uuid) as active`
      )
      if (!result?.active) return undefined
      await tx.execute(sql`select set_config('app.alias_source', 'project_api', true),
        set_config('app.alias_source_id', ${requestId ?? ""}, true),
        set_config('app.alias_actor_id', ${actorId}, true)`)
      return run(tx)
    })
  }

  async function canChange(tx: Transaction, workspaceId: string, projectId: string, membershipId?: string) {
    if (!membershipId) return true
    if (!(await evaluate(tx, workspaceId, membershipId, projectId, "project:read"))?.allowed) return false
    if (!(await evaluate(tx, workspaceId, membershipId, projectId, "project:change"))?.allowed) {
      throw new ProjectPermissionDenied()
    }
    return true
  }

  return {
    async list(workspaceId: string, membershipId?: string) {
      return withWorkspace(workspaceId, tx => scopedProjects(tx, membershipId)
        .where(and(activeProjects(workspaceId), permitted(workspaceId, membershipId)))
        .orderBy(desc(projects.createdAt), desc(projects.id)))
    },
    async get(workspaceId: string, id: string, membershipId?: string) {
      return withWorkspace(workspaceId, tx => projectFor(tx, workspaceId, id, membershipId))
    },
    async create(workspaceId: string, clerkUserId: string, input: { name: string; description: string | null }, requestId?: string, membershipId?: string) {
      return mutate(workspaceId, clerkUserId, requestId, membershipId, async tx => {
        if (membershipId) {
          const [created] = await tx.execute<{ id: string | null }>(sql`select rbac.create_project(
            ${workspaceId}::uuid, ${membershipId}::uuid, ${input.name}, ${input.description}) as id`)
          if (!created?.id) throw new ProjectPermissionDenied()
          const project = await projectFor(tx, workspaceId, created.id, membershipId)
          if (!project) throw new Error("Created project is not readable")
          return project
        }
        const [created] = await tx.insert(projects).values({
          workspaceId, createdByClerkUserId: clerkUserId, ...input,
        }).returning({ id: projects.id })
        return created ? projectFor(tx, workspaceId, created.id) : undefined
      })
    },
    async rename(workspaceId: string, projectId: string, clerkUserId: string, name: string, requestId?: string, membershipId?: string) {
      return mutate(workspaceId, clerkUserId, requestId, membershipId, async tx => {
        if (!await canChange(tx, workspaceId, projectId, membershipId)) return undefined
        await tx.update(projects).set({ name, updatedAt: sql`now()` })
          .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId),
            isNull(projects.archivedAt), sql`${projects.name} is distinct from ${name}`))
        return projectFor(tx, workspaceId, projectId, membershipId)
      })
    },
    async archive(workspaceId: string, projectId: string, clerkUserId: string, requestId?: string, membershipId?: string) {
      return mutate(workspaceId, clerkUserId, requestId, membershipId, async tx => {
        if (!await canChange(tx, workspaceId, projectId, membershipId)) return false
        const target = and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId))
        const [archived] = await tx.update(projects).set({ archivedAt: sql`now()`, updatedAt: sql`now()` })
          .where(and(target, isNull(projects.archivedAt))).returning({ id: projects.id })
        if (archived) return true
        const [existing] = await tx.select({ id: projects.id }).from(projects).where(target).limit(1)
        return Boolean(existing)
      })
    },
  }
}
