export function readEnv(env: NodeJS.ProcessEnv) {
  const url =
    env.DATABASE_URL && URL.canParse(env.DATABASE_URL)
      ? new URL(env.DATABASE_URL)
      : null
  if (
    !url ||
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    !url.hostname
  ) {
    throw new Error("DATABASE_URL must be a Postgres connection URL.")
  }
  const port = Number(env.PORT ?? 3100)
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("PORT must be between 1 and 65535.")
  const signingSecret = env.CLERK_WEBHOOK_SIGNING_SECRET
  if (!signingSecret || !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(signingSecret)) {
    throw new Error(
      "CLERK_WEBHOOK_SIGNING_SECRET must be the Clerk endpoint signing secret."
    )
  }
  const internalKey = env.INTERNAL_API_KEY
  if (!internalKey || internalKey.trim().length < 32)
    throw new Error("INTERNAL_API_KEY must contain at least 32 characters.")
  return { databaseUrl: url.href, port, signingSecret, internalKey }
}
