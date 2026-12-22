"use client"
import { useActionState } from "react"
import { Button } from "@workspace/ui/components/button"
import { updateProjectAccess } from "../project-actions"

export function ProjectChange({ workspaceId, projectId, name }: { workspaceId: string; projectId: string; name: string }) {
  const [state, action, pending] = useActionState(updateProjectAccess.bind(null, workspaceId, projectId), {})
  return (
    <form action={action} className="mt-5">
      <fieldset disabled={pending} className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-sm">
          Project name
          <input name="name" defaultValue={name} required maxLength={80}
            className="h-9 rounded-md border border-border bg-background px-3" />
        </label>
        <Button type="submit" name="command" value="rename" variant="outline" className="rounded-md">Rename</Button>
        <Button type="submit" name="command" value="archive" variant="destructive" className="rounded-md" formNoValidate
          onClick={event => { if (!window.confirm("Archive this project? Its intake addresses will be disabled.")) event.preventDefault() }}>Archive</Button>
      </fieldset>
      {state.error && <p role="alert" className="mt-2 text-sm text-destructive">{state.error}</p>}
      {state.message && <p role="status" className="mt-2 text-sm text-muted-ink">{state.message}</p>}
    </form>
  )
}
