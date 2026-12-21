import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import test from "node:test"
import {
  createLogger,
  errorFields,
  nodeLogOptions,
  platformRequestId,
  resolveRequestId,
} from "../dist/index.js"
import { requestLogContext, requestLogging } from "../dist/express.js"

const firstId = "690ab46f-629b-4172-8cd0-a652f3790243"
const secondId = "69b246c9-476e-4ee1-a9e7-5c6b39762941"
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/

function capture(level) {
  const entries = []
  const logger = createLogger({
    service: "core",
    environment: "development",
    level,
    sink: (severity, line) => entries.push({ severity, line, record: JSON.parse(line) }),
  })
  return { logger, entries }
}

function startRequest(middleware, request = {}) {
  const req = { method: "GET", headers: {}, baseUrl: "", ...request }
  const res = Object.assign(new EventEmitter(), {
    statusCode: 200,
    headers: {},
    setHeader(name, value) { this.headers[name] = value },
  })
  let called = false
  middleware(req, res, () => { called = true })
  assert.equal(called, true)
  return { req, res }
}

test("uses single-line JSON with a readable message, field allowlist and severity", () => {
  const { logger, entries } = capture("warn")
  logger.log({ event: "startup", level: "info" })
  logger.log({ event: "http.request", level: "warn", fields: {
    request_id: firstId,
    workspace_id: firstId,
    project_id: secondId,
    user_id: "user_private",
    clerk_org_id: "org_private",
    email: "private@example.invalid",
    token: "test-token",
    body: { private: true },
    headers: { authorization: "test-key" },
    route: "/projects/:id",
    reason: "unsafe\nvalue",
    error_message: "synthetic private text",
  } })
  assert.equal(entries.length, 1)
  const [{ severity, line, record }] = entries
  assert.equal(severity, "warn")
  assert.equal(line.split("\n").length, 1)
  assert.match(record.timestamp, /^\d{4}-\d{2}-\d{2}T.*Z$/)
  assert.deepEqual({ ...record, timestamp: undefined }, {
    timestamp: undefined, level: "warn", service: "core", environment: "development",
    event: "http.request", request_id: firstId, workspace_id: firstId, project_id: secondId,
    route: "/projects/:id", message: "/projects/:id",
  })
  logger.log({ event: "startup", level: "error", fields: { workspace_id: firstId, outcome: "failed" } })
  assert.equal(entries[1].record.workspace_id, undefined)
  assert.equal(entries[1].record.outcome, "failed")
})

test("labels local development, keeps hosted JSON by default, and honors overrides", () => {
  assert.deepEqual(nodeLogOptions({}), { environment: "development", format: "text", level: undefined })
  assert.deepEqual(nodeLogOptions({ RENDER: "true", NODE_ENV: "production" }), {
    environment: "unknown", format: "json", level: undefined,
  })
  assert.deepEqual(nodeLogOptions({ RENDER: "true", NODE_ENV: "production", LOG_ENV: "development" }), {
    environment: "development", format: "json", level: undefined,
  })
  assert.equal(nodeLogOptions({ RENDER: "true", IS_PULL_REQUEST: "true" }).environment, "preview")
  assert.deepEqual(nodeLogOptions({ LOG_FORMAT: "json", LOG_ENV: "production", LOG_LEVEL: "warn" }), {
    environment: "production", format: "json", level: "warn",
  })
  assert.equal(nodeLogOptions({ RENDER: "true", LOG_FORMAT: "text" }).format, "text")
})

test("local text shows a short timestamp and details from sanitized fields", () => {
  const lines = []
  const logger = createLogger({ service: "core", ...nodeLogOptions({}), sink: (_, line) => lines.push(line) })
  logger.log({ event: "startup", level: "info", fields: { outcome: "listening", port: 3200 } })
  logger.log({ event: "http.dependency", level: "warn", fields: {
    method: "POST", route: "/internal/authorize", dependency: "auth", duration_ms: 35,
    request_id: firstId, outcome: "failed", reason: "network_error", error_code: "ECONNRESET", error_message: "private text",
  } })
  assert.match(lines[0], /^\d{2}:\d{2}:\d{2}\.\d{3} INFO core \[development\] Listening on port 3200$/)
  assert.match(lines[1], /WARN core \[development\] Auth: POST \/internal\/authorize in 35 ms \(network error\)/)
  assert.ok(lines[1].includes(`request_id=${firstId} error_code=ECONNRESET`))
  assert.doesNotMatch(lines[1], /private text|error_message/)
})

test("retains safe error metadata without serializing the exception", () => {
  const databaseError = Object.assign(new Error("synthetic private message"), {
    name: "PostgresError", code: "23505", constraint_name: "users_email_key",
    detail: "synthetic private detail", query: "synthetic private query", status: 503,
  })
  assert.deepEqual(errorFields(databaseError), {
    error_class: "PostgresError", sqlstate: "23505", constraint: "users_email_key", error_status: 503,
  })
  assert.deepEqual(errorFields(Object.assign(new TypeError("private"), {
    name: "unsafe\nlabel", code: "EPIPE", constraint: "should_be_omitted", status: 999,
  })), { error_code: "EPIPE" })
  assert.deepEqual(errorFields("unstructured private message"), {})
  assert.deepEqual(errorFields(new TypeError("failed", {
    cause: Object.assign(new Error("private"), { code: "ECONNRESET" }),
  })), { error_class: "TypeError", error_code: "ECONNRESET" })
  const { logger, entries } = capture()
  logger.log({ event: "http.dependency", level: "error", fields: errorFields(databaseError) })
  assert.equal(entries[0].record.sqlstate, "23505")
  assert.doesNotMatch(entries[0].line, /private|detail|query|stack/)
})

