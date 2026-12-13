"use client"

import { LoaderCircle, Plus } from "lucide-react"
import { useActionState, useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@workspace/ui/components/dialog"
import { AuthField } from "../auth/auth-field"
import { authInput } from "../auth/auth-styles"
import { createProject, type CreateProjectState } from "./project-actions"

export function CreateProject({ orgId, label = "New project" }: { orgId: string; label?: string }) {
  const [open, setOpen] = useState(false)
  const [formKey, setFormKey] = useState(0)
  const [state, submit, pending] = useActionState<CreateProjectState, FormData>(createProject.bind(null, orgId), {})
  return (
    <Dialog open={open} onOpenChange={next => {
      if (!next && pending) return
      setOpen(next)
      if (next) setFormKey(current => current + 1)
    }}>
      <DialogTrigger render={<Button className="min-h-11 rounded-evidence px-4 text-sm font-semibold" />}>
        <Plus aria-hidden="true" />{label}
      </DialogTrigger>
      <DialogContent showCloseButton={!pending} className="rounded-landing-panel border border-line p-6 text-base ring-0 motion-reduce:animate-none sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-semibold">Create a project</DialogTitle>
          <DialogDescription className="text-sm">Name the project so your workspace members can find it.</DialogDescription>
        </DialogHeader>
        <ProjectForm key={formKey} state={state} submit={submit} pending={pending} close={() => setOpen(false)} />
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
  const errors = submitted && !pending ? state : {}
  return (
    <form action={submit} onSubmit={() => setSubmitted(true)} aria-busy={pending} className="grid gap-4">
      <AuthField label="Project name" name="name" value={name} onChange={event => setName(event.currentTarget.value)}
        required disabled={pending} error={errors.nameError} />
      <div className="grid gap-1.5">
        <label htmlFor="workspace-project-description" className="text-sm font-medium">Description <span className="text-muted-ink">(optional)</span></label>
        <textarea id="workspace-project-description" name="description" rows={3} value={description}
          onChange={event => setDescription(event.currentTarget.value)} disabled={pending}
          aria-invalid={Boolean(errors.descriptionError)} aria-describedby={errors.descriptionError ? "workspace-description-error" : undefined}
          className={authInput + " min-h-24 resize-y py-2"} />
        {errors.descriptionError && <p id="workspace-description-error" className="text-sm text-red">{errors.descriptionError}</p>}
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
