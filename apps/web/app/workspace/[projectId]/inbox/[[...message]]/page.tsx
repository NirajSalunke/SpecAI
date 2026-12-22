import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ChevronRight, File, Inbox, Paperclip } from "lucide-react"
import { getProjectEmail, listProjectEmails, type ProjectEmail, type ProjectEmailSummary } from "../../../projects-check"
import { getWorkspaceAccess, isUuid } from "../../../rbac-check"
import { RetryProjects } from "../../../workspace-shell"
import { AttachmentDownload } from "../attachment-download"
import { InboxListViewport, InboxReaderViewport, InboxSearch } from "../inbox-controls"
import { inboxPath, inboxSearch } from "../inbox-path"

type Result = Awaited<ReturnType<typeof listProjectEmails>>
type Message = Awaited<ReturnType<typeof getProjectEmail>>
const day = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })
const time = new Intl.DateTimeFormat("en", { timeStyle: "short", timeZone: "UTC" })
const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
const sizeFormat = new Intl.NumberFormat("en", { maximumFractionDigits: 1 })

function dateGroups(emails: ProjectEmailSummary[]) {
  const groups = new Map<string, ProjectEmailSummary[]>()
  for (const email of emails) {
    const key = day.format(new Date(email.receivedAt))
    const group = groups.get(key)
    if (group) group.push(email)
    else groups.set(key, [email])
  }
  return Array.from(groups)
}

