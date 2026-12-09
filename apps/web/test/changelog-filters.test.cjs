// Run after building the web app with CHANGELOG_SOURCE=core.
// Supply PLAYWRIGHT_MODULE if Playwright is installed outside this workspace.
/* eslint-disable turbo/no-undeclared-env-vars -- This standalone browser harness runs outside Turbo. */
/* global __dirname */
const assert = require("node:assert/strict")
const { Buffer } = require("node:buffer")
const { spawn } = require("node:child_process")
const { createHash } = require("node:crypto")
const { once } = require("node:events")
const fs = require("node:fs/promises")
const http = require("node:http")
const path = require("node:path")
const process = require("node:process")
const { after, before, test } = require("node:test")
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

const cw = path.resolve(__dirname, "..")
const key = "z".repeat(32)
const revalidateSecret = "r".repeat(32)
const port = Number(process.env.CHANGELOG_TEST_WEB_PORT || 43212)
const webOrigin = `http://localhost:${port}`
const screenshots = process.env.CHANGELOG_SCREENSHOTS
const axeScript = process.env.CHANGELOG_AXE_JS
const title = "Add source links to the changelog"
const avatarUrl = "https://avatars.githubusercontent.com/u/154681227?v=4"
const deepLink =
  "/changelog?type=feat&scope=changelog&from=2026-11-01&to=2026-12-01"
const entries = Array.from({ length: 14 }, (_, index) => {
  const sha = createHash("sha1").update(String(index)).digest("hex")
  return {
    title: index ? `Changelog update ${index + 1}` : title,
    description: "Project updates now link to their original GitHub commits.",
    date: "2026-12-08T00:00:00Z",
    type: "feat",
    scope: "changelog",
    breaking: false,
    author:
      index === 1
        ? { name: "Contributor without a GitHub account" }
        : {
            name: "Niraj",
            login: "niraj",
            ...(index === 0 ? { avatarUrl } : {}),
          },
    coAuthors: [],
    shortSha: sha.slice(0, 7),
    githubUrl: "https://github.com/NirajSalunke/SpecAI/commit/" + sha,
  }
})
let stub, server, browser
let publishedEntries = entries

before(async () => {
  stub = http
    .createServer(async (request, response) => {
      if (request.headers["x-internal-key"] !== key)
        return response.writeHead(401).end()
      const query = new URL(request.url, webOrigin).searchParams
      const term = query.get("q")
      if (term === "older" || term === "snapshot") {
        await new Promise((resolve) => setTimeout(resolve, 1000))
      }
      const limit = Number(query.get("limit") ?? 20)
      const items =
        term === "absent" || term === "older" ? [] : publishedEntries.slice(0, limit)
      const hasMore = items.length < publishedEntries.length && items.length > 0
      response.writeHead(200, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          items,
          hasMore,
          nextCursor: hasMore ? "fixture." + "a".repeat(43) : null,
          facets: {
            types: [{ value: "feat", count: 14 }],
            scopes: [{ value: "changelog", count: 14 }],
            authors: [{ value: "niraj", count: 14 }],
          },
          revision: "1",
          asOf: new Date().toISOString(),
          freshness: "fresh",
        })
      )
    })
    .listen(0, "127.0.0.1")
  await once(stub, "listening")
  server = spawn(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "start",
      "-H",
      "localhost",
      "-p",
      String(port),
    ],
    {
      cwd: cw,
      windowsHide: true,
      stdio: ["ignore", "pipe", "inherit"],
      env: {
        ...process.env,
        CHANGELOG_SOURCE: "core",
        CORE_INTERNAL_API_KEY: key,
        CHANGELOG_REVALIDATE_SECRET: revalidateSecret,
        CORE_BASE_URL: `http://127.0.0.1:${stub.address().port}`,
      },
    }
  )
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Next did not start")),
      10_000
    )
    server.once("error", reject)
    server.once("exit", () => reject(new Error("Next exited")))
    server.stdout.on("data", (data) => {
      if (String(data).includes("Ready")) {
        clearTimeout(timeout)
        resolve()
      }
    })
  })
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
  })
  if (screenshots) await fs.mkdir(screenshots, { recursive: true })
})

