import type { ChangelogType } from "@workspace/db/contracts/changelog"

export const changelogTypes = {
  feat: "Feature",
  fix: "Fix",
  docs: "Docs",
  style: "Style",
  refactor: "Refactor",
  perf: "Performance",
  test: "Tests",
  build: "Build",
  ci: "CI",
  chore: "Maintenance",
  revert: "Revert",
  other: "Other",
} satisfies Record<ChangelogType, string>

const fields = [
  "q",
  "type",
  "scope",
  "author",
  "from",
  "to",
  "limit",
  "cursor",
] as const
export type ChangelogQuery = Partial<Record<(typeof fields)[number], string>>
export type SearchParams = Record<string, string | string[] | undefined>

export function normalizeChangelogQuery(input: SearchParams) {
  const query: ChangelogQuery = {}
  for (const name of fields) {
    const raw = input[name]
    if (Array.isArray(raw)) return null
    const value = raw?.trim()
    if (!value) continue
    query[name] =
      name === "q"
        ? value.replace(/\s+/g, " ")
        : name === "author"
          ? value.toLowerCase()
          : value
  }
  if (query.limit === "20") delete query.limit
  if (
    (query.q && query.q.length > 100) ||
    (query.scope && query.scope.length > 128) ||
    (query.type && !isChangelogType(query.type)) ||
    (query.author && !/^[a-z0-9][a-z0-9-]{0,38}$/.test(query.author)) ||
    (query.limit && !/^(?:[1-9]|[1-4][0-9]|50)$/.test(query.limit)) ||
    (query.cursor && !/^[\w-]{1,468}\.[\w-]{43}$/.test(query.cursor)) ||
    [query.from, query.to].some((date) => date && !isUtcDay(date)) ||
    (query.from && query.to && query.from > query.to) ||
    query.q?.includes("\0") ||
    query.scope?.includes("\0")
  )
    return null
  return query
}

export function isChangelogType(value: unknown): value is ChangelogType {
  return typeof value === "string" && Object.hasOwn(changelogTypes, value)
}

function isUtcDay(value: string) {
  return (
    /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) &&
    !value.startsWith("0000-") &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
}

export function changelogQueryString(query: ChangelogQuery) {
  const params = new URLSearchParams()
  for (const field of fields) {
    if (query[field]) params.set(field, query[field])
  }
  return params.toString()
}

export function changelogHref(query: ChangelogQuery) {
  const search = changelogQueryString(query)
  return search ? `/changelog?${search}` : "/changelog"
}
