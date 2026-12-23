import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import test from "node:test"
import * as loggerPackage from "@workspace/logger"
import ts from "typescript"

const require = createRequire(import.meta.url)
const root = new URL("../", import.meta.url)
const coreKey = "fixture-" + "k".repeat(32)
const testToken = "synthetic-session-token"

function fixture({ env = {}, getAuth, authenticateRequest, fetch, headers, cache } = {}) {
  const logs = []
  const modules = new Map()
  const settings = { VERCEL: "1", VERCEL_ENV: "preview", CORE_BASE_URL: "https://core.example.test", CORE_INTERNAL_API_KEY: coreKey, ...env }
  const imports = {
    "server-only": {},
    "@workspace/logger": { ...loggerPackage, createLogger: options => loggerPackage.createLogger({
      ...options, sink: (_, line) => logs.push(JSON.parse(line)),
    }) },
    "@clerk/nextjs/server": { auth: getAuth ?? (async () => ({
      userId: "user_fixture", orgId: "org_fixture", getToken: async () => testToken,
    })), clerkClient: async () => ({ authenticateRequest }) },
    "next/headers": { headers: headers ?? (async () => new Headers({ "x-vercel-id": "iad1::test-12345" })) },
    "next/cache": { unstable_cache: cache ?? (() => assert.fail("unexpected cache call")) },
    react: { cache: fn => fn },
  }
  function load(relativePath) {
    const url = new URL(relativePath, root)
    if (modules.has(url.href)) return modules.get(url.href)
    const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    })
    const exports = {}
    const resolve = id => {
      if (Object.hasOwn(imports, id)) return imports[id]
      if (id.startsWith("@/")) return load(id.slice(2) + ".ts")
      if (id.startsWith(".")) return load(new URL(id + ".ts", url))
      return require(id)
    }
    new Function("require", "exports", "process", "fetch", outputText)(
      resolve, exports, { env: settings }, fetch ?? (() => assert.fail("unexpected fetch")),
    )
    modules.set(url.href, exports)
    return exports
  }
  return { load, logs }
}

test("extension project listing uses only the verified bearer and scopes the response", async () => {
  const origin = "chrome-extension://cpkkobiohemijeadfmkpjclnhfaehhob"
  const id = crypto.randomUUID()
  let orgId = "org_token"
  let azp = origin
  let coreStatus = 200
  let coreCalls = 0
  const { load } = fixture({
    getAuth: () => assert.fail("web cookie auth must not be used"),
    authenticateRequest: async (request, options) => {
      assert.equal(request.headers.get("cookie"), null)
      assert.equal(request.headers.get("authorization"), "Bearer fixture")
      assert.deepEqual(options.authorizedParties, [origin])
      return { toAuth: () => ({ userId: "user_fixture", orgId, sessionClaims: { azp } }) }
    },
    fetch: async (url, options) => {
      coreCalls++
      assert.equal(url.pathname, "/projects")
      assert.equal(url.search, "")
      assert.equal(options.headers.Authorization, "Bearer fixture")
      if (coreStatus !== 200) return Response.json({ code: "forbidden" }, { status: coreStatus })
      return Response.json({ projects: [{ id, name: "Permitted", description: "Hidden",
        createdAt: "2026-12-21T00:00:00Z", updatedAt: "2026-12-21T00:00:00Z" }] })
    },
  })
  const { GET } = load("app/api/extension/v1/projects/route.ts")
  const url = "https://web.example.test/api/extension/v1/projects?organizationId=org_ignored"
  const call = () => GET(new Request(url, { headers: { authorization: "Bearer fixture", cookie: "session=ignored" } }))
  assert.equal((await GET(new Request(url))).status, 401)
  azp = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  assert.equal((await call()).status, 401)
  azp = origin
  orgId = "org_token"
  const success = await call()
  assert.equal(success.headers.get("Cache-Control"), "private, no-store")
  assert.deepEqual(await success.json(), { organizationId: "org_token", projects: [{ id, name: "Permitted" }] })
  orgId = null
  assert.deepEqual(await (await call()).json(), { code: "no_active_org" })
  assert.equal(coreCalls, 1)
  orgId = "org_nonmember"
  coreStatus = 403
  const denied = await call()
  assert.equal(denied.status, 403)
  assert.deepEqual(await denied.json(), { code: "forbidden" })
  coreStatus = 503
  const unavailable = await call()
  assert.equal(unavailable.status, 503)
  assert.deepEqual(await unavailable.json(), { code: "unavailable" })
})

