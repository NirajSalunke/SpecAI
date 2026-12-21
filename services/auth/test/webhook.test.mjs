import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { Webhook } from "svix";
import { createLogger } from "@workspace/logger";
import {
  connectDatabase, getUserByClerkId, processUserChange, processWorkspaceChange, resolveWorkspace,
} from "@workspace/db";
import { createApp } from "../dist/app.js";
import { parseWorkspaceEvent } from "../dist/clerk-event.js";

// Explicit opt-in. All integration writes use a freshly checked, private run namespace.
const dbUrl = process.env.AUTH_TEST_DATABASE_URL;

const workspaceRun = randomUUID();
const userRun = randomUUID();
let deliveryNumber = 0;
const deliveryId = (run) => `test_${run}_${++deliveryNumber}`;

async function checkNamespace(sql, t, run) {
  const org = "org_test_" + run;
  const user = "user_test_" + run;
  const id = "test_" + run;
  const [row] = await sql`select exists (
    select 1 from public.workspaces where starts_with(clerk_org_id, ${org})
    union all select 1 from public.workspace_memberships where starts_with(clerk_membership_id, ${id})
      or starts_with(clerk_user_id, ${user})
    union all select 1 from public.users where starts_with(clerk_user_id, ${user})
    union all select 1 from public.webhook_events where starts_with(svix_id, ${id})
      or starts_with(clerk_user_id, ${user})
    union all select 1 from public.workspace_webhook_events where starts_with(svix_id, ${id})
      or starts_with(clerk_org_id, ${org}) or starts_with(clerk_subject_id, ${id})
  ) as occupied`;
  assert.equal(row.occupied, false, "Fixture namespace already exists; aborted before writes");
  t.diagnostic("Fixture run UUID: " + run);
}

async function fixture(t, sync, syncWorkspace = async () => assert.fail("Unexpected workspace event"), run = workspaceRun) {
  const key = randomBytes(32).toString("hex");
  const secret = "whsec_" + randomBytes(32).toString("base64");
  const signer = new Webhook(secret);
  const logs = [];
  const logger = createLogger({ service: "auth", sink: (_, line) => logs.push(JSON.parse(line)) });
  const server = createApp(secret, key, sync, syncWorkspace, () => assert.fail("Unexpected authorization"), logger).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  function post(event, id = deliveryId(run), mutate = false, headers = {}) {
    const body = JSON.stringify(event);
    const time = new Date();
    return fetch(origin + "/webhooks/clerk", {
      method: "POST", body: mutate ? body + " " : body, headers: {
        "content-type": "application/json", "svix-id": id,
        "svix-timestamp": String(Math.floor(time.getTime() / 1000)),
        "svix-signature": signer.sign(id, time, body),
        ...headers,
      },
    });
  }
  return { key, origin, post, logs };
}

function workspaceEvents(label = "primary") {
  const start = Date.now();
  const org = { id: `org_test_${workspaceRun}_${label}`, name: "Example", slug: null, updated_at: start };
  const member = { id: `test_${workspaceRun}_${label}`, userId: `user_test_${workspaceRun}_${label}` };
  const organization = (action, offset = 0, name = org.name) => ({
    type: "organization." + action, timestamp: start + offset,
    data: action === "deleted" ? { id: org.id, deleted: true } :
      { ...org, name, updated_at: start + offset },
  });
  const membership = (action, offset = 0, role = "org:member", id = member.id) => ({
    type: "organizationMembership." + action, timestamp: start + offset,
    data: {
      id, organization: org, public_user_data: { user_id: member.userId },
      role, updated_at: start + offset,
    },
  });
  return { org, member, organization, membership };
}

