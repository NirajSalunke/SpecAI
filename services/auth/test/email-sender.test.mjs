import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import test from "node:test"
import { createApp } from "../dist/app.js"
import { emailSenderHandler, lookupVerifiedSender } from "../dist/email-sender.js"

test("email sender resolution requires a verified address and the exact live Clerk membership", async t => {
  const workspaceId = randomUUID()
  const membershipId = randomUUID()
  const clerkMembershipId = "orgmem_fixture"
  const key = "i".repeat(32)
  const sender = "sender@example.com"
  let verification = "verified"
  let live = clerkMembershipId
  let clerkStatus = 200
  let clerkCalls = 0
  const find = lookupVerifiedSender("test", async url => {
    clerkCalls++
    assert.equal(url.searchParams.get("email_address"), sender)
    return Response.json([{
      id: "user_sender", email_addresses: [{ email_address: sender, verification: { status: verification } }],
    }], { status: clerkStatus })
  })
  const handler = emailSenderHandler({
    clerkOrganization: async id => id === workspaceId ? "org_fixture" : undefined,
    membership: async (org, user) => {
      assert.equal(org, "org_fixture")
      assert.equal(user, "user_sender")
      return { workspaceId, membershipId, clerkMembershipId }
    },
  }, find, async () => live ? { membership: { clerkMembershipId: live } } : null)
  const app = createApp(`whsec_${Buffer.alloc(32).toString("base64")}`, key,
    async () => {}, async () => {}, (_req, res) => res.sendStatus(404), undefined, undefined, handler)
  const server = app.listen(0, "127.0.0.1")
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, "listening")
  const send = (secret = key, workspace = workspaceId) => fetch(
    `http://127.0.0.1:${server.address().port}/internal/email-sender`, {
      method: "POST", headers: { "x-internal-key": secret, "content-type": "application/json" },
      body: JSON.stringify({ workspaceId: workspace, sender }),
    })

  assert.equal((await send("wrong")).status, 401)
  assert.equal((await send(key, randomUUID())).status, 403)
  assert.equal(clerkCalls, 0)
  assert.deepEqual(await (await send()).json(), { membershipId })
  live = null
  assert.equal((await send()).status, 403)
  live = "orgmem_rejoined"
  assert.equal((await send()).status, 403)
  live = clerkMembershipId
  verification = "unverified"
  assert.equal((await send()).status, 403)
  clerkStatus = 503
  assert.equal((await send()).status, 503)
})