test("Projects forwards one request ID and logs only safe metadata", async () => {
  const project = { id: crypto.randomUUID(), name: "Private project title", description: null,
    createdAt: "2026-12-21T00:00:00Z", updatedAt: "2026-12-21T00:00:00Z" }
  let forwardedId
  const { load, logs } = fixture({ fetch: async (url, options) => {
    assert.equal(url.pathname, "/projects")
    assert.equal(options.method, "POST")
    assert.equal(options.cache, "no-store")
    assert.equal(options.redirect, "error")
    assert.equal(options.signal.aborted, false)
    const headers = new Headers(options.headers)
    assert.equal(headers.get("Authorization") === `Bearer ${testToken}`, true)
    assert.equal(headers.get("X-Internal-Key") === coreKey, true)
    assert.equal(headers.get("x-vercel-id"), null)
    forwardedId = headers.get("X-Request-Id")
    return Response.json({ project }, { status: 201 })
  } })
  const { saveProject } = load("app/workspace/projects-check.ts")
  assert.deepEqual(await saveProject({ name: project.name, description: null }), { project })
  assert.equal(logs.length, 1)
  assert.match(forwardedId, /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/)
  const log = logs[0]
  assert.deepEqual([log.event, log.operation, log.method, log.route, log.status, log.outcome],
    ["http.dependency", "projects.create", "POST", "/projects", 201, "succeeded"])
  assert.deepEqual([log.request_id, log.platform_request_id, log.project_id, log.environment],
    [forwardedId, "iad1::test-12345", project.id, "preview"])
  const serialized = JSON.stringify(logs)
  assert.equal([testToken, coreKey, "user_fixture", "org_fixture", project.name].some(value => serialized.includes(value)), false)
})

test("Projects reports preflight failures and preserves user-facing results", async () => {
  for (const [config, status, reason] of [
    [{ env: { CORE_BASE_URL: "" } }, 503, "core_not_configured"],
    [{ env: { CORE_BASE_URL: "https://core.example.test/projects" } }, 503, "invalid_core_config"],
    [{ getAuth: async () => ({ userId: "user_fixture", orgId: null }) }, 403, "no_active_workspace"],
    [{ getAuth: async () => ({ userId: "user_fixture", orgId: "org_fixture", getToken: async () => null }) }, 401, "missing_session_token"],
  ]) {
    const { load, logs } = fixture(config)
    assert.equal((await load("app/workspace/projects-check.ts").listProjects()).kind, "error")
    assert.equal(logs.length, 1)
    assert.deepEqual([logs[0].status, logs[0].reason], [status, reason])
  }
})

test("Projects distinguishes invalid JSON, wrong response shapes, upstream failure and timeouts", async () => {
  const projectId = crypto.randomUUID()
  for (const [fetch, reason] of [
    [async () => new Response("private upstream text"), "invalid_json"],
    [async () => Response.json({ project: { name: "private text" } }), "invalid_response"],
    [async () => Response.json({}, { status: 503 }), "upstream_status"],
    [async () => { throw new DOMException("private timeout string", "TimeoutError") }, "timeout"],
  ]) {
    const { load, logs } = fixture({ fetch, headers: async () => new Headers({ "x-vercel-id": "unsafe/id" }) })
    assert.equal((await load("app/workspace/projects-check.ts").getProject(projectId)).kind, "error")
    assert.equal(logs.length, 1)
    assert.equal(logs[0].reason, reason)
    assert.equal(logs[0].route, "/projects/:id")
    assert.equal(logs[0].platform_request_id, undefined)
    assert.equal(JSON.stringify(logs).includes(projectId), false)
    assert.doesNotMatch(JSON.stringify(logs), /private/)
  }
})

test("Projects still reaches Core when platform request metadata is unavailable", async () => {
  const { load, logs } = fixture({
    headers: () => { throw new Error("no request headers") },
    fetch: async () => Response.json({ projects: [] }),
  })
  assert.deepEqual(await load("app/workspace/projects-check.ts").listProjects(), { kind: "ok", projects: [] })
  assert.equal(logs[0].platform_request_id, undefined)
  assert.equal(logs[0].status, 200)
})

test("Recent project emails use a bounded private Core request and never log inbox data", async () => {
  const project = crypto.randomUUID()
  const email = { id: crypto.randomUUID(), subject: "Private subject", from: ["private@example.test"],
    receivedAt: "2026-12-21T00:00:00Z", attachmentCount: 2 }
  let response = Response.json({ emails: [{ ...email, text: "Private body" }], nextCursor: null })
  const { load, logs } = fixture({ fetch: async (url, options) => {
    assert.equal(url.pathname, `/projects/${project}/emails`)
    assert.equal(url.searchParams.get("limit"), "5")
    assert.equal(options.cache, "no-store")
    assert.equal(options.headers.Authorization, `Bearer ${testToken}`)
    return response
  } })
  const { getRecentProjectEmails } = load("app/workspace/projects-check.ts")
  assert.deepEqual(await getRecentProjectEmails(project), { kind: "ok", emails: [email] })
  response = Response.json({ code: "not_found" }, { status: 404 })
  assert.deepEqual(await getRecentProjectEmails(project), { kind: "hidden" })
  response = Response.json({ emails: [{ ...email, receivedAt: "bad" }], nextCursor: null })
  assert.deepEqual(await getRecentProjectEmails(project), { kind: "error" })
  assert.ok(logs.every(log => log.route === "/projects/:id/emails"))
  assert.doesNotMatch(JSON.stringify(logs), /Private|private@example\.test/)
})

