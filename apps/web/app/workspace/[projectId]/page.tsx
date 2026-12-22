import { auth } from "@clerk/nextjs/server"
import { notFound } from "next/navigation"
import Link from "next/link"
import { getProject } from "../projects-check"
import { ProjectHeading } from "./project-heading"
import { ProjectIntakeEmail } from "./project-intake-email"
import { RetryProjects } from "../workspace-shell"
import { getWorkspaceAccess } from "../rbac-check"
import { ProjectChange } from "./project-change"

const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" })

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { orgId } = await auth()
  if (!orgId) return null
  const { projectId } = await params
  const [result, access] = await Promise.all([getProject(projectId), getWorkspaceAccess()])
  if (result.kind === "missing") notFound()
  if (result.kind === "error") {
    return <div role="alert" className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12"><h1 className="text-2xl font-semibold">Couldn’t load this project</h1><p className="mt-2 text-muted-ink">{result.message}</p><RetryProjects /></div>
  }

  const project = result.project
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <ProjectHeading projectId={project.id} name={project.name} />
      {project.description && <p className="mt-3 max-w-prose break-words text-muted-ink">{project.description}</p>}
      <dl className="mt-7 flex flex-wrap gap-x-10 gap-y-3 border-t border-border pt-5 text-sm">
        <div><dt className="text-muted-ink">Created</dt><dd><time dateTime={project.createdAt}>{date.format(new Date(project.createdAt))}</time></dd></div>
        <div><dt className="text-muted-ink">Updated</dt><dd><time dateTime={project.updatedAt}>{date.format(new Date(project.updatedAt))}</time></dd></div>
      </dl>
      {access?.permissions.projects[projectId]?.includes("project:change") &&
        <ProjectChange workspaceId={access.workspaceId} projectId={projectId} name={project.name} />}
      {access?.permissions.owner && <Link href={`/workspace/settings?project=${projectId}#members-roles`}
        className="mt-4 inline-flex text-sm font-medium underline">Manage project access</Link>}
      {access?.permissions.projects[projectId]?.includes("project:email_intake") &&
        <ProjectIntakeEmail key={project.emailAddress} address={project.emailAddress} />}
      <p className="mt-8 rounded-landing-panel border border-border bg-sheet p-6 text-muted-ink">No sources or requirements yet.</p>
    </div>
  )
}
