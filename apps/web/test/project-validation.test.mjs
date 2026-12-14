import assert from "node:assert/strict"
import test from "node:test"
import { validateProject } from "../app/workspace/project-validation.ts"

test("project validation normalizes whitespace and counts Unicode characters", () => {
  assert.equal(validateProject("  Release\n plan  ", " Notes   here ").name, "Release plan")
  assert.equal(validateProject("A", " Notes   here ").description, "Notes here")
  assert.ok(validateProject(" \n ", "").errors.nameError)
  assert.equal(validateProject("😀".repeat(80), "a".repeat(280)).errors.nameError, undefined)
  assert.equal(validateProject("😀".repeat(80), "a".repeat(280)).errors.descriptionError, undefined)
  assert.ok(validateProject("😀".repeat(81), "a".repeat(281)).errors.nameError)
  assert.ok(validateProject("😀".repeat(81), "a".repeat(281)).errors.descriptionError)
})
