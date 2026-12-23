import { createPublicKey } from "node:crypto"
import { nodeLogOptions } from "@workspace/logger"

export const specaiExtensionOrigin = "chrome-extension://cpkkobiohemijeadfmkpjclnhfaehhob"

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
  const secretKey = env.CLERK_SECRET_KEY
  const publishableKey = env.CLERK_PUBLISHABLE_KEY
  if (!secretKey || !/^sk_(test|live)_\S+$/.test(secretKey))
    throw new Error("Invalid CLERK_SECRET_KEY")
  if (!publishableKey || !/^pk_(test|live)_\S+$/.test(publishableKey))
    throw new Error("Invalid CLERK_PUBLISHABLE_KEY")
  const jwtKey = env.CLERK_JWT_KEY?.replace(/\\n/g, "\n").trim()
  if (!jwtKey?.startsWith("-----BEGIN PUBLIC KEY-----"))
    throw new Error("CLERK_JWT_KEY requires a PEM public key")
  try {
    if (createPublicKey(jwtKey).asymmetricKeyType !== "rsa") throw new Error()
  } catch {
    throw new Error("Invalid RSA public key in CLERK_JWT_KEY")
  }
  const authorizedParties = (env.CLERK_AUTHORIZED_PARTIES ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
  if (!authorizedParties.length) {
    throw new Error("CLERK_AUTHORIZED_PARTIES is required and must contain at least one exact web origin")
  }
  for (const [index, value] of authorizedParties.entries()) {
    if (value === specaiExtensionOrigin) continue
    const origin = URL.canParse(value) ? new URL(value) : null
    if (
      !origin ||
      origin.origin !== value ||
      value.includes("*") ||
      !(
        origin.protocol === "https:" ||
        (origin.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname))
      )
    ) {
      throw new Error(
        `CLERK_AUTHORIZED_PARTIES entry ${index + 1} must be an exact web origin without wildcards or the SpecAI extension origin`
      )
    }
  }
  return {
    databaseUrl: url.href,
    port,
    signingSecret,
    internalKey,
    secretKey,
    publishableKey,
    jwtKey,
    authorizedParties,
    logging: nodeLogOptions(env),
  }
}
