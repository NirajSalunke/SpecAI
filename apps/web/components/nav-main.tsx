"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { FoldersIcon, Settings2Icon } from "lucide-react"
import { LinkPending } from "@/app/workspace/link-pending"
import { workspaceRoute } from "@/src/stores/workspace-ui-store"
import { SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@workspace/ui/components/sidebar"

const items = [
  { title: "Projects", url: "/workspace", section: "projects", icon: FoldersIcon },
  { title: "Settings", url: "/workspace/settings", section: "settings", icon: Settings2Icon },
]

export function NavMain() {
  const { section } = workspaceRoute(usePathname())
  const { setOpenMobile } = useSidebar()
  return (
    <SidebarGroup>
      <SidebarMenu>
        {items.map(item => (
          <SidebarMenuItem key={item.url}>
            <SidebarMenuButton tooltip={item.title} isActive={section === item.section}
              render={<Link href={item.url} aria-current={section === item.section ? "page" : undefined} onNavigate={() => setOpenMobile(false)} />}>
              <item.icon aria-hidden="true" /><span>{item.title}</span><LinkPending />
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}
