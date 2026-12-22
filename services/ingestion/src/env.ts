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
  const databaseUrl = env.INGESTION_DATABASE_URL?.trim()
  const signingSecret = env.RESEND_WEBHOOK_SECRET?.trim()
  const apiKey = env.RESEND_API_KEY?.trim()
  const storageUrl = env.INGESTION_SUPABASE_URL?.trim()
  const storageKey = env.INGESTION_SUPABASE_SECRET_KEY?.trim()
  const authUrl = env.AUTH_SERVICE_URL?.trim()
  const authKey = env.AUTH_INTERNAL_API_KEY?.trim()
  const logging = nodeLogOptions(env)
  if (!signingSecret) return { port, logging, resend: undefined }
  if (!authUrl || !authKey || !/^\S{32,}$/.test(authKey) || !URL.canParse(authUrl)) {
    throw new Error("Set AUTH_SERVICE_URL and AUTH_INTERNAL_API_KEY for sender verification.")
  }
  const authOrigin = new URL(authUrl)
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(authOrigin.hostname)
  if (authOrigin.pathname !== "/" || authOrigin.username || authOrigin.password ||
    authOrigin.search || authOrigin.hash ||
    !(authOrigin.protocol === "https:" || (loopback && authOrigin.protocol === "http:"))) {
    throw new Error("Expected an HTTPS Auth origin or an HTTP loopback origin.")
  }
  if (!databaseUrl || !apiKey || !storageUrl || !storageKey) {
    throw new Error(
      "Set the ingestion database URL, Supabase URL and secret key, and Resend API key to enable the webhook."
    )
  }
  if (
    !/^postgres(?:ql)?:\/\//.test(databaseUrl) ||
    !storageUrl.startsWith("https://")
  ) {
    throw new Error(
      "Expected a Postgres connection URL and an HTTPS Supabase project URL."
    )
  }
  return {
    port,
    logging,
    resend: { databaseUrl, signingSecret, apiKey, storageUrl, storageKey, authUrl, authKey },
  }
}
