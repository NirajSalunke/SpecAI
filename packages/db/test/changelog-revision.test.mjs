import assert from "node:assert/strict"
import { test } from "node:test"
import { changelogSyncState } from "../dist/changelog.schema.js"

test("postgres.js revision strings map to exact bigint values and serialize as decimal strings", () => {
  const revision = changelogSyncState.revision.mapFromDriverValue("9007199254740993")
  const cacheRevision = changelogSyncState.cacheRevision.mapFromDriverValue("9007199254740992")
  assert.equal(revision - cacheRevision, 1n)
  assert.equal(JSON.stringify({ revision: revision.toString(), cacheRevision: cacheRevision.toString() }),
    '{"revision":"9007199254740993","cacheRevision":"9007199254740992"}')
})
