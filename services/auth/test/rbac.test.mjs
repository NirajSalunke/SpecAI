import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { test } from "node:test"
import { createApp } from "../dist/app.js"
import { createRbacRouter } from "../dist/rbac.js"

test("RBAC Auth pins mirror membership, refreshes only writes, and requires the internal key", async t => {
  const workspaceId = randomUUID()
  const membershipId = randomUUID()
  const exact = "orgmem_original"
  let remote = exact
  let liveChecks = 0
  const calls = []
  const key = "x".repeat(40)
  let memberExists = true
  const verify = async (bearer, allowSpecaiProjectList) =>
    bearer === "Bearer valid" || (bearer === "Bearer extension" && allowSpecaiProjectList) ?
    { userId: "user_test", org: { id: "org_fixture", rol: "member" }, pending: false } : null
  const router = createRbacRouter({
    membership: async () => memberExists ? { workspaceId, membershipId, clerkMembershipId: exact } : null,
    read: async (...args) => { calls.push(args); return { owner: false } },
    mutate: async (...args) => { calls.push(args); return { saved: true } },
  }, verify, async () => {
    liveChecks++
    return remote && { membership: { clerkMembershipId: remote } }
  })
  const app = createApp("whsec_" + Buffer.alloc(32, 7).toString("base64"), key, () => {}, () => {},
    (_req, res) => res.sendStatus(404), undefined, router)
  const server = app.listen(0, "127.0.0.1")
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, "listening")
  const url = "http://127.0.0.1:" + server.address().port + "/internal/rbac"
  function request(path, method = "GET", body, internalKey = key, bearer = "Bearer valid") {
    return fetch(url + path, { method, body: body && JSON.stringify(body),
      headers: { authorization: bearer, "x-internal-key": internalKey, "content-type": "application/json" } })
  }
  assert.equal((await request("/actor/read", "POST", undefined, "wrong")).status, 401)
  const read = await request("/actor/read", "POST")
  assert.deepEqual((await read.json()).actor, { workspaceId, membershipId, clerkUserId: "user_test" })
  assert.equal(liveChecks, 0)
  const effective = await request("/workspaces/" + workspaceId + "/me/effective-permissions")
  assert.equal(effective.status, 200)
  assert.deepEqual(calls[0], [workspaceId, membershipId, "effective_permissions", membershipId])
  remote = "orgmem_rejoined"
  assert.equal((await request("/actor/write", "POST")).status, 403)
  assert.equal((await request("/workspaces/" + workspaceId + "/roles", "POST",
    { name: "Developer", permissions: ["project:read"] })).status, 403)
  assert.equal(calls.length, 1)
  remote = exact
  const created = await request("/workspaces/" + workspaceId + "/roles", "POST",
    { name: " Developer ", permissions: ["project:read"] })
  assert.equal(created.status, 201)
  assert.deepEqual(calls[1], [workspaceId, membershipId, "create_role", null, null,
    { name: "Developer", permissions: ["project:read"] }])
  assert.equal(liveChecks, 3)
  const extensionRequest = (path, action) => request(path, "POST", { action }, key, "Bearer extension")
  assert.equal((await extensionRequest("/actor/read", "project:read")).status, 401)
  assert.equal((await extensionRequest("/actor/write", "project:list")).status, 401)
  assert.equal((await extensionRequest("/actor/read", "project:list")).status, 200)
  memberExists = false
  const forbidden = await extensionRequest("/actor/read", "project:list")
  assert.equal(forbidden.status, 403)
  assert.deepEqual(await forbidden.json(), { code: "forbidden" })
})
