import assert from "node:assert/strict"
import { once } from "node:events"
import { test } from "node:test"
import { createLogger } from "@workspace/logger"
import { createApp } from "../dist/app.js"
import { readEnv } from "../dist/env.js"
import { createInboxStorageReader } from "../dist/project-inbox.js"
import { createProjectsRouter } from "../dist/projects.js"

const key = "c".repeat(32)
const workspaceId = "b5e619a6-e463-46df-b192-1464adb27a3d"
const membershipId = "43ac244a-7365-49ec-96ee-f219169d4e71"
const projectId = "33df844e-0332-4d33-9d2d-f220d3b005c1"
const emailId = "0422c720-bb15-4802-bcad-a31086cccff8"
const secondEmailId = "ed256c2d-295c-433a-b9e7-edd625362fd0"
const objectPath = `workspaces/${workspaceId}/projects/${projectId}/emails/${emailId}/attachments/0`

test("Core inbox authorizes each request and streams an authorized attachment only", async t => {
  const calls = []
  let permitted = true
  let wrongPath = false
  let storageStatus = 200
  const actor = { workspaceId, membershipId, clerkUserId: "user_fixture" }
  const row = { id: emailId, receivedAt: "2026-12-22T02:30:00.123456+00:00", subject: "Project update",
    from: ["alice@example.test"], attachmentCount: 1 }
  const scopeMatches = scope => permitted && scope.workspaceId === workspaceId &&
    scope.membershipId === membershipId && scope.projectId === projectId
  const repository = {
    async search(scope, query) {
      calls.push(["search", scope, query])
      return permitted ? [{ kind: "email", id: emailId, label: "Project update", projectId, projectName: "Alpha", detail: null }] : null
    },
    async list(scope, input) {
      calls.push(["list", scope, input])
      return scopeMatches(scope) ? input.before ? [{ ...row, id: secondEmailId }] : [row, { ...row, id: secondEmailId }] : null
    },
    async detail(scope, id) {
      return scopeMatches(scope) && id === emailId ? {
        id, text: null, attachments: [{ id: 0 }],
        htmlFallback: '<p>Yes &amp; <a href="javascript:void(0)">ready</a><img src="https://tracker.test/pixel"></p><script>noise</script>',
      } : null
    },
    async attachment(scope, id, part) {
      return scopeMatches(scope) && id === emailId && part === 0
        ? { object_path: wrongPath ? "mismatched" : objectPath, file_name: "résumé.pdf\r\n", byte_size: "7" } : undefined
    },
  }
  const download = async (path, signal) => {
    assert.ok(signal instanceof AbortSignal)
    calls.push(["storage", path])
    return new Response("fixture", { status: storageStatus, headers: { "Content-Type": "text/html" } })
  }
  const authorize = async (token, action) => {
    calls.push(["authorize", token, action])
    return token === "Bearer valid" ? { status: 200, actor } : { status: 401, code: "invalid_token" }
  }
  const logger = createLogger({ service: "core", sink() {} })
  const router = createProjectsRouter({}, authorize, { repository, download })
  const server = createApp(key, undefined, undefined, router, logger).listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => new Promise(resolve => server.close(resolve)))
  const origin = "http://127.0.0.1:" + server.address().port
  const list = `/projects/${projectId}/emails`
  const detail = list + "/" + emailId
  const path = detail + "/attachments/0/download"
  const request = (route, headers = {}) => fetch(origin + route, { headers: { "X-Internal-Key": key, Authorization: "Bearer valid", ...headers } })

  assert.equal((await request(list, { "X-Internal-Key": "wrong" })).status, 401)
  assert.deepEqual(calls, [])
  assert.equal((await request(list, { Authorization: "Bearer invalid" })).status, 401)
  assert.equal((await request(list + "?cursor=bad")).status, 400)
  assert.equal((await request(list + "?limit=51")).status, 400)
  assert.equal((await request(list + "?q=one&q=two")).status, 400)
  const page = await request(list + "?q=Alice&limit=1")
  assert.equal(page.headers.get("cache-control"), "private, no-store")
  const first = await page.json()
  assert.deepEqual(first.emails, [row])
  const next = await request(list + "?limit=1&cursor=" + first.nextCursor)
  assert.deepEqual(await next.json(), { emails: [{ ...row, id: secondEmailId }], nextCursor: null })
  assert.deepEqual(calls.filter(([operation]) => operation === "list").map(call => call[2]), [
    { search: "Alice", before: undefined, limit: 2 },
    { search: "", before: { id: emailId, receivedAt: row.receivedAt }, limit: 2 },
  ])
  assert.equal((await request(list.replace(projectId, workspaceId))).status, 404)
  assert.equal((await request(list + "/" + secondEmailId)).status, 404)
  assert.deepEqual(await (await request(detail)).json(), { email: { id: emailId, text: "Yes & ready", attachments: [{ id: 0 }] } })
  assert.equal((await request(path.replace("/0/", "/1/"))).status, 404)
  assert.equal((await request(path.replace("/0/", "/2147483648/"))).status, 404)
  permitted = false
  assert.equal((await request(list)).status, 404)
  assert.equal((await request(detail)).status, 404)
  assert.equal((await request(path)).status, 404)
  permitted = true
  wrongPath = true
  assert.equal((await request(path)).status, 503)
  assert.equal(calls.filter(([operation]) => operation === "storage").length, 0)
  wrongPath = false
  storageStatus = 404
  assert.equal((await request(path)).status, 503)
  storageStatus = 200

  const file = await request(path)
  assert.equal(file.status, 200)
  assert.equal(file.headers.get("content-type"), "application/octet-stream")
  assert.equal(file.headers.get("content-length"), "7")
  assert.equal(file.headers.get("x-content-type-options"), "nosniff")
  assert.equal(file.headers.get("cache-control"), "private, no-store")
  assert.match(file.headers.get("content-disposition"), /^attachment;.*filename\*=UTF-8''r%C3%A9sum%C3%A9\.pdf__/)
  assert.equal(await file.text(), "fixture")
  assert.ok(calls.filter(([operation]) => operation === "authorize").every(call => call[2] === "project:read"))
  assert.deepEqual(calls.filter(([operation]) => operation === "storage"), [["storage", objectPath], ["storage", objectPath]])

  const search = "/projects/search"
  assert.equal((await request(search + "?q=x")).status, 400)
  assert.equal((await request(search + "?q=update&workspaceId=" + projectId)).status, 400)
  assert.equal((await request(search + "?q=update&q=other")).status, 400)
  assert.equal((await request(search + "?q=update", { Authorization: "Bearer invalid" })).status, 401)
  assert.equal(calls.filter(([operation]) => operation === "search").length, 0)
  const found = await request(search + "?q=%20project%20%20update%20")
  assert.equal(found.status, 200)
  assert.equal(found.headers.get("cache-control"), "private, no-store")
  assert.equal((await found.json()).results[0].id, emailId)
  assert.deepEqual(calls.find(([operation]) => operation === "search"), ["search", { workspaceId, membershipId }, "project update"])
  permitted = false
  assert.equal((await request(search + "?q=update")).status, 403)
})

