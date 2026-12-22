"use client"

import { useId, useState } from "react"
import { Copy } from "lucide-react"
import { Button } from "@workspace/ui/components/button"

export function ProjectIntakeEmail({ address }: { address?: string | null }) {
  const headingId = useId()
  const [feedback, setFeedback] = useState("")

  async function copyAddress() {
    if (!address) return
    try {
      await navigator.clipboard.writeText(address)
      setFeedback("Email address copied.")
    } catch {
      setFeedback("Couldn’t copy automatically. Select the address to copy it.")
    }
  }

  return (
    <section aria-labelledby={headingId} className="workspace-panel">
      <h2 id={headingId} className="font-semibold">Project intake email</h2>
      {address ? (
        <>
          <p className="mt-1 text-sm text-muted-ink">Send emails and attachments to this address to add them to the project.</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-evidence border border-border bg-wash p-2.5">
            <code className="min-w-0 select-all text-sm [overflow-wrap:anywhere]">{address}</code>
            <Button type="button" variant="outline" onClick={copyAddress} className="min-h-10 shrink-0 rounded-evidence">
              <Copy aria-hidden="true" /> Copy address
            </Button>
          </div>
          <p role="status" className={feedback ? "mt-2 text-sm text-muted-ink" : "sr-only"}>{feedback}</p>
        </>
      ) : (
        <p className="mt-1 text-sm text-muted-ink">An intake address hasn’t been assigned to this project yet.</p>
      )}
    </section>
  )
}
