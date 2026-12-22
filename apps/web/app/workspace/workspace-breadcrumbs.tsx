import Link from "next/link"
import type { ProjectPage, WorkspaceProject, WorkspaceRoute } from "@/src/stores/workspace-ui-store"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@workspace/ui/components/breadcrumb"

const labels = {
  projects: "Projects",
  settings: "Settings",
  account: "Account",
  project: "Project unavailable",
}

export function WorkspaceBreadcrumbs({ section, project, projectPage }: {
  section: WorkspaceRoute["section"]
  project?: WorkspaceProject
  projectPage?: ProjectPage
}) {
  const current = !project ? labels[section]
    : projectPage === "inbox" ? project.canReadEmail ? "Inbox" : labels.project
    : projectPage === "settings" ? project.canChange ? "Project settings" : labels.project
    : "Overview"
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap text-sm">
        {section === "project" && <>
          <BreadcrumbItem className="shrink-0">
            <BreadcrumbLink render={<Link href="/workspace" />}>Projects</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
        </>}
        {project && <>
          <BreadcrumbItem className="min-w-0">
            {projectPage
              ? <BreadcrumbLink className="truncate" title={project.name} render={<Link href={`/workspace/${project.id}`} />}>
                {project.name}
              </BreadcrumbLink>
              : <span className="truncate" title={project.name}>{project.name}</span>}
          </BreadcrumbItem>
          <BreadcrumbSeparator />
        </>}
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate">{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}
