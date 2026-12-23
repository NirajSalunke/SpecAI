import assert from "node:assert/strict"
import { generateKeyPairSync, randomBytes, sign } from "node:crypto"
import { once } from "node:events"
import test from "node:test"
import { createLogger } from "@workspace/logger"
import { createApp } from "../dist/app.js"
import { authorizeHandler, lookupMembership, sessionVerifier } from "../dist/authorize.js"
import { readEnv } from "../dist/env.js"

const keys = generateKeyPairSync("rsa", { modulusLength: 2048 })
const party = "https://example.test"
const issuer = "https://clerk.example.test"
const settings = {
  jwtKey: keys.publicKey.export({ type: "spki", format: "pem" }),
  secretKey: "sk_test_fixture",
  publishableKey: "pk_test_" + Buffer.from("clerk.example.test$").toString("base64"),
  authorizedParties: [party],
}
const key = randomBytes(32).toString("hex")
function token(role, overrides) {
  const now = Math.floor(Date.now() / 1000)
  const claims = { v: 2, sub: "user_test_actor", sid: "sess_test_actor", iss: issuer, azp: party,
    iat: now, nbf: now - 10, exp: now + 120, o: { id: "org_test_actor", rol: role, slg: "fixture" }, ...overrides }
  const parts = [{ alg: "RS256", typ: "JWT", kid: "fixture", cat: "cl_B7d4PD111AAA" }, claims]
    .map(value => Buffer.from(JSON.stringify(value)).toString("base64url")).join(".")
  return parts + "." + sign("RSA-SHA256", Buffer.from(parts), keys.privateKey).toString("base64url")
}

test("only the configured SpecAI origin is admitted for the project list", async () => {
  const origin = "chrome-extension://cpkkobiohemijeadfmkpjclnhfaehhob"
  const other = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  const verify = sessionVerifier({ ...settings, authorizedParties: [party, origin] })
  const bearer = value => "Bearer " + token("member", { azp: value })
  assert.equal((await verify(bearer(origin), true))?.org?.id, "org_test_actor")
  assert.equal(await verify(bearer(origin)), null)
  assert.equal(await verify(bearer(other), true), null)
  assert.equal(await verify("Bearer " + token("member", { azp: undefined }), true), null)
  assert.equal(await sessionVerifier(settings)(bearer(origin), true), null)
})

test("authorization through the internal guard and real offline Clerk verifier", async t => {
  const workspaceId = "12345678-abcd-4678-9abc-0123456789ab"
  const mirror = { role: "admin", id: workspaceId }
  const logs = []
  const logger = createLogger({ service: "auth", sink: (_, line) => logs.push(JSON.parse(line)) })
  let lookups = 0
  let outage = false
  const handler = authorizeHandler(sessionVerifier(settings), async (orgId, userId) => {
    lookups++
    assert.equal(orgId, "org_test_actor")
    assert.equal(userId, "user_test_actor")
    if (outage) throw Object.assign(new Error("private lookup data"), { code: "ETIMEDOUT" })
    return mirror.id
  })
  const unexpected = () => assert.fail("unexpected sync")
  const app = createApp("whsec_" + randomBytes(32).toString("base64"), key, unexpected, unexpected, handler, logger)
  const server = app.listen(0, "127.0.0.1")
  await once(server, "listening")
  t.after(() => new Promise(resolve => server.close(resolve)))
  const requestId = "a0e48851-566b-42c5-8ca6-de092ea814c9"
  const post = (jwt, action = "project:create", internalKey = key) => fetch(
    "http://127.0.0.1:" + server.address().port + "/internal/authorize", {
      method: "POST", headers: { "content-type": "application/json", "X-Internal-Key": internalKey,
        authorization: "Bearer " + jwt, "X-Request-Id": requestId }, body: JSON.stringify({ action, org: "org_other", role: "org:admin" }),
    })
  const member = token("member")
  const admin = token("admin")
  assert.equal((await post(admin, "project:create", "wrong")).status, 401)
  assert.equal((await post("malformed bearer")).status, 401)
  assert.equal((await post(token("admin", { exp: 100 }))).status, 401)
  assert.equal((await post(token("admin", { azp: "https://other.test" }))).status, 401)
  for (const jwt of [token("admin", { sts: "pending" }), token("admin", { o: undefined })]) {
    const response = await post(jwt)
    assert.equal(response.status, 403)
    assert.equal((await response.json()).code, "no_active_org")
  }
  assert.equal((await post(member)).status, 403)
  assert.equal((await post(admin, "project:delete")).status, 403)
  assert.equal((await post(token("unknown"), "project:read")).status, 403)
  assert.equal(lookups, 0)
  assert.equal((await post(member, "project:read")).status, 200)
  mirror.role = "member"
  const allowed = await post(admin)
  assert.equal(allowed.status, 200)
  assert.deepEqual(await allowed.json(), { allowed: true, actor: { clerkUserId: "user_test_actor",
    clerkOrgId: "org_test_actor", workspaceId: mirror.id, role: "admin" } })
  mirror.id = undefined
  assert.equal((await post(admin)).status, 403)
  outage = true
  assert.equal((await post(admin)).status, 503)
  assert.equal(allowed.headers.get("x-request-id"), requestId)
  assert.deepEqual(logs.map(({ reason }) => reason), ["bad_internal_key", "malformed_headers", "invalid_session",
    "invalid_session", "no_active_org", "no_active_org", "forbidden", "forbidden", "forbidden",
    undefined, undefined, "workspace_unavailable", "workspace_lookup_failed"])
  assert.equal(logs.find(({ outcome }) => outcome === "allowed").workspace_id, workspaceId)
  assert.equal(logs.at(-1).error_code, "ETIMEDOUT")
  assert.equal(logs.at(-1).status, 503)
  const output = JSON.stringify(logs)
  assert.doesNotMatch(output, /user_test_actor|org_test_actor|org_other|private lookup data/)

  outage = false
  mirror.id = workspaceId
  for (const action of ["project:rename", "project:archive"]) {
    assert.equal((await post(member, action)).status, 403)
    assert.equal((await post(admin, action)).status, 200)
  }
  assert.equal(output.includes(admin) || output.includes(key), false)
})

