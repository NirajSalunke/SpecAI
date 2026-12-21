import { nodeLogOptions } from "@workspace/logger"

export function readEnv(env: NodeJS.ProcessEnv, { local = false } = {}) {
  const fallbackPort = env.PORT_INGESTION || "3300"
  const portValue = local ? fallbackPort : env.PORT || fallbackPort
  const port = Number(portValue)
  if (
    !/^\d+$/.test(portValue) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error("Ingestion port must be an integer between 1 and 65535.")
  }
  return { port, logging: nodeLogOptions(env) }
}
