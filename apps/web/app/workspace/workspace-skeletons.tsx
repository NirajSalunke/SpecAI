import { Card, CardContent, CardHeader } from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"

export const workspacePageFrame = "mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14"

export function ProfileSkeleton() {
  return (
    <Card role="status" aria-busy="true" className="max-w-lg rounded-[var(--radius)] border border-border">
      <span className="sr-only">Loading profile…</span>
      <CardHeader aria-hidden="true"><Skeleton className="h-5 w-24 rounded-md motion-reduce:animate-none" /></CardHeader>
      <CardContent aria-hidden="true" className="flex min-h-14 items-center gap-4">
        <Skeleton className="size-14 shrink-0 rounded-full motion-reduce:animate-none" />
        <div className="grid flex-1 gap-2">
          <Skeleton className="h-5 w-40 max-w-full rounded-md motion-reduce:animate-none" />
          <Skeleton className="h-4 w-48 max-w-full rounded-md motion-reduce:animate-none" />
        </div>
      </CardContent>
    </Card>
  )
}

export function ProfilePageSkeleton({ title }: { title: string }) {
  return <div data-workspace-loading className={workspacePageFrame}>
    <h1 className="mb-6 text-3xl font-semibold tracking-tight">{title}</h1>
    <ProfileSkeleton />
  </div>
}
