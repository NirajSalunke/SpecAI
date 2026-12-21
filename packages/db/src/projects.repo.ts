import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { projects, workspaces } from "./workspace.schema.js"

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
  const scopedProjects = (tx: Transaction) => tx.select(fields).from(projects)
    .innerJoin(workspaces, eq(projects.workspaceId, workspaces.id))

  async function projectFor(tx: Transaction, workspaceId: string, id: string) {
    const [project] = await scopedProjects(tx)
      .where(and(activeProjects(workspaceId), eq(projects.id, id))).limit(1)
    return project
  }

  async function mutate<T>(workspaceId: string, actorId: string, requestId: string | undefined,
    run: (tx: Transaction) => Promise<T>) {
    return withWorkspace(workspaceId, async tx => {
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

  return {
    async list(workspaceId: string) {
      return withWorkspace(workspaceId, tx => scopedProjects(tx).where(activeProjects(workspaceId))
        .orderBy(desc(projects.createdAt), desc(projects.id)))
    },
    async get(workspaceId: string, id: string) {
      return withWorkspace(workspaceId, tx => projectFor(tx, workspaceId, id))
    },
    async create(workspaceId: string, clerkUserId: string, input: { name: string; description: string | null }, requestId?: string) {
      return mutate(workspaceId, clerkUserId, requestId, async tx => {
        const [created] = await tx.insert(projects).values({
          workspaceId, createdByClerkUserId: clerkUserId, ...input,
        }).returning({ id: projects.id })
        return created ? projectFor(tx, workspaceId, created.id) : undefined
      })
    },
    async rename(workspaceId: string, projectId: string, clerkUserId: string, name: string, requestId?: string) {
      return mutate(workspaceId, clerkUserId, requestId, async tx => {
        await tx.update(projects).set({ name, updatedAt: sql`now()` })
          .where(and(eq(projects.workspaceId, workspaceId), eq(projects.id, projectId),
            isNull(projects.archivedAt), sql`${projects.name} is distinct from ${name}`))
        return projectFor(tx, workspaceId, projectId)
      })
    },
    async archive(workspaceId: string, projectId: string, clerkUserId: string, requestId?: string) {
      return mutate(workspaceId, clerkUserId, requestId, async tx => {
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