test("workspace webhook cleans padded text and rejects blank or malformed identifiers", () => {
  const fixture = workspaceEvents("normalization");
  const message = fixture.membership("created", 0, " org:member ");
  message.data.id = " " + fixture.member.id + " ";
  message.data.public_user_data.user_id = " " + fixture.member.userId + " ";
  message.data.organization = { ...fixture.org, id: " " + fixture.org.id + " ",
    name: "  Example workspace  ", slug: " example ", created_by: " user_test_creator " };
  const parsed = parseWorkspaceEvent("test_normalization", message);
  assert.equal(parsed.clerkOrgId, fixture.org.id);
  assert.equal(parsed.clerkSubjectId, fixture.member.id);
  assert.equal(parsed.org.name, "Example workspace");
  assert.equal(parsed.org.slug, "example");
  assert.equal(parsed.org.createdByClerkUserId, "user_test_creator");
  assert.equal(parsed.membership.clerkUserId, fixture.member.userId);
  assert.equal(parsed.membership.role, "member");
  for (const [data, problem] of [
    [{ role: " org: " }, /normalized role/],
    [{ organization: { ...fixture.org, name: "  " } }, /org name/],
    [{ organization: { ...fixture.org, slug: "not a slug" } }, /org slug/],
    [{ id: "test bad id" }, /membership ID/],
  ]) {
    assert.throws(() => parseWorkspaceEvent("test_validation", { ...message, data: { ...message.data, ...data } }), problem);
  }
});

test("signed org and membership events reach the injected workspace repository", async (t) => {
  const received = [];
  const { post, logs } = await fixture(t, async () => assert.fail("Unexpected user event"), async (change) => {
    received.push(change);
  });
  const { org, member, organization, membership } = workspaceEvents();
  const types = [membership("created"), organization("created"), organization("updated", 2),
    membership("updated", 3, "org:admin"), membership("deleted", 4), organization("deleted", 5)];
  const delivery = deliveryId(workspaceRun);
  for (const [index, message] of types.entries()) {
    assert.equal((await post(message, index === 0 ? delivery : deliveryId(workspaceRun))).status, 200);
  }
  assert.equal((await post(types[0], delivery, true)).status, 400);
  assert.equal((await post({ ...types[1], data: {} })).status, 500);
  assert.deepEqual(received.map((change) => change.eventType), types.map((message) => message.type));
  assert.equal(received[0].svixId, delivery);
  assert.ok(received.every((change) => change.clerkOrgId === org.id));
  assert.equal(received[0].org.name, org.name);
  assert.equal(received[0].membership.clerkUserId, member.userId);
  assert.equal(received[0].membership.role, "member");
  assert.equal(received[3].membership.role, "admin");
  assert.equal(received[4].clerkSubjectId, member.id);
  assert.equal(received[5].clerkSubjectId, org.id);
  assert.deepEqual(logs.map(({ event_type, reason }) => event_type ?? reason), [
    ...types.map(({ type }) => type), "bad_signature", "invalid_payload",
  ]);
  assert.doesNotMatch(JSON.stringify(logs), /org_test_|user_test_|Example/);
});

