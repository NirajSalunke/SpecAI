import type { ComponentProps, ReactNode } from "react"
import { AlertCircle } from "lucide-react"
import { cn } from "@workspace/ui/lib/utils"

export function WorkspaceTitle({ className, ...props }: ComponentProps<"h1">) {
  return <h1 className={cn("workspace-title", className)} {...props} />
}

export function WorkspacePanel({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("workspace-panel", className)} {...props} />
}

export function WorkspaceErrorNotice({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <WorkspacePanel role="alert" className="flex items-start gap-3">
      <AlertCircle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-destructive" />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {description && <p className="mt-1 wrap-anywhere text-sm text-muted-ink">{description}</p>}
        {children && <div className="mt-3">{children}</div>}
      </div>
    </WorkspacePanel>
  )
}
