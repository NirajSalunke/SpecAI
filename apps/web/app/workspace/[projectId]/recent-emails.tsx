import Link from "next/link"
import { ChevronRight, Mail, Paperclip } from "lucide-react"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { getRecentProjectEmails } from "../projects-check"
import { RetryProjects } from "../workspace-shell"
import { inboxPath } from "./inbox/inbox-path"

const receivedDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export function RecentEmailsSkeleton() {
  return (
    <section aria-label="Recent emails" aria-busy="true" className="min-w-0">
      <h2 className="font-semibold">Recent emails</h2>
      <span className="sr-only" role="status">Loading recent emails…</span>
      <div aria-hidden="true" className="mt-4 grid gap-3">
        <Skeleton className="h-10 w-full motion-reduce:animate-none" />
        <Skeleton className="h-10 w-full motion-reduce:animate-none" />
      </div>
    </section>
  )
}

export async function RecentEmails({ projectId }: { projectId: string }) {
  const result = await getRecentProjectEmails(projectId)
  if (result.kind === "hidden") return null
  return (
    <section aria-labelledby="recent-emails" className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="recent-emails" className="font-semibold">Recent emails</h2>
        {result.kind === "ok" && <Link href={inboxPath(projectId)} prefetch={false}
          className="inline-flex min-h-9 items-center gap-1 rounded-evidence px-2 text-sm font-medium text-pine hover:bg-wash">
          Open inbox <ChevronRight aria-hidden="true" className="size-4" />
        </Link>}
      </div>
      {result.kind === "error" ? (
        <div role="alert" className="mt-3">
          <p className="text-sm text-muted-ink">Couldn’t load recent emails.</p>
          <RetryProjects />
        </div>
      ) : result.emails.length === 0 ? (
        <div className="mt-3 flex items-start gap-2 rounded-evidence bg-wash p-3">
          <Mail aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-pine" />
          <p className="text-sm text-muted-ink">No emails have been received for this project yet.</p>
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-sidebar-border rounded-landing-panel border border-sidebar-border bg-sheet">
          {result.emails.map(email => (
            <li key={email.id}>
              <Link href={inboxPath(projectId, { emailId: email.id })} prefetch={false}
                className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-1 rounded-evidence px-3 py-2.5 hover:bg-wash focus-visible:outline-2 focus-visible:outline-ring sm:grid-cols-[auto_minmax(0,1fr)_auto]">
              <Mail aria-hidden="true" className="mt-1 size-4 text-pine" />
              <div className="min-w-0">
                <p className="wrap-anywhere text-sm font-medium">{email.subject?.trim() || "No subject"}</p>
                <p className="wrap-anywhere text-sm text-muted-ink">{email.from?.join(", ") || "Unknown sender"}</p>
              </div>
              <div className="col-start-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-ink sm:col-start-3 sm:justify-end sm:pt-1">
                {email.attachmentCount > 0 && (
                  <span className="inline-flex items-center gap-1" aria-label={`${email.attachmentCount} ${email.attachmentCount === 1 ? "attachment" : "attachments"}`}>
                    <Paperclip aria-hidden="true" className="size-3.5" />{email.attachmentCount}
                  </span>
                )}
                <time dateTime={email.receivedAt}>{receivedDate.format(new Date(email.receivedAt))} UTC</time>
              </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
