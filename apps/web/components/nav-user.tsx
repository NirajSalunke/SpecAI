"use client"

import { useClerk, useUser } from "@clerk/nextjs"
import Link from "next/link"
import { useState } from "react"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { initials } from "@/app/workspace/profile-summary"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@workspace/ui/components/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@workspace/ui/components/sidebar"
import { ChevronsUpDownIcon, BadgeCheckIcon, LogOutIcon } from "lucide-react"

export function NavUser() {
  const { isMobile, setOpenMobile } = useSidebar()
  const { user, isLoaded } = useUser()
  const clerk = useClerk()
  const [error, setError] = useState(false)
  if (!isLoaded) return <SidebarMenu><SidebarMenuItem><Skeleton className="h-12 w-full motion-reduce:animate-none" /></SidebarMenuItem></SidebarMenu>
  if (!user) return null
  const name = user.fullName || user.username || "Your account"
  const email = user.primaryEmailAddress?.emailAddress
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuButton size="lg" aria-label="Account menu" className="aria-expanded:bg-muted" />
            }
          >
            <Avatar>
              <AvatarImage src={user.imageUrl} alt={name} />
              <AvatarFallback>{initials(name)}</AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-medium">{name}</span>
              <span className="truncate text-xs">{email}</span>
            </div>
            <ChevronsUpDownIcon className="ml-auto size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent data-workspace-popup
            className="w-fit"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuGroup>
              <DropdownMenuLabel className="p-0 font-normal">
                <div className="flex items-center gap-2 px-1 py-1.5 text-left text-sm">
                  <Avatar>
                    <AvatarImage src={user.imageUrl} alt={name} />
                    <AvatarFallback>{initials(name)}</AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{name}</span>
                    <span className="truncate text-xs">{email}</span>
                  </div>
                </div>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem render={<Link href="/workspace/account" onNavigate={() => setOpenMobile(false)} />}>
                <BadgeCheckIcon /> Account
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => {
              setError(false)
              void clerk.signOut({ redirectUrl: "/" }).catch(() => setError(true))
            }}>
              <LogOutIcon /> Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {error && <p role="alert" className="px-2 text-xs text-destructive">Couldn’t sign out. Try again.</p>}
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
