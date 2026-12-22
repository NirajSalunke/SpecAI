import { Skeleton } from "@workspace/ui/components/skeleton"
import { workspacePageFrame } from "../workspace-skeletons"

export default function LoadingProject() {
  return <div data-workspace-loading role="status" aria-busy="true" className={workspacePageFrame}>
    <span className="sr-only">Loading project…</span>
    <div aria-hidden="true">
      <Skeleton className="h-[clamp(3.125rem,6.25vw,5.9375rem)] w-72 max-w-full rounded-md motion-reduce:animate-none" />
      <Skeleton className="mt-3 h-6 w-64 max-w-full rounded-md motion-reduce:animate-none" />
      <div className="mt-7 flex flex-wrap gap-10 border-t border-border pt-5">
        <Skeleton className="h-10 w-24 rounded-md motion-reduce:animate-none" />
        <Skeleton className="h-10 w-24 rounded-md motion-reduce:animate-none" />
      </div>
      <div className="mt-8 rounded-[var(--radius)] border border-border bg-card p-6">
        <Skeleton className="h-6 w-44 max-w-full rounded-md motion-reduce:animate-none" />
        <Skeleton className="mt-3 h-8 w-96 max-w-full rounded-md motion-reduce:animate-none" />
      </div>
      <div className="mt-8 rounded-[var(--radius)] border border-border bg-card p-6">
        <Skeleton className="h-6 w-56 max-w-full rounded-md motion-reduce:animate-none" />
      </div>
    </div>
  </div>
}
