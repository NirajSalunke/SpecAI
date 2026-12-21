import assert from "node:assert/strict"
import process from "node:process"
import test from "node:test"
import { authDestination, legacyAuthUrl } from "./auth-routes.ts"

test("legacy links retain repeated query fields and the route owns the mode", () => {
  const url = new URL(legacyAuthUrl("signup", { mode: "signin", redirect_url: "/changelog?a=1", tag: ["a", "b"] }), "https://example.com")
  assert.equal(url.pathname, "/auth")
  assert.deepEqual(url.searchParams.getAll("mode"), ["signup"])
  assert.deepEqual(url.searchParams.getAll("tag"), ["a", "b"])
  assert.equal(url.searchParams.get("redirect_url"), "/changelog?a=1")
})

test("returns to local pages and falls back safely for invalid targets", t => {
  const key = "NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL"
  const previous = process.env[key]
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous })
  process.env[key] = "/changelog"
  assert.equal(authDestination("signin", "/changelog?q=one%20two#release"), "/changelog?q=one%20two#release")
  for (const value of [null, "https://example.com", "//example.com", "/\\example.com", "/%5cexample.com", "/x/..//example.com", "/sign-in", "/sso-callback", "/auth?mode=signup"]) {
    assert.equal(authDestination("signin", value), "/changelog", String(value))
  }
  process.env[key] = "//example.com"
  assert.equal(authDestination("signin"), "/workspace")
  process.env[key] = "/"
  assert.equal(authDestination("signin"), "/workspace")
  assert.equal(authDestination("signin", "/"), "/")
})