test("workspace sync handles duplicates, ordering, terminal deletes and rejoins", { skip: !dbUrl }, async (t) => {
  const connection = connectDatabase(dbUrl);
  t.after(connection.close);
  const { db } = connection;
  await checkNamespace(db.$client, t, workspaceRun);
  const { post } = await fixture(t, async () => assert.fail("Unexpected user event"),
    (change) => processWorkspaceChange(db, change));
  const { org, member, organization, membership } = workspaceEvents();
  const sql = db.$client;
  const readOrg = async (id) => (await sql`select id, name, deleted_at as "deletedAt"
    from public.workspaces where clerk_org_id = ${id}`)[0];
  const readMember = async (id) => (await sql`select workspace_id as "workspaceId", role, deleted_at as "deletedAt"
    from public.workspace_memberships where clerk_membership_id = ${id}`)[0];
  const send = async (message, id) => assert.equal((await post(message, id)).status, 200);

  const delivery = deliveryId(workspaceRun);
  await Promise.all([send(membership("created"), delivery), send(membership("created"), delivery)]);
  const initial = await readOrg(org.id);
  assert.equal((await readMember(member.id)).workspaceId, initial.id);
  const unexpectedLookup = async () => assert.fail("Unexpected Clerk lookup");
  assert.equal(await resolveWorkspace(db, org.id, member.userId, unexpectedLookup), initial.id);
  const receipts = await sql`select status from public.workspace_webhook_events where svix_id = ${delivery}`;
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].status, "processed");

  await send(organization("updated", 3, "New name"));
  await send(organization("updated", 2, "Old name"));
  await send(membership("updated", 3, "org:admin"));
  await send(membership("updated", 2, "org:member"));
  assert.equal((await readOrg(org.id)).name, "New name");
  assert.equal((await readMember(member.id)).role, "admin");
  await send(membership("deleted", 4));
  await send(membership("updated", 5, "org:admin"));
  assert.ok((await readMember(member.id)).deletedAt);
  await send(organization("deleted", 6));
  await send(organization("updated", 7, "Late name"));
  assert.ok((await readOrg(org.id)).deletedAt);
  assert.equal((await readOrg(org.id)).name, "New name");
  assert.equal(await resolveWorkspace(db, org.id, member.userId, unexpectedLookup), undefined);

  const unseen = workspaceEvents("unseen");
  await send(unseen.organization("deleted", 1));
  await send(unseen.organization("created"));
  await send(unseen.membership("created"));
  assert.equal(await readOrg(unseen.org.id), undefined);
  assert.equal(await readMember(unseen.member.id), undefined);

  const removed = workspaceEvents("removed");
  await send(removed.membership("deleted", 1));
  await send(removed.membership("created"));
  assert.equal(await readMember(removed.member.id), undefined);

  const rejoin = workspaceEvents("rejoin");
  const second = rejoin.member.id + "_second";
  const third = rejoin.member.id + "_third";
  await send(rejoin.membership("created"));
  await send(rejoin.membership("deleted", 1));
  await send(rejoin.membership("created", 2, "org:member", second));
  const thirdDelivery = deliveryId(workspaceRun);
  await send(rejoin.membership("created", 4, "org:member", third), thirdDelivery);
  await send(rejoin.membership("created", 4, "org:member", third), thirdDelivery);
  assert.ok((await readMember(second)).deletedAt);
  await send(rejoin.membership("deleted", 3, "org:member", second));
  await send(rejoin.membership("updated", 5, "org:admin"));
  await send(rejoin.membership("updated", 5, "org:admin", second));
  await send(rejoin.membership("created", 2, "org:member", second));
  const active = await sql`select clerk_membership_id as id from public.workspace_memberships
    where clerk_user_id = ${rejoin.member.userId} and deleted_at is null`;
  assert.deepEqual(Array.from(active, row => row.id), [third]);
  assert.equal((await readMember(third)).role, "member");
  const workspaceReceipts = await sql`select status from public.workspace_webhook_events
    where starts_with(svix_id, ${"test_" + workspaceRun + "_"})`;
  assert.equal(workspaceReceipts.length, 22);
  assert.ok(workspaceReceipts.every(row => row.status === "processed"));
});

function event(type, id, time, name = "Ada") {
  const data = type === "user.deleted" ? { id, deleted: true } : {
    id, updated_at: time, first_name: name, last_name: "Chen", primary_email_address_id: "primary",
    email_addresses: [{ id: "other", email_address: "other@example.test" }, { id: "primary", email_address: "ada@example.test" }],
  };
  return { type, timestamp: time, data };
}

test("health, internal guard and signed public deliveries", async (t) => {
  let calls = 0;
  const { key, origin, post, logs } = await fixture(t, async () => {
    calls++;
    throw Object.assign(new Error("private database message"), {
      name: "PostgresError", code: "23505", constraint_name: "users_email_key", detail: "private database detail",
    });
  });
  assert.equal((await fetch(origin + "/health")).status, 200);
  assert.equal((await fetch(origin + "/internal/probe")).status, 401);
  assert.equal((await fetch(origin + "/internal/probe", { headers: { "X-Internal-Key": key } })).status, 404);
  assert.equal((await fetch(origin + "/webhooks/clerk", { method: "POST" })).status, 400);
  const payload = event("user.created", "user_test", Date.now());
  assert.equal((await post(payload, deliveryId(workspaceRun), true)).status, 400);
  assert.equal((await post({ type: "session.created" })).status, 200);
  assert.equal(calls, 0);
  assert.equal((await post(payload)).status, 500);
  assert.equal(calls, 1);
  assert.ok(logs.every(({ route }) => route !== "/health"));
  const invalid = logs.find(({ reason }) => reason === "bad_signature");
  assert.equal(invalid.status, 400);
  assert.equal(invalid.delivery_id, undefined);
  assert.ok(logs.some(({ reason, status }) => reason === "bad_internal_key" && status === 401));
  assert.ok(logs.some(({ reason, status }) => reason === "malformed_headers" && status === 400));
  assert.ok(logs.some(({ outcome, status }) => outcome === "ignored" && status === 200));
  const failure = logs.find(({ reason }) => reason === "sync_failed");
  assert.equal(failure.status, 500);
  assert.equal(failure.error_class, "PostgresError");
  assert.equal(failure.sqlstate, "23505");
  assert.equal(failure.constraint, "users_email_key");
  assert.doesNotMatch(JSON.stringify(logs), /private database|@example|user_test/);
});

