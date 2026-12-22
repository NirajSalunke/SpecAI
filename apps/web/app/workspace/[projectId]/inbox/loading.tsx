import { Skeleton } from "@workspace/ui/components/skeleton"

export default function LoadingInbox() {
  return (
    <div data-workspace-loading className="project-inbox" role="status" aria-busy="true">
      <span className="sr-only">Loading inbox…</span>
      <div className="inbox-panes" aria-hidden="true">
        <div data-inbox-list className="min-w-0 flex-col gap-4 bg-sheet p-4">
          <Skeleton className="h-6 w-20 motion-reduce:animate-none" />
          <Skeleton className="h-10 w-full motion-reduce:animate-none" />
          {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-11 w-full motion-reduce:animate-none" />)}
        </div>
        <div data-inbox-reader className="min-w-0 flex-col gap-3 p-6">
          <Skeleton className="h-7 w-64 max-w-full motion-reduce:animate-none" />
          <Skeleton className="h-4 w-40 max-w-full motion-reduce:animate-none" />
          <Skeleton className="mt-4 h-20 max-w-xl motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  )
}
