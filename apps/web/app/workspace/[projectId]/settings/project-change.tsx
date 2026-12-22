"use client"

import { useActionState, useRef, useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog"
import { updateProjectAccess } from "../../project-actions"

export function ProjectChange({ workspaceId, projectId, name }: { workspaceId: string; projectId: string; name: string }) {
  const save = updateProjectAccess.bind(null, workspaceId, projectId)
  const [draft, setDraft] = useState(name)
  const [rename, renameAction, renaming] = useActionState(save, {})
  const [archive, archiveAction, archiving] = useActionState(save, {})
  const cancel = useRef<HTMLButtonElement>(null)
  const pending = renaming || archiving

  return (
    <>
      <section aria-labelledby="project-general" className="workspace-panel">
        <h2 id="project-general" className="font-semibold">General</h2>
        <form action={renameAction} aria-busy={renaming} className="mt-4 max-w-lg">
          <input type="hidden" name="command" value="rename" />
          <label htmlFor="project-name" className="text-sm font-medium">Project name</label>
          <p id="rename-hint" className="mt-1 text-sm text-muted-ink">Renaming also updates the primary intake email address.</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Input id="project-name" name="name" value={draft} required maxLength={80}
              onChange={event => setDraft(event.currentTarget.value)} disabled={pending} aria-describedby="rename-hint"
              className="min-h-11 min-w-36 flex-1 rounded-evidence" />
            <Button type="submit" disabled={pending || !draft.trim() || draft.trim() === name}
              className="min-h-11 rounded-evidence">{renaming ? "Saving…" : "Save name"}</Button>
          </div>
          {!renaming && rename.error && <p role="alert" className="mt-2 text-sm text-destructive">{rename.error}</p>}
          {!renaming && rename.message && !rename.error && <p role="status" className="mt-2 text-sm text-muted-ink">{rename.message}</p>}
        </form>
      </section>
      <section aria-labelledby="project-archive" className="mt-2 flex flex-wrap items-center justify-between gap-4 border-t border-sidebar-border pt-5">
        <div className="min-w-0">
          <h2 id="project-archive" className="font-semibold">Archive project</h2>
          <p className="mt-1 text-sm text-muted-ink">Remove this project from active projects and disable its intake email addresses.</p>
        </div>
        <AlertDialog onOpenChange={(open, event) => { if (!open && archiving) event.cancel() }}>
          <AlertDialogTrigger render={<Button variant="outline" disabled={pending} className="min-h-11 rounded-evidence text-destructive" />}>
            Archive project
          </AlertDialogTrigger>
          <AlertDialogContent data-workspace-popup initialFocus={cancel} className="w-[calc(100%-2rem)]">
            <AlertDialogHeader>
              <AlertDialogTitle className="text-base">Archive this project?</AlertDialogTitle>
              <AlertDialogDescription className="wrap-anywhere text-sm">
                {name} will be removed from active projects and its intake email addresses will be disabled.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <form action={archiveAction} aria-busy={archiving}>
              <input type="hidden" name="command" value="archive" />
              {archive.error && !archiving && <p role="alert" className="mb-3 text-sm text-destructive">{archive.error}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel ref={cancel} disabled={archiving} className="min-h-10 rounded-evidence">Cancel</AlertDialogCancel>
                <AlertDialogAction type="submit" variant="destructive" disabled={archiving} className="min-h-10 rounded-evidence">
                  {archiving ? "Archiving…" : "Archive project"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </form>
          </AlertDialogContent>
        </AlertDialog>
      </section>
    </>
  )
}
