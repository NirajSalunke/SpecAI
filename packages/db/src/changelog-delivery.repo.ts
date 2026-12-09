import { and, eq, gte, lt, ne } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { changelogSyncState, webhookDeliveries } from "./changelog.schema.js"

type Namespace = typeof webhookDeliveries.$inferInsert.namespace

export function createChangelogDeliveries(
  db: PostgresJsDatabase,
  namespace: Namespace,
  source: string
) {
  const receipt = (id: string) =>
    and(
      eq(webhookDeliveries.namespace, namespace),
      eq(webhookDeliveries.deliveryId, id)
    )

  async function status(id: string) {
    const [row] = await db
      .select({ status: webhookDeliveries.status })
      .from(webhookDeliveries)
      .where(receipt(id))
    return row?.status
  }

  return {
    status,
    async record(id: string, event: "push" | "manual") {
      await db
        .insert(webhookDeliveries)
        .values({ namespace, event, deliveryId: id })
        .onConflictDoNothing()
      return status(id)
    },
    async fail(id: string, code: "QUEUE_UNAVAILABLE" | "WORKER_FAILED") {
      await db
        .update(webhookDeliveries)
        .set({ status: "failed", errorCode: code })
        .where(and(receipt(id), ne(webhookDeliveries.status, "processed")))
    },
    async complete(id: string, revision: string) {
      const version = BigInt(revision)
      await db.transaction(async (tx) => {
        await tx
          .update(changelogSyncState)
          .set({ cacheRevision: version })
          .where(
            and(
              eq(changelogSyncState.namespace, namespace),
              eq(changelogSyncState.source, source),
              lt(changelogSyncState.cacheRevision, version),
              gte(changelogSyncState.revision, version)
            )
          )
        await tx
          .update(webhookDeliveries)
          .set({
            status: "processed",
            processedAt: new Date().toISOString(),
            errorCode: null,
          })
          .where(and(receipt(id), ne(webhookDeliveries.status, "processed")))
      })
    },
  }
}
export type ChangelogDeliveries = ReturnType<typeof createChangelogDeliveries>