after(async () => {
  await browser?.close()
  server?.kill()
  stub?.close()
})

async function openPage(
  testContext,
  { width = 1440, height = 800, dark = false, reduced = false } = {},
  route = "/changelog"
) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: dark ? "dark" : "light",
    reducedMotion: reduced ? "reduce" : "no-preference",
    isMobile: width < 768,
    hasTouch: width < 768,
  })
  testContext.after(() => context.close())
  await context.route(avatarUrl, (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP2sAAAAASUVORK5CYII=",
        "base64"
      ),
    })
  )
  await context.addInitScript(
    (theme) => {
      localStorage.setItem("theme", theme)
      window.changelogCls = 0
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.changelogCls += entry.value
        }
      }).observe({ type: "layout-shift", buffered: true })
    },
    dark ? "dark" : "light"
  )
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  await page.goto(webOrigin + route, { waitUntil: "domcontentloaded" })
  await page.getByRole("heading", { name: title, exact: true }).waitFor()
  if (width >= 768)
    await page.locator('[data-slot="popover-trigger"]').waitFor()
  await page.evaluate(() => document.fonts.ready)
  return page
}

const toggle = (page, count) =>
  page.getByRole("button", { name: `Filters, ${count} applied`, exact: true })
const panel = (page) =>
  page.getByRole("dialog", { name: "Filters", exact: true })
const entryHeading = (page) =>
  page.getByRole("heading", { name: title, exact: true })
const entryY = (page) =>
  page
    .locator('section[aria-label="Changelog results"] ol h2')
    .first()
    .evaluate((element) => element.getBoundingClientRect().top + scrollY)
async function assertFocus(page, locator) {
  await page.waitForFunction(
    (name) => document.activeElement?.getAttribute("aria-label") === name,
    await locator.getAttribute("aria-label")
  )
}

test("changelog links the GitHub username and renders the supplied avatar", async (t) => {
  const page = await openPage(t)
  const firstEntry = page
    .locator('section[aria-label="Changelog results"] li')
    .first()
  const profile = firstEntry.getByRole("link", { name: "niraj", exact: true })
  assert.equal(await profile.getAttribute("href"), "https://github.com/niraj")
  const avatar = profile.locator("img")
  await avatar.waitFor()
  assert.equal(await avatar.getAttribute("src"), avatarUrl)
  await page.waitForFunction(() => {
    const image = document.querySelector(
      'a[href="https://github.com/niraj"] img'
    )
    return image?.complete && image.naturalWidth > 0
  })
  const secondEntry = page
    .locator('section[aria-label="Changelog results"] li')
    .nth(1)
  assert.equal(
    await secondEntry
      .getByText("Contributor without a GitHub account", { exact: true })
      .count(),
    1
  )
  assert.equal(
    await secondEntry.locator('[data-slot="avatar-fallback"]').textContent(),
    "C"
  )
  assert.equal(
    await secondEntry
      .getByRole("link", { name: "Contributor without a GitHub account" })
      .count(),
    0
  )
})

