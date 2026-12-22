import { downloadProjectAttachment } from "@/app/workspace/projects-check"

type Params = { projectId: string; emailId: string; attachmentId: string }
const privateHeaders = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" }

export async function GET(request: Request, { params }: { params: Promise<Params> }) {
  const { projectId, emailId, attachmentId } = await params
  const { status, download } = await downloadProjectAttachment(projectId, emailId, attachmentId, request.signal)
  if (!download) {
    const hidden = status === 401 || status === 403 || status === 404
    return Response.json({ code: hidden ? "not_found" : "attachment_unavailable" },
      { status: hidden ? 404 : 503, headers: privateHeaders })
  }
  const headers = new Headers(privateHeaders)
  headers.set("Content-Type", "application/octet-stream")
  headers.set("Content-Disposition", download.headers.get("content-disposition") ?? "attachment")
  const length = download.headers.get("content-length")
  if (length && /^\d+$/.test(length)) headers.set("Content-Length", length)
  return new Response(download.body, { headers })
}
