import { createApp } from "./app.js"
import { readEnv } from "./env.js"
import { connectDatabase, createChangelogReader } from "@workspace/db"
import { createChangelogReadService, createRedisCache } from "./changelog/read.js"

const env = readEnv(process.env)
const connection = env.DATABASE_URL ? connectDatabase(env.DATABASE_URL) : undefined
const redis = env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN
  ? createRedisCache(env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN)
  : undefined
const changelog = connection && env.GITHUB_REPO_ID
  ? createChangelogReadService(createChangelogReader(connection.db, env.CHANGELOG_NAMESPACE, env.GITHUB_REPO_ID),
    env.CHANGELOG_NAMESPACE, env.GITHUB_REPO_ID, env.CORE_INTERNAL_API_KEY, redis)
  : undefined
const app = createApp(env.CORE_INTERNAL_API_KEY, changelog)
const server = app.listen(env.PORT, "0.0.0.0", () => {
  console.info("Core service listening", { port: env.PORT, namespace: env.CHANGELOG_NAMESPACE })
})

function shutdown() {
  const deadline = setTimeout(() => {
    console.error("Core shutdown timed out")
    process.exitCode = 1
    server.closeAllConnections()
  }, 10_000)
  deadline.unref()
  server.close(async (error) => {
    if (error) {
      console.error("Core shutdown failed", { code: error.name })
      process.exitCode = 1
    }
    try {
      await connection?.close()
    } catch {
      console.error("Core database shutdown failed")
      process.exitCode = 1
    } finally {
      clearTimeout(deadline)
    }
  })
}

process.once("SIGTERM", shutdown)
process.once("SIGINT", shutdown)
