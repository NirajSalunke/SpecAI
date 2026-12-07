import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { Webhook } from "svix";
import { connectDatabase, getUserByClerkId, processUserChange, webhookEvents } from "@workspace/db";
import { createApp } from "../dist/app.js";

// Use a disposable, migrated database and the auth writer login for the integration test.
const dbUrl = process.env.AUTH_TEST_DATABASE_URL;

async function fixture(t, sync) {
  const key = randomBytes(32).toString("hex");
  const secret = "whsec_" + randomBytes(32).toString("base64");
  const signer = new Webhook(secret);
  const server = createApp(secret, key, sync).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const origin = "http://127.0.0.1:" + server.address().port;
  function post(event, id = randomUUID(), mutate = false) {
    const body = JSON.stringify(event);
    const time = new Date();
    return fetch(origin + "/webhooks/clerk", {
      method: "POST", body: mutate ? body + " " : body, headers: {
        "content-type": "application/json", "svix-id": id,
        "svix-timestamp": String(Math.floor(time.getTime() / 1000)),
        "svix-signature": signer.sign(id, time, body),
      },
    });
  }
  return { key, origin, post };
}

function event(type, id, time, name = "Ada") {
  const data = type === "user.deleted" ? { id, deleted: true } : {
    id, updated_at: time, first_name: name, last_name: "Chen", primary_email_address_id: "primary",
    email_addresses: [{ id: "other", email_address: "other@example.test" }, { id: "primary", email_address: "ada@example.test" }],
  };
  return { type, timestamp: time, data };
}

test("health, internal guard and signed public deliveries", async (t) => {
  let calls = 0;
  const { key, origin, post } = await fixture(t, async () => { calls++; throw new Error("DB unavailable"); });
  assert.equal((await fetch(origin + "/health")).status, 200);
  assert.equal((await fetch(origin + "/internal/probe")).status, 401);
  assert.equal((await fetch(origin + "/internal/probe", { headers: { "X-Internal-Key": key } })).status, 404);
  assert.equal((await fetch(origin + "/webhooks/clerk", { method: "POST" })).status, 400);
  const payload = event("user.created", "user_test", Date.now());
  assert.equal((await post(payload, randomUUID(), true)).status, 400);
  assert.equal((await post({ type: "session.created" })).status, 200);
  assert.equal(calls, 0);
  assert.equal((await post(payload)).status, 500);
  assert.equal(calls, 1);
});

test("signed events sync a profile once and keep a deletion terminal", { skip: !dbUrl }, async (t) => {
  const connection = connectDatabase(dbUrl);
  t.after(connection.close);
  const { post } = await fixture(t, (change) => processUserChange(connection.db, change));
  const user = "user_" + randomUUID();
  const start = Date.now();
  const delivery = randomUUID();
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
  const unknown = "user_" + randomUUID();
  await send(event("user.deleted", unknown, start + 10));
  await send(event("user.created", unknown, start));
  assert.equal(await getUserByClerkId(connection.db, unknown), undefined);
  const ledger = await connection.db.select().from(webhookEvents);
  assert.equal(ledger.filter((row) => row.svixId === delivery && row.status === "processed").length, 1);
});
