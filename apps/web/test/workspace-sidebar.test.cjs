/* eslint-disable turbo/no-undeclared-env-vars */
const assert = require("node:assert/strict")
const { readFileSync } = require("node:fs")
const process = require("node:process")
const { test } = require("node:test")

const webOrigin = process.env.WORKSPACE_TEST_ORIGIN
const storageState = process.env.WORKSPACE_TEST_STORAGE_STATE

test("dashboard palette, selected navigation and keyboard focus in both themes", {
  skip: !process.env.PLAYWRIGHT_MODULE && !webOrigin,
}, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
  const executablePath = process.env.WORKSPACE_TEST_BROWSER
  const browser = await chromium.launch({ executablePath })
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 700 } })
    const styles = ["landing.css", "workspace/workspace.css"]
      .map(file => readFileSync(require.resolve(`../app/${file}`), "utf8")).join("\n")
    await page.setContent(`<style>${styles}</style>
      <div data-landing><div data-workspace>
        <a data-slot="sidebar-menu-button" aria-current="page" href="#projects">Projects</a>
        <h1 class="workspace-title">${"LongProjectName".repeat(8)}</h1>
        <div class="workspace-panel">Project intake email</div>
      </div></div>`)
    for (const theme of ["light", "dark"]) {
      await page.locator("html").evaluate((html, value) => { html.className = value }, theme)
      const colors = await page.locator(".workspace-panel").evaluate(panel => {
        const selected = document.querySelector("[aria-current]")
        const style = getComputedStyle(panel)
        return [style.backgroundColor, style.color, getComputedStyle(selected).backgroundColor]
      })
      assert.deepEqual(colors, theme === "light"
        ? ["rgb(255, 253, 247)", "rgb(22, 46, 49)", "rgb(186, 233, 216)"]
        : ["rgb(25, 48, 51)", "rgb(245, 242, 232)", "rgb(23, 71, 62)"])
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360)
    }
    await page.keyboard.press("Tab")
    const link = page.getByRole("link", { name: "Projects" })
    assert.equal(await link.evaluate(element => element.matches(":focus-visible")), true)
    assert.equal(await link.evaluate(element => getComputedStyle(element).outlineWidth), "2px")
  } finally { await browser.close() }
})

test("inbox layout keeps both panes on desktop and one pane at a time on mobile", {
  skip: !process.env.PLAYWRIGHT_MODULE && !webOrigin,
}, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
  const browser = await chromium.launch({ executablePath: process.env.WORKSPACE_TEST_BROWSER })
  try {
    const page = await browser.newPage({ viewport: { width: 1050, height: 760 } })
    const styles = readFileSync(require.resolve("../app/workspace/workspace.css"), "utf8")
    await page.setContent(`<style>${styles}
      body { margin: 0 }
      [data-inbox-list], [data-inbox-reader] { min-inline-size: 0; min-block-size: 0; flex-direction: column }
      [data-inbox-test-scroll] { overflow-y: auto; flex: 1 }
      [data-inbox-test-scroll] > div { height: 1500px }
      </style><main data-workspace class="project-inbox">
      <div class="inbox-panes" data-message-open>
        <section data-inbox-list>Message list <a data-inbox-jump href="#inbox-reader">Jump to message</a>
          <div data-inbox-test-scroll><div>Messages</div></div>
        </section>
        <section data-inbox-reader><a data-inbox-back href="#inbox">Back to inbox</a>Message reader
          <div data-inbox-test-scroll><div>Message</div></div>
        </section>
      </div>
    </main>`)
    const list = page.locator("[data-inbox-list]")
    const reader = page.locator("[data-inbox-reader]")
    const back = page.locator("[data-inbox-back]")
    const jump = page.locator("[data-inbox-jump]")
    await list.waitFor({ state: "visible" })
    await reader.waitFor({ state: "visible" })
    await back.waitFor({ state: "hidden" })
    await jump.waitFor({ state: "visible" })
    assert.ok((await reader.boundingBox()).x > (await list.boundingBox()).x)
    await list.locator("[data-inbox-test-scroll]").evaluate(node => { node.scrollTop = 250 })
    assert.equal(await list.locator("[data-inbox-test-scroll]").evaluate(node => node.scrollTop), 250)
    assert.equal(await reader.locator("[data-inbox-test-scroll]").evaluate(node => node.scrollTop), 0)
    await page.setViewportSize({ width: 390, height: 760 })
    await list.waitFor({ state: "hidden" })
    await back.waitFor({ state: "visible" })
    await jump.waitFor({ state: "hidden" })
    assert.equal(await reader.isVisible(), true)
    await page.locator(".inbox-panes").evaluate(element => element.removeAttribute("data-message-open"))
    await list.waitFor({ state: "visible" })
    await reader.waitFor({ state: "hidden" })
  } finally { await browser.close() }
})

