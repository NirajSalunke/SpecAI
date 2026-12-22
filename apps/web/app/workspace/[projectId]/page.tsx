import { auth } from "@clerk/nextjs/server"
import { notFound } from "next/navigation"
import Link from "next/link"
import { Suspense } from "react"
import { Settings2, ShieldCheck } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { getProject } from "../projects-check"
import { ProjectHeading } from "./project-heading"
import { ProjectIntakeEmail } from "./project-intake-email"
import { RetryProjects } from "../workspace-shell"
import { getWorkspaceAccess } from "../rbac-check"
import { WorkspaceErrorNotice } from "../workspace-ui"
import { workspacePageFrame } from "../workspace-skeletons"
import { RecentEmails, RecentEmailsSkeleton } from "./recent-emails"

const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { orgId } = await auth()
  if (!orgId) return null
  const { projectId } = await params
  const [result, access] = await Promise.all([getProject(projectId), getWorkspaceAccess()])
  if (result.kind === "missing") notFound()
  if (result.kind === "error") return <div className={workspacePageFrame}>
    <WorkspaceErrorNotice title="Couldn’t load this project" description={result.message}><RetryProjects /></WorkspaceErrorNotice>
  </div>

  const project = result.project
  const permissions = access?.permissions.projects[project.id] ?? []
  const canSend = permissions.includes("project:email_intake")
  const canReadEmail = permissions.includes("project:email_read")
  const canChange = permissions.includes("project:change")
  const overview = "/workspace/" + project.id
  return (
    <div className={workspacePageFrame}>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <ProjectHeading projectId={project.id} name={project.name} />
          {project.description && <p className="mt-2 max-w-prose wrap-anywhere text-sm text-muted-ink">{project.description}</p>}
        </div>
        {(canChange || access?.permissions.owner) && <div className="flex flex-wrap gap-2">
          {access?.permissions.owner && <Button nativeButton={false} variant="outline" className="min-h-10 rounded-evidence" render={
            <Link href={`/workspace/settings?project=${project.id}#members-roles`} />
          }><ShieldCheck aria-hidden="true" />Project access</Button>}
          {canChange && <Button nativeButton={false} variant="outline" className="min-h-10 rounded-evidence" render={
            <Link href={overview + "/settings"} />
          }><Settings2 aria-hidden="true" />Project settings</Button>}
        </div>}
      </header>
      <div className={canSend || canReadEmail ? "mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_15rem]" : "mt-6 max-w-lg"}>
        {(canSend || canReadEmail) && <div className="grid min-w-0 gap-4">
          {canSend && <ProjectIntakeEmail key={project.emailAddress} address={project.emailAddress} />}
          {canReadEmail && <Suspense fallback={<RecentEmailsSkeleton />}>
            <RecentEmails projectId={project.id} />
          </Suspense>}
        </div>}
        <section aria-labelledby="project-details" className="workspace-panel">
          <h2 id="project-details" className="font-semibold">Project details</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-sm lg:grid-cols-1">
            <div><dt className="text-muted-ink">Created</dt><dd><time dateTime={project.createdAt}>{date.format(new Date(project.createdAt))}</time></dd></div>
            <div><dt className="text-muted-ink">Updated</dt><dd><time dateTime={project.updatedAt}>{date.format(new Date(project.updatedAt))}</time></dd></div>
          </dl>
        </section>
      </div>
    </div>
  )
}
