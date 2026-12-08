import assert from "node:assert/strict"
import { once } from "node:events"
import { test } from "node:test"
import { createApp } from "../dist/app.js"
import { createChangelogReadService } from "../dist/changelog/read.js"

const key = "a".repeat(32)
const sha = "b".repeat(40)
const stamp = "2026-12-08 08:09:10.123456+00"
const fixtures = {
  hasMore: true, revision: "9007199254740993", facets: { types: [], scopes: [], authors: [] },
  rows: [{ sha, committedAt: stamp, title: "Example", description: "", type: "fix",
    scope: null, breaking: false, authorName: "Contributor", authorLogin: null, authorAvatarUrl: null,
    coAuthors: [], githubUrl: null, hiddenReason: "must not leak" }],
}

function redisFixture() {
  const data = new Map()
  return {
    data,
    get: async (key) => data.get(key) ?? null,
    mget: async (...keys) => keys.map((key) => data.get(key) ?? null),
    set: async (key, value, { nx } = {}) => {
      if (nx && data.has(key)) return null
      data.set(key, value)
      return "OK"
    },
    eval: async (script, [key], [value, checkedAt]) => {
      if (script.includes("cjson")) {
        const next = { revision: value, checkedAt }
        data.set(key, next)
        return next
      }
      if (script.includes("INCR")) {
        const count = (data.get(key) ?? 0) + 1
        data.set(key, count)
        return count
      }
      return data.get(key) === value ? Number(data.delete(key)) : 0
    },
    pipeline() {
      const pipeline = {
        set(key, value) { data.set(key, value); return pipeline },
        async exec() {},
      }
      return pipeline
    },
  }
}

test("HTTP endpoint checks authorization, validates filters, and signs exact cursor values", async (t) => {
  const queries = []
  const service = createChangelogReadService({
    read: async (query) => { queries.push(query); return fixtures },
  }, "dev", "123", key)
  const server = createApp(key, service).listen(0, "127.0.0.1")
  t.after(() => new Promise((resolve) => { server.close(resolve) }))
  await once(server, "listening")
  const base = `http://127.0.0.1:${server.address().port}/changelog`
  const options = { headers: { "X-Internal-Key": key } }

  assert.equal((await fetch(base)).status, 401)
  for (const query of ["?limit=51", "?unknown=1", "?q=a&q=b", "?from=2026-01-02&to=2026-01-01"]) {
    assert.equal((await fetch(base + query, options)).status, 400)
  }
  const response = await fetch(base + "?author=Developer&type=fix", options)
  assert.equal(response.status, 200)
  const page = await response.json()
  assert.equal(page.items[0].shortSha, sha.slice(0, 7))
  assert.equal(page.items[0].hiddenReason, undefined)
  const cursorBody = JSON.parse(Buffer.from(page.nextCursor.split(".")[0], "base64url").toString())
  assert.deepEqual(cursorBody.after, { committedAt: stamp, sha })
  assert.equal((await fetch(base + "?type=feat&cursor=" + page.nextCursor, options)).status, 400)
  assert.equal((await fetch(base + "?type=fix&author=developer&cursor=" + page.nextCursor, options)).status, 200)
  assert.deepEqual(queries[1].after, { committedAt: stamp, sha })
})

test("cache hits avoid Postgres, same-revision stale results cover DB failures", async () => {
  let reads = 0
  let dbStopped = false
  const redis = redisFixture()
  const service = createChangelogReadService({
    revision: async () => fixtures.revision,
    read: async () => {
      reads++
      if (dbStopped) throw new Error("DB offline")
      return fixtures
    },
  }, "dev", "123", key, redis)
  const input = service.parse({})
  const initial = await service.get(input)
  assert.deepEqual(await service.get(input), initial)
  assert.equal(reads, 1)
  const listKey = [...redis.data.keys()].find((key) => key.endsWith(":list"))
  redis.data.delete(listKey)
  dbStopped = true
  assert.equal((await service.get(input)).freshness, "stale")
  const staleKey = [...redis.data.keys()].find((key) => key.endsWith(":stale"))
  redis.data.get(staleKey).asOf = "2020-01-01T00:00:00.000Z"
  await assert.rejects(service.get(input), { status: 503 })
})

test("free-text queries bypass caching and are rate-limited", async () => {
  let reads = 0
  const redis = redisFixture()
  const service = createChangelogReadService({
    read: async () => { reads++; return fixtures },
  }, "dev", "123", key, redis)
  for (let i = 0; i < 60; i++) await service.get(service.parse({ q: "release notes" }))
  await assert.rejects(service.get(service.parse({ q: "release notes" })), { status: 429 })
  assert.equal(reads, 60)
  assert.deepEqual([...redis.data.keys()], ["specai:changelog:v1:dev:123:search-rate"])
})