test("inbox search and detail are requested in the selected project, and downloads stream without parsing", async () => {
  const projectId = crypto.randomUUID()
  const emailId = crypto.randomUUID()
  const paths = []
  const email = { id: emailId, subject: "Subject", from: [], to: [], cc: null, receivedAt: "2026-12-21T00:00:00Z",
    text: "<script>Plain text</script>", attachments: [{ id: 0, contentType: "text/html", fileName: "x.html", byteSize: 7 }] }
  let response = Response.json({ emails: [], nextCursor: "b2xkZXI" })
  const { load, logs } = fixture({ fetch: async (url, options) => {
    paths.push(url.pathname + url.search)
    assert.equal(options.cache, "no-store")
    assert.equal(options.redirect, "error")
    assert.equal(new Headers(options.headers).get("X-Internal-Key"), coreKey)
    return response
  } })
  const client = load("app/workspace/projects-check.ts")
  const list = "/projects/" + projectId + "/emails"
  assert.deepEqual(await client.listProjectEmails(projectId, { q: "one & two", cursor: "bmV4dA" }),
    { kind: "ok", emails: [], nextCursor: "b2xkZXI" })
  response = Response.json({ email: { ...email, id: crypto.randomUUID() } })
  assert.equal((await client.getProjectEmail(projectId, emailId)).kind, "error")
  response = Response.json({ email })
  assert.deepEqual(await client.getProjectEmail(projectId, emailId), { kind: "ok", email })
  response = new Response("fixture", { headers: { "Content-Disposition": 'attachment; filename="x.html"' } })
  const downloaded = await client.downloadProjectAttachment(projectId, emailId, "0", new AbortController().signal)
  assert.equal(await downloaded.download.text(), "fixture")
  assert.deepEqual(paths, [
    list + "?limit=25&q=one+%26+two&cursor=bmV4dA", list + "/" + emailId, list + "/" + emailId,
    list + "/" + emailId + "/attachments/0/download",
  ])
  assert.equal((await client.downloadProjectAttachment(projectId, emailId, "0/../1", new AbortController().signal)).status, 404)
  assert.equal(paths.length, 4)
  assert.doesNotMatch(JSON.stringify(logs), /Plain text|one & two|x\.html/)
})

test("Changelog logging preserves existing cache inputs and outbound request options", async () => {
  let calls = 0
  const cacheKeys = []
  const cached = new Map()
  const page = { items: [], hasMore: false, nextCursor: null, facets: { types: [], scopes: [], authors: [] },
    revision: "1", freshness: "fresh", asOf: new Date().toISOString() }
  const { load, logs } = fixture({
    headers: async () => assert.fail("Changelog logging must not read request headers"),
    cache: (read, key, options) => async () => {
      assert.deepEqual(options, { tags: ["changelog"], revalidate: 300 })
      cacheKeys.push(key)
      const id = JSON.stringify(key)
      if (!cached.has(id)) cached.set(id, await read())
      return cached.get(id)
    },
    fetch: async (url, options) => {
      calls++
      assert.equal(url.pathname, "/changelog")
      assert.deepEqual(Object.keys(options.headers).sort(), ["Accept", "X-Internal-Key"])
      assert.equal(options.cache, "no-store")
      assert.equal(options.redirect, "error")
      return url.searchParams.has("q") ? new Response("private fixture", { status: 429 }) : Response.json(page)
    },
  })
  const { readChangelog } = load("app/changelog/core.ts")
  assert.deepEqual(await readChangelog({ type: "fix" }), { kind: "page", page })
  assert.deepEqual(await readChangelog({ type: "fix" }), { kind: "page", page })
  assert.deepEqual(await readChangelog({ q: "private search term" }), { kind: "rate-limited" })
  assert.equal(calls, 2)
  assert.deepEqual(cacheKeys[0], cacheKeys[1])
  assert.deepEqual(cacheKeys[0].map((key, index) => index === 2 ? key.length : key),
    ["changelog-v1", "https://core.example.test", 64, "type=fix"])
  assert.deepEqual(logs.map(({ operation, route, status }) => [operation, route, status]),
    [["changelog.read", "/changelog", 200], ["changelog.read", "/changelog", 429]])
  assert.equal(JSON.stringify(logs).includes(coreKey), false)
  assert.doesNotMatch(JSON.stringify(logs), /private|\?/)
})