test("checks correlation and platform IDs independently", () => {
  assert.equal(resolveRequestId(firstId.toUpperCase()), firstId)
  for (const value of [undefined, [firstId, secondId], `${firstId}, ${secondId}`, `${firstId}\n`]) {
    const id = resolveRequestId(value)
    assert.match(id, uuid)
    assert.notEqual(id, firstId)
  }
  const vercelId = "iad1::sfo1::pndk2-1710000000000-5cb9c4"
  assert.equal(platformRequestId(vercelId), vercelId)
  assert.equal(platformRequestId("a".repeat(128)), "a".repeat(128))
  for (const value of ["a".repeat(129), "with space", "a\nb", "a\n", [vercelId], "user_private", "a,b", "aaa.bbb.ccc"]) {
    assert.equal(platformRequestId(value), undefined)
  }
})

test("automatic route and timing survive concurrent requests and finish or close logs once", () => {
  const { logger, entries } = capture()
  const middleware = requestLogging(logger, { staticMounts: ["/projects"] })
  const first = startRequest(middleware, { headers: {
    "x-request-id": firstId, "rndr-id": "ref-83c9", "x-vercel-id": "ignored-edge-id",
  } })
  const second = startRequest(middleware, { headers: { "x-request-id": secondId } })
  assert.equal(requestLogContext(first.res).requestId, firstId)
  requestLogContext(first.res).annotate({ workspace_id: firstId, operation: "projects.read" })
  requestLogContext(second.res).annotate({ workspace_id: secondId, operation: "projects.list" })

  second.req.baseUrl = "/projects"
  second.req.route = { path: "/" }
  second.res.emit("close")
  second.res.emit("finish")
  first.req.baseUrl = "/projects"
  first.req.route = { path: "/:id" }
  first.res.emit("finish")
  first.res.emit("close")

  assert.equal(entries.length, 2)
  const [aborted, completed] = entries.map(({ record }) => record)
  assert.equal(aborted.cold_start, false)
  assert.equal(aborted.outcome, "aborted")
  assert.equal(aborted.route, "/projects")
  assert.equal(aborted.status, undefined)
  assert.equal(aborted.workspace_id, secondId)
  assert.equal(completed.cold_start, true)
  assert.equal(completed.status, 200)
  assert.equal(completed.route, "/projects/:id")
  assert.equal(completed.platform_request_id, "ref-83c9")
  assert.equal(completed.workspace_id, firstId)
  assert.ok(completed.duration_ms >= 0 && completed.uptime_s >= 0)
  assert.equal(first.res.headers["X-Request-Id"], firstId)
})

test("keeps health success quiet and avoids raw paths and duplicate headers", () => {
  const { logger, entries } = capture()
  const middleware = requestLogging(logger)
  const healthy = startRequest(middleware, { route: { path: "/health" } })
  healthy.res.emit("finish")
  assert.equal(entries.length, 0)
  const unhealthy = startRequest(middleware, { route: { path: "/health" } })
  unhealthy.res.statusCode = 503
  unhealthy.res.emit("finish")
  assert.equal(entries[0].record.level, "error")
  const unknown = startRequest(middleware, {
    originalUrl: "/user@example.invalid?token=private",
    baseUrl: `/tenant/${secondId}`,
    route: { path: "/details" },
    headers: { "x-request-id": firstId, "rndr-id": "first-platform" },
    headersDistinct: { "x-request-id": [firstId, secondId], "rndr-id": ["one", "two"] },
  })
  unknown.res.statusCode = 404
  unknown.res.emit("finish")
  assert.equal(entries[1].record.route, "unmatched")
  assert.notEqual(entries[1].record.request_id, firstId)
  assert.equal(entries[1].record.platform_request_id, undefined)
  assert.doesNotMatch(entries[1].line, /@example|token|\/tenant\//)
})

test("limits unauthenticated failures per kind and emits one exact suppression count", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { logger, entries } = capture()
  const middleware = requestLogging(logger)
  function rejectRequest(reason) {
    const { res } = startRequest(middleware, { method: "POST", route: { path: "/webhooks/clerk" } })
    requestLogContext(res).annotate({ reason })
    res.statusCode = 400
    res.emit("finish")
  }
  for (let index = 0; index < 13; index++) rejectRequest("bad_signature")
  for (let index = 0; index < 12; index++) rejectRequest("bad_internal_key")
  for (let index = 0; index < 11; index++) rejectRequest("malformed_headers")
  rejectRequest("invalid_payload")
  assert.equal(entries.length, 31)
  t.mock.timers.tick(59_999)
  assert.equal(entries.length, 31)
  t.mock.timers.tick(1)
  assert.deepEqual(entries.slice(31).map(({ record }) => [record.event, record.source_event, record.reason, record.suppressed_count]), [
    ["log.suppressed", "http.request", "bad_signature", 3],
    ["log.suppressed", "http.request", "bad_internal_key", 2],
    ["log.suppressed", "http.request", "malformed_headers", 1],
  ])
  rejectRequest("bad_signature")
  assert.equal(entries.at(-1).record.event, "http.request")
  t.mock.timers.tick(60_000)
  assert.equal(entries.filter(({ record }) => record.event === "log.suppressed").length, 3)
})
