import { Skeleton } from "@workspace/ui/components/skeleton"
import { WorkspacePanel, WorkspaceTitle } from "./workspace-ui"

export const workspacePageFrame = "mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14"

export function ProfileSkeleton() {
  return (
    <WorkspacePanel role="status" aria-busy="true">
      <span className="sr-only">Loading profile…</span>
      <Skeleton aria-hidden="true" className="mb-4 h-5 w-24 rounded-md motion-reduce:animate-none" />
      <div aria-hidden="true" className="flex min-h-14 items-center gap-4">
        <Skeleton className="size-14 shrink-0 rounded-full motion-reduce:animate-none" />
        <div className="grid flex-1 gap-2">
          <Skeleton className="h-5 w-40 max-w-full rounded-md motion-reduce:animate-none" />
          <Skeleton className="h-4 w-48 max-w-full rounded-md motion-reduce:animate-none" />
        </div>
      </div>
    </WorkspacePanel>
  )
}

export function ProfilePageSkeleton({ title }: { title: string }) {
  return <div data-workspace-loading className={workspacePageFrame}>
    <WorkspaceTitle className="mb-6">{title}</WorkspaceTitle>
    <ProfileSkeleton />
  </div>
}
