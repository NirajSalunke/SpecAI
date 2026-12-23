import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { test } from "node:test"
import express from "express"
import { createLogger } from "@workspace/logger"
import { requestLogging } from "@workspace/logger/express"
import { createApp } from "../dist/app.js"
import { readEnv } from "../dist/env.js"
import { createAuthClient, createProjectsRouter } from "../dist/projects.js"
import { createWorkspaceAccessRouter } from "../dist/workspace-access.js"

const key = "c".repeat(32)
const authKey = "a".repeat(32)

function capture(service = "core") {
  const logs = []
  return { logs, logger: createLogger({ service, sink: (_, line) => logs.push(JSON.parse(line)) }) }
}

async function listen(t, app) {
  const server = app.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => new Promise(resolve => server.close(resolve)))
  return "http://127.0.0.1:" + server.address().port
}

test("workspace access uses Core credentials at the web boundary and only relays RBAC routes", async t => {
  const calls = []
  const authApp = express()
  authApp.use(express.json())
  authApp.use((req, res) => {
    calls.push([req.method, req.path, req.get("x-internal-key"), req.get("authorization"), req.body])
    res.status(req.method === "POST" ? 201 : 200).json({ ok: true })
  })
  const authOrigin = await listen(t, authApp)
  const { logger } = capture()
  const origin = await listen(t, createApp(key, undefined, undefined, undefined, logger,
    createWorkspaceAccessRouter(authOrigin, authKey)))
  function request(path, { internalKey = key, token = "Bearer session", method = "GET", body } = {}) {
    return fetch(origin + "/workspace-access" + path, {
      method,
      headers: {
        "x-internal-key": internalKey,
        ...(token ? { authorization: token } : {}),
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body && JSON.stringify(body),
    })
  }

  const ownPermissions = "/me/effective-permissions"
  assert.equal((await request(ownPermissions, { internalKey: authKey })).status, 401)
  assert.equal((await request(ownPermissions, { token: null })).status, 401)
  assert.equal((await request("/actor/write", { method: "POST" })).status, 404)
  assert.equal((await request(ownPermissions, { method: "DELETE" })).status, 404)
  assert.deepEqual(calls, [])

  const own = await request(ownPermissions)
  assert.equal(own.status, 200)
  assert.equal(own.headers.get("cache-control"), "private, no-store")
  assert.deepEqual(await own.json(), { ok: true })
  const roles = "/workspaces/" + randomUUID() + "/roles"
  const body = { name: "Developer", permissions: ["project:read"] }
  const created = await request(roles, { method: "POST", body })
  assert.equal(created.status, 201)
  assert.deepEqual(await created.json(), { ok: true })
  assert.deepEqual(calls, [
    ["GET", "/internal/rbac" + ownPermissions, authKey, "Bearer session", undefined],
    ["POST", "/internal/rbac" + roles, authKey, "Bearer session", body],
  ])
})

test("projects forward actions, validate input and enforce the authorized workspace", async t => {
  const calls = []
  const rows = []
  const workspaceId = randomUUID()
  const membershipId = randomUUID()
  const other = randomUUID()
  const hidden = randomUUID()
  const active = new Set([workspaceId, other])
  let databaseFailure = false
  const { logger, logs } = capture()
  const repo = {
    list: async id => {
      if (databaseFailure) throw Object.assign(new Error("Private database text"), { name: "PostgresError", code: "08006" })
      return active.has(id) ? rows.filter(row => row.workspaceId === id).map(row => row.project) : []
    },
    get: async (id, projectId) => active.has(id)
      ? rows.find(row => row.workspaceId === id && row.project.id === projectId)?.project : undefined,
    create: async (id, user, input) => {
      if (!active.has(id)) return
      const project = { id: randomUUID(), ...input }
      rows.push({ workspaceId: id, actor: user, project })
      return project
    },
  }
  const authorize = async (bearer, action) => {
    calls.push([bearer, action])
    if (bearer === "Bearer outage") throw new Error("Auth unavailable")
    if (bearer === "Bearer member" && action === "project:create") return { status: 403, code: "forbidden" }
    const id = bearer === "Bearer other" ? other : bearer === "Bearer deleted" ? hidden : workspaceId
    return { status: 200, actor: { workspaceId: id, clerkUserId: "user_test", membershipId } }
  }
  const origin = await listen(t, createApp(key, undefined, undefined, createProjectsRouter(repo, authorize), logger))
  const request = (path = "", token = "admin", body, internalKey = key) => fetch(origin + "/projects" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "x-internal-key": internalKey, ...(token ? { authorization: "Bearer " + token } : {}),
      "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  assert.equal((await request("", "admin", undefined, "wrong")).status, 401)
  assert.equal((await request("/" + randomUUID(), "admin", undefined, "wrong")).status, 401)
  assert.equal((await request("", "admin", { name: "Test" }, "wrong")).status, 401)
  assert.equal((await request("", null)).status, 401)
  assert.deepEqual(calls, [])

  const created = await request("", "admin", { name: "  Release   plan ", description: "   Example   text  ",
    workspaceId: other, createdByClerkUserId: "user_other" })
  assert.equal(created.status, 201)
  const { project } = await created.json()
  assert.equal(created.headers.get("location"), "/projects/" + project.id)
  assert.equal(project.name, "Release plan")
  assert.equal(project.description, "Example text")
  assert.deepEqual(calls[0], ["Bearer admin", "project:create"])
  assert.deepEqual(rows[0], { workspaceId, actor: "user_test", project })

  assert.deepEqual(await (await request("", "member")).json(), { projects: [project] })
  assert.deepEqual(calls.at(-1), ["Bearer member", "project:list"])
  assert.deepEqual(await (await request("/" + project.id)).json(), { project })
  assert.deepEqual(await (await request("", "other")).json(), { projects: [] })
  assert.equal((await request("/" + project.id, "other")).status, 404)
  assert.equal((await request("/invalid-uuid")).status, 404)
  assert.equal((await request("", "member", { name: "Denied" })).status, 403)
  assert.equal((await request("", "deleted", { name: "Denied" })).status, 403)
  active.delete(workspaceId)
  assert.equal((await request("/" + project.id)).status, 404)
  assert.deepEqual(await (await request()).json(), { projects: [] })
  for (const invalid of [{ name: " " }, { name: "😀".repeat(81) }, { name: "Name", description: "x".repeat(281) }]) {
    assert.equal((await request("", "admin", invalid)).status, 400)
  }
  assert.equal(rows.length, 1)
  assert.equal((await request("", "outage")).status, 503)
  databaseFailure = true
  assert.equal((await request()).status, 503)

  const createLog = logs.find(({ status }) => status === 201)
  assert.equal(createLog.route, "/projects")
  assert.equal(createLog.workspace_id, workspaceId)
  assert.equal(createLog.project_id, project.id)
  assert.equal(createLog.request_id, created.headers.get("x-request-id"))
  assert.ok(logs.some(({ route, status, project_id }) => route === "/projects/:id" && status === 200 && project_id === project.id))
  assert.ok(logs.some(({ reason, status }) => reason === "bad_internal_key" && status === 401))
  assert.ok(logs.some(({ reason, status }) => reason === "malformed_headers" && status === 401))
  const failure = logs.at(-1)
  assert.deepEqual([failure.status, failure.reason, failure.dependency, failure.sqlstate],
    [503, "database_operation_failed", "supabase", "08006"])
  assert.doesNotMatch(JSON.stringify(logs), /Private database text|Example text|Release plan|user_test|user_other/)
})

test("project lifecycle routes use admin actions and the verified tenant and actor", async t => {
  const workspaceId = randomUUID()
  const membershipId = randomUUID()
  const projectId = randomUUID()
  const calls = []
  const repo = {
    rename: async (...args) => {
      calls.push(args)
      if (args[1] !== projectId) return undefined
      return { id: projectId, name: args[3], emailAddress: "renamed.workspace.code@ingest.spec-ai.runs-on.dev" }
    },
    archive: async (...args) => {
      calls.push(args)
      return args[1] === projectId
    },
  }
  const actions = []
  const { logger } = capture()
  const authorize = async (bearer, action) => {
    actions.push(action)
    if (bearer === "Bearer member") return { status: 403, code: "forbidden" }
    return { status: 200, actor: { workspaceId, clerkUserId: "user_admin", membershipId } }
  }
  const origin = await listen(t, createApp(key, undefined, undefined, createProjectsRouter(repo, authorize), logger))
  const requestId = randomUUID()
  const request = (method, path, token, body) => fetch(origin + "/projects/" + path, {
    method,
    headers: { "x-internal-key": key, authorization: "Bearer " + token, "x-request-id": requestId,
      "content-type": "application/json" },
    body: body && JSON.stringify(body),
  })

  assert.equal((await request("PATCH", projectId, "member", { name: "Denied" })).status, 403)
  assert.equal((await request("POST", projectId + "/archive", "member")).status, 403)
  assert.equal((await request("PATCH", projectId, "admin", { name: " " })).status, 400)
  assert.equal(calls.length, 0)
  assert.deepEqual(actions, ["project:rename", "project:archive", "project:rename"])
  const renamed = await request("PATCH", projectId, "admin", { name: "  New  name ", workspaceId: randomUUID() })
  assert.equal(renamed.status, 200)
  assert.equal((await renamed.json()).project.name, "New name")
  assert.deepEqual(calls[0], [workspaceId, projectId, "user_admin", "New name", requestId, membershipId])
  assert.equal((await request("POST", projectId + "/archive", "admin")).status, 204)
  assert.deepEqual(calls[1], [workspaceId, projectId, "user_admin", requestId, membershipId])
  assert.equal((await request("POST", randomUUID() + "/archive", "admin")).status, 404)
})

test("Auth client sends the bearer and dedicated key, handles denials and fails closed", async t => {
  const workspaceId = randomUUID()
  const membershipId = randomUUID()
  const requestId = randomUUID()
  const { logger, logs } = capture()
  let response = () => Response.json({ allowed: true, actor: { workspaceId, clerkUserId: "user_test", membershipId } })
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.href, "http://127.0.0.1:3100/internal/rbac/actor/read")
    assert.equal(options.headers.authorization, "Bearer fixture")
    assert.equal(options.headers["x-internal-key"], authKey)
    assert.equal(options.headers["x-request-id"], requestId)
    assert.equal(options.redirect, "error")
    assert.deepEqual(JSON.parse(options.body), { action: "project:read" })
    return response(options)
  })
  const client = createAuthClient("http://127.0.0.1:3100", authKey, 20, logger)
  const authorize = () => client("Bearer fixture", "project:read", requestId)
  assert.deepEqual(await authorize(), { status: 200, actor: { workspaceId, clerkUserId: "user_test", membershipId } })
  response = () => Response.json({ code: "no_active_org" }, { status: 403 })
  assert.deepEqual(await authorize(), { status: 403, code: "no_active_org" })
  response = () => Response.json({ code: "invalid_token" }, { status: 401 })
  assert.equal((await authorize()).status, 401)
  response = () => new Response("Unauthorized", { status: 401 })
  assert.equal((await authorize()).status, 503)
  response = () => Response.json({ allowed: true, actor: { workspaceId: "malformed" } })
  assert.equal((await authorize()).status, 503)
  response = () => Response.json({}, { status: 503 })
  assert.equal((await authorize()).status, 503)
  response = () => { throw new TypeError("private connection text", { cause: Object.assign(new Error(), { code: "ECONNRESET" }) }) }
  assert.equal((await authorize()).status, 503)
  response = ({ signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })
  })
  // AbortSignal's own timer is unref'ed, so keep the test process alive for this assertion.
  const keepAlive = setTimeout(() => {}, 1000)
  try { assert.equal((await authorize()).status, 503) } finally { clearTimeout(keepAlive) }
  assert.deepEqual(logs.map(({ status, reason }) => [status, reason]), [
    [200, undefined], [403, "no_active_org"], [401, "invalid_token"], [401, "invalid_response"],
    [200, "invalid_response"], [503, "unexpected_status"], [undefined, "network_error"], [undefined, "timeout"],
  ])
  assert.equal(logs.at(-2).error_code, "ECONNRESET")
  assert.ok(logs.every(log => log.event === "http.dependency" && log.request_id === requestId))
  assert.doesNotMatch(JSON.stringify(logs), /private connection|Bearer|user_test/)
})

