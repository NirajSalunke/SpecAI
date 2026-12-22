import assert from "node:assert/strict"
import { once } from "node:events"
import { test } from "node:test"
import { Webhook } from "svix"
import { createApp } from "../dist/app.js"
import { createResendCapture } from "../dist/resend.js"

const secret = `whsec_${Buffer.alloc(32, 7).toString("base64")}`
const emailId = "4ef9a417-02e9-4d39-ad75-9611e0fcc33c"
const partId = "2a0c9ce0-3112-4728-976e-47ddcd16a318"
const recipient = "roadmap.alpha.0123456789abcdef@inbox-specai.runs-on.dev"
const otherProject = "notes.beta.0123456789abcdef@inbox-specai.runs-on.dev"
const objectPrefix = "workspaces/alpha/projects/roadmap/emails/receipt"
const original = Buffer.from("Subject: Phase 4\r\n\r\nEmail body\r\n")
const attachment = Buffer.from([0, 42, 255])

test("signed Resend capture retries uploads and links the exact project and attachment bytes once", async t => {
  const stored = new Map()
  let claimCount = 0
  let completion
  let failAttachment = true
  let dmarc = "pass"
  let allowed = true
  const membershipId = "99487a02-313a-42b6-bf97-b443ac681e20"
  const capture = createResendCapture({
    async resolveAlias(address) {
      return address === recipient ? { workspaceId: "alpha" } : undefined
    },
    async claim(address, provider, id, membership) {
      claimCount++
      assert.equal(provider, "resend")
      assert.equal(id, emailId)
      assert.equal(membership, membershipId)
      if (address !== recipient) return undefined
      return { emailId: "receipt", objectPrefix, status: completion ? "complete" : "processing" }
    },
    async complete(address, id, membership, metadata, parts) {
      assert.equal(address, recipient)
      assert.equal(id, "receipt")
      assert.equal(membership, membershipId)
      assert.deepEqual(stored.get(`${objectPrefix}/original.eml`), original)
      assert.deepEqual(stored.get(`${objectPrefix}/attachments/0`), attachment)
      completion = { metadata, parts }
      return true
    },
  }, { apiKey: "resend-fixture", storageUrl: "https://storage.example", storageKey: "sb_secret_fixture" },
  async (workspaceId, sender) => {
    assert.equal(workspaceId, "alpha")
    assert.equal(sender, "sender@example.org")
    return allowed ? membershipId : undefined
  },
  async (input, options) => {
    const url = new URL(input)
    if (url.origin === "https://api.resend.com") {
      assert.equal(options.headers.Authorization, "Bearer resend-fixture")
      if (url.pathname.endsWith("/attachments")) return Response.json({ has_more: false, data: [{
        id: partId, filename: "evidence.bin", size: attachment.length, content_type: "application/x-fixture",
        download_url: "https://downloads.example/part",
      }] })
      assert.equal(url.pathname, `/emails/receiving/${emailId}`)
      return Response.json({ id: emailId, from: "sender@example.org", to: [recipient], subject: "Phase 4",
        text: "Email body", html: "<p>Email body</p>", headers: { to: otherProject, "authentication-results": "dmarc=pass" },
        authentication: dmarc ? { dmarc } : null,
        raw: { download_url: "https://downloads.example/original" }, attachments: [{ id: partId }] })
    }
    if (url.origin === "https://downloads.example") {
      assert.equal(options.headers, undefined)
      return new Response(url.pathname === "/original" ? original : attachment)
    }
    assert.equal(url.origin, "https://storage.example")
    assert.equal(options.headers.apikey, "sb_secret_fixture")
    assert.equal(options.headers.Authorization, undefined)
    assert.equal(options.headers["x-upsert"], "true")
    if (url.pathname.endsWith("/attachments/0") && failAttachment) return new Response(null, { status: 500 })
    stored.set(url.pathname.replace("/storage/v1/object/inbound-email/", ""), Buffer.from(await options.body.arrayBuffer()))
    return new Response(null, { status: 200 })
  })

  const server = createApp(undefined, { signingSecret: secret, capture }).listen(0, "127.0.0.1")
  t.after(() => new Promise(resolve => server.close(resolve)))
  await once(server, "listening")
  const signer = new Webhook(secret)
  async function deliver(to, valid = true) {
    const body = JSON.stringify({ type: "email.received", data: { email_id: emailId, to } })
    const now = new Date()
    const id = `msg_fixture_${claimCount}`
    return fetch(`http://127.0.0.1:${server.address().port}/webhooks/resend`, {
      method: "POST", body,
      headers: { "content-type": "application/json", "svix-id": id,
        "svix-timestamp": String(Math.floor(now.getTime() / 1000)),
        "svix-signature": signer.sign(id, now, valid ? body : `${body} `) },
    })
  }

  assert.equal((await deliver([recipient], false)).status, 400)
  assert.equal((await deliver([recipient, otherProject])).status, 200)
  assert.equal(claimCount, 0)
  assert.equal((await deliver([otherProject])).status, 200)
  dmarc = "fail"
  assert.equal((await deliver([recipient])).status, 200)
  dmarc = null
  assert.equal((await deliver([recipient])).status, 200)
  dmarc = "pass"
  allowed = false
  assert.equal((await deliver([recipient])).status, 200)
  assert.equal(claimCount, 0)
  assert.equal(stored.size, 0)
  allowed = true
  assert.equal((await deliver([recipient])).status, 503)
  assert.equal(completion, undefined)
  failAttachment = false
  assert.equal((await deliver([recipient])).status, 200)
  assert.equal(completion.metadata.subject, "Phase 4")
  assert.equal(completion.metadata.text, "Email body")
  assert.deepEqual(completion.parts, [{ partIndex: 0, fileName: "evidence.bin",
    contentType: "application/x-fixture", byteSize: 3, contentId: undefined, disposition: undefined }])
  const captured = completion
  assert.equal((await deliver([recipient])).status, 200)
  assert.equal(completion, captured)
  assert.equal(stored.size, 2)
})
