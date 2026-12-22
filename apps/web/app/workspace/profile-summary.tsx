"use client"

import { useClerk, useUser } from "@clerk/nextjs"
import { ArrowUpRight } from "lucide-react"
import type { ReactNode } from "react"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import { useWorkspace } from "./workspace-provider"
import { ProfileSkeleton } from "./workspace-skeletons"
import { WorkspaceErrorNotice, WorkspacePanel } from "./workspace-ui"

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase() || "?"
}

function ProfileCard({ label, name, email, image, role, actions }: {
  label: string; name: string; email?: string; image?: string | null; role?: string; actions?: ReactNode
}) {
  return (
    <WorkspacePanel>
      <h2 className="mb-4 font-semibold">{label}</h2>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-h-14 min-w-0 items-center gap-4">
          <Avatar className="size-14">
            {image && <AvatarImage src={image} alt="" />}
            <AvatarFallback className="bg-mint text-mint-ink">{initials(name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="break-words text-base font-semibold">{name}</p>
            <p className="break-words text-sm text-muted-foreground">{role ?? email ?? "No email address"}</p>
          </div>
        </div>
        {actions}
      </div>
    </WorkspacePanel>
  )
}

export function WorkspaceProfile() {
  const { name, role, imageUrl } = useWorkspace(state => state.workspace)
  return <ProfileCard label="Workspace" name={name} role={role ?? "Access unavailable"} image={imageUrl} />
}

export function AccountProfile() {
  const { isLoaded, user } = useUser()
  const { openUserProfile } = useClerk()
  if (!isLoaded) return <ProfileSkeleton />
  if (!user) return <WorkspaceErrorNotice title="Couldn’t load your account" description="Refresh or sign in again." />
  return <ProfileCard label="Profile" name={user.fullName || user.username || "Your account"}
    email={user.primaryEmailAddress?.emailAddress} image={user.imageUrl} actions={
      <Button type="button" variant="outline" className="min-h-11 rounded-evidence" onClick={() => openUserProfile()}>
        Manage account <ArrowUpRight aria-hidden="true" />
      </Button>
    } />
}