test("concurrent project requests preserve their IDs through Core and the Auth boundary", async t => {
  const workspaceId = randomUUID()
  const membershipId = randomUUID()
  const core = capture()
  const auth = capture("auth")
  const authApp = express()
  authApp.use(requestLogging(auth.logger))
  authApp.post("/internal/rbac/actor/read", (_req, res) => res.json({
    allowed: true, actor: { workspaceId, clerkUserId: "user_fixture", membershipId },
  }))
  const authOrigin = await listen(t, authApp)
  const projects = createProjectsRouter({ list: async () => [] }, createAuthClient(authOrigin, authKey, undefined, core.logger))
  const origin = await listen(t, createApp(key, undefined, undefined, projects, core.logger))
  const ids = [randomUUID(), randomUUID()]
  const responses = await Promise.all(ids.map(id => fetch(origin + "/projects", {
    headers: { "x-internal-key": key, authorization: "Bearer fixture", "x-request-id": id },
  })))
  assert.deepEqual(responses.map(response => response.headers.get("x-request-id")), ids)
  assert.ok(responses.every(response => response.status === 200))
  assert.deepEqual(auth.logs.map(({ request_id }) => request_id).sort(), [...ids].sort())
  for (const id of ids) {
    assert.deepEqual(core.logs.filter(log => log.request_id === id).map(log => log.event), ["http.dependency", "http.request"])
  }
})