test("workspace skip link, mobile touch targets, and reduced motion work at narrow widths", {
  skip: !process.env.PLAYWRIGHT_MODULE && !webOrigin,
}, async () => {
  const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")
  const browser = await chromium.launch({ executablePath: process.env.WORKSPACE_TEST_BROWSER })
  try {
    const page = await browser.newPage({ viewport: { width: 320, height: 250 } })
    const styles = ["landing.css", "workspace/workspace.css"]
      .map(file => readFileSync(require.resolve(`../app/${file}`), "utf8")).join("\n")
    await page.setContent(`<style>${styles}
      body { margin: 0 }
      [data-workspace-sidebar] { width: 340px }
      [data-workspace-sidebar] a { display: inline-flex }
      </style>
      <div data-landing><main data-workspace>
        <a class="workspace-skip-link" href="#workspace-content">Skip to content</a>
        <nav class="workspace-sidebar-navigation">Workspace projects</nav>
        <div data-workspace-search-dialog data-open><div data-slot="command-item" data-highlighted>Highlighted result</div></div>
        <div id="workspace-content" tabindex="-1">Content</div>
        <div class="project-inbox"><div class="inbox-panes"><section data-inbox-list>Inbox</section></div></div>
      </main></div>
      <div data-workspace-sidebar data-mobile="true">
        <a data-slot="sidebar-menu-button" aria-current="page" href="#inbox">Inbox</a>
      </div>`)
    await page.keyboard.press("Tab")
    assert.equal(await page.locator(".workspace-skip-link").evaluate(link => getComputedStyle(link).clipPath), "none")
    await page.keyboard.press("Enter")
    await page.waitForFunction(() => document.activeElement?.id === "workspace-content")
    const drawer = page.locator("[data-workspace-sidebar]")
    const navigation = page.locator(".workspace-sidebar-navigation")
    const current = drawer.getByRole("link", { name: "Inbox" })
    assert.ok((await drawer.boundingBox()).width <= 320)
    assert.ok((await current.boundingBox()).height >= 44)
    assert.equal(await current.evaluate(link => getComputedStyle(link).backgroundColor), "rgb(186, 233, 216)")
    assert.equal(await drawer.evaluate(panel => getComputedStyle(panel).transitionDuration), "0.18s")
    assert.equal(await navigation.evaluate(nav => getComputedStyle(nav).animationName), "workspace-navigation-in")
    const search = page.locator("[data-workspace-search-dialog]")
    assert.equal(await search.evaluate(dialog => getComputedStyle(dialog).animationName), "workspace-search-in")
    await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" })
    assert.equal(await drawer.evaluate(panel => getComputedStyle(panel).transitionDuration), "0s")
    assert.equal(await navigation.evaluate(nav => getComputedStyle(nav).animationName), "none")
    assert.equal(await search.evaluate(dialog => getComputedStyle(dialog).animationName), "none")
    assert.equal(await search.locator("[data-highlighted]").evaluate(result => getComputedStyle(result).outlineWidth), "2px")
    assert.equal(await current.evaluate(link => getComputedStyle(link).borderInlineStartWidth), "2px")
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
  } finally { await browser.close() }
})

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
    await page.getByRole("heading", { level: 1, name: "Workspace settings", exact: true }).waitFor()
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
