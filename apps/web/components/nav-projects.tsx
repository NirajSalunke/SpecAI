"use client"

import { useMemo } from "react"
import Link from "next/link"
import { FolderIcon } from "lucide-react"
import { LinkPending } from "@/app/workspace/link-pending"
import { useWorkspace } from "@/app/workspace/workspace-provider"
import { SidebarGroup, SidebarGroupLabel, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@workspace/ui/components/sidebar"

export function NavProjects() {
  const projects = useWorkspace(state => state.projects)
  const { setOpenMobile } = useSidebar()
  const recent = useMemo(() => [...projects].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, 5), [projects])
  if (!recent.length) return null
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>Recent projects</SidebarGroupLabel>
      <SidebarMenu>
        {recent.map(item => {
          const url = "/workspace/" + item.id
          return (
            <SidebarMenuItem key={item.id}>
              <SidebarMenuButton
                render={<Link title={item.name} href={url} onNavigate={() => setOpenMobile(false)} />}>
                <FolderIcon aria-hidden="true" /><span className="min-w-0 truncate">{item.name}</span><LinkPending />
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )
}
