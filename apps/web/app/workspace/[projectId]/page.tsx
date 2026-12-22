import { auth } from "@clerk/nextjs/server"
import { notFound } from "next/navigation"
import { Suspense } from "react"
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
  return (
    <div className={workspacePageFrame}>
      <header className="border-b border-sidebar-border pb-5">
        <ProjectHeading projectId={project.id} name={project.name} />
        {project.description && <p className="mt-2 max-w-prose wrap-anywhere text-sm leading-relaxed text-muted-ink">{project.description}</p>}
        <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-ink">
          <div className="flex gap-1.5"><dt>Created</dt><dd><time dateTime={project.createdAt}>{date.format(new Date(project.createdAt))}</time></dd></div>
          <div className="flex gap-1.5"><dt>Updated</dt><dd><time dateTime={project.updatedAt}>{date.format(new Date(project.updatedAt))}</time></dd></div>
        </dl>
      </header>
      {(canSend || canReadEmail) && (
        <div className="mt-6 grid min-w-0 gap-8">
          {canReadEmail && <Suspense fallback={<RecentEmailsSkeleton />}>
            <RecentEmails projectId={project.id} />
          </Suspense>}
          {canSend && <ProjectIntakeEmail key={project.emailAddress} address={project.emailAddress} />}
        </div>
      )}
    </div>
  )
}
