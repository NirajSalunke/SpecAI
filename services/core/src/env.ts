import { z } from "zod"
import { nodeLogOptions } from "@workspace/logger"

const optional = <T extends z.ZodType>(schema: T) => z.preprocess((value) => value || undefined, schema.optional())
const secret = z.string().min(32).regex(/^\S+$/)

function destination(path: string) {
  return z.url({ protocol: /^https$/ }).refine((value) => {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return url.pathname === path && !url.search && !url.hash && !url.username && !url.password
  }, `Expected an HTTPS URL ending in ${path}`)
}

const authOrigin = z.url().refine(value => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  return (url.protocol === "https:" || (url.protocol === "http:" && loopback)) &&
    url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password
}, "Expected an HTTPS origin or an HTTP loopback origin")

const deliveryFields = [
  "GITHUB_WEBHOOK_SECRET", "QSTASH_TOKEN", "QSTASH_CURRENT_SIGNING_KEY", "QSTASH_NEXT_SIGNING_KEY",
  "CHANGELOG_WORKER_URL", "CHANGELOG_REVALIDATE_URL", "CHANGELOG_REVALIDATE_SECRET",
] as const

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3200),
  CHANGELOG_NAMESPACE: z.enum(["dev", "prod"]),
  CORE_INTERNAL_API_KEY: z.string().min(32).regex(/^\S+$/),
  AUTH_SERVICE_URL: optional(authOrigin),
  AUTH_INTERNAL_API_KEY: optional(secret),
  CORE_INBOX_SUPABASE_URL: optional(destination("/")),
  CORE_INBOX_SUPABASE_SECRET_KEY: optional(z.string().regex(/^sb_secret_[A-Za-z0-9_-]+$/)),
  DATABASE_URL: z.preprocess((value) => value || undefined, z.url({ protocol: /^postgres(?:ql)?$/ }).optional()),
  GITHUB_REPO_ID: z.preprocess((value) => value || undefined, z.string().regex(/^[1-9]\d{0,15}$/).optional()),
  UPSTASH_REDIS_REST_URL: z.preprocess((value) => value || undefined, z.url({ protocol: /^https$/ }).optional()),
  UPSTASH_REDIS_REST_TOKEN: z.preprocess((value) => value || undefined, z.string().min(1).optional()),
  GITHUB_TOKEN: optional(z.string().min(1)),
  GITHUB_WEBHOOK_SECRET: optional(secret),
  QSTASH_URL: z.preprocess((value) => value || undefined,
    z.enum(["https://qstash.upstash.io", "https://qstash-eu-central-1.upstash.io", "https://qstash-us-east-1.upstash.io"])
      .default("https://qstash.upstash.io")),
  QSTASH_TOKEN: optional(z.string().min(1)),
  QSTASH_CURRENT_SIGNING_KEY: optional(z.string().min(1)),
  QSTASH_NEXT_SIGNING_KEY: optional(z.string().min(1)),
  CHANGELOG_WORKER_URL: optional(destination("/internal/changelog/worker")),
  CHANGELOG_REVALIDATE_URL: optional(destination("/api/revalidate/changelog")),
  CHANGELOG_REVALIDATE_SECRET: optional(secret),
}).refine((env) => Boolean(env.UPSTASH_REDIS_REST_URL) === Boolean(env.UPSTASH_REDIS_REST_TOKEN),
  { path: ["UPSTASH_REDIS_REST_URL"], message: "Set the Redis URL and token together" })
  .superRefine((env, ctx) => {
    if (env.CORE_INBOX_SUPABASE_URL || env.CORE_INBOX_SUPABASE_SECRET_KEY) {
      for (const field of ["CORE_INBOX_SUPABASE_URL", "CORE_INBOX_SUPABASE_SECRET_KEY", "AUTH_SERVICE_URL",
        "AUTH_INTERNAL_API_KEY", "DATABASE_URL"] as const) {
        if (!env[field]) ctx.addIssue({ code: "custom", path: [field], message: "Required for inbox downloads" })
      }
    }
    if (env.AUTH_SERVICE_URL || env.AUTH_INTERNAL_API_KEY) {
      for (const field of ["AUTH_SERVICE_URL", "AUTH_INTERNAL_API_KEY", "DATABASE_URL"] as const) {
        if (!env[field]) ctx.addIssue({ code: "custom", path: [field], message: "Required for projects" })
      }
    }
    if (!deliveryFields.some((field) => env[field])) return
    for (const field of [...deliveryFields, "DATABASE_URL", "GITHUB_REPO_ID", "UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"] as const) {
      if (!env[field]) ctx.addIssue({ code: "custom", path: [field], message: "Required for changelog delivery" })
    }
  })

export function readEnv(input: NodeJS.ProcessEnv) {
  const result = envSchema.safeParse(input)
  if (!result.success) {
    const fields = result.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`)
    throw new Error(`Invalid core environment:\n${fields.join("\n")}`)
  }
  return { ...result.data, logging: nodeLogOptions(input) }
}
