"use client"

import { LoaderCircle, Plus } from "lucide-react"
import { useActionState, useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog"
import { AuthField } from "../auth/auth-field"
import { authInput } from "../auth/auth-styles"
import { createProject, type CreateProjectState } from "./project-actions"
import { useWorkspace } from "./workspace-provider"

export function CreateProject({ label = "New project" }: { orgId: string; label?: string }) {
  const setDialog = useWorkspace(state => state.setDialog)
  return <Button onClick={() => setDialog("project")} className="min-h-11 rounded-evidence px-4 text-sm font-semibold"><Plus aria-hidden="true" />{label}</Button>
}

export function ProjectDialog() {
  const workspace = useWorkspace(state => state.workspace)
  const open = useWorkspace(state => state.dialog === "project")
  const setDialog = useWorkspace(state => state.setDialog)
  return workspace.role === "Admin" && open ? <ActiveProjectDialog orgId={workspace.id} close={() => setDialog(null)} /> : null
}

function ActiveProjectDialog({ orgId, close }: { orgId: string; close: () => void }) {
  const [state, submit, pending] = useActionState<CreateProjectState, FormData>(createProject.bind(null, orgId), {})
  return (
    <Dialog open onOpenChange={next => { if (!next && !pending) close() }}>
      <DialogContent data-workspace-popup showCloseButton={!pending} className="p-6 text-base motion-reduce:animate-none sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold">Create a project</DialogTitle>
          <DialogDescription className="text-sm">Name the project so your workspace members can find it.</DialogDescription>
        </DialogHeader>
        <ProjectForm state={state} submit={submit} pending={pending} close={close} />
      </DialogContent>
    </Dialog>
  )
}

function ProjectForm({ state, submit, pending, close }: {
  state: CreateProjectState
  submit: (data: FormData) => void
  pending: boolean
  close: () => void
}) {
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [nameEdited, setNameEdited] = useState(false)
  const [descriptionEdited, setDescriptionEdited] = useState(false)
  const errors = submitted && !pending ? state : {}
  const nameError = nameEdited ? undefined : errors.nameError
  const descriptionError = descriptionEdited ? undefined : errors.descriptionError
  return (
    <form action={submit} onSubmit={() => {
      setNameEdited(false)
      setDescriptionEdited(false)
      setSubmitted(true)
    }} aria-busy={pending} className="grid gap-4">
      <AuthField label="Project name" name="name" value={name} onChange={event => {
        setName(event.currentTarget.value)
        setNameEdited(true)
      }} required disabled={pending} error={nameError} />
      <div className="grid gap-1.5">
        <label htmlFor="workspace-project-description" className="text-sm font-medium">Description <span className="text-muted-ink">(optional)</span></label>
        <textarea id="workspace-project-description" name="description" rows={3} value={description}
          onChange={event => {
            setDescription(event.currentTarget.value)
            setDescriptionEdited(true)
          }} disabled={pending}
          aria-invalid={Boolean(descriptionError)} aria-describedby={descriptionError ? "workspace-description-error" : undefined}
          className={authInput + " min-h-24 resize-y py-2"} />
        {descriptionError && <p id="workspace-description-error" className="text-sm text-red">{descriptionError}</p>}
      </div>
      {errors.error && <p role="alert" className="text-sm text-red">{errors.error}</p>}
      <DialogFooter className="mt-1">
        <Button variant="outline" type="button" disabled={pending} onClick={close} className="min-h-11 rounded-evidence text-sm">Cancel</Button>
        <Button type="submit" disabled={pending || !name.trim()} className="min-h-11 rounded-evidence text-sm">
          {pending && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
          {pending ? "Creating…" : "Create project"}
        </Button>
      </DialogFooter>
    </form>
  )
}
