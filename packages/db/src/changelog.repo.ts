import { and, eq, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { changelogEntries, changelogSyncState } from "./changelog.schema.js"

type Entry = typeof changelogEntries.$inferInsert
type Namespace = Entry["namespace"]

export type ChangelogImport = Omit<
  Entry,
  "namespace" | "createdAt" | "updatedAt"
>
type SyncPlan = {
  head: string
  entries: ChangelogImport[]
  reachable?: Set<string>
}

export async function syncChangelog(
  db: PostgresJsDatabase,
  namespace: Namespace,
  source: string,
  plan: (previousHead: string | null) => Promise<SyncPlan>,
  { force = false } = {}
) {
  return db.transaction(async (tx) => {
    // Entries share a namespace, so a second source must take the same lock.
    const [lock] = await tx.execute<{ acquired: boolean }>(
      sql`select pg_try_advisory_xact_lock(hashtextextended(${"specai:changelog:" + namespace}, 0)) as acquired`
    )
    if (!lock?.acquired) return { status: "busy" as const }

    const [state] = await tx
      .select()
      .from(changelogSyncState)
      .where(eq(changelogSyncState.namespace, namespace))
      .limit(1)
    if (state && state.source !== source)
      throw new Error("CHANGELOG_SOURCE_MISMATCH")

    const batch = await plan(state?.lastSyncedSha ?? null)
    const changed = force || batch.head !== state?.lastSyncedSha
    const now = new Date().toISOString()
    if (changed) {
      for (let offset = 0; offset < batch.entries.length; offset += 100) {
        const rows = batch.entries
          .slice(offset, offset + 100)
          .map((entry) => ({ ...entry, namespace }))
        await tx
          .insert(changelogEntries)
          .values(rows)
          .onConflictDoUpdate({
            target: [changelogEntries.namespace, changelogEntries.sha],
            set: {
              title: sql`excluded.title`,
              body: sql`excluded.body`,
              type: sql`excluded.type`,
              scope: sql`excluded.scope`,
              isBreaking: sql`excluded.is_breaking`,
              authorName: sql`excluded.author_name`,
              authorLogin: sql`excluded.author_login`,
              authorAvatarUrl: sql`excluded.author_avatar_url`,
              coAuthors: sql`excluded.co_authors`,
              committedAt: sql`excluded.committed_at`,
              htmlUrl: sql`excluded.html_url`,
              isVisible: sql`excluded.is_visible`,
              hiddenReason: sql`excluded.hidden_reason`,
              updatedAt: now,
            },
          })
      }

      if (batch.reachable) {
        const shas = JSON.stringify([...batch.reachable])
        await tx
          .update(changelogEntries)
          .set({
            isVisible: false,
            hiddenReason: "unreachable",
            updatedAt: now,
          })
          .where(
            and(
              eq(changelogEntries.namespace, namespace),
              eq(changelogEntries.isVisible, true),
              sql`${changelogEntries.sha} not in (select jsonb_array_elements_text(${shas}::jsonb))`
            )
          )
      }
    }

    const revision = (state?.revision ?? 0n) + (changed ? 1n : 0n)
    const values = { lastSyncedSha: batch.head, lastSuccess: now, revision }
    await tx
      .insert(changelogSyncState)
      .values({ namespace, source, ...values })
      .onConflictDoUpdate({
        target: [changelogSyncState.namespace, changelogSyncState.source],
        set: values,
      })
    return {
      status: changed ? ("synced" as const) : ("unchanged" as const),
      revision: revision.toString(),
      cacheRevision: (state?.cacheRevision ?? 0n).toString(),
      imported: batch.entries.length,
      head: batch.head,
    }
  })
}
