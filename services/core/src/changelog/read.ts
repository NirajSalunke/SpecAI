import { randomUUID } from "node:crypto"
import type { ChangelogReader } from "@workspace/db"
import type { ChangelogPage } from "@workspace/db/contracts/changelog"
import { Redis } from "@upstash/redis"
import { createChangelogQueryCodec } from "./query.js"

const lockSeconds = 10
const staleSeconds = 86_400
const revisionWindowMs = 30_000

// Compare decimal strings without rounding a Postgres bigint to a Lua number.
const publishRevision = `
  local current = redis.call('GET', KEYS[1])
  if current then
    current = cjson.decode(current)
    local a = current.revision
    local b = ARGV[1]
    if #a > #b or (#a == #b and a > b) or
       (a == b and current.checkedAt >= tonumber(ARGV[2])) then
      return cjson.encode(current)
    end
  end
  local next = cjson.encode({revision = ARGV[1], checkedAt = tonumber(ARGV[2])})
  redis.call('SET', KEYS[1], next)
  return next
`
const releaseLock = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end
  return 0
`
const takeSearchSlot = `
  local count = redis.call('INCR', KEYS[1])
  if count == 1 then redis.call('EXPIRE', KEYS[1], 60) end
  return count
`

type Version = { revision: string; checkedAt: number }
type PageItems = Omit<ChangelogPage, "facets">
type Cache = Pick<Redis, "get" | "set" | "eval" | "mget" | "pipeline">

export function createRedisCache(url: string, token: string): Redis {
  return new Redis({
    url,
    token,
    signal: () => AbortSignal.timeout(500),
    retry: false,
  })
}

export class ChangelogReadError extends Error {
  constructor(readonly status: 429 | 503) {
    super(status === 429 ? "RATE_LIMITED" : "CHANGELOG_UNAVAILABLE")
  }
}

export function createChangelogReadService(
  reader: ChangelogReader,
  namespace: string,
  repoId: string,
  secret: string,
  redis?: Cache
) {
  const prefix = `specai:changelog:v1:${namespace}:${repoId}`
  const versionKey = prefix + ":version"
  const codec = createChangelogQueryCodec(secret, prefix)
  let activeReads = 0
  let localSearchWindow = 0
  let localSearchCount = 0
  let refresh: Promise<string> | undefined

  // A Redis outage leaves Postgres available and limits concurrent work.
  async function cached<T>(operation: () => Promise<T>) {
    try {
      return await operation()
    } catch {
      return undefined
    }
  }

  async function read(
    input: NonNullable<ReturnType<typeof codec.parse>>,
    facets?: { revision: string; facets: ChangelogPage["facets"] }
  ): Promise<ChangelogPage> {
    if (activeReads >= 4) throw new ChangelogReadError(503)
    activeReads++
    try {
      const result = await reader.read(input.query, facets)
      const last = result.rows.at(-1)
      return {
        items: result.rows.map((row) => ({
          title: row.title,
          description: row.description,
          date: new Date(row.committedAt).toISOString(),
          type: row.type,
          scope: row.scope,
          breaking: row.breaking,
          author: {
            name: row.authorName,
            login: row.authorLogin ?? undefined,
            avatarUrl: row.authorAvatarUrl ?? undefined,
          },
          coAuthors: row.coAuthors.map(({ name, login, avatarUrl }) => ({
            name,
            login,
            avatarUrl,
          })),
          shortSha: row.sha.slice(0, 7),
          githubUrl: `https://github.com/NirajSalunke/SpecAI/commit/${row.sha}`,
        })),
        hasMore: result.hasMore,
        nextCursor:
          result.hasMore && last ? codec.encode(last, input.hash) : null,
        facets: result.facets,
        revision: result.revision,
        asOf: new Date().toISOString(),
        freshness: "fresh",
      }
    } finally {
      activeReads--
    }
  }

  async function limitSearch() {
    if (redis) {
      const count = await cached(() =>
        redis.eval<[], number>(takeSearchSlot, [prefix + ":search-rate"], [])
      )
      if (count !== undefined) {
        if (count > 60) throw new ChangelogReadError(429)
        return
      }
    }
    const minute = Math.floor(Date.now() / 60_000)
    if (localSearchWindow !== minute) {
      localSearchWindow = minute
      localSearchCount = 0
    }
    if (++localSearchCount > 20) throw new ChangelogReadError(429)
  }

  const key = (version: string, queryKey: string, suffix: string) =>
    `${prefix}:r${version}:${queryKey}:${suffix}`

  async function stale(version: string, queryKey: string) {
    const page = await cached(() =>
      redis!.get<ChangelogPage>(key(version, queryKey, "stale"))
    )
    if (
      page &&
      page.revision === version &&
      Date.now() - Date.parse(page.asOf) <= staleSeconds * 1000
    ) {
      return { ...page, freshness: "stale" as const }
    }
    throw new ChangelogReadError(503)
  }

  async function setVersion(revision: string, checkedAt: number) {
    return cached(() =>
      redis!.eval<[string, number], Version>(
        publishRevision,
        [versionKey],
        [revision, checkedAt]
      )
    )
  }

  function refreshVersion() {
    if (!refresh) {
      const checkedAt = Date.now()
      refresh = reader
        .revision()
        .then(
          async (current) =>
            (await setVersion(current, checkedAt))?.revision ?? current
        )
        .finally(() => {
          refresh = undefined
        })
    }
    return refresh
  }

  return {
    parse: codec.parse,
    async publish(revision: string) {
      if (!redis || !(await setVersion(revision, Date.now())))
        throw new ChangelogReadError(503)
    },
    async get(
      input: NonNullable<ReturnType<typeof codec.parse>>
    ): Promise<ChangelogPage> {
      if (input.query.q) await limitSearch()
      if (!redis || !input.cacheable) return read(input)

      const pointer = await cached(() => redis.get<Version>(versionKey))
      if (pointer === undefined) return read(input)
      let version = pointer?.revision
      if (!pointer || Date.now() - pointer.checkedAt > revisionWindowMs) {
        try {
          version = await refreshVersion()
        } catch {
          if (version) return stale(version, input.cacheKey)
          throw new ChangelogReadError(503)
        }
      }
      if (!version) return read(input)
      const pageKey = key(version, input.cacheKey, "list")
      const facetKey = key(version, input.cacheKey, "facets")
      const [page, facets] =
        (await cached(() =>
          redis.mget<[PageItems | null, ChangelogPage["facets"] | null]>(
            pageKey,
            facetKey
          )
        )) ?? []
      if (page && facets) return { ...page, facets }

      const lockKey = key(version, input.cacheKey, "lock")
      const token = randomUUID()
      const locked = await cached(() =>
        redis.set(lockKey, token, { nx: true, ex: lockSeconds })
      )
      if (locked === null) return stale(version, input.cacheKey)
      if (!locked) return read(input)
      try {
        const checkedAt = Date.now()
        const fullPage = await read(
          input,
          facets ? { revision: version, facets } : undefined
        )
        const published =
          fullPage.revision === version
            ? undefined
            : await setVersion(fullPage.revision, checkedAt)
        if (published && published.revision !== fullPage.revision)
          throw new ChangelogReadError(503)
        const { facets: newFacets, ...items } = fullPage
        const freshKey = (suffix: string) =>
          key(fullPage.revision, input.cacheKey, suffix)
        const jitter = Math.floor(Math.random() * 15)
        await cached(() =>
          redis
            .pipeline()
            .set(freshKey("list"), items, { ex: 300 - jitter })
            .set(freshKey("facets"), newFacets, {
              ex: (input.query.type ? 900 : 3600) - jitter,
            })
            .set(freshKey("stale"), fullPage, { ex: staleSeconds })
            .exec()
        )
        return fullPage
      } catch {
        // Re-read the pointer so a known newer revision cannot fall back to an older one.
        const latest = await cached(() => redis.get<Version>(versionKey))
        if (latest?.revision) return stale(latest.revision, input.cacheKey)
        throw new ChangelogReadError(503)
      } finally {
        await cached(() => redis.eval(releaseLock, [lockKey], [token]))
      }
    },
  }
}

export type ChangelogReadService = ReturnType<typeof createChangelogReadService>
