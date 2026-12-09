import assert from "node:assert/strict"
import { createHash, createHmac } from "node:crypto"
import { once } from "node:events"
import { test } from "node:test"
import { createApp } from "../dist/app.js"
import { createChangelogDeliveryRoutes } from "../dist/changelog/delivery.js"
import { createChangelogProviders } from "../dist/changelog/providers.js"

const id = "11111111-1111-4111-8111-111111111111"
const secret = "g".repeat(32)
const internalKey = "i".repeat(32)
const settings = {
  qstashUrl: "https://qstash-us-east-1.upstash.io",
  token: "fixture-token",
  currentSigningKey: "c".repeat(32),
  nextSigningKey: "n".repeat(32),
  workerUrl: "https://core.example.com/internal/changelog/worker",
  revalidateUrl: "https://web.example.com/api/revalidate/changelog",
  revalidateSecret: "r".repeat(32),
}

const payload = JSON.stringify({
  ref: "refs/heads/main", deleted: false,
  repository: { id: 12345, full_name: "NirajSalunke/SpecAI" },
  commits: Array.from({ length: 25 }, () => ({ message: "Webhook body is never persisted" })),
})

function githubHeader(body) {
  return "sha256=" + createHmac("sha256", secret).update(body).digest("hex")
}

function workerSignature(body, { url = settings.workerUrl, key = settings.currentSigningKey, expiry } = {}) {
  const now = Math.floor(Date.now() / 1000)
  const base64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const claim = {
    iss: "Upstash", sub: url, exp: expiry ?? now + 60, nbf: now - 1,
    body: createHash("sha256").update(body).digest("base64url"),
  }
  const jwt = base64({ alg: "HS256", typ: "JWT" }) + "." + base64(claim)
  return jwt + "." + createHmac("sha256", key).update(jwt).digest("base64url")
}

async function fixture(t) {
  const receipts = new Map()
  const calls = []
  const revisions = []
  let queueFailure = false
  let webFailure = false
  let executions = 0
  let cacheRevision = "0"
  const providers = createChangelogProviders(settings, async (url, options) => {
    const headers = new Headers(options.headers)
    if (url === `${settings.qstashUrl}/v2/publish/${settings.workerUrl}`) {
      assert.equal(headers.get("Authorization"), "Bearer " + settings.token)
      assert.deepEqual(Object.keys(JSON.parse(options.body)), ["deliveryId"])
      calls.push("enqueue")
      return queueFailure ? new Response(null, { status: 503 }) : Response.json({ messageId: "message" })
    }
    assert.equal(url, settings.revalidateUrl)
    assert.equal(headers.get("Authorization"), "Bearer " + settings.revalidateSecret)
    calls.push("revalidate")
    return webFailure ? new Response(null, { status: 503 }) : Response.json({ revalidated: true })
  })
  const delivery = createChangelogDeliveryRoutes({
    repoId: "12345", githubSecret: secret,
    deliveries: {
      async record(deliveryId, event) {
        if (!receipts.has(deliveryId)) receipts.set(deliveryId, { event, status:"pending" })
        return receipts.get(deliveryId).status
      },
      async status(deliveryId) { return receipts.get(deliveryId)?.status },
      async fail(deliveryId, errorCode) {
        if (receipts.get(deliveryId)?.status !== "processed") {
          receipts.set(deliveryId, { ...receipts.get(deliveryId), status:"failed", errorCode })
        }
      },
      async complete(deliveryId, revision) {
        calls.push("complete")
        cacheRevision = revision
        if (deliveryId) receipts.set(deliveryId, { ...receipts.get(deliveryId), status:"processed" })
      },
      async summary() { return { revision: "1", cacheRevision } },
    },
    enqueue: providers.enqueue,
    verifyWorker: providers.verifyWorker,
    async sync() {
      return { status: ++executions === 1 ? "synced" : "unchanged", revision:"1", cacheRevision }
    },
    async publish(revision) {
      calls.push("redis")
      revisions.push(revision)
      await providers.revalidate()
    },
  })
  const server = createApp(internalKey, undefined, delivery).listen(0, "127.0.0.1")
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  const post = (path, body, headers = {}) => fetch(origin + path, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body,
  })
  return {
    receipts, calls, revisions, post, origin,
    queueFails(value) { queueFailure = value },
    webFails(value) { webFailure = value },
    github: (body, signature = githubHeader(body), event = "push") =>
      post("/webhooks/github", body, {
        "X-GitHub-Event": event, "X-GitHub-Delivery": id, "X-Hub-Signature-256": signature,
      }),
    worker: (body, signature = workerSignature(body)) =>
      post("/internal/changelog/worker", body, { "Upstash-Signature": signature }),
  }
}

