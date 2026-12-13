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
    await workspaceMenu.getByRole("menuitem", { name: "Create workspace" }).waitFor()
    await page.keyboard.press("Escape")
    await workspaceMenu.waitFor({ state: "hidden" })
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