test("desktop draft, Escape, apply, announcements, chips and clear all", async (t) => {
  const page = await openPage(t)
  const before = await entryY(page)
  // The popover hides the background from assistive technology, while its layout stays measurable.
  const search = page.locator('input[name="q"]')
  const searchX = (await search.boundingBox()).x
  await page.evaluate(() => {
    window.changelogCls = 0
  })
  await toggle(page, 0).focus()
  await page.keyboard.press("Enter")
  const dialog = panel(page)
  await dialog.waitFor()
  assert.equal(await dialog.getAttribute("data-side"), "bottom")
  assert.equal(await entryY(page), before)
  assert.equal((await search.boundingBox()).x, searchX)
  assert.equal(await toggle(page, 0).getAttribute("aria-expanded"), "true")
  assert.equal(
    await toggle(page, 0).getAttribute("aria-controls"),
    await dialog.getAttribute("id")
  )
  assert.ok(await dialog.evaluate((el) => el.contains(document.activeElement)))
  await dialog.getByRole("button", { name: /^Feature/ }).click()
  assert.equal(new URL(page.url()).search, "")
  assert.equal(
    await toggle(page, 0).getAttribute("aria-label"),
    "Filters, 0 applied"
  )
  await page.keyboard.press("Escape")
  await dialog.waitFor({ state: "hidden" })
  await assertFocus(page, toggle(page, 0))

  await page.keyboard.press("Enter")
  assert.ok(
    await dialog.getByRole("button", { name: "Apply filters" }).isDisabled()
  )
  await dialog.getByRole("button", { name: /^Feature/ }).click()
  await dialog.getByLabel("Scope", { exact: true }).selectOption("changelog")
  await dialog.getByRole("button", { name: "Last 7 days" }).click()
  await dialog.getByRole("button", { name: "Apply filters" }).click()
  await toggle(page, 3).waitFor()
  await assertFocus(page, toggle(page, 3))
  const params = new URL(page.url()).searchParams
  assert.equal(params.get("type"), "feat")
  assert.equal(params.get("scope"), "changelog")
  assert.ok(params.has("from") && params.has("to"))
  assert.match(
    await page
      .getByRole("status", { name: "" })
      .filter({ hasText: "3 filters applied" })
      .textContent(),
    /3 filters applied, 14 results/
  )
  assert.equal(await entryY(page), before)
  assert.equal((await search.boundingBox()).x, searchX)

  await page.getByRole("button", { name: /^Remove filter Date:/ }).click()
  await toggle(page, 2).waitFor()
  assert.ok(
    !new URL(page.url()).searchParams.has("from") &&
      !new URL(page.url()).searchParams.has("to")
  )
  await page.getByRole("button", { name: "Clear all", exact: true }).click()
  await toggle(page, 0).waitFor()
  assert.equal(new URL(page.url()).search, "")
  assert.equal(await entryY(page), before)
  assert.ok((await page.evaluate(() => window.changelogCls)) < 0.001)
})

test("live search preserves filters, focus and history, and clears without Enter", async (t) => {
  const page = await openPage(
    t,
    {},
    deepLink + "&cursor=fixture." + "a".repeat(43)
  )
  await toggle(page, 3).waitFor()
  await page
    .getByRole("button", { name: "Remove filter Type: Feature" })
    .waitFor()
  const search = page.getByRole("searchbox", { name: "Search changes" })
  const historyLength = await page.evaluate(() => history.length)
  await search.fill("absent")
  await search.evaluate((input) => input.setSelectionRange(2, 2))
  assert.notEqual(new URL(page.url()).searchParams.get("q"), "absent")
  await page.waitForURL(
    (url) =>
      url.searchParams.get("q") === "absent" && !url.searchParams.has("cursor")
  )
  await toggle(page, 3).waitFor()
  await page.getByText("No changes match this view.").waitFor()
  assert.ok(
    await search.evaluate(
      (input) => document.activeElement === input && input.selectionStart === 2
    )
  )
  assert.equal(await page.evaluate(() => history.length), historyLength)

  await search.press("Control+a")
  await search.press("Backspace")
  await page.waitForURL((url) => !url.searchParams.has("q"))
  await entryHeading(page).waitFor()

  await search.fill("absent")
  await search.press("Enter")
  await page.waitForURL((url) => url.searchParams.get("q") === "absent")
  await search.press("Escape")
  await page.waitForURL((url) => !url.searchParams.has("q"))
  await entryHeading(page).waitFor()

  await search.fill("absent")
  await page.waitForURL((url) => url.searchParams.get("q") === "absent")
  await page.getByRole("button", { name: "Clear search" }).click()
  await page.waitForURL(
    (url) => !url.searchParams.has("q") && !url.searchParams.has("cursor")
  )
  await entryHeading(page).waitFor()
  assert.ok(await search.evaluate((input) => document.activeElement === input))
  assert.equal(await page.evaluate(() => history.length), historyLength)
})