test("Core inbox Storage credentials are paired and sent only to the authenticated bucket endpoint", async () => {
  const env = {
    CHANGELOG_NAMESPACE: "dev", CORE_INTERNAL_API_KEY: key, AUTH_INTERNAL_API_KEY: key,
    AUTH_SERVICE_URL: "https://auth.example.test", DATABASE_URL: "postgres://localhost/db",
    CORE_INBOX_SUPABASE_URL: "https://storage.example.test", CORE_INBOX_SUPABASE_SECRET_KEY: "sb_secret_fixture",
  }
  assert.throws(() => readEnv({ ...env, CORE_INBOX_SUPABASE_SECRET_KEY: "" }), /CORE_INBOX_SUPABASE_SECRET_KEY/)
  assert.throws(() => readEnv({ ...env, CORE_INBOX_SUPABASE_URL: "https://storage.example.test/wrong" }), /CORE_INBOX_SUPABASE_URL/)
  const settings = readEnv(env)
  const signal = AbortSignal.timeout(1000)
  const reader = createInboxStorageReader(settings.CORE_INBOX_SUPABASE_URL, settings.CORE_INBOX_SUPABASE_SECRET_KEY,
    async (url, init) => {
      assert.equal(url.href, "https://storage.example.test/storage/v1/object/authenticated/inbound-email/" + objectPath)
      assert.equal(init.headers.apikey, "sb_secret_fixture")
      assert.equal(init.signal, signal)
      assert.equal(init.redirect, "error")
      return new Response("fixture")
    })
  assert.equal(await (await reader(objectPath, signal)).text(), "fixture")
})
