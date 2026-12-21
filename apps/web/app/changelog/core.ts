import "server-only"

import { createHmac } from "node:crypto"
import { errorFields } from "@workspace/logger"
import { unstable_cache } from "next/cache"
import { startCoreLog } from "@/src/server/core-logging"
import type {
  ChangelogAuthor,
  ChangelogEntry,
  ChangelogPage,
} from "@workspace/db/contracts/changelog"
import { changelogQueryString, isChangelogType } from "./query"
import type { ChangelogQuery } from "./query"

const maxAgeMs = 24 * 60 * 60 * 1000
const refreshSeconds = 300
const timeoutMs = 3000

export type ChangelogResult =
  | { kind: "page"; page: ChangelogPage }
  | { kind: "invalid" | "rate-limited" | "unavailable" }

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function isAuthor(value: unknown): value is ChangelogAuthor {
  return (
    object(value) &&
    typeof value.name === "string" &&
    value.name.length <= 128 &&
    (value.login === undefined ||
      (typeof value.login === "string" &&
        /^[a-z0-9][a-z0-9-]{0,38}$/i.test(value.login))) &&
    (value.avatarUrl === undefined ||
      (typeof value.avatarUrl === "string" &&
        /^https:\/\/avatars\.githubusercontent\.com\/u\/\d+(?:\?v=\d+)?$/.test(
          value.avatarUrl
        )))
  )
}

function isEntry(value: unknown): value is ChangelogEntry {
  if (!object(value)) return false
  const {
    title,
    description,
    date,
    type,
    scope,
    breaking,
    author,
    coAuthors,
    shortSha,
    githubUrl,
  } = value
  return (
    typeof title === "string" &&
    title.trim().length > 0 &&
    Array.from(title).length <= 160 &&
    typeof description === "string" &&
    Array.from(description).length <= 1200 &&
    typeof date === "string" &&
    Number.isFinite(Date.parse(date)) &&
    isChangelogType(type) &&
    (scope === null || typeof scope === "string") &&
    typeof breaking === "boolean" &&
    isAuthor(author) &&
    Array.isArray(coAuthors) &&
    coAuthors.length <= 25 &&
    coAuthors.every(isAuthor) &&
    typeof shortSha === "string" &&
    /^[a-f0-9]{7}$/.test(shortSha) &&
    typeof githubUrl === "string" &&
    /^https:\/\/github\.com\/NirajSalunke\/SpecAI\/commit\/[a-f0-9]{40}$/.test(
      githubUrl
    ) &&
    githubUrl.split("/").at(-1)?.startsWith(shortSha) === true
  )
}

function isFacetList(value: unknown, validValue: (input: unknown) => boolean) {
  return (
    Array.isArray(value) &&
    value.length <= 50 &&
    value.every(
      (facet: unknown) =>
        object(facet) &&
        validValue(facet.value) &&
        typeof facet.count === "number" &&
        Number.isSafeInteger(facet.count) &&
        facet.count >= 1
    )
  )
}

function isPage(value: unknown, limit: number): value is ChangelogPage {
  if (!object(value)) return false
  const { items, hasMore, nextCursor, facets, revision, asOf, freshness } =
    value
  const isFacetValue = (facet: unknown) =>
    typeof facet === "string" && facet.length > 0 && facet.length <= 128
  return (
    Array.isArray(items) &&
    items.length <= limit &&
    items.every(isEntry) &&
    typeof hasMore === "boolean" &&
    (hasMore
      ? items.length === limit &&
        typeof nextCursor === "string" &&
        /^[\w-]{1,468}\.[\w-]{43}$/.test(nextCursor)
      : nextCursor === null) &&
    object(facets) &&
    isFacetList(facets.types, isChangelogType) &&
    isFacetList(facets.scopes, isFacetValue) &&
    isFacetList(facets.authors, isFacetValue) &&
    typeof revision === "string" &&
    /^(0|[1-9]\d{0,18})$/.test(revision) &&
    typeof asOf === "string" &&
    Number.isFinite(Date.parse(asOf)) &&
    (freshness === "fresh" || freshness === "stale")
  )
}

