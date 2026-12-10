/* eslint-disable turbo/no-undeclared-env-vars -- These variables configure the standalone browser test. */
// Run against a running web app. Set PLAYWRIGHT_MODULE for a shared browser install.
const assert = require("node:assert/strict")
const process = require("node:process")
const { test } = require("node:test")
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright")

async function scrollToProgress(story, progress) {
  await story.evaluate((element, point) => {
    const shell = element.querySelector(".sticky")
    const distance = (element.offsetHeight - shell.offsetHeight) / 3
    window.scrollTo({
      top:
        window.scrollY +
        element.getBoundingClientRect().top -
        parseFloat(getComputedStyle(shell).top) +
        distance * point,
      behavior: "instant",
    })
  }, progress)
}

async function waitForProgress(page, point) {
  await page.waitForFunction((target) => {
    const bar = document.querySelector("[data-release-progress]")
    if (!bar) return false
    const style = getComputedStyle(bar)
    const scale =
      style.transform === "none" ? 1 : new DOMMatrixReadOnly(style.transform).a
    return Math.abs(scale - target / 3) <= 0.003
  }, point)
}

test("release walkthrough preserves approval and history across layouts", async (t) => {
  const browser = await chromium.launch({ channel: "msedge" })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(process.env.WEB_TEST_URL || "http://localhost:3000/")
  const story = page.getByRole("region", { name: "Release planning" })
  const steps = story.getByRole("navigation", { name: "Walkthrough steps" })
  const shell = story.locator(".sticky")
  await shell.waitFor()
  // Exercise native scrolling through the track, including the end of the last step.
  const track = await story.evaluate((element) => ({
    top: element.getBoundingClientRect().top + window.scrollY,
    distance:
      (element.offsetHeight - element.querySelector(".sticky").offsetHeight) /
      3,
  }))
  for (const [progress, label] of [
    [0.5, "Inbox"],
    [1.5, "Team chat"],
    [2.95, "Requirements"],
  ]) {
    await page.evaluate(
      ({ top, distance, progress }) => {
        window.scrollTo({
          top: top - 64 + distance * progress,
          behavior: "instant",
        })
      },
      { ...track, progress }
    )
    await steps
      .getByRole("link", { name: label, current: "step" })
      .waitFor({ timeout: 5000 })
    const box = await shell.boundingBox()
    assert.ok(
      box && Math.abs(box.y - 64) < 2,
      label + " should remain pinned below the navbar"
    )
  }
  await steps.getByRole("link", { name: "Team chat" }).focus()
  await page.keyboard.press("Enter")
  await page.waitForFunction(
    () => document.activeElement?.id === "chat-heading"
  )
  await waitForProgress(page, 1.78)
  const reaction = story.getByRole("button", { name: /Eyes reaction/ })
  await reaction.click()
  assert.equal(await reaction.getAttribute("aria-pressed"), "true")
  await reaction.click()
  assert.equal(await reaction.getAttribute("aria-pressed"), "false")
  const picker = story.locator('summary[aria-label="Add reaction"]')
  await picker.focus()
  await page.keyboard.press("Enter")
  await story.getByRole("button", { name: "Thumbs up", exact: true }).click()
  assert.equal(
    await story
      .getByRole("button", { name: /Thumbs up reaction/ })
      .getAttribute("aria-pressed"),
    "true"
  )
  await story.getByRole("button", { name: "View proposed edit" }).waitFor()
  const source = story.getByRole("button", {
    name: "Open source Jira · Approval flow",
  })
  await source.click()
  await page.getByRole("dialog", { name: "Jira · Approval flow" }).waitFor()
  await page.keyboard.press("Escape")
  await page.waitForFunction(
    () =>
      document.activeElement?.getAttribute("aria-label") ===
      "Open source Jira · Approval flow"
  )
  await story.getByRole("button", { name: "Replay chat" }).click()
  await waitForProgress(page, 1.001)
  await story
    .getByRole("button", { name: "View proposed edit" })
    .waitFor({ state: "hidden" })
  await story.getByRole("button", { name: "Show full conversation" }).click()
  await waitForProgress(page, 1.78)
  await story
    .getByRole("button", { name: "Spec at 09:20", exact: true })
    .click()
  await story
    .getByText("Out of scope for this release.", { exact: true })
    .waitFor()
  assert.equal(
    await story
      .getByRole("tab", { name: /^Version 1/ })
      .getAttribute("aria-selected"),
    "true"
  )
  await story.getByRole("tab", { name: "Current document" }).click()
  const accept = story.getByRole("button", { name: "Accept", exact: true })
  await accept.focus()
  await page.keyboard.press("Enter")
  await story.getByText("Approved by Maya · v2", { exact: true }).waitFor()
  assert.equal(await accept.count(), 0)
  assert.equal(await story.getByRole("tab", { name: /^Version 2/ }).count(), 1)
  await story.getByRole("tab", { name: /^Version 2/ }).click()
  await story.getByText("Viewing version 2", { exact: true }).waitFor()
  await story.getByRole("button", { name: "Back to current" }).click()
  await scrollToProgress(story, 1.78)
  await waitForProgress(page, 1.78)
  assert.equal(
    await story
      .getByRole("region", { name: "Team chat" })
      .getByText("Maya accepted the suggested edit.", { exact: false })
      .count(),
    1
  )
  await steps.getByRole("link", { name: "Requirements" }).click()
  await story.getByRole("tab", { name: /^Version 1/ }).click()

  const citation = story
    .getByRole("button", { name: "Client email · Alex Chen", exact: true })
    .first()
  await citation.click()
  await page.getByRole("dialog", { name: "Client email · Alex Chen" }).waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await shell.waitFor({ state: "detached" })
  await page.keyboard.press("Escape")
  await page.waitForFunction(
    () => document.activeElement?.textContent === "Client email · Alex Chen"
  )
  assert.equal(
    await story
      .getByRole("tab", { name: /^Version 1/ })
      .getAttribute("aria-selected"),
    "true"
  )
  await story
    .getByRole("region", { name: "Team chat" })
    .getByText("Maya accepted the suggested edit.", { exact: false })
    .waitFor()

  await page.setViewportSize({ width: 1440, height: 900 })
  await shell.waitFor()
  await story.getByRole("button", { name: "Reset walkthrough" }).click()
  await page.waitForFunction(
    () => document.activeElement?.id === "request-heading"
  )
  for (const [label, point] of [
    ["Inbox", 0.78],
    ["Team chat", 1.78],
    ["Requirements", 2.78],
  ]) {
    await steps.getByRole("link", { name: label }).click()
    await waitForProgress(page, point)
    if (label === "Requirements") {
      await story.getByRole("button", { name: "Reject", exact: true }).click()
      await story.getByRole("button", { name: "Undo rejection" }).waitFor()
      assert.equal(
        await story.getByRole("tab", { name: /^Version 2/ }).count(),
        0
      )
    }
    await story.getByRole("button", { name: "Reset walkthrough" }).click()
    await waitForProgress(page, 0.78)
    assert.equal(
      await steps
        .getByRole("link", { name: "Inbox" })
        .getAttribute("aria-current"),
      "step"
    )
  }
  await steps.getByRole("link", { name: "Requirements" }).click()
  await story.getByRole("button", { name: "Reject", exact: true }).waitFor()
  await page.emulateMedia({ reducedMotion: "reduce" })
  await shell.waitFor({ state: "detached" })
  assert.deepEqual(
    await story
      .getByRole("heading", { level: 3 })
      .allTextContents()
      .then((headings) =>
        headings.filter((heading) =>
          ["Inbox", "Team chat", "Requirements"].includes(heading)
        )
      ),
    ["Inbox", "Team chat", "Requirements"]
  )
  assert.equal(await story.getByRole("tab", { name: /^Version 2/ }).count(), 0)
})