test("GitHub verifies raw bytes, filters the source and records only a delivery receipt", async (t) => {
  const f = await fixture(t)
  assert.equal((await f.github(payload + " ", githubHeader(payload))).status, 401)
  assert.equal((await f.github("{}", undefined, "ping")).status, 200)
  assert.equal((await f.github(payload.replace("refs/heads/main", "refs/heads/dev"))).status, 204)
  assert.equal((await f.github(payload.replace("12345", "12346"))).status, 204)
  assert.equal((await f.github("not json")).status, 400)
  assert.equal(f.receipts.size, 0)

  const accepted = await f.github(payload)
  assert.equal(accepted.status, 202)
  assert.deepEqual(f.receipts.get(id), { event:"push", status:"pending" })
  assert.deepEqual(f.calls, ["enqueue"])
})

test("QStash verifies the destination, body, expiry and either configured signing key", async (t) => {
  const f = await fixture(t)
  assert.equal((await f.github(payload)).status, 202)
  const message = JSON.stringify({ deliveryId:id })
  assert.equal((await f.worker(message, workerSignature(message, { url:"https://other.example.com/worker" }))).status, 401)
  assert.equal((await f.worker(message + " ", workerSignature(message))).status, 401)
  assert.equal((await f.worker(message, workerSignature(message, { expiry: 1 }))).status, 401)
  assert.equal((await f.worker(message, workerSignature(message, { key: settings.nextSigningKey }))).status, 204)
  assert.deepEqual(f.calls, ["enqueue", "redis", "revalidate", "complete"])

  assert.equal((await f.worker(message)).status, 204)
  assert.equal((await f.github(payload)).status, 200)
  assert.deepEqual(f.calls, ["enqueue", "redis", "revalidate", "complete"])
})

test("failed queue and Next calls remain retryable with the same receipt and revision", async (t) => {
  const f = await fixture(t)
  f.queueFails(true)
  assert.equal((await f.github(payload)).status, 503)
  assert.equal(f.receipts.get(id).errorCode, "QUEUE_UNAVAILABLE")
  f.queueFails(false)
  assert.equal((await f.github(payload)).status, 202)

  f.webFails(true)
  const message = JSON.stringify({ deliveryId:id })
  assert.equal((await f.worker(message)).status, 503)
  assert.equal(f.receipts.get(id).errorCode, "WORKER_FAILED")
  f.webFails(false)
  assert.equal((await f.worker(message)).status, 204)
  assert.equal(f.receipts.get(id).status, "processed")
  assert.deepEqual(f.revisions, ["1", "1"])
})

test("manual sync uses the internal key while the worker requires QStash signing", async (t) => {
  const f = await fixture(t)
  assert.equal((await f.post("/internal/changelog/sync", "")).status, 401)
  assert.equal((await f.post("/internal/changelog/worker", "{}", { "X-Internal-Key": internalKey })).status, 401)
  const started = await f.post("/internal/changelog/sync", "", { "X-Internal-Key": internalKey })
  assert.equal(started.status, 202)
  const { deliveryId } = await started.json()
  assert.equal(f.receipts.get(deliveryId).event, "manual")
})

test("signed reconciliation retries publication without a GitHub receipt", async (t) => {
  const f = await fixture(t)
  const message = '{"reconcile":true}'
  assert.equal((await f.post("/internal/changelog/worker", message)).status, 401)
  f.webFails(true)
  assert.equal((await f.worker(message)).status, 503)
  f.webFails(false)
  assert.equal((await f.worker(message)).status, 204)
  assert.equal((await f.worker(message)).status, 204)
  assert.deepEqual(f.revisions, ["1", "1"])
  assert.equal(f.receipts.size, 0)
  assert.equal((await f.worker('{"reconcile":false}')).status, 400)
  const statusUrl = f.origin + "/internal/changelog/status"
  assert.equal((await fetch(statusUrl)).status, 401)
  const status = await fetch(statusUrl, { headers: { "X-Internal-Key": internalKey } })
  assert.equal(status.status, 200)
  assert.equal(status.headers.get("Cache-Control"), "private, no-store")
  assert.deepEqual(await status.json(), { revision: "1", cacheRevision: "1" })
})
