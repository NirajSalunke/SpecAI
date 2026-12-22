import Link from "next/link"
import type { ProjectPage, WorkspaceProject, WorkspaceRoute } from "@/src/stores/workspace-ui-store"
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@workspace/ui/components/breadcrumb"

const labels = {
  projects: "Projects",
  settings: "Settings",
  account: "Account",
  project: "Project unavailable",
}

export function WorkspaceBreadcrumbs({ section, project, projectPage, owner }: {
  section: WorkspaceRoute["section"]
  project?: WorkspaceProject
  projectPage?: ProjectPage
  owner?: boolean
}) {
  const current = !project ? labels[section]
    : projectPage === "inbox" ? project.canReadEmail ? "Inbox" : labels.project
    : projectPage === "settings" ? project.canChange ? "Project settings" : labels.project
    : projectPage === "access" ? owner ? "Project access" : labels.project
    : project.name
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap text-sm">
        {section === "project" && <>
          <BreadcrumbItem className="hidden shrink-0 sm:inline-flex">
            <BreadcrumbLink render={<Link href="/workspace" />}>Projects</BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator className="hidden sm:inline-flex" />
        </>}
        {project && projectPage && <>
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbLink className="truncate" title={project.name} render={<Link href={`/workspace/${project.id}`} />}>
              {project.name}
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
        </>}
        <BreadcrumbItem className={project && projectPage ? "min-w-0 max-w-[65%] shrink-0" : "min-w-0"}>
          <BreadcrumbPage className="truncate font-medium" title={current}>{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  )
}
