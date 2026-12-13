import { and, desc, eq, isNull, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { projects, workspaces } from "./workspace.schema.js"

const fields = {
  id: projects.id,
  name: projects.name,
  description: projects.description,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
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

  return {
    async list(workspaceId: string) {
      return withWorkspace(workspaceId, tx => scopedProjects(tx).where(activeProjects(workspaceId))
        .orderBy(desc(projects.createdAt), desc(projects.id)))
    },
    async get(workspaceId: string, id: string) {
      const [project] = await withWorkspace(workspaceId, tx => scopedProjects(tx)
        .where(and(activeProjects(workspaceId), eq(projects.id, id))).limit(1))
      return project
    },
    async create(workspaceId: string, clerkUserId: string, input: { name: string; description: string | null }) {
      // Check the workspace in the INSERT statement so it cannot use the earlier Auth snapshot.
      const [project] = await withWorkspace(workspaceId, tx => tx.execute<Pick<typeof projects.$inferSelect, keyof typeof fields>>(sql`
        insert into ${projects} (workspace_id, created_by_clerk_user_id, name, description)
        select id, ${clerkUserId}, ${input.name}, ${input.description} from ${workspaces}
        where id = ${workspaceId} and deleted_at is null
        returning id, name, description, created_at as "createdAt", updated_at as "updatedAt"
      `))
      return project
    },
  }
}
