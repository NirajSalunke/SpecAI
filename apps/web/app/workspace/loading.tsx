import { Skeleton } from "@workspace/ui/components/skeleton"

export default function LoadingWorkspace() {
  return (
    <div data-workspace-loading role="status" aria-busy="true" className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12 lg:py-14">
      <span className="sr-only">Loading workspace…</span>
      <div aria-hidden="true" className="pb-9 sm:pb-12">
        <Skeleton className="h-[clamp(2.5rem,5vw,4.75rem)] w-52 rounded-evidence motion-reduce:animate-none" />
        <Skeleton className="mt-3 h-6 w-64 max-w-full rounded-evidence motion-reduce:animate-none" />
      </div>
      <div aria-hidden="true" className="border-t border-border pt-6">
        <div className="mb-4 flex min-h-11 items-center"><Skeleton className="h-7 w-24 rounded-evidence motion-reduce:animate-none" /></div>
        <div className="grid min-h-[17rem] content-center gap-4 rounded-landing-panel border border-border bg-sheet px-6 py-8 sm:px-9">
          <Skeleton className="size-6 rounded-evidence motion-reduce:animate-none" />
          <Skeleton className="h-8 w-48 max-w-full rounded-evidence motion-reduce:animate-none" />
          <Skeleton className="h-5 w-64 max-w-full rounded-evidence motion-reduce:animate-none" />
          <Skeleton className="h-11 w-36 rounded-evidence motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  )
}
