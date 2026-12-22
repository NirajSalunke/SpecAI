import { createApp } from "./app.js"
import { createAuthClient, createProjectsRouter } from "./projects.js"
import { createInboxStorageReader } from "./project-inbox.js"
import { createWorkspaceAccessRouter } from "./workspace-access.js"
import { readEnv } from "./env.js"
import { createLogger, errorFields } from "@workspace/logger"
import {
  connectDatabase,
  createChangelogDeliveries,
  createChangelogReader,
  createProjectsRepository,
  createProjectInboxRepository,
  syncChangelog,
} from "@workspace/db"
import {
  createChangelogReadService,
  createRedisCache,
} from "./changelog/read.js"
import { createChangelogDeliveryRoutes } from "./changelog/delivery.js"
import { createGitHubSource } from "./changelog/github.js"
import { createChangelogProviders } from "./changelog/providers.js"

const env = readEnv(process.env)
const logger = createLogger({ service: "core", ...env.logging })
const connection = env.DATABASE_URL
  ? connectDatabase(env.DATABASE_URL)
  : undefined
const redis =
  env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
    ? createRedisCache(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN)
    : undefined
const changelog =
  connection && env.GITHUB_REPO_ID
    ? createChangelogReadService(
        createChangelogReader(
          connection.db,
          env.CHANGELOG_NAMESPACE,
          env.GITHUB_REPO_ID
        ),
        env.CHANGELOG_NAMESPACE,
        env.GITHUB_REPO_ID,
        env.CORE_INTERNAL_API_KEY,
        redis
      )
    : undefined
const delivery = createDelivery()
const projects = connection && env.AUTH_SERVICE_URL && env.AUTH_INTERNAL_API_KEY
  ? createProjectsRouter(createProjectsRepository(connection.db),
      createAuthClient(env.AUTH_SERVICE_URL, env.AUTH_INTERNAL_API_KEY, undefined, logger), {
        repository: createProjectInboxRepository(connection.db),
        download: env.CORE_INBOX_SUPABASE_URL && env.CORE_INBOX_SUPABASE_SECRET_KEY
          ? createInboxStorageReader(env.CORE_INBOX_SUPABASE_URL, env.CORE_INBOX_SUPABASE_SECRET_KEY) : undefined,
      })
  : undefined
const workspaceAccess = env.AUTH_SERVICE_URL && env.AUTH_INTERNAL_API_KEY
  ? createWorkspaceAccessRouter(env.AUTH_SERVICE_URL, env.AUTH_INTERNAL_API_KEY)
  : undefined
const app = createApp(env.CORE_INTERNAL_API_KEY, changelog, delivery, projects, logger, workspaceAccess)
const server = app.listen(env.PORT, "0.0.0.0", () => {
  logger.log({ event: "startup", level: "info", fields: { outcome: "listening", port: env.PORT } })
})

function shutdown() {
  const deadline = setTimeout(() => {
    logger.log({ event: "shutdown", level: "error", fields: { outcome: "failed", reason: "timeout" } })
    process.exitCode = 1
    server.closeAllConnections()
  }, 10_000)
  deadline.unref()
  server.close(async (error) => {
    if (error) {
      logger.log({ event: "shutdown", level: "error", fields: { outcome: "failed", reason: "server_close_failed", ...errorFields(error) } })
      process.exitCode = 1
    }
    try {
      await connection?.close()
    } catch (error) {
      logger.log({ event: "shutdown", level: "error", fields: { outcome: "failed", reason: "database_close_failed", ...errorFields(error) } })
      process.exitCode = 1
    } finally {
      clearTimeout(deadline)
    }
  })
}

process.once("SIGTERM", shutdown)
process.once("SIGINT", shutdown)

function createDelivery() {
  const readService = changelog
  if (
    !connection ||
    !readService ||
    !env.GITHUB_REPO_ID ||
    !env.GITHUB_WEBHOOK_SECRET ||
    !env.QSTASH_TOKEN ||
    !env.QSTASH_CURRENT_SIGNING_KEY ||
    !env.QSTASH_NEXT_SIGNING_KEY ||
    !env.CHANGELOG_WORKER_URL ||
    !env.CHANGELOG_REVALIDATE_URL ||
    !env.CHANGELOG_REVALIDATE_SECRET
  )
    return

  const db = connection.db
  const source = `github:${env.GITHUB_REPO_ID}:main`
  const providers = createChangelogProviders({
    qstashUrl: env.QSTASH_URL,
    token: env.QSTASH_TOKEN,
    currentSigningKey: env.QSTASH_CURRENT_SIGNING_KEY,
    nextSigningKey: env.QSTASH_NEXT_SIGNING_KEY,
    workerUrl: env.CHANGELOG_WORKER_URL,
    revalidateUrl: env.CHANGELOG_REVALIDATE_URL,
    revalidateSecret: env.CHANGELOG_REVALIDATE_SECRET,
  })
  const plan = createGitHubSource({
    owner: "NirajSalunke",
    repo: "SpecAI",
    repoId: Number(env.GITHUB_REPO_ID),
    token: env.GITHUB_TOKEN,
  })
  return createChangelogDeliveryRoutes({
    githubSecret: env.GITHUB_WEBHOOK_SECRET,
    repoId: env.GITHUB_REPO_ID,
    deliveries: createChangelogDeliveries(db, env.CHANGELOG_NAMESPACE, source),
    enqueue: providers.enqueue,
    verifyWorker: providers.verifyWorker,
    sync: () => syncChangelog(db, env.CHANGELOG_NAMESPACE, source, plan),
    async publish(revision) {
      await readService.publish(revision)
      const defaults = readService.parse({})
      if (defaults) await readService.get(defaults).catch(() => undefined)
      await providers.revalidate()
    },
  }, logger)
}
