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

export function createProjectsRepository(db: PostgresJsDatabase) {
  const activeProjects = (workspaceId: string) => and(
    eq(workspaces.id, workspaceId),
    isNull(workspaces.deletedAt),
    isNull(projects.archivedAt),
  )
  const scopedProjects = () => db.select(fields).from(projects)
    .innerJoin(workspaces, eq(projects.workspaceId, workspaces.id))

  return {
    async list(workspaceId: string) {
      return scopedProjects().where(activeProjects(workspaceId))
        .orderBy(desc(projects.createdAt), desc(projects.id))
    },
    async get(workspaceId: string, id: string) {
      const [project] = await scopedProjects()
        .where(and(activeProjects(workspaceId), eq(projects.id, id))).limit(1)
      return project
    },
    async create(workspaceId: string, clerkUserId: string, input: { name: string; description: string | null }) {
      // Check the workspace in the INSERT statement so it cannot use the earlier Auth snapshot.
      const [project] = await db.execute<Pick<typeof projects.$inferSelect, keyof typeof fields>>(sql`
        insert into ${projects} (workspace_id, created_by_clerk_user_id, name, description)
        select id, ${clerkUserId}, ${input.name}, ${input.description} from ${workspaces}
        where id = ${workspaceId} and deleted_at is null
        returning id, name, description, created_at as "createdAt", updated_at as "updatedAt"
      `)
      return project
    },
  }
}
