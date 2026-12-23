import assert from "node:assert/strict"
import { test } from "node:test"
import { parsePreferences, parseProjects, restoredChoice } from "../src/popup/selection.ts"

const only = { id: "project-one", name: "Only project" }

test("a missing remembered project never falls back to a different singleton", () => {
  assert.deepEqual(restoredChoice([only], "archived"), { id: null, invalidated: true })
  assert.deepEqual(restoredChoice([only], null), { id: null, invalidated: false })
  assert.deepEqual(restoredChoice([only], undefined), { id: only.id, invalidated: false })
  assert.deepEqual(restoredChoice([only, { id: "other", name: "Other" }], undefined), { id: null, invalidated: false })
})

test("a slow response from another workspace cannot supply projects", () => {
  assert.equal(parseProjects({ organizationId: "org_old", projects: [only] }, "org_new"), null)
  assert.equal(parseProjects({ organizationId: "org_new", projects: [only, only] }, "org_new"), null)
  assert.deepEqual(parseProjects({ organizationId: "org_new", projects: [only] }, "org_new"), [only])
})

test("saved preferences retain explicit cleared choices and discard malformed entries", () => {
  assert.deepEqual(parsePreferences({ workspaceId: "org_one", projects: {
    org_one: null, org_two: only.id, other: "ignored", org_bad: [],
  } }), { workspaceId: "org_one", projects: { org_one: null, org_two: only.id } })
})
