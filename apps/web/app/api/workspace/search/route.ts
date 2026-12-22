import { searchWorkspace } from "@/app/workspace/projects-check"

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const query = params.get("q") ?? ""
  const org = params.get("org") ?? ""
  const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }
  if (!/^org_[a-z0-9]+$/i.test(org) || org.length > 100 || query.length > 120 || query.trim().length < 2 ||
    /[\u0000\uD800-\uDFFF]/u.test(query) || params.size !== 2 || !params.has("q") || !params.has("org")) {
    return Response.json({ code: "invalid_search_query" }, { status: 400, headers })
  }
  const result = await searchWorkspace(org, query, request.signal)
  return result.status === 200 && "results" in result
    ? Response.json({ results: result.results }, { headers })
    : Response.json({ code: result.status === 403 || result.status === 401 ? "forbidden" : "search_unavailable" },
      { status: result.status, headers })
}
