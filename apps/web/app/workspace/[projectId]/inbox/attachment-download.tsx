"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Download } from "lucide-react"
import { Button } from "@workspace/ui/components/button"

export function AttachmentDownload({ href, name }: { href: string; name: string }) {
  const router = useRouter()
  const request = useRef<AbortController | null>(null)
  const [status, setStatus] = useState<"idle" | "loading" | "unavailable" | "error">("idle")
  useEffect(() => () => request.current?.abort(), [])

  async function startDownload() {
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    setStatus("loading")
    try {
      const response = await fetch(href, { cache: "no-store", redirect: "error", signal: controller.signal })
      if (response.status === 404) {
        setStatus("unavailable")
        router.refresh()
        return
      }
      if (!response.ok || response.headers.get("content-type") !== "application/octet-stream") throw new Error("Download failed")
      const file = await response.blob()
      if (controller.signal.aborted) return
      const objectUrl = URL.createObjectURL(file)
      const link = document.createElement("a")
      link.href = objectUrl
      link.download = Array.from(name.replace(/[\p{Cc}\p{Cf}\uD800-\uDFFF\\/]/gu, "_").trim()).slice(0, 160).join("") || "attachment"
      try {
        document.body.append(link)
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
      }
      setStatus("idle")
    } catch {
      if (!controller.signal.aborted) setStatus("error")
    } finally {
      request.current = null
    }
  }

  return (
    <div className="min-w-0">
      <Button type="button" variant="outline" className="min-h-10 rounded-evidence" disabled={status === "loading"}
        onClick={() => void startDownload()} aria-label={status === "loading" ? `Downloading ${name}` : `Download ${name}`}>
        <Download aria-hidden="true" />{status === "loading" ? "Downloading…" : "Download"}
      </Button>
      {status === "unavailable" && <p role="alert" className="mt-1 text-xs text-destructive">This attachment is no longer available.</p>}
      {status === "error" && <p role="alert" className="mt-1 text-xs text-destructive">Download failed. Try again.</p>}
    </div>
  )
}