function InboxMessages({ result, projectId, q, cursor, selected }: {
  result: Result; projectId: string; q: string; cursor?: string; selected?: string
}) {
  if (result.kind === "hidden") return null
  if (result.kind === "error") return <div role="alert" className="p-5 text-sm">
    <p>Couldn’t load emails.</p><RetryProjects />
  </div>
  if (result.kind === "invalid_page") return <div role="alert" className="p-5 text-sm">
    <p>This page of results is unavailable.</p>
    <Link href={inboxPath(projectId, { q })} className="mt-2 inline-flex min-h-10 items-center font-medium text-pine underline">Return to first page</Link>
  </div>
  return (
    <>
      {result.emails.length ? dateGroups(result.emails).map(([label, emails]) => (
        <section key={label} aria-label={label}>
          <h2 className="sticky top-0 z-1 border-b border-sidebar-border bg-sheet px-4 py-2 text-xs font-semibold text-muted-ink">{label}</h2>
          <ul className="divide-y divide-sidebar-border">
            {emails.map(email => (
              <li key={email.id}>
                <Link href={inboxPath(projectId, { emailId: email.id, q, cursor })} prefetch={false} scroll={false}
                  data-email-row={email.id} aria-current={email.id === selected ? "page" : undefined}
                  className="block min-h-14 border-s-2 border-transparent px-3.5 py-2.5 hover:bg-wash focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-[current=page]:border-pine aria-[current=page]:bg-mint aria-[current=page]:text-mint-ink">
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate text-muted-ink">{email.from?.join(", ") || "Unknown sender"}</span>
                    <time className="shrink-0 text-muted-ink" dateTime={email.receivedAt}>{time.format(new Date(email.receivedAt))}</time>
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-sm font-semibold">{email.subject?.trim() || "No subject"}</p>
                    {!!email.attachmentCount && <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-ink"
                      aria-label={`${email.attachmentCount} ${email.attachmentCount === 1 ? "attachment" : "attachments"}`}>
                      <Paperclip aria-hidden="true" className="size-3.5" />{email.attachmentCount}
                    </span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )) : <div className="p-5 text-sm text-muted-ink">
        {q ? "No emails match this search." : cursor ? "No more emails on this page." : "No emails have been received yet."}
      </div>}
      {(cursor || result.nextCursor) && <nav aria-label="Inbox pages" className="flex flex-wrap justify-between gap-2 border-t border-border px-4 py-2 text-sm">
        {cursor && <Link href={inboxPath(projectId, { q })} scroll={false} className="inline-flex min-h-10 items-center text-pine hover:underline">First page</Link>}
        {result.nextCursor && <Link href={inboxPath(projectId, { q, cursor: result.nextCursor })} prefetch={false} scroll={false}
          className="ml-auto inline-flex min-h-10 items-center gap-1 text-pine hover:underline">Next page <ChevronRight aria-hidden="true" className="size-4" /></Link>}
      </nav>}
    </>
  )
}

function fileSize(bytes: number) {
  if (bytes < 1024) return `${sizeFormat.format(bytes)} B`
  if (bytes < 1024 ** 2) return `${sizeFormat.format(bytes / 1024)} KB`
  return `${sizeFormat.format(bytes / 1024 ** 2)} MB`
}

function EmailDetail({ email, projectId }: { email: ProjectEmail; projectId: string }) {
  return (
    <article className="mx-auto w-full max-w-3xl px-4 py-5 sm:px-7 sm:py-7">
      <header className="border-b border-sidebar-border pb-4">
        <h2 data-inbox-reader-title tabIndex={-1} className="wrap-anywhere rounded-sm text-xl font-semibold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
          {email.subject?.trim() || "No subject"}
        </h2>
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-ink">From</dt><dd className="wrap-anywhere">{email.from?.join(", ") || "Unknown sender"}</dd>
          {!!email.to?.length && <><dt className="text-muted-ink">To</dt><dd className="wrap-anywhere">{email.to.join(", ")}</dd></>}
          {!!email.cc?.length && <><dt className="text-muted-ink">Cc</dt><dd className="wrap-anywhere">{email.cc.join(", ")}</dd></>}
          <dt className="text-muted-ink">Received</dt><dd><time dateTime={email.receivedAt}>{date.format(new Date(email.receivedAt))} UTC</time></dd>
        </dl>
      </header>
      {email.text?.trim()
        ? <div className="min-w-0 wrap-anywhere py-5 text-sm leading-relaxed whitespace-pre-wrap">{email.text}</div>
        : <p className="py-5 text-sm text-muted-ink">This email has no readable message body.</p>}
      {!!email.attachments.length && (
        <section aria-labelledby="inbox-attachments" className="border-t border-sidebar-border pt-4">
          <h3 id="inbox-attachments" className="text-sm font-semibold">Attachments ({email.attachments.length})</h3>
          <ul className="mt-2 divide-y divide-sidebar-border rounded-evidence border border-sidebar-border">
            {email.attachments.map(attachment => {
              const name = attachment.fileName?.trim() || "Attachment"
              return <li key={attachment.id} id={`attachment-${attachment.id}`}
                className="flex scroll-mt-4 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 target:bg-wash">
                <div className="flex min-w-0 items-center gap-2">
                  <File aria-hidden="true" className="size-4 shrink-0 text-pine" />
                  <div className="min-w-0">
                    <p className="wrap-anywhere text-sm font-medium">{name}</p>
                    <p className="text-xs text-muted-ink">{fileSize(attachment.byteSize)}</p>
                  </div>
                </div>
                <AttachmentDownload name={name}
                  href={`/api/projects/${projectId}/emails/${email.id}/attachments/${attachment.id}/download`} />
              </li>
            })}
          </ul>
        </section>
      )}
    </article>
  )
}

function Reader({ result, projectId }: { result?: Message; projectId: string }) {
  if (result?.kind === "ok") return <EmailDetail key={result.email.id} email={result.email} projectId={projectId} />
  const title = result?.kind === "hidden" ? "Email unavailable" : result?.kind === "error" ? "Couldn’t load this email" : "Select an email"
  return (
    <div className="grid min-h-60 place-content-center gap-2 p-6 text-center">
      <Inbox aria-hidden="true" className="mx-auto size-6 text-pine" />
      <h2 data-inbox-reader-title tabIndex={-1} className="rounded-sm text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">{title}</h2>
      {result?.kind === "error" && <RetryProjects />}
      {!result && <p className="text-sm text-muted-ink">Open a message to read it and view its attachments.</p>}
    </div>
  )
}

export default async function ProjectInbox({ params, searchParams }: {
  params: Promise<{ projectId: string; message?: string[] }>
  searchParams: Promise<{ q?: string | string[]; cursor?: string | string[] }>
}) {
  const [route, query] = await Promise.all([params, searchParams])
  if (!isUuid(route.projectId) || (route.message && (route.message.length !== 1 || !isUuid(route.message[0])))) notFound()
  const projectId = route.projectId.toLowerCase()
  const selected = route.message?.[0]?.toLowerCase()
  const access = await getWorkspaceAccess()
  const permissions = access?.permissions.projects[projectId]
  if (!access || !permissions?.includes("project:read") || !permissions.includes("project:email_read")) notFound()
  const q = inboxSearch(query.q)
  const cursor = typeof query.cursor === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(query.cursor) ? query.cursor : undefined
  const [result, email] = await Promise.all([
    listProjectEmails(projectId, { q, cursor }),
    selected ? getProjectEmail(projectId, selected) : undefined,
  ])
  if (result.kind === "hidden") notFound()

  return (
    <div className="project-inbox">
      <h1 className="sr-only">Inbox</h1>
      <div className="inbox-panes" data-message-open={selected ? "" : undefined}>
        <section data-inbox-list aria-label="Message list" className="min-h-0 min-w-0 flex-col bg-sheet">
          <header className="grid shrink-0 gap-2 border-b border-sidebar-border px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p aria-hidden="true" className="text-lg font-semibold tracking-tight">Inbox</p>
              {selected && <a data-inbox-jump href="#inbox-reader" className="rounded-sm px-1 text-xs font-medium text-pine underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring">
                Jump to message
              </a>}
            </div>
            <InboxSearch key={JSON.stringify([access.workspaceId, projectId, selected, cursor])}
              projectId={projectId} query={q} selected={selected} cursor={cursor} />
            <p role="status" className="sr-only">
              {result.kind === "ok"
                ? `${result.emails.length} ${result.emails.length === 1 ? "email" : "emails"} ${q ? "on this results page" : "on this page"}.`
                : ""}
            </p>
          </header>
          <InboxListViewport viewKey={JSON.stringify([access.workspaceId, projectId, q, cursor])} selected={selected}>
            <InboxMessages result={result} projectId={projectId} q={q} cursor={cursor} selected={selected} />
          </InboxListViewport>
        </section>
        <section id="inbox-reader" tabIndex={-1} data-inbox-reader aria-label="Email reader"
          className="min-h-0 min-w-0 flex-col bg-paper focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
          {selected && <Link data-inbox-back href={inboxPath(projectId, { q, cursor })} scroll={false}
            className="min-h-11 shrink-0 items-center gap-2 border-b border-border px-4 text-sm font-medium text-pine">
            <ArrowLeft aria-hidden="true" className="size-4" />Back to inbox
          </Link>}
          <InboxReaderViewport key={projectId} selected={selected}><Reader result={email} projectId={projectId} /></InboxReaderViewport>
        </section>
      </div>
    </div>
  )
}
