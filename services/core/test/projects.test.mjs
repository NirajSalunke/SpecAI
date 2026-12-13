import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { test } from "node:test"
import { createApp } from "../dist/app.js"
import { readEnv } from "../dist/env.js"
import { createAuthClient, createProjectsRouter } from "../dist/projects.js"

const key = "c".repeat(32)
const authKey = "a".repeat(32)

async function listen(t, app) {
  const server = app.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => new Promise(resolve => server.close(resolve)))
  return "http://127.0.0.1:" + server.address().port
}

test("projects forward actions, validate input and enforce the authorized workspace", async t => {
  const calls = []
  const rows = []
  const workspaceId = randomUUID()
  const other = randomUUID()
  const hidden = randomUUID()
  const active = new Set([workspaceId, other])
  const repo = {
    list: async id => active.has(id) ? rows.filter(row => row.workspaceId === id).map(row => row.project) : [],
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
    return { status: 200, actor: { workspaceId: id, clerkUserId: "user_test" } }
  }
  const origin = await listen(t, createApp(key, undefined, undefined, createProjectsRouter(repo, authorize)))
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
  assert.deepEqual(calls.at(-1), ["Bearer member", "project:read"])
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
})

test("Auth client sends the bearer and dedicated key, handles denials and fails closed", async t => {
  const workspaceId = randomUUID()
  let response = () => Response.json({ allowed: true, actor: { workspaceId, clerkUserId: "user_test" } })
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.href, "http://127.0.0.1:3100/internal/authorize")
    assert.equal(options.headers.authorization, "Bearer fixture")
    assert.equal(options.headers["x-internal-key"], authKey)
    assert.equal(options.redirect, "error")
    assert.deepEqual(JSON.parse(options.body), { action: "project:read" })
    return response(options)
  })
  const client = createAuthClient("http://127.0.0.1:3100", authKey, 20)
  const authorize = () => client("Bearer fixture", "project:read")
  assert.deepEqual(await authorize(), { status: 200, actor: { workspaceId, clerkUserId: "user_test" } })
  response = () => Response.json({ code: "no_active_org" }, { status: 403 })
  assert.deepEqual(await authorize(), { status: 403, code: "no_active_org" })
  response = () => Response.json({ code: "invalid_token" }, { status: 401 })
  assert.equal((await authorize()).status, 401)
  response = () => new Response("Unauthorized", { status: 401 })
  assert.equal((await authorize()).status, 503)
  response = () => Response.json({ allowed: true, actor: { workspaceId: "malformed" } })
  assert.equal((await authorize()).status, 503)
  response = () => { throw new TypeError("unreachable") }
  assert.equal((await authorize()).status, 503)
  response = ({ signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true })
  })
  // AbortSignal's own timer is unref'ed, so keep the test process alive for this assertion.
  const keepAlive = setTimeout(() => {}, 1000)
  try { assert.equal((await authorize()).status, 503) } finally { clearTimeout(keepAlive) }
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
