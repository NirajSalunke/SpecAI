"use client"

import type { ComponentProps } from "react"
import { X } from "lucide-react"
import type { ProjectPage, WorkspaceProject, WorkspaceRoute } from "@/src/stores/workspace-ui-store"
import { NavMain } from "@/components/nav-main"
import { NavProject } from "@/components/nav-project"
import { NavProjects } from "@/components/nav-projects"
import { NavUser } from "@/components/nav-user"
import { TeamSwitcher } from "@/components/team-switcher"
import { Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarRail, useSidebar } from "@workspace/ui/components/sidebar"
import { Button } from "@workspace/ui/components/button"

function CloseWorkspaceNavigation() {
  const { isMobile, setOpenMobile } = useSidebar()
  if (!isMobile) return null
  return <Button type="button" variant="ghost" size="icon" aria-label="Close navigation"
    className="size-11 shrink-0 rounded-evidence" onClick={() => setOpenMobile(false)}>
    <X aria-hidden="true" />
  </Button>
}

export function AppSidebar({ section, project, projectPage, ...props }: ComponentProps<typeof Sidebar> & {
  section: WorkspaceRoute["section"]
  project?: WorkspaceProject
  projectPage?: ProjectPage
}) {
  return (
    <Sidebar collapsible="icon" data-workspace-sidebar
      mobileNavigation={{
        label: "Workspace navigation",
        finalFocus: () => document.querySelector<HTMLElement>("[data-workspace-sidebar-trigger]") ?? true,
        overlayClassName: "workspace-sidebar-overlay",
      }}
      {...props}>
      <SidebarHeader className="min-h-(--workspace-header-height) justify-center py-0">
        <div className="flex items-center gap-1">
          <div className="min-w-0 flex-1"><TeamSwitcher /></div>
          <CloseWorkspaceNavigation />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label={project ? "Project navigation" : "Workspace navigation"}
          className="workspace-sidebar-navigation" key={project ? "project" : "workspace"}>
          {project ? <NavProject project={project} projectPage={projectPage} /> : <><NavMain section={section} /><NavProjects /></>}
        </nav>
      </SidebarContent>
      <SidebarFooter><NavUser /></SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
