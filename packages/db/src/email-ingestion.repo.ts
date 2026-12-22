import { sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import type { InboundEmailMetadata } from "./email-ingestion.schema.js"

type IntakeDestination = {
  aliasId: string
  workspaceId: string
  projectId: string
}

type IntakeClaim = IntakeDestination & {
  emailId: string
  status: "processing" | "complete"
}

type IntakeAttachment = {
  partIndex: number
  fileName?: string
  contentType: string
  byteSize: number
  contentId?: string
  disposition?: string
}

export function createEmailIngestionRepository(db: PostgresJsDatabase) {
  return {
    async resolveAlias(recipient: string) {
      const [destination] = await db.execute<IntakeDestination>(sql`
        select alias_id as "aliasId", workspace_id as "workspaceId", project_id as "projectId"
        from public.resolve_intake_alias(${recipient})
      `)
      return destination
    },
    async claim(recipient: string, provider: string, deliveryId: string, membershipId: string) {
      const [receipt] = await db.execute<IntakeClaim>(sql`
        select email_id as "emailId", alias_id as "aliasId", workspace_id as "workspaceId",
          project_id as "projectId", status
        from rbac.claim_intake_email(${recipient}, ${provider}, ${deliveryId}, ${membershipId}::uuid)
      `)
      if (!receipt) return undefined
      return {
        ...receipt,
        objectPrefix: `workspaces/${receipt.workspaceId}/projects/${receipt.projectId}/emails/${receipt.emailId}`,
      }
    },
    // Capture callers upload the objects before committing their metadata.
    async complete(
      recipient: string,
      emailId: string,
      membershipId: string,
      metadata: InboundEmailMetadata,
      attachments: IntakeAttachment[]
    ) {
      const parts = attachments.map((part) => ({
        part_index: part.partIndex,
        file_name: part.fileName,
        content_type: part.contentType,
        byte_size: part.byteSize,
        content_id: part.contentId,
        disposition: part.disposition,
      }))
      const [result] = await db.execute<{ completed: boolean }>(sql`
        select rbac.complete_intake_email(${recipient}, ${emailId}::uuid, ${membershipId}::uuid,
          ${JSON.stringify(metadata)}::jsonb, ${JSON.stringify(parts)}::jsonb) as completed
      `)
      return result?.completed === true
    },
  }
}
