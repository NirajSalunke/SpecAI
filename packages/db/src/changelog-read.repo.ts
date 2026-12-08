import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm"
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js"
import { changelogEntries as entries, changelogSyncState as state } from "./changelog.schema.js"
import type { ChangelogPage, ChangelogReadQuery } from "./contracts/changelog.js"

type Namespace = typeof entries.$inferSelect.namespace
type DbReader = Pick<PostgresJsDatabase, "select">
type Facets = ChangelogPage["facets"]

async function revision(db: DbReader, namespace: Namespace, source: string) {
  const [row] = await db.select({ revision: state.revision }).from(state)
    .where(and(eq(state.namespace, namespace), eq(state.source, source)))
  if (!row) throw new Error("CHANGELOG_NOT_SYNCED")
  return row.revision.toString()
}

export function createChangelogReader(db: PostgresJsDatabase, namespace: Namespace, repoId: string) {
  const source = `github:${repoId}:main`
  return {
    revision: () => db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '1500ms'`)
      return revision(tx, namespace, source)
    }, { accessMode: "read only" }),
    read: (query: ChangelogReadQuery, cachedFacets?: { revision: string; facets: Facets }) =>
      db.transaction(async (tx) => {
        await tx.execute(sql`set local statement_timeout = '1500ms'`)
        const version = await revision(tx, namespace, source)
        const base = and(
          eq(entries.namespace, namespace), eq(entries.isVisible, true),
          query.q ? sql`${entries.searchDoc} @@ websearch_to_tsquery('simple', ${query.q})` : undefined,
          query.from ? sql`${entries.committedAt} >= ${query.from}::date::timestamp at time zone 'UTC'` : undefined,
          query.to ? sql`${entries.committedAt} < (${query.to}::date + 1)::timestamp at time zone 'UTC'` : undefined,
        )
        const type = query.type ? eq(entries.type, query.type) : undefined
        const scope = query.scope ? eq(entries.scope, query.scope) : undefined
        const login = sql<string>`lower(${entries.authorLogin})`
        const author = query.author ? eq(login, query.author) : undefined
        const cursor = query.after ? sql`(${entries.committedAt}, ${entries.sha})
          < (${query.after.committedAt}::timestamptz, ${query.after.sha})` : undefined

        const rows = await tx.select({
          sha: entries.sha, committedAt: entries.committedAt, title: entries.title,
          description: entries.body, type: entries.type, scope: entries.scope,
          breaking: entries.isBreaking, authorName: entries.authorName,
          authorLogin: entries.authorLogin, authorAvatarUrl: entries.authorAvatarUrl,
          coAuthors: entries.coAuthors,
        }).from(entries).where(and(base, type, scope, author, cursor))
          .orderBy(desc(entries.committedAt), desc(entries.sha)).limit(query.limit + 1)

        // A facet applies the other filters so visitors can see alternatives.
        const facets = cachedFacets?.revision === version ? cachedFacets.facets : {
          types: await tx.select({ value: entries.type, count: count() }).from(entries)
            .where(and(base, scope, author)).groupBy(entries.type).orderBy(desc(count()), entries.type),
          scopes: (await tx.select({ value: entries.scope, count: count() }).from(entries)
            .where(and(base, type, author, isNotNull(entries.scope))).groupBy(entries.scope)
            .orderBy(desc(count()), entries.scope).limit(50))
            .flatMap(({ value, count }) => value === null ? [] : [{ value, count }]),
          authors: await tx.select({ value: login, count: count() }).from(entries)
            .where(and(base, type, scope, isNotNull(entries.authorLogin))).groupBy(login)
            .orderBy(desc(count()), login).limit(50),
        }

        const hasMore = rows.length > query.limit
        return { rows: rows.slice(0, query.limit), hasMore, facets, revision: version }
      }, { isolationLevel: "repeatable read", accessMode: "read only" }),
  }
}
export type ChangelogReader = ReturnType<typeof createChangelogReader>
