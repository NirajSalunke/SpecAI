import assert from "node:assert/strict"
import test from "node:test"
import { createWorkspaceStore, workspaceRoute } from "../src/stores/workspace-ui-store.ts"

const project = { id: "p1", name: "Release plan", updatedAt: "2026-12-12T00:00:00Z" }
const seed = (id, projects = []) => ({ workspace: { id, name: id, imageUrl: null, role: "Owner", canCreateProject: true }, projects })

test("seeds a fresh store per mount and replaces server data on refresh", () => {
  const a = createWorkspaceStore(seed("org_a", [project]))
  const b = createWorkspaceStore(seed("org_b"))
  assert.deepEqual(a.getState().projects, [project])
  a.getState().setDrawer("project")
  a.getState().setSidebarOpen(false)
  assert.deepEqual(b.getState().projects, [])
  assert.equal(b.getState().drawer, null)
  assert.equal(b.getState().sidebarOpen, true)
  a.getState().reseed(seed("org_a", []))
  assert.equal(a.getState().drawer, "project")
  assert.deepEqual(a.getState().projects, [])
  assert.equal(a.getState().sidebarOpen, false)
  a.getState().reseed(seed("org_c"))
  assert.equal(a.getState().drawer, null)
})

test("project creation permission controls the drawer for Owners and Members", () => {
  const initial = seed("org_a")
  const member = { ...initial, workspace: { ...initial.workspace, role: "Member" } }
  const denied = { ...member, workspace: { ...member.workspace, canCreateProject: false } }
  const store = createWorkspaceStore(initial)
  store.getState().setDrawer("project")
  store.getState().reseed(denied)
  assert.equal(store.getState().drawer, null)
  store.getState().setDrawer("project")
  assert.equal(store.getState().drawer, null)
  store.getState().setDrawer("workspace")
  assert.equal(store.getState().drawer, "workspace")
  store.getState().reseed(member)
  store.getState().setDrawer("project")
  assert.equal(store.getState().drawer, "project")
})

test("upsert replaces an existing project id and inserts a new one", () => {
  const store = createWorkspaceStore(seed("org_a", [project]))
  const updated = { ...project, name: "Updated plan" }
  const added = { ...project, id: "p2" }
  store.getState().upsertProject(updated)
  store.getState().upsertProject(added)
  assert.deepEqual(store.getState().projects, [updated, added])
})

test("project details have a dedicated sidebar context", () => {
  const projectId = "b5e619a6-e463-46df-b192-1464adb27a3d"
  assert.equal(workspaceRoute("/workspace").section, "projects")
  assert.deepEqual(workspaceRoute("/workspace/" + projectId), { section: "project", projectId })
  assert.deepEqual(workspaceRoute("/workspace/" + projectId.toUpperCase() + "/"), { section: "project", projectId })
  assert.deepEqual(workspaceRoute("/workspace/" + projectId + "/settings"), { section: "project", projectId, page: "settings" })
  assert.deepEqual(workspaceRoute("/workspace/" + projectId + "/inbox"), { section: "project", projectId, page: "inbox" })
  assert.deepEqual(workspaceRoute("/workspace/" + projectId + "/inbox/" + projectId), { section: "project", projectId, page: "inbox" })
  assert.equal(workspaceRoute("/workspace/settings/members").section, "settings")
  assert.equal(workspaceRoute("/workspace/settings").section, "settings")
  assert.equal(workspaceRoute("/workspace/account").section, "account")
  assert.equal(workspaceRoute("/workspace/account/security").section, "account")
})

test("settings and account are static routes and never project ids", async () => {
  for (const segment of ["settings", "account"]) {
    const { access } = await import("node:fs/promises")
    await access(new URL(`../app/workspace/${segment}/page.tsx`, import.meta.url))
    assert.deepEqual(workspaceRoute(`/workspace/${segment}`), { section: segment })
  }
})
