import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readdir, readFile } from "node:fs/promises"
import test from "node:test"
import { PgDialect } from "drizzle-orm/pg-core"
import * as api from "../dist/index.js"

test("Core cannot import the projects table or issue direct project SQL", async () => {
  assert.equal("projects" in api, false)
  const root = new URL("../../../services/core/src/", import.meta.url)
  for (const file of await readdir(root, { recursive: true })) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue
    const source = await readFile(new URL(file.replaceAll("\\", "/"), root), "utf8")
    assert.doesNotMatch(source, /\b(?:import|export)\s+(?:type\s+)?\{[^}]*\bprojects\b[^}]*\}\s+from\s+["'][^"']*(?:db|schema)/i, file)
    assert.doesNotMatch(source, /\b(?:from|join|into|update|truncate)\s+(?:only\s+)?(?:"?public"?\s*\.\s*)?"?projects\b/i, file)
    assert.doesNotMatch(source, /\b(?:from|update|insert|delete|innerJoin|leftJoin)\s*\(\s*(?:\w+\.)?projects\b/, file)
  }
})

function connection() {
  const dialect = new PgDialect()
  const events = []
  let scope
  const tx = {
    async execute(query) {
      const { sql, params } = dialect.sqlToQuery(query)
      if (sql.includes("set_config('app.workspace_id'")) {
        assert.match(sql, /set_config\('app.workspace_id', \$1, true\)/)
        assert.equal(scope, undefined)
        scope = params[0]
        events.push(scope)
        return []
      }
      if (sql.includes("lock_project_email_workspace")) {
        assert.equal(params[0], scope)
        return [{ active: true }]
      }
      assert.match(sql, /set_config\('app.alias_source'/)
      return []
    },
    insert() { return tx },
    values(input) { assert.equal(input.workspaceId, scope); return tx },
    async returning() { throw new Error("insert failed") },
    select() { return tx },
    from() { return tx },
    innerJoin() { return tx },
    where() { return tx },
    async orderBy() { return [{ id: scope }] },
    async limit() { return [{ id: scope }] },
  }
  const repo = api.createProjectsRepository({
    async transaction(run) {
      events.push("begin")
      try {
        const result = await run(tx)
        events.push("commit")
        return result
      } catch (error) {
        events.push("rollback")
        throw error
      } finally {
        // Model Postgres transaction-local settings on a single reused connection.
        scope = undefined
      }
    },
  })
  return { repo, events, current: () => scope }
}

test("list, create and get set local scope on every transaction across commit and rollback", async () => {
  const { repo, events, current } = connection()
  const a = randomUUID()
  const b = randomUUID()
  assert.deepEqual(await repo.list(a), [{ id: a }])
  assert.equal(current(), undefined)
  assert.deepEqual(await repo.get(b, randomUUID()), { id: b })
  await assert.rejects(repo.create(a, "user_test", { name: "Test", description: null }), /insert failed/)
  assert.equal(current(), undefined)
  assert.deepEqual(await repo.list(b), [{ id: b }])
  assert.deepEqual(events, ["begin", a, "commit", "begin", b, "commit", "begin", a, "rollback", "begin", b, "commit"])
})

test("invalid workspace IDs fail before starting any transaction", async () => {
  const { repo, events } = connection()
  for (const id of ["", "org_test", null, randomUUID() + " ", "x".repeat(36)]) {
    await assert.rejects(repo.list(id), /workspace UUID/)
    await assert.rejects(repo.get(id, randomUUID()), /workspace UUID/)
    await assert.rejects(repo.create(id, "user_test", { name: "Test", description: null }), /workspace UUID/)
  }
  assert.deepEqual(events, [])
})