test("composition waits and late search responses cannot replace newer results", async (t) => {
  const page = await openPage(t)
  const search = page.getByRole("searchbox", { name: "Search changes" })
  await search.dispatchEvent("compositionstart")
  await search.fill("日本")
  await page.waitForTimeout(450)
  assert.equal(new URL(page.url()).searchParams.get("q"), null)
  await search.dispatchEvent("compositionend")
  await page.waitForURL((url) => url.searchParams.get("q") === "日本")

  await search.fill("older")
  await page.locator("[data-search-pending]").waitFor()
  await entryHeading(page).waitFor()
  await search.fill("newer")
  await page.waitForURL((url) => url.searchParams.get("q") === "newer")
  await page.waitForTimeout(900)
  assert.equal(new URL(page.url()).searchParams.get("q"), "newer")
  assert.equal(await search.inputValue(), "newer")
  await entryHeading(page).waitFor()
})

test("the compact panel uses existing type counts and reveals custom dates on demand", async (t) => {
  const page = await openPage(t)
  await toggle(page, 0).click()
  const dialog = panel(page)
  await dialog.waitFor()
  const types = dialog.getByRole("group", { name: "Type", exact: true })
  assert.equal(await types.getByRole("button").count(), 2)
  assert.equal(await dialog.getByLabel("From date").count(), 0)
  await dialog.getByRole("button", { name: "Custom", exact: true }).click()
  await dialog.getByLabel("From date").fill("2026-11-01")
  await dialog.getByLabel("To date").fill("2026-12-01")
  assert.equal(new URL(page.url()).search, "")
  await dialog.getByRole("button", { name: "Apply filters" }).click()
  await page.waitForURL((url) => url.searchParams.get("from") === "2026-11-01")
  await toggle(page, 1).waitFor()
  await page.goto(webOrigin + "/changelog?type=fix")
  await toggle(page, 1).click()
  assert.equal(
    await dialog
      .getByRole("button", { name: "Fix", exact: true })
      .getAttribute("aria-pressed"),
    "true"
  )
})

test("desktop outside click and Reset discard draft, reduced motion disables transitions", async (t) => {
  const page = await openPage(t, { reduced: true }, deepLink)
  await toggle(page, 3).click()
  const dialog = panel(page)
  await dialog.waitFor()
  assert.equal(
    await dialog.evaluate((el) => getComputedStyle(el).transitionProperty),
    "none"
  )
  await dialog.getByRole("button", { name: "Reset", exact: true }).click()
  assert.ok(
    (await dialog
      .getByRole("button", { name: "All types" })
      .getAttribute("aria-pressed")) === "true"
  )
  await page.locator("main h1").click()
  await dialog.waitFor({ state: "hidden" })
  await toggle(page, 3).click()
  assert.equal(
    await dialog
      .getByRole("button", { name: /^Feature/ })
      .getAttribute("aria-pressed"),
    "true"
  )
  assert.ok(
    await dialog.getByRole("button", { name: "Apply filters" }).isDisabled()
  )
  await toggle(page, 3).click()
  await dialog.waitFor({ state: "hidden" })
})

test("mobile bottom sheet traps keyboard focus and Apply returns focus", async (t) => {
  const page = await openPage(t, { width: 390, height: 844, reduced: true })
  await toggle(page, 0).click()
  const dialog = panel(page)
  await dialog.waitFor()
  assert.equal(await dialog.getAttribute("data-side"), "bottom")
  assert.equal(await dialog.getAttribute("data-slot"), "sheet-content")
  assert.equal(
    await dialog.evaluate((el) => getComputedStyle(el).transitionProperty),
    "none"
  )
  await dialog.getByRole("button", { name: "Close filters" }).focus()
  await page.keyboard.press("Shift+Tab")
  await page.waitForFunction(() =>
    document
      .querySelector('[data-slot="sheet-content"]')
      ?.contains(document.activeElement)
  )
  await dialog.getByRole("button", { name: /^Feature/ }).click()
  await dialog.getByRole("button", { name: "Apply filters" }).click()
  await dialog.waitFor({ state: "hidden" })
  await toggle(page, 1).waitFor()
  await assertFocus(page, toggle(page, 1))
})

