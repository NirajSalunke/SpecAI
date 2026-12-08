import assert from "node:assert/strict"
import { test } from "node:test"
import { curateCommitFields } from "../dist/changelog/curate.js"

test("oversized content is bounded by PostgreSQL character count", () => {
  const fields = curateCommitFields({ message: `FEAT!: ${"😀".repeat(161)}\n\n${"a".repeat(1300)}` })
  assert.equal(fields.type, "feat")
  assert.equal(fields.isBreaking, true)
  assert.equal(Array.from(fields.title).length, 160)
  assert.equal(fields.body.length, 1200)
})

test("empty and malformed messages normalize independently of other commits", () => {
  const results = ["", "  ", "fix: ", null, "odd_type(ui): Update", "FIX: Fine"].map(
    (message) => curateCommitFields({ message }),
  )
  for (const entry of results.slice(0, 4)) {
    assert.equal(entry.title, "Commit omitted")
    assert.equal(entry.hiddenReason, "empty_summary")
    assert.equal(entry.isVisible, false)
  }
  assert.equal(results[4].type, "other")
  assert.equal(results[4].title, "Update")
  assert.equal(results[4].isVisible, true)
  assert.equal(results[5].type, "fix")
  assert.equal(results[5].isVisible, true)
})

test("sensitive messages are omitted and non-HTTPS URLs are discarded", () => {
  for (const message of ["Email a@example.org", "See https://ci.internal/build", "password=NotARealSecret1234"]) {
    const fields = curateCommitFields({ message })
    assert.equal(fields.hiddenReason, "sensitive_text")
    assert.equal(fields.title, "Commit omitted")
    assert.equal(fields.body, "")
  }
  const fields = curateCommitFields({
    message: "fix: Update",
    htmlUrl: "http://example.org/commit",
    authorAvatarUrl: "https://example.org/avatar",
  })
  assert.equal(fields.htmlUrl, null)
  assert.equal(fields.authorAvatarUrl, "https://example.org/avatar")
})
