import { and, count, eq, gte, lt, ne } from "drizzle-orm"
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
    async summary() {
      const [[state], backlog] = await Promise.all([
        db.select({
          head: changelogSyncState.lastSyncedSha,
          lastSuccess: changelogSyncState.lastSuccess,
          revision: changelogSyncState.revision,
          cacheRevision: changelogSyncState.cacheRevision,
        }).from(changelogSyncState).where(and(
          eq(changelogSyncState.namespace, namespace),
          eq(changelogSyncState.source, source)
        )).limit(1),
        db.select({ status: webhookDeliveries.status, total: count() })
          .from(webhookDeliveries)
          .where(and(eq(webhookDeliveries.namespace, namespace), ne(webhookDeliveries.status, "processed")))
          .groupBy(webhookDeliveries.status),
      ])
      return {
        namespace,
        head: state?.head ?? null,
        lastSuccess: state?.lastSuccess ?? null,
        revision: (state?.revision ?? 0n).toString(),
        cacheRevision: (state?.cacheRevision ?? 0n).toString(),
        pending: backlog.find((row) => row.status === "pending")?.total ?? 0,
        failed: backlog.find((row) => row.status === "failed")?.total ?? 0,
      }
    },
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
    async complete(id: string | null, revision: string) {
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
        if (id === null) return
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
