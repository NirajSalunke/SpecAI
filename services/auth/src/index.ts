import { connectDatabase, processUserChange, processWorkspaceChange, resolveWorkspace } from "@workspace/db"
import { createLogger } from "@workspace/logger"
import { createApp } from "./app.js"
import { readEnv } from "./env.js"

import { authorizeHandler, lookupMembership, sessionVerifier } from "./authorize.js"

const env = readEnv(process.env)
const logger = createLogger({ service: "auth", ...env.logging })
const connection = connectDatabase(env.databaseUrl)
const app = createApp(
  env.signingSecret,
  env.internalKey,
  (change) => processUserChange(connection.db, change),
  (change) => processWorkspaceChange(connection.db, change),
  authorizeHandler(sessionVerifier(env), (org, user) => resolveWorkspace(connection.db, org, user,
    () => lookupMembership(env.secretKey, org, user))),
  logger,
)
const server = app.listen(env.port, "0.0.0.0", () =>
  logger.log({ event: "startup", level: "info", fields: { outcome: "listening", port: env.port } })
)
function shutdown() {
  server.close(() => {
    void connection.close()
  })
}
process.once("SIGTERM", shutdown)
process.once("SIGINT", shutdown)
