import { Skeleton } from "@workspace/ui/components/skeleton"

export default function LoadingWorkspace() {
  return (
    <div data-workspace-loading role="status" aria-busy="true" className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <span className="sr-only">Loading workspace…</span>
      <div aria-hidden="true">
        <div className="mb-5 border-b border-border pb-4">
          <Skeleton className="h-9 w-28 rounded-evidence motion-reduce:animate-none" />
          <Skeleton className="mt-1 h-5 w-32 rounded-evidence motion-reduce:animate-none" />
        </div>
        <div className="divide-y divide-sidebar-border rounded-landing-panel border border-sidebar-border bg-sheet">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex min-h-14 items-center gap-3 px-3 py-2.5 sm:px-4">
              <Skeleton className="size-8 shrink-0 rounded-evidence motion-reduce:animate-none" />
              <div className="grid min-w-0 flex-1 gap-1">
                <Skeleton className="h-4 w-32 max-w-full motion-reduce:animate-none" />
                <Skeleton className="h-3 w-56 max-w-full motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
