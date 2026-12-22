import assert from "node:assert/strict"
import { once } from "node:events"
import { test } from "node:test"
import { createApp } from "../dist/app.js"
import { readEnv } from "../dist/env.js"

test("health returns 200 JSON without credentials", async t => {
  const server = createApp().listen(0, "127.0.0.1")
  t.after(() => new Promise((resolve, reject) => {
    server.close(error => error ? reject(error) : resolve())
  }))
  await once(server, "listening")

  const response = await fetch(`http://127.0.0.1:${server.address().port}/health`)
  assert.equal(response.status, 200)
  assert.match(response.headers.get("content-type"), /^application\/json\b/)
  assert.deepEqual(await response.json(), { status: "ok" })
})

test("uses the hosting port before the local port and service default", () => {
  assert.equal(readEnv({ PORT: "10000", PORT_INGESTION: "3301" }).port, 10000)
  assert.equal(readEnv({ PORT_INGESTION: "3301" }).port, 3301)
  assert.equal(readEnv({}).port, 3300)
})

test("local dev uses the ingestion port even when the shared PORT is set", () => {
  assert.equal(readEnv({ PORT: "3200", PORT_INGESTION: "3301" }, { local: true }).port, 3301)
  assert.equal(readEnv({ PORT: "3200" }, { local: true }).port, 3300)
})

test("rejects invalid configured ports", () => {
  for (const port of ["0", "65536", "12.5", "not-a-port"]) {
    assert.throws(() => readEnv({ PORT: port }), /Ingestion port must be an integer/)
  }
})

test("the webhook stays disabled until its signing secret is configured", () => {
  const env = { INGESTION_DATABASE_URL: "postgres://fixture", INGESTION_SUPABASE_URL: "https://storage.example" }
  assert.equal(readEnv(env).resend, undefined)
  assert.throws(() => readEnv({ ...env, RESEND_WEBHOOK_SECRET: "whsec_fixture" }), /AUTH_SERVICE_URL/)
  assert.throws(() => readEnv({ ...env, RESEND_WEBHOOK_SECRET: "whsec_fixture",
    AUTH_SERVICE_URL: "http://127.0.0.1:3100", AUTH_INTERNAL_API_KEY: "a".repeat(32) }), /enable the webhook/)
})
