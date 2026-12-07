export type AuthMode = "signin" | "signup"
export type AuthQuery = Record<string, string | string[] | undefined>
export const workspacePath = "/workspace"

export function authUrl(mode: AuthMode, query = new URLSearchParams()) {
  const params = new URLSearchParams(query)
  params.set("mode", mode)
  return `/auth?${params}`
}

export function legacyAuthUrl(mode: AuthMode, query: AuthQuery) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") params.append(key, value)
    else value?.forEach((item) => params.append(key, item))
  }
  return authUrl(mode, params)
}

// Return only root-relative destinations, including after URL normalization.
function localDestination(value?: string | null) {
  if (!value?.startsWith("/") || value.startsWith("//") || /[\\\s]/u.test(value)) return
  const url = new URL(value, "https://specai.invalid")
  if (url.pathname.startsWith("//") || /%2f|%5c/i.test(url.pathname)) return
  if (/^\/(auth|sign-in|sign-up|sso-callback)(\/|$)/i.test(url.pathname)) return
  return url.pathname + url.search + url.hash
}

export function authDestination(mode: AuthMode, requested?: string | null) {
  const fallback = mode === "signup"
    ? process.env.NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL
    : process.env.NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL
  // Existing deployments may still have the previous homepage fallback.
  const configured = localDestination(fallback)
  return localDestination(requested) ?? (configured === "/" ? workspacePath : configured ?? workspacePath)
}
