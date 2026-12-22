import { Skeleton } from "@workspace/ui/components/skeleton"

export default function LoadingWorkspace() {
  return (
    <div data-workspace-loading role="status" aria-busy="true" className="@container mx-auto w-full max-w-[88rem] px-5 py-6 sm:px-8 lg:px-10 xl:py-8">
      <span className="sr-only">Loading workspace…</span>
      <div aria-hidden="true">
        <div className="mb-5 border-b border-border pb-4">
          <Skeleton className="h-9 w-28 rounded-evidence motion-reduce:animate-none" />
          <Skeleton className="mt-1 h-5 w-32 rounded-evidence motion-reduce:animate-none" />
        </div>
        <div className="grid grid-cols-1 gap-4 @min-[49rem]:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="flex gap-3 rounded-landing-panel border border-border bg-sheet p-4 sm:p-5">
              <Skeleton className="size-10 shrink-0 rounded-evidence motion-reduce:animate-none" />
              <div className="grid flex-1 gap-2">
                <Skeleton className="h-5 w-3/4 motion-reduce:animate-none" />
                <Skeleton className="h-4 w-full motion-reduce:animate-none" />
                <Skeleton className="h-4 w-2/3 motion-reduce:animate-none" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
