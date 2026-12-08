export type ChangelogType =
  | "feat" | "fix" | "docs" | "style" | "refactor" | "perf" | "test"
  | "build" | "ci" | "chore" | "revert" | "other"

export type ChangelogAuthor = {
  name: string
  login?: string
  avatarUrl?: string
}

export type ChangelogReadQuery = {
  q?: string
  type?: ChangelogType
  scope?: string
  author?: string
  from?: string
  to?: string
  limit: number
  after?: { committedAt: string; sha: string }
}

export type ChangelogEntry = {
  title: string
  description: string
  date: string
  type: ChangelogType
  scope: string | null
  breaking: boolean
  author: ChangelogAuthor
  coAuthors: ChangelogAuthor[]
  shortSha: string
  githubUrl: string
}

type Facet<Value extends string> = { value: Value; count: number }

export type ChangelogPage = {
  items: ChangelogEntry[]
  hasMore: boolean
  nextCursor: string | null
  facets: {
    types: Facet<ChangelogType>[]
    scopes: Facet<string>[]
    authors: Facet<string>[]
  }
  revision: string
  asOf: string
  freshness: "fresh" | "stale"
}
