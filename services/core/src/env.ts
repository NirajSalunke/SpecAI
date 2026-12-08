import { z } from "zod"

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3200),
  CHANGELOG_NAMESPACE: z.enum(["dev", "prod"]),
  CORE_INTERNAL_API_KEY: z.string().min(32).regex(/^\S+$/),
  DATABASE_URL: z.preprocess((value) => value || undefined, z.url({ protocol: /^postgres(?:ql)?$/ }).optional()),
  GITHUB_REPO_ID: z.preprocess((value) => value || undefined, z.string().regex(/^[1-9]\d{0,15}$/).optional()),
  UPSTASH_REDIS_REST_URL: z.preprocess((value) => value || undefined, z.url({ protocol: /^https$/ }).optional()),
  UPSTASH_REDIS_REST_TOKEN: z.preprocess((value) => value || undefined, z.string().min(1).optional()),
}).refine((env) => Boolean(env.UPSTASH_REDIS_REST_URL) === Boolean(env.UPSTASH_REDIS_REST_TOKEN),
  { path: ["UPSTASH_REDIS_REST_URL"], message: "Set the Redis URL and token together" })
  .refine((env) => !env.DATABASE_URL || Boolean(env.GITHUB_REPO_ID),
    { path: ["GITHUB_REPO_ID"], message: "Required when DATABASE_URL is set" })

export function readEnv(input: NodeJS.ProcessEnv) {
  const result = envSchema.safeParse(input)
  if (!result.success) {
    const fields = result.error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`)
    throw new Error(`Invalid core environment:\n${fields.join("\n")}`)
  }
  return result.data
}