test("signed user events and replays retain the delivery ID and get a local request ID", async (t) => {
  const { post, logs } = await fixture(t, async () => {});
  const id = deliveryId(userRun);
  const callerId = randomUUID();
  const payload = event("user.created", "user_test_replay", Date.now());
  const first = await post(payload, id, false, { "X-Request-Id": callerId, "Rndr-Id": "test-platform-123" });
  const second = await post(payload, id);
  const update = await post(event("user.updated", "user_test_replay", Date.now()));
  const deletion = await post(event("user.deleted", "user_test_replay", Date.now()));
  assert.deepEqual([first.status, second.status, update.status, deletion.status], [200, 200, 200, 200]);
  assert.deepEqual(logs.map(({ event_type }) => event_type), ["user.created", "user.created", "user.updated", "user.deleted"]);
  assert.ok(logs.every(({ outcome, route, message }) => outcome === "handled" && route === "/webhooks/clerk" && message.includes("POST /webhooks/clerk")));
  assert.equal(logs[0].delivery_id, id);
  assert.equal(logs[1].delivery_id, id);
  assert.equal(logs[0].request_id, first.headers.get("x-request-id"));
  assert.notEqual(logs[0].request_id, callerId);
  assert.notEqual(logs[0].request_id, logs[1].request_id);
  assert.equal(logs[0].platform_request_id, "test-platform-123");
  assert.doesNotMatch(JSON.stringify(logs), /@example|user_test_replay/);
});

test("signed events sync a profile once and keep a deletion terminal", { skip: !dbUrl }, async (t) => {
  const connection = connectDatabase(dbUrl);
  t.after(connection.close);
  await checkNamespace(connection.db.$client, t, userRun);
  const { post } = await fixture(t, (change) => processUserChange(connection.db, change), undefined, userRun);
  const user = "user_test_" + userRun + "_primary";
  const start = Date.now();
  const delivery = deliveryId(userRun);
  const created = event("user.created", user, start);
  const copies = await Promise.all([post(created, delivery), post(created, delivery)]);
  assert.deepEqual(copies.map((r) => r.status), [200, 200]);
  const first = await getUserByClerkId(connection.db, user);
  assert.equal(first.email, "ada@example.test");
  assert.equal(first.lastName, "Chen");
  const send = async (data) => assert.equal((await post(data)).status, 200);
  await send(event("user.updated", user, start + 2, "New name"));
  await send(event("user.updated", user, start + 1, "Older name"));
  const updated = await getUserByClerkId(connection.db, user);
  assert.equal(updated.firstName, "New name");
  assert.equal(updated.id, first.id);
  await send(event("user.deleted", user, start + 3));
  await send(created);
  assert.equal((await getUserByClerkId(connection.db, user)).deletedAt.getTime(), start + 3);
  const unknown = "user_test_" + userRun + "_unseen";
  await send(event("user.deleted", unknown, start + 10));
  await send(event("user.created", unknown, start));
  assert.equal(await getUserByClerkId(connection.db, unknown), undefined);
  const ledger = await connection.db.$client`select status from public.webhook_events where svix_id = ${delivery}`;
  assert.deepEqual(Array.from(ledger, row => row.status), ["processed"]);
});
