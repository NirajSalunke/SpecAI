import assert from "node:assert/strict"
import { once } from "node:events"
import { test } from "node:test"
import { createApp } from "../dist/app.js"
import { readEnv } from "../dist/env.js"

const key = "a".repeat(32)

test("health is public and the internal guard rejects bad credentials", async (t) => {
  const app = createApp(key)
  app.get("/internal/test", (_req, res) => res.sendStatus(204))
  const server = app.listen(0, "127.0.0.1")
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve())
  }))
  await once(server, "listening")
  const base = `http://127.0.0.1:${server.address().port}`
  const health = await fetch(`${base}/health`)
  assert.equal(health.status, 200)
  assert.deepEqual(await health.json(), { status: "ok" })

  for (const value of [undefined, "wrong", "b".repeat(32), `${key}, ${key}`]) {
    const headers = value === undefined ? {} : { "X-Internal-Key": value }
    assert.equal((await fetch(`${base}/internal/test`, { headers })).status, 401)
  }
  assert.equal((await fetch(`${base}/internal/test`, {
    headers: { "X-Internal-Key": key },
  })).status, 204)
})

test("env validation accepts a valid namespace and reports invalid field names", () => {
  const env = { CHANGELOG_NAMESPACE: "dev", CORE_INTERNAL_API_KEY: key }
  assert.equal(readEnv(env).PORT, 3200)
  assert.equal(readEnv({ ...env, PORT: "10000" }).PORT, 10000)
  for (const [field, value] of [
    ["PORT", "65536"],
    ["PORT", "1.5"],
    ["CHANGELOG_NAMESPACE", "preview"],
    ["CORE_INTERNAL_API_KEY", undefined],
    ["CORE_INTERNAL_API_KEY", "short"],
  ]) {
    assert.throws(() => readEnv({ ...env, [field]: value }), new RegExp(field))
  }
})

test("changelog delivery requires a complete setup and fixed HTTPS destinations", () => {
  const env = { CHANGELOG_NAMESPACE: "dev", CORE_INTERNAL_API_KEY: key }
  assert.throws(() => readEnv({ ...env, GITHUB_WEBHOOK_SECRET: key }), /QSTASH_TOKEN/)
  assert.throws(() => readEnv({ ...env, CHANGELOG_WORKER_URL: "not-a-url" }), /CHANGELOG_WORKER_URL/)
  assert.throws(() => readEnv({
    ...env, CHANGELOG_REVALIDATE_URL: "https://web.example.com/api/revalidate/changelog?tag=other",
  }), /CHANGELOG_REVALIDATE_URL/)
})
