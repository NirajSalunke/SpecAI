/* eslint-disable turbo/no-undeclared-env-vars */
const assert = require("node:assert/strict")
const process = require("node:process")
const { test } = require("node:test")

const webOrigin = process.env.WORKSPACE_TEST_ORIGIN
const storageState = process.env.WORKSPACE_TEST_STORAGE_STATE

test("theme hotkey tolerates a keyless synthetic event on the auth form", { skip: !webOrigin }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(new URL("/auth", webOrigin).href)
    const input = page.getByRole("textbox", { name: "Email address" })
    await input.fill("autofill@example.test")
    await input.evaluate(element => {
      const event = new KeyboardEvent("keydown", { bubbles: true })
      Object.defineProperty(event, "key", { value: undefined })
      element.dispatchEvent(event)
    })
    assert.deepEqual(errors.filter(error => error.includes("toLowerCase")), [])
  } finally { await browser.close() }
})

test("signed-in sidebar exposes real destinations and no sample data", { skip: !webOrigin || !storageState }, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ storageState })
    await page.goto(new URL("/workspace", webOrigin).href)
    const sidebar = page.locator('[data-slot="sidebar-inner"]')
    await sidebar.getByRole("link", { name: "Projects", exact: true }).waitFor()
    await sidebar.getByRole("link", { name: "Settings", exact: true }).waitFor()
    assert.doesNotMatch(await sidebar.innerText(), /Acme Inc|Enterprise|Platform|Playground|Models|Documentation|m@example\.com/)
    const switcher = sidebar.getByRole("button", { name: /^Switch workspace,/ })
    await switcher.click()
    const workspaceMenu = page.getByRole("menu")
    await workspaceMenu.getByText("Workspaces", { exact: true }).waitFor()
    await workspaceMenu.getByRole("menuitem", { name: "Create workspace" }).click()
    const workspaceDrawer = page.getByRole("dialog", { name: "Create workspace" })
    await workspaceMenu.waitFor({ state: "hidden" })
    await workspaceDrawer.waitFor()
    const workspaceName = workspaceDrawer.getByLabel("Workspace name")
    await page.waitForFunction(id => document.activeElement?.id === id, await workspaceName.getAttribute("id"))
    await workspaceDrawer.getByRole("button", { name: "Cancel" }).click()
    await workspaceDrawer.waitFor({ state: "hidden" })
    await page.waitForFunction(() => document.activeElement?.getAttribute("aria-label")?.startsWith("Switch workspace,"))
    await sidebar.getByRole("link", { name: "Settings", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "Settings", exact: true }).waitFor()
    assert.equal(new URL(page.url()).pathname, "/workspace/settings")
    await sidebar.getByRole("button", { name: "Account menu" }).click()
    await page.getByRole("menuitem", { name: "Account", exact: true }).click()
    await page.getByRole("heading", { level: 1, name: "Account", exact: true }).waitFor()
    assert.equal(new URL(page.url()).pathname, "/workspace/account")
    assert.equal(await sidebar.locator('[aria-current="page"]').count(), 0)
  } finally { await browser.close() }
})

const createProjectSmoke = process.env.WORKSPACE_TEST_ALLOW_CREATE === "1"
test("project drawer creates a project, closes, and focuses its heading", {
  skip: !webOrigin || !storageState || !createProjectSmoke,
}, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ storageState })
    await page.goto(new URL("/workspace", webOrigin).href)
    await page.getByRole("main").getByRole("button", { name: /^(New project|Create a project)$/ }).click()
    const drawer = page.getByRole("dialog", { name: "Create a project" })
    const name = "Drawer smoke test " + Date.now()
    await drawer.getByLabel("Project name").fill(name)
    await drawer.getByRole("button", { name: "Create project", exact: true }).click()
    await page.waitForURL(/\/workspace\/[\da-f-]{36}$/i)
    await drawer.waitFor({ state: "hidden" })
    const heading = page.getByRole("heading", { name, exact: true })
    await heading.waitFor()
    await page.waitForFunction(text => document.activeElement?.textContent === text, name)
  } finally { await browser.close() }
})
