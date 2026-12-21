import { connectDatabase, syncChangelog } from "@workspace/db"
import { createLogger, errorFields } from "@workspace/logger"
import { z } from "zod"
import { createGitHubSource } from "./github.js"

const args = process.argv.slice(2)
const fullHistory = args.length === 1 && args[0] === "--full-history"
if (args.length && !fullHistory) {
  console.error(
    "Usage: pnpm --filter @specai/core changelog:sync [--full-history]"
  )
  process.exit(1)
}

const parsed = z
  .object({
    CHANGELOG_NAMESPACE: z.literal("dev").default("dev"),
    DATABASE_URL: z.string().refine((value) => {
      if (!URL.canParse(value)) return false
      const url = new URL(value)
      return (
        ["postgres:", "postgresql:"].includes(url.protocol) &&
        /^specai_core_dev\.[a-z0-9]+$/.test(url.username) &&
        url.hostname.endsWith(".pooler.supabase.com") &&
        url.port === "6543" &&
        url.searchParams.get("sslmode") === "require"
      )
    }),
    GITHUB_OWNER: z.literal("NirajSalunke").default("NirajSalunke"),
    GITHUB_REPO: z.literal("SpecAI").default("SpecAI"),
    GITHUB_REPO_ID: z.coerce.number().int().positive(),
    GITHUB_BRANCH: z.literal("main").default("main"),
    GITHUB_TOKEN: z.string().optional(),
  })
  .safeParse(process.env)

if (!parsed.success) {
  const invalid = parsed.error.issues.map((issue) => issue.path.join("."))
  console.error("Invalid changelog sync settings", { fields: invalid })
  process.exit(1)
}

const env = parsed.data
const github = createGitHubSource({
  owner: env.GITHUB_OWNER,
  repo: env.GITHUB_REPO,
  repoId: env.GITHUB_REPO_ID,
  token: env.GITHUB_TOKEN || undefined,
})
const connection = connectDatabase(env.DATABASE_URL)
const logger = createLogger({ service: "core", environment: "development" })
try {
  let skipped = 0
  const result = await syncChangelog(
    connection.db,
    env.CHANGELOG_NAMESPACE,
    `github:${env.GITHUB_REPO_ID}:${env.GITHUB_BRANCH}`,
    async (previous) => {
      const plan = await github(previous, fullHistory)
      skipped = plan.skipped
      return plan
    },
    { force: fullHistory }
  )
  logger.log({ event: "changelog", level: "info", fields: {
    operation: "changelog.cli_sync", outcome: result.status, skipped_count: skipped,
    revision: result.status === "busy" ? undefined : result.revision,
    cache_revision: result.status === "busy" ? undefined : result.cacheRevision,
    imported_count: result.status === "busy" ? undefined : result.imported,
  } })
} catch (error) {
  logger.log({ event: "changelog", level: "error", fields: {
    operation: "changelog.cli_sync", outcome: "failed", reason: "sync_failed", ...errorFields(error),
  } })
  process.exitCode = 1
} finally {
  await connection.close()
}
