import { Skeleton } from "@workspace/ui/components/skeleton"
import { workspacePageFrame } from "../workspace-skeletons"
import { WorkspacePanel } from "../workspace-ui"

export default function LoadingProject() {
  return <div data-workspace-loading role="status" aria-busy="true" className={workspacePageFrame}>
    <span className="sr-only">Loading project…</span>
    <div aria-hidden="true">
      <div className="border-b border-border pb-5">
        <Skeleton className="h-[calc(var(--workspace-title-size)*var(--workspace-title-leading))] w-72 max-w-full motion-reduce:animate-none" />
        <Skeleton className="mt-2 h-5 w-64 max-w-full motion-reduce:animate-none" />
      </div>
      <WorkspacePanel className="mt-6 max-w-lg">
        <Skeleton className="h-5 w-28 max-w-full motion-reduce:animate-none" />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Skeleton className="h-10 w-24 max-w-full motion-reduce:animate-none" />
          <Skeleton className="h-10 w-24 max-w-full motion-reduce:animate-none" />
        </div>
      </WorkspacePanel>
    </div>
  </div>
}