test("laptop walkthrough fits the settled artifacts and smaller layouts remain visible", async (t) => {
  const browser = await chromium.launch({ channel: "msedge" })
  t.after(() => browser.close())
  const viewports = [
    [1273, 639], [1255, 649], [1280, 650], [1097, 540],
    [1536, 810], [1280, 720], [1366, 768], [1440, 800], [1440, 900],
    [1024, 560], [1024, 600], [800, 1280], [1280, 800, true], [390, 844, true],
  ]
  for (const [width, height, hasTouch] of viewports) {
    await t.test(`${width}×${height}`, async () => {
      const page = await browser.newPage({ viewport: { width, height }, hasTouch: !!hasTouch })
      page.setDefaultTimeout(6000)
      try {
        await page.goto(process.env.WEB_TEST_URL || "http://localhost:3000/")
        const pinned = width >= 1024 && height >= 560
        const steps = page.getByRole("navigation", { name: "Walkthrough steps" })
        if (pinned) await page.locator("[data-release-progress]").waitFor({ state: "attached" })
        await page.evaluate(() => document.fonts.ready.then(() => true))
        await steps.scrollIntoViewIfNeeded()
        if (width === 1280 && height === 650) {
          const story = page.getByRole("region", { name: "Release planning" })
          await scrollToProgress(story, 0)
          await story.getByText("Forwarded message", { exact: true }).waitFor()
          assert.equal(await story.getByText("Forwarded message", { exact: true }).evaluate((label) =>
            getComputedStyle(label.parentElement.parentElement).opacity
          ), "1")
        }
        for (const [index, label] of ["Inbox", "Team chat", "Requirements"].entries()) {
          await steps.getByRole("link", { name: label }).evaluate((link) => link.click())
          await steps.getByRole("link", { name: label, current: "step" }).waitFor()
          const artifact = page.locator(`[data-release-artifact="${index}"]`)
          await page.waitForFunction((selector) => {
            const element = document.querySelector(selector)
            return element && getComputedStyle(element).opacity === "1" &&
              element.getBoundingClientRect().top < innerHeight
          }, `[data-release-artifact="${index}"]`)
          const geometry = await artifact.evaluate((element) => {
            const stage = element.closest("[data-release-stage]")
            const artifact = element.getBoundingClientRect()
            const section = element.closest("section")
            const header = document.querySelector("[data-landing-header]").getBoundingClientRect()
            return {
              pinned: getComputedStyle(stage).position === "sticky",
              top: artifact.top,
              bottom: artifact.bottom,
              left: artifact.left,
              right: artifact.right,
              navBottom: header.bottom,
              opacity: Number(getComputedStyle(element).opacity),
              overflow: [...section.querySelectorAll("[data-release-scrollable]"), section].some(
                (node) => getComputedStyle(node).overflowY === "auto" && node.scrollHeight > node.clientHeight + 1
              ),
            }
          })
          assert.equal(geometry.pinned, pinned)
          assert.equal(geometry.opacity, 1)
          assert.ok(geometry.left >= 0 && geometry.right <= width + 1, JSON.stringify(geometry))
          assert.ok(geometry.top >= geometry.navBottom - 1 && geometry.top < height, JSON.stringify(geometry))
          if (pinned) {
            assert.ok(geometry.bottom <= height + 1, JSON.stringify(geometry))
            assert.equal(geometry.overflow, false, JSON.stringify(geometry))
          }
          if (hasTouch) {
            const undersized = await artifact.evaluate((element) =>
              [...element.querySelectorAll("button,a,summary")]
                .filter((control) => control.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
                .filter((control) => {
                  const { width, height } = control.getBoundingClientRect()
                  return width < 43.5 || height < 43.5
                })
                .map((control) => control.textContent)
            )
            assert.deepEqual(undersized, [])
          }
        }
        if (width === 1280 && height === 650) {
          const history = page.getByRole("tab", { name: /^Version 1/ })
          await history.click()
          await page.setViewportSize({ width, height: 550 })
          await page.locator("[data-release-progress]").waitFor({ state: "detached" })
          await page.setViewportSize({ width, height: 565 })
          assert.equal(await page.locator("[data-release-progress]").count(), 0)
          await page.setViewportSize({ width, height: 580 })
          await page.locator("[data-release-progress]").waitFor({ state: "attached" })
          await waitForProgress(page, 2.78)
          assert.equal(await history.getAttribute("aria-selected"), "true")
          assert.equal(await history.evaluate((tab) => document.activeElement === tab), true)
        }
        if (width === 1024 && height === 560) {
          await page.emulateMedia({ reducedMotion: "reduce" })
          await page.locator("[data-release-progress]").waitFor({ state: "detached" })
          await page.getByRole("button", { name: "Accept", exact: true }).waitFor()
        }
      } finally {
        await page.close()
      }
    })
  }
})

test("soft checkpoints settle in the scroll direction and release on input", async (t) => {
  const browser = await chromium.launch({ channel: "msedge" })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(process.env.WEB_TEST_URL || "http://localhost:3000/")
  const story = page.getByRole("region", { name: "Release planning" })
  await story.locator(".sticky").waitFor()
  await page.locator("html.lenis").waitFor({ state: "attached" })
  await page.getByRole("link", { name: "How SpecAI helps" }).click()
  await page.waitForFunction(
    () =>
      Math.abs(
        document.getElementById("how").getBoundingClientRect().top - 80
      ) < 2
  )
  const steps = story.getByRole("navigation", { name: "Walkthrough steps" })
  await steps.getByRole("link", { name: "Inbox" }).click()
  await scrollToProgress(story, 0.985)
  await waitForProgress(page, 1.78)
  await page.locator("html.lenis-smooth").waitFor({ state: "detached" })
  await scrollToProgress(story, 0.98)
  await waitForProgress(page, 0.78)
  await page.locator("html.lenis-smooth").waitFor({ state: "detached" })
  await scrollToProgress(story, 0.99)
  await page.locator("html.lenis-smooth").waitFor({ state: "attached" })
  await page.keyboard.press("Shift")
  const cancelledAt = await page.evaluate(() => window.scrollY)
  await page.waitForTimeout(350)
  assert.ok(
    Math.abs((await page.evaluate(() => window.scrollY)) - cancelledAt) < 2
  )
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.locator("html.lenis").waitFor({ state: "detached" })
})

test("native scroll renders reversible intermediate frames and keeps the header in view", async (t) => {
  const browser = await chromium.launch({ channel: "msedge" })
  t.after(() => browser.close())
  for (const viewport of [
    { width: 1440, height: 800 },
    { width: 1366, height: 768 },
  ]) {
    const page = await browser.newPage({ viewport })
    await page.goto(process.env.WEB_TEST_URL || "http://localhost:3000/")
    const story = page.getByRole("region", { name: "Release planning" })
    const shell = story.locator(".sticky")
    await shell.waitFor()
    const proposal = story
      .getByText("Awaiting review", { exact: true })
      .locator("..")
    const opacity = () =>
      proposal.evaluate((el) => Number(getComputedStyle(el).opacity))
    await scrollToProgress(story, 0.46)
    await waitForProgress(page, 0.46)
    await page.waitForTimeout(220)
    const first = await opacity()
    assert.ok(first > 0.35 && first < 0.75)
    await scrollToProgress(story, 2.98)
    await waitForProgress(page, 2.98)
    const bounds = await shell.boundingBox()
    const citation = await story
      .getByRole("button", { name: "Client email · Alex Chen", exact: true })
      .first()
      .boundingBox()
    assert.ok(
      bounds &&
        Math.abs(bounds.y - 64) < 2 &&
        Math.abs(bounds.y + bounds.height - viewport.height) < 2
    )
    assert.ok(
      citation &&
        citation.y >= 64 &&
        citation.y + citation.height < viewport.height
    )
    await story.getByRole("button", { name: "Accept", exact: true }).waitFor()
    await scrollToProgress(story, 0.46)
    await waitForProgress(page, 0.46)
    await page.waitForTimeout(220)
    assert.ok(Math.abs((await opacity()) - first) < 0.07)
    await page.close()
  }
})