function config() {
  const raw = process.env.CORE_BASE_URL
  const key = process.env.CORE_INTERNAL_API_KEY
  if (!raw || !key || !/^\S{32,}$/.test(key) || !URL.canParse(raw)) return null
  const url = new URL(raw)
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    (url.protocol !== "https:" &&
      !(url.protocol === "http:" && loopback && !process.env.VERCEL))
  )
    return null
  return { origin: url.origin, key }
}

class ReadFailure extends Error {
  constructor(readonly result: ChangelogResult) {
    super("Changelog read unavailable for caching")
  }
}

async function fetchPage(
  settings: NonNullable<ReturnType<typeof config>>,
  query: ChangelogQuery
): Promise<ChangelogResult> {
  const url = new URL("/changelog", settings.origin)
  url.search = changelogQueryString(query)
  const trace = startCoreLog("changelog.read")
  let signal: AbortSignal | undefined
  let status: number | undefined
  try {
    signal = AbortSignal.timeout(timeoutMs)
    const response = await fetch(url, {
      headers: { "X-Internal-Key": settings.key, Accept: "application/json" },
      redirect: "error",
      cache: "no-store",
      signal,
    })
    status = response.status
    if (!response.ok) {
      trace.finish({ status, outcome: status >= 400 && status < 500 ? "rejected" : "failed", reason: "upstream_status" })
      if (status === 400) return { kind: "invalid" }
      if (status === 429) return { kind: "rate-limited" }
      return { kind: "unavailable" }
    }
    const body: unknown = await response.json()
    if (isPage(body, Number(query.limit ?? "20"))) {
      trace.finish({ status, outcome: "succeeded" })
      return { kind: "page", page: body }
    }
    trace.finish({ status, outcome: "failed", reason: "invalid_response" })
    return { kind: "unavailable" }
  } catch (error) {
    const reason = signal?.aborted || (error instanceof Error && error.name === "TimeoutError") ? "timeout"
      : status === undefined ? "network_error" : "invalid_json"
    trace.finish({ ...errorFields(error), status, outcome: "failed", reason })
    return { kind: "unavailable" }
  }
}

function dated(result: ChangelogResult): ChangelogResult {
  if (result.kind !== "page") return result
  const age = Date.now() - Date.parse(result.page.asOf)
  if (age > maxAgeMs || age < -60_000) return { kind: "unavailable" }
  if (age > refreshSeconds * 1000)
    return { kind: "page", page: { ...result.page, freshness: "stale" } }
  return result
}

export async function readChangelog(
  query: ChangelogQuery
): Promise<ChangelogResult> {
  const settings = config()
  if (!settings) {
    startCoreLog("changelog.read").finish({ outcome: "failed", reason: "core_not_configured" })
    return { kind: "unavailable" }
  }
  const cacheable = Object.keys(query).every((field) => field === "type")
  if (!cacheable) return dated(await fetchPage(settings, query))

  const keyVersion = createHmac("sha256", settings.key)
    .update("changelog-next-cache")
    .digest("hex")
  try {
    const page = await unstable_cache(
      async () => {
        const result = dated(await fetchPage(settings, query))
        if (result.kind !== "page" || result.page.freshness !== "fresh")
          throw new ReadFailure(result)
        return result.page
      },
      [
        "changelog-v1",
        settings.origin,
        keyVersion,
        changelogQueryString(query),
      ],
      { tags: ["changelog"], revalidate: refreshSeconds }
    )()
    if (Date.now() - Date.parse(page.asOf) > maxAgeMs)
      return dated(await fetchPage(settings, query))
    return dated({ kind: "page", page })
  } catch (error) {
    if (error instanceof ReadFailure) return error.result
    return dated(await fetchPage(settings, query))
  }
}
