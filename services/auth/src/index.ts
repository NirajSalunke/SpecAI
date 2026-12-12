import { connectDatabase, processUserChange, processWorkspaceChange, resolveWorkspace } from "@workspace/db"
import { createApp } from "./app.js"
import { readEnv } from "./env.js"

import { authorizeHandler, lookupMembership, sessionVerifier } from "./authorize.js"

const env = readEnv(process.env)
const connection = connectDatabase(env.databaseUrl)
const app = createApp(
  env.signingSecret,
  env.internalKey,
  (change) => processUserChange(connection.db, change),
  (change) => processWorkspaceChange(connection.db, change),
  authorizeHandler(sessionVerifier(env), (org, user) => resolveWorkspace(connection.db, org, user,
    () => lookupMembership(env.secretKey, org, user))),
)
const server = app.listen(env.port, "0.0.0.0", () =>
  console.info("Auth service listening", { port: env.port })
)
function shutdown() {
  server.close(() => {
    void connection.close()
  })
}
process.once("SIGTERM", shutdown)
process.once("SIGINT", shutdown)
