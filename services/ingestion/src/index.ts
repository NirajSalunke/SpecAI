import { createLogger, errorFields } from "@workspace/logger"
import { createApp } from "./app.js"
import { readEnv } from "./env.js"

const env = readEnv(process.env, { local: process.argv.includes("--local") })
const logger = createLogger({ service: "ingestion", ...env.logging })
const server = createApp(logger).listen(env.port, "0.0.0.0", () => {
  logger.log({
    event: "startup",
    level: "info",
    fields: { outcome: "listening", port: env.port },
  })
})

function shutdown() {
  if (!server.listening) return

  const deadline = setTimeout(() => {
    logger.log({
      event: "shutdown",
      level: "error",
      fields: { outcome: "failed", reason: "timeout" },
    })
    process.exitCode = 1
    server.closeAllConnections()
  }, 10_000)
  deadline.unref()
  server.close((error) => {
    clearTimeout(deadline)
    if (error) {
      logger.log({
        event: "shutdown",
        level: "error",
        fields: {
          outcome: "failed",
          reason: "server_close_failed",
          ...errorFields(error),
        },
      })
      process.exitCode = 1
    }
  })
}

process.once("SIGTERM", shutdown)
process.once("SIGINT", shutdown)