test("project authorization requires a pinned membership and selects the write identity endpoint", async t => {
  const workspaceId = randomUUID()
  const membershipId = randomUUID()
  const { logger } = capture()
  let member
  const calls = []
  t.mock.method(globalThis, "fetch", async url => {
    calls.push(url.pathname)
    return Response.json({ allowed: true, actor: { workspaceId, clerkUserId: "user_test", membershipId: member } })
  })
  const client = createAuthClient("http://127.0.0.1:3100", authKey, undefined, logger)
  assert.equal((await client("Bearer fixture", "project:read")).status, 503)
  member = membershipId
  assert.deepEqual(await client("Bearer fixture", "project:rename"), {
    status: 200, actor: { workspaceId, clerkUserId: "user_test", membershipId },
  })
  assert.deepEqual(calls, ["/internal/rbac/actor/read", "/internal/rbac/actor/write"])
})

test("Core accepts a database without GitHub and validates the projects configuration", () => {
  const env = { CHANGELOG_NAMESPACE: "dev", CORE_INTERNAL_API_KEY: key, DATABASE_URL: "postgres://localhost/test" }
  assert.equal(readEnv(env).GITHUB_REPO_ID, undefined)
  const projects = { ...env, AUTH_SERVICE_URL: "http://127.0.0.1:3100", AUTH_INTERNAL_API_KEY: authKey }
  assert.doesNotThrow(() => readEnv(projects))
  assert.throws(() => readEnv({ ...projects, DATABASE_URL: undefined }), /DATABASE_URL/)
  assert.throws(() => readEnv({ ...projects, AUTH_INTERNAL_API_KEY: "" }), /AUTH_INTERNAL_API_KEY/)
  assert.throws(() => readEnv({ ...projects, AUTH_SERVICE_URL: "http://auth.example.test" }), /AUTH_SERVICE_URL/)
})
