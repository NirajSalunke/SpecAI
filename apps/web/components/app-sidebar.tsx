"use client"

import { OrganizationSwitcher, UserButton } from "@clerk/nextjs"
import { Folder, Folders, Layers2, Settings2, X } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import type { ReactNode } from "react"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupLabel,
  SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from "@workspace/ui/components/sidebar"
import { clerkWorkspaceAppearance } from "@/app/workspace/clerk-style"

const accountLink = "min-h-11 rounded-evidence text-sm"

export function AppSidebar({ recent }: { recent: ReactNode }) {
  const path = usePathname()
  const { state, isMobile, setOpenMobile } = useSidebar()
  const compact = state === "collapsed" && !isMobile
  const closeMobile = () => setOpenMobile(false)

  return (
    <Sidebar collapsible="icon" data-workspace-sidebar>
      <SidebarHeader className="gap-5 px-3 pt-5 group-data-[collapsible=icon]:px-2">
        <div className="flex items-center justify-between group-data-[collapsible=icon]:justify-center">
          <Link href="/" className="flex min-h-11 items-center gap-2 rounded-evidence px-2 text-lg font-semibold tracking-[-.05em] group-data-[collapsible=icon]:px-0" aria-label="SpecAI home">
            <Layers2 className="size-5 shrink-0 text-pine" aria-hidden="true" />
            <span className="group-data-[collapsible=icon]:sr-only">SpecAI</span>
          </Link>
          {isMobile && (
            <button type="button" aria-label="Close sidebar" onClick={closeMobile} className="grid size-11 place-items-center rounded-evidence text-muted-ink hover:bg-wash focus-visible:outline-2 focus-visible:outline-pine">
              <X aria-hidden="true" className="size-5" />
            </button>
          )}
        </div>
        <OrganizationSwitcher
          hidePersonal
          afterCreateOrganizationUrl="/workspace"
          afterSelectOrganizationUrl="/workspace"
          appearance={{
            ...clerkWorkspaceAppearance,
            elements: {
              ...clerkWorkspaceAppearance.elements,
              rootBox: "w-full min-w-0",
              organizationSwitcherTrigger: compact
                ? "size-8 justify-center rounded-evidence bg-wash p-0"
                : "min-h-12 w-full justify-between rounded-evidence border border-line bg-paper px-2.5 text-ink",
              organizationPreviewTextContainer: compact ? "hidden" : "min-w-0",
              organizationPreviewMainIdentifier: "truncate font-semibold text-ink",
              organizationSwitcherTriggerIcon: compact ? "hidden" : "text-muted-ink",
            },
          }}
        />
      </SidebarHeader>
      <SidebarContent className="pt-3">
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton className={accountLink} tooltip="Projects" isActive={path === "/workspace"}
                render={<Link href="/workspace" onClick={closeMobile} aria-current={path === "/workspace" ? "page" : undefined} />}>
                <Folders aria-hidden="true" /><span>Projects</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton className={accountLink} tooltip="Settings" isActive={path === "/workspace/settings"}
                render={<Link href="/workspace/settings" onClick={closeMobile} aria-current={path === "/workspace/settings" ? "page" : undefined} />}>
                <Settings2 aria-hidden="true" /><span>Settings</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        {recent}
      </SidebarContent>
      <SidebarFooter className="border-t border-line px-3 py-3 group-data-[collapsible=icon]:px-2">
        <UserButton showName={!compact} appearance={{
          ...clerkWorkspaceAppearance,
          elements: { ...clerkWorkspaceAppearance.elements, userButtonTrigger: "min-h-11 rounded-evidence focus-visible:ring-2 focus-visible:ring-pine" },
        }} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export function RecentProjectLinks({ projects }: { projects: { id: string; name: string }[] }) {
  const path = usePathname()
  const { setOpenMobile } = useSidebar()
  if (!projects.length) return null
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel className="px-2 text-xs font-medium text-muted-ink">Recent projects</SidebarGroupLabel>
      <SidebarMenu>
        {projects.map(({ id, name }) => {
          const href = "/workspace/" + id
          return (
            <SidebarMenuItem key={id}>
              <SidebarMenuButton className={accountLink} isActive={path === href}
                render={<Link href={href} onClick={() => setOpenMobile(false)} aria-current={path === href ? "page" : undefined} />}>
                <Folder aria-hidden="true" /><span>{name}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )
        })}
      </SidebarMenu>
    </SidebarGroup>
  )
}
