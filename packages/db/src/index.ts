import postgres from "postgres"
import { drizzle } from "drizzle-orm/postgres-js"

export {
  users,
  webhookEvents,
  workspaces,
  workspaceMemberships,
  workspaceWebhookEvents,
} from "./schema.js"
export * from "./changelog.schema.js"
export * from "./users.repo.js"
export * from "./workspace.repo.js"
export * from "./projects.repo.js"
export * from "./rbac.repo.js"
export * from "./changelog.repo.js"
export * from "./changelog-read.repo.js"
export * from "./changelog-delivery.repo.js"
export * from "./email-ingestion.schema.js"
export * from "./email-ingestion.repo.js"
export * from "./project-inbox.repo.js"

export function connectDatabase(url: string) {
  const client = postgres(url, { prepare: false, max: 4, connect_timeout: 5 })
  return { db: drizzle(client), close: () => client.end({ timeout: 5 }) }
}