test("cold lookup maps the caller's membership and bounds Clerk outages", async t => {
  const org = { id: "org_test_lookup", name: "Workspace", updated_at: 100 }
  const member = { id: "test_membership", organization: org, role: "org:admin", updated_at: 101,
    public_user_data: { user_id: "user_test_lookup" } }
  let response
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url.pathname, "/v1/organizations/org_test_lookup/memberships")
    assert.equal(url.searchParams.get("user_id"), "user_test_lookup")
    assert.ok(options.signal instanceof AbortSignal)
    return response
  })
  const lookup = () => lookupMembership(settings.secretKey, org.id, "user_test_lookup")
  response = Response.json({ data: [member] })
  const snapshot = await lookup()
  assert.equal(snapshot.membership.role, "admin")
  assert.equal(+snapshot.membership.clerkUpdatedAt, 101)
  response = Response.json({ data: [] })
  assert.equal(await lookup(), null)
  response = Response.json({}, { status: 503 })
  await assert.rejects(lookup)
  response = Response.json({ data: [{ ...member, public_user_data: { user_id: "user_other" } }] })
  await assert.rejects(lookup)
})

test("Auth validates exact authorized parties and the PEM before listening", () => {
  const env = { DATABASE_URL: "postgres://localhost/test", INTERNAL_API_KEY: key,
    CLERK_WEBHOOK_SIGNING_SECRET: "whsec_Zml4dHVyZQ==", CLERK_SECRET_KEY: settings.secretKey,
    CLERK_PUBLISHABLE_KEY: settings.publishableKey, CLERK_JWT_KEY: settings.jwtKey.replaceAll("\n", "\\n"),
    CLERK_AUTHORIZED_PARTIES: party + ",http://localhost:3000" }
  assert.equal(readEnv(env).authorizedParties.length, 2)
  const extension = "chrome-extension://cpkkobiohemijeadfmkpjclnhfaehhob"
  assert.deepEqual(readEnv({ ...env, CLERK_AUTHORIZED_PARTIES: party + "," + extension }).authorizedParties,
    [party, extension])
  assert.deepEqual(readEnv({ ...env, LOG_ENV: "development", LOG_LEVEL: "warn" }).logging, {
    environment: "development", format: "text", level: "warn",
  })
  for (const value of [undefined, "", " , , "]) {
    assert.throws(() => readEnv({ ...env, CLERK_AUTHORIZED_PARTIES: value }), /CLERK_AUTHORIZED_PARTIES is required/)
  }
  assert.deepEqual(readEnv({ ...env, CLERK_AUTHORIZED_PARTIES: ` ${party}, ,http://localhost:3000, ` }).authorizedParties,
    [party, "http://localhost:3000"])
  assert.throws(() => readEnv({ ...env, CLERK_AUTHORIZED_PARTIES: party + ",https://*.example.test" }), /CLERK_AUTHORIZED_PARTIES entry 2/)
  for (const value of ["", "*", "https://*.example.test", party + "/path", "http://public.test",
    "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "chrome-extension://*", extension + "/"]) {
    assert.throws(() => readEnv({ ...env, CLERK_AUTHORIZED_PARTIES: value }), /CLERK_AUTHORIZED_PARTIES/)
  }
  assert.throws(() => readEnv({ ...env, CLERK_JWT_KEY: "invalid" }), /CLERK_JWT_KEY/)
})
