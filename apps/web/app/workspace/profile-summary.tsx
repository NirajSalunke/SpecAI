"use client"

import { useUser } from "@clerk/nextjs"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card"
import { useWorkspace } from "./workspace-provider"
import { ProfileSkeleton } from "./workspace-skeletons"

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase() || "?"
}

function ProfileCard({ label, name, email, image, role }: {
  label: string; name: string; email?: string; image?: string | null; role?: string
}) {
  return (
    <Card className="max-w-lg rounded-[var(--radius)] border border-border">
      <CardHeader><CardTitle>{label}</CardTitle></CardHeader>
      <CardContent>
        <div className="flex min-h-14 items-center gap-4">
          <Avatar className="size-14">
            {image && <AvatarImage src={image} alt="" />}
            <AvatarFallback>{initials(name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="break-words text-base font-semibold">{name}</p>
            <p className="break-words text-sm text-muted-foreground">{role ?? email ?? "No email address"}</p>
          </div>
        </div>
        {role && role !== "Admin" && <p className="mt-4 text-sm text-muted-foreground">Workspace admins manage workspace settings.</p>}
      </CardContent>
    </Card>
  )
}

export function WorkspaceProfile() {
  const { name, role, imageUrl } = useWorkspace(state => state.workspace)
  return <ProfileCard label="Workspace" name={name} role={role} image={imageUrl} />
}

export function AccountProfile() {
  const { isLoaded, user } = useUser()
  if (!isLoaded) return <ProfileSkeleton />
  if (!user) return <p role="alert" className="text-muted-foreground">Couldn’t load your account. Refresh or sign in again.</p>
  return <ProfileCard label="Profile" name={user.fullName || user.username || "Your account"}
    email={user.primaryEmailAddress?.emailAddress} image={user.imageUrl} />
}