test("responsive screenshots and first title above the fold", async (t) => {
  for (const [width, height] of [
    [390, 844],
    [834, 800],
    [1440, 800],
  ]) {
    for (const dark of [false, true]) {
      const appearance = dark ? "dark" : "light"
      const page = await openPage(t, { width, height, dark })
      const theme = await page.locator("html").getAttribute("class")
      assert.ok(
        theme?.split(" ").includes(appearance),
        "Theme matches screenshot label"
      )
      const bounds = await entryHeading(page).boundingBox()
      assert.ok(
        bounds && bounds.y + bounds.height <= height,
        `${width}px title must fit first viewport`
      )
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth
        )
      )
      if (screenshots)
        await page.screenshot({
          path: path.join(
            screenshots,
            `after-${width}-${appearance}-closed.png`
          ),
        })
      await page.goto(webOrigin + deepLink, { waitUntil: "domcontentloaded" })
      await toggle(page, 3).waitFor()
      await entryHeading(page).waitFor()
      if (screenshots)
        await page.screenshot({
          path: path.join(
            screenshots,
            `after-${width}-${appearance}-applied.png`
          ),
        })
      await toggle(page, 3).click()
      await panel(page).waitFor()
      await page.waitForFunction(
        (slot) => {
          const el = document.querySelector(`[data-slot="${slot}"]`)
          return (
            el &&
            !el
              .getAnimations({ subtree: true })
              .some((a) => a.playState === "running")
          )
        },
        width < 768 ? "sheet-content" : "popover-content"
      )
      if (axeScript) {
        await page.addScriptTag({ path: axeScript })
        const violations = await page.evaluate(async () => {
          const target = document.querySelector(
            "[data-slot=sheet-content], [data-slot=popover-content]"
          )
          const result = await window.axe.run(target, {
            runOnly: { type: "rule", values: ["color-contrast"] },
          })
          return result.violations.flatMap((rule) =>
            rule.nodes.map((node) => node.target)
          )
        })
        assert.deepEqual(
          violations,
          [],
          `${width}px ${appearance} panel contrast`
        )
      }
      if (screenshots)
        await page.screenshot({
          path: path.join(screenshots, `after-${width}-${appearance}-open.png`),
        })
      const colorShadow = await panel(page).evaluate(
        (element) => getComputedStyle(element).boxShadow
      )
      assert.doesNotMatch(colorShadow, /rgb\(255, 255, 255\)/)
      await panel(page).getByRole("button", { name: "Close filters" }).click()
      await panel(page).waitFor({ state: "hidden" })
      await page
        .getByRole("searchbox", { name: "Search changes" })
        .fill("snapshot")
      await page.locator("[data-search-pending]").waitFor()
      await entryHeading(page).waitFor()
      if (screenshots)
        await page.screenshot({
          path: path.join(
            screenshots,
            `after-${width}-${appearance}-search.png`
          ),
        })
      console.log(
        `${width}×${height} ${appearance} first title bottom ${Math.round(bounds.y + bounds.height)}px`
      )
    }
  }
})

test("authorized revalidation immediately withdraws the old cached changelog", async (t) => {
  const page = await openPage(t)
  await entryHeading(page).waitFor()
  publishedEntries = entries.slice(1)
  const url = webOrigin + "/api/revalidate/changelog"
  const post = (secret) => fetch(url, {
    method: "POST",
    headers: { Authorization: "Bearer " + secret },
    signal: AbortSignal.timeout(8000),
  })

  assert.equal((await post(key)).status, 401)
  const cached = await fetch(webOrigin + "/changelog", { signal: AbortSignal.timeout(8000) })
  assert.ok((await cached.text()).includes(title))

  const response = await post(revalidateSecret)
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { revalidated: true })
  const fresh = await fetch(webOrigin + "/changelog", { signal: AbortSignal.timeout(8000) })
  const html = await fresh.text()
  assert.ok(html.includes("Changelog update 2"))
  assert.ok(!html.includes(title))
})
