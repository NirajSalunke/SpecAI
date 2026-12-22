import { sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"

type WorkspaceScope = { workspaceId: string; membershipId: string }
type ProjectInboxScope = WorkspaceScope & { projectId: string }
type SearchHit = { id: string; label: string }
type SearchProjectContext = { projectId: string; projectName: string }
export type WorkspaceSearchHit =
  | (SearchHit & { kind: "project" | "member" | "role" })
  | (SearchHit & SearchProjectContext & { kind: "email"; detail: string | null })
  | (SearchHit & SearchProjectContext & { kind: "attachment"; emailId: string; partIndex: number })
type Summary = {
  id: string
  receivedAt: string
  subject: string | null
  from: string[] | null
  attachmentCount: number
}
type Email = Omit<Summary, "attachmentCount"> & {
  to: string[] | null
  cc: string[] | null
  text: string | null
  hasHtmlBody: boolean
  htmlFallback: string | null
  attachments: { id: number; fileName: string | null; contentType: string; byteSize: number }[]
}
type Attachment = { object_path: string; file_name: string | null; byte_size: string }

export function createProjectInboxRepository(db: PostgresJsDatabase) {
  return {
    search(scope: WorkspaceScope, query: string) {
      return db.transaction(async tx => {
        await tx.execute(sql`set local statement_timeout = '3000ms'`)
        await tx.execute(sql`select set_config('app.workspace_id', ${scope.workspaceId}, true)`)
        const [row] = await tx.execute<{ hits: WorkspaceSearchHit[] | null }>(sql`
          select rbac.search_workspace(${scope.workspaceId}::uuid, ${scope.membershipId}::uuid, ${query}) as hits`)
        return row?.hits ?? null
      })
    },
    list(scope: ProjectInboxScope, query: { search: string; limit: number; before?: { receivedAt: string; id: string } }) {
      return db.transaction(async tx => {
        await tx.execute(sql`select set_config('app.workspace_id', ${scope.workspaceId}, true)`)
        const [row] = await tx.execute<{ emails: Summary[] | null }>(sql`
          select rbac.list_project_emails(${scope.workspaceId}::uuid, ${scope.membershipId}::uuid,
            ${scope.projectId}::uuid, ${query.search}, ${query.before?.receivedAt ?? null}::timestamptz,
            ${query.before?.id ?? null}::uuid, ${query.limit}) as emails`)
        return row?.emails ?? null
      })
    },
    detail(scope: ProjectInboxScope, emailId: string) {
      return db.transaction(async tx => {
        await tx.execute(sql`select set_config('app.workspace_id', ${scope.workspaceId}, true)`)
        const [row] = await tx.execute<{ email: Email | null }>(sql`
          select rbac.get_project_email(${scope.workspaceId}::uuid, ${scope.membershipId}::uuid,
            ${scope.projectId}::uuid, ${emailId}::uuid) as email`)
        return row?.email ?? null
      })
    },
    attachment(scope: ProjectInboxScope, emailId: string, part: number) {
      return db.transaction(async tx => {
        await tx.execute(sql`select set_config('app.workspace_id', ${scope.workspaceId}, true)`)
        const [row] = await tx.execute<Attachment>(sql`
          select * from rbac.get_project_email_attachment(${scope.workspaceId}::uuid, ${scope.membershipId}::uuid,
            ${scope.projectId}::uuid, ${emailId}::uuid, ${part}::int)`)
        return row
      })
    },
  }
}
