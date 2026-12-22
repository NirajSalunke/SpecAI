import { connectDatabase, createRbacRepository, processUserChange, processWorkspaceChange, resolveWorkspace } from "@workspace/db"
import { createLogger } from "@workspace/logger"
import { createApp } from "./app.js"
import { readEnv } from "./env.js"

import { authorizeHandler, lookupMembership, sessionVerifier } from "./authorize.js"
import { createRbacRouter } from "./rbac.js"
import { emailSenderHandler, lookupVerifiedSender } from "./email-sender.js"

const env = readEnv(process.env)
const logger = createLogger({ service: "auth", ...env.logging })
const connection = connectDatabase(env.databaseUrl)
const verify = sessionVerifier(env)
const lookup = (org: string, user: string) => lookupMembership(env.secretKey, org, user)
const rbac = createRbacRepository(connection.db)
const app = createApp(
  env.signingSecret,
  env.internalKey,
  (change) => processUserChange(connection.db, change),
  (change) => processWorkspaceChange(connection.db, change),
  authorizeHandler(verify, (org, user) => resolveWorkspace(connection.db, org, user, () => lookup(org, user))),
  logger,
  createRbacRouter(rbac, verify, lookup),
  emailSenderHandler(rbac, lookupVerifiedSender(env.secretKey), lookup),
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
