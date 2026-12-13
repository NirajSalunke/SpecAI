import { Skeleton } from "@workspace/ui/components/skeleton"

export default function LoadingWorkspace() {
  return (
    <div data-workspace-loading role="status" aria-busy="true" className="@container mx-auto w-full max-w-[88rem] px-5 py-6 sm:px-8 lg:px-10 xl:py-8">
      <span className="sr-only">Loading workspace…</span>
      <div aria-hidden="true" className="pb-5 sm:pb-6">
        <Skeleton className="h-[clamp(2rem,3vw,3rem)] w-52 rounded-evidence motion-reduce:animate-none" />
        <Skeleton className="mt-2 h-6 w-64 max-w-full rounded-evidence motion-reduce:animate-none" />
      </div>
      <div aria-hidden="true" className="border-t border-border pt-4">
        <div className="mb-4 flex min-h-11 items-center"><Skeleton className="h-7 w-24 rounded-evidence motion-reduce:animate-none" /></div>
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
