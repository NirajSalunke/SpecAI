"use client"

import { useMemo } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { FolderIcon, PlusIcon } from "lucide-react"
import { LinkPending } from "@/app/workspace/link-pending"
import { useWorkspace } from "@/app/workspace/workspace-provider"
import { canCreateProject } from "@/src/stores/workspace-ui-store"
import { SidebarGroup, SidebarGroupAction, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@workspace/ui/components/sidebar"

export function NavProjects() {
  const projects = useWorkspace(state => state.projects)
  const admin = useWorkspace(state => canCreateProject(state.workspace))
  const setDrawer = useWorkspace(state => state.setDrawer)
  const path = usePathname()
  const { isMobile, setOpenMobile } = useSidebar()
  const recent = useMemo(() => [...projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 5), [projects])
  if (!recent.length) return null
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>Recent projects</SidebarGroupLabel>
      {admin && <SidebarGroupAction aria-label="New project" title="New project" onClick={event => {
        const opener = isMobile ? document.querySelector<HTMLElement>("[data-workspace-sidebar-trigger]") : event.currentTarget
        setOpenMobile(false)
        setDrawer("project", opener)
      }}><PlusIcon aria-hidden="true" /></SidebarGroupAction>}
      <SidebarMenu>
        {recent.map(item => {
          const url = "/workspace/" + item.id
          return (
            <SidebarMenuItem key={item.id}>
              <SidebarMenuButton isActive={path === url}
                render={<Link title={item.name} href={url} aria-current={path === url ? "page" : undefined} onNavigate={() => setOpenMobile(false)} />}>
                <FolderIcon aria-hidden="true" /><span className="min-w-0 truncate">{item.name}</span><LinkPending />
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )
}
