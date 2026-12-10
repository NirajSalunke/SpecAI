import { z } from "zod"
import { curateCommitFields } from "./curate.js"
import type { ChangelogImport } from "@workspace/db"

const sha = z.string().regex(/^[a-f0-9]{40}$/)
const commit = z.object({ sha })
const repo = z.object({
  id: z.number(),
  private: z.boolean(),
  full_name: z.string(),
})
const head = z.object({ object: z.object({ sha }) })
const comparison = z.object({
  status: z.enum(["ahead", "behind", "diverged", "identical"]),
  total_commits: z.number().int().nonnegative(),
  commits: z.array(z.unknown()),
})

export type GitHubSource = {
  owner: string
  repo: string
  repoId: number
  token?: string
}
type Payload = Record<string, unknown>

function fields(value: unknown): Payload {
  return typeof value === "object" && value !== null ? (value as Payload) : {}
}

function project(
  raw: unknown,
  id: string,
  sourcePath: string
): ChangelogImport | undefined {
  const item = fields(raw)
  const details = fields(item.commit)
  const date = z.iso
    .datetime({ offset: true })
    .safeParse(fields(details.committer).date)
  if (!date.success) return undefined

  const author = fields(item.author)
  const login =
    typeof author.login === "string" &&
    /^[a-z\d](?:[a-z\d-]{0,38})(?:\[bot\])?$/i.test(author.login)
      ? author.login
      : null
  const avatar =
    typeof author.avatar_url === "string" &&
    /^https:\/\/avatars\.githubusercontent\.com\/u\/\d+(?:\?v=\d+)?$/.test(
      author.avatar_url
    )
      ? author.avatar_url
      : null
  const curated = curateCommitFields({
    message: details.message,
    parentCount: Array.isArray(item.parents) ? item.parents.length : 0,
    isBot:
      author.type === "Bot" || Boolean(login?.toLowerCase().endsWith("[bot]")),
    htmlUrl: `https://github.com/${sourcePath}/commit/${id}`,
    authorAvatarUrl: avatar,
  })
  return {
    ...curated,
    sha: id,
    committedAt: date.data,
    authorName: curated.isVisible ? (login ?? "Contributor") : "Contributor",
    authorLogin: curated.isVisible ? login : null,
  }
}

export function createGitHubSource(source: GitHubSource, request = fetch) {
  const path = `${source.owner}/${source.repo}`
  const root = `https://api.github.com/repos/${path}`
  const headers = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(source.token ? { Authorization: `Bearer ${source.token}` } : {}),
  }

  async function get(
    route: string,
    signal: AbortSignal,
    missingCompare = false
  ) {
    const response = await request(root + route, {
      headers,
      redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
    }).catch(() => {
      throw new Error("GITHUB_REQUEST_FAILED")
    })
    if (!response.ok) {
      if (missingCompare && response.status === 404) return undefined
      const rateLimited =
        response.status === 429 ||
        (response.status === 403 &&
          response.headers.get("x-ratelimit-remaining") === "0")
      throw new Error(
        rateLimited ? "GITHUB_RATE_LIMITED" : `GITHUB_HTTP_${response.status}`
      )
    }
    return response.json() as Promise<unknown>
  }

  async function currentHead(signal: AbortSignal) {
    return head.parse(await get("/git/ref/heads/main", signal)).object.sha
  }

  return async (previous: string | null, fullHistory = false) => {
    const signal = AbortSignal.timeout(45_000)
    const identity = repo.parse(await get("", signal))
    if (
      identity.private ||
      identity.id !== source.repoId ||
      identity.full_name.toLowerCase() !== path.toLowerCase()
    ) {
      throw new Error("GITHUB_SOURCE_MISMATCH")
    }
    const target = await currentHead(signal)
    const entries: ChangelogImport[] = []
    if (!fullHistory && previous === target)
      return { head: target, entries, skipped: 0 }

    const seen = new Set<string>()
    let skipped = 0
    function collect(items: unknown[]) {
      for (const raw of items) {
        // An unidentifiable commit makes reachability unsafe to apply.
        const { sha: id } = commit.parse(raw)
        if (seen.has(id)) throw new Error("GITHUB_DUPLICATE_COMMIT")
        seen.add(id)
        const entry = project(raw, id, path)
        if (entry) entries.push(entry)
        else skipped++
      }
    }

    let fastForward = false
    if (previous && !fullHistory) {
      const endpoint = `/compare/${previous}...${target}?per_page=100&page=`
      const result = await get(endpoint + "1", signal, true)
      const first = result === undefined ? undefined : comparison.parse(result)
      if (first?.status === "ahead") {
        fastForward = true
        collect(first.commits)
        for (
          let page = 2;
          page <= Math.ceil(first.total_commits / 100);
          page++
        ) {
          const next = comparison.parse(await get(endpoint + page, signal))
          if (
            next.total_commits !== first.total_commits ||
            next.status !== "ahead"
          ) {
            throw new Error("GITHUB_COMPARISON_CHANGED")
          }
          collect(next.commits)
        }
        if (!seen.has(target) || seen.size !== first.total_commits)
          throw new Error("GITHUB_INCOMPLETE_COMPARISON")
      }
    }

    if (!fastForward) {
      for (let page = 1; fullHistory || previous || page <= 20; page++) {
        const items = z
          .array(z.unknown())
          .parse(
            await get(
              `/commits?sha=${target}&per_page=100&page=${page}`,
              signal
            )
          )
        collect(items)
        if (items.length < 100) break
      }
      if (!seen.has(target)) throw new Error("GITHUB_INCOMPLETE_HISTORY")
    }

    if ((await currentHead(signal)) !== target)
      throw new Error("GITHUB_HEAD_MOVED")
    return {
      head: target,
      entries,
      skipped,
      reachable: (fullHistory || previous) && !fastForward ? seen : undefined,
    }
  }
}
