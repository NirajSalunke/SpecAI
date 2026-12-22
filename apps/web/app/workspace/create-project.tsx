"use client"

// To add a field, update form state and shared validation, parse it in the
// server action, and extend the Core payload when the API supports it.
import { LoaderCircle, Plus } from "lucide-react"
import { useRouter } from "next/navigation"
import { useActionState, useEffect, useId, useRef, useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Textarea } from "@workspace/ui/components/textarea"
import { FormDrawer } from "@/components/form-drawer"
import { createProject, type CreateProjectState } from "./project-actions"
import { projectDescriptionLimit, validateProject } from "./project-validation"
import { useWorkspace } from "./workspace-provider"
import { canCreateProject } from "@/src/stores/workspace-ui-store"

export function CreateProject({ label = "New project" }: { orgId: string; label?: string }) {
  const admin = useWorkspace(state => canCreateProject(state.workspace))
  const setDrawer = useWorkspace(state => state.setDrawer)
  if (!admin) return null
  return <Button onClick={event => setDrawer("project", event.currentTarget)} className="min-h-11 rounded-evidence px-4 text-sm font-semibold"><Plus aria-hidden="true" />{label}</Button>
}

export function ProjectDrawer() {
  const workspace = useWorkspace(state => state.workspace)
  const [revision, setRevision] = useState(0)
  if (!canCreateProject(workspace)) return null
  return <ProjectForm key={workspace.id + ":" + revision} orgId={workspace.id} reset={() => setRevision(value => value + 1)} />
}

function ProjectForm({ orgId, reset }: { orgId: string; reset: () => void }) {
  const router = useRouter()
  const open = useWorkspace(state => state.drawer === "project")
  const opener = useWorkspace(state => state.drawerOpener)
  const setDrawer = useWorkspace(state => state.setDrawer)
  const setFocusProjectId = useWorkspace(state => state.setFocusProjectId)
  const id = useId()
  const firstField = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [nameEdited, setNameEdited] = useState(false)
  const [descriptionEdited, setDescriptionEdited] = useState(false)
  const [state, submit, pending] = useActionState<CreateProjectState, FormData>(async (previous, data) => {
    const { errors } = validateProject(data.get("name"), data.get("description"))
    try {
      if (errors.nameError || errors.descriptionError) return errors
      return await createProject(orgId, previous, data)
    } finally {
      submitting.current = false
    }
  }, {})

  const projectId = state.projectId
  useEffect(() => {
    if (projectId) setDrawer(null)
  }, [projectId, setDrawer])

  function finishClose() {
    if (projectId) {
      setFocusProjectId(projectId)
      router.push("/workspace/" + projectId)
    }
    reset()
  }

  const { descriptionLength } = validateProject(name, description)
  const nameError = !pending && !nameEdited ? state.nameError : undefined
  const descriptionError = !pending && !descriptionEdited ? state.descriptionError : undefined
  const busy = pending || Boolean(projectId)

  return (
    <FormDrawer
      open={open}
      onOpenChange={next => { if (!next) setDrawer(null) }}
      onClosed={finishClose}
      title="Create a project"
      description="Name the project so your workspace members can find it."
      initialFocus={firstField}
      finalFocus={() => projectId ? false : opener?.isConnected ? opener : true}
      pending={busy}
      dirty={Boolean(name || description)}
      footer={<>
        <Button variant="outline" type="button" disabled={busy} onClick={() => setDrawer(null)} className="min-h-11 rounded-evidence px-4 text-sm">Cancel</Button>
        <Button type="submit" form={id} disabled={busy || !name.trim()} className="min-h-11 rounded-evidence px-4 text-sm">
          {busy && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
          {busy ? "Creating…" : "Create project"}
        </Button>
      </>}
    >
      <form id={id} action={submit} onSubmit={event => {
        if (submitting.current || busy) {
          event.preventDefault()
          return
        }
        submitting.current = true
        setNameEdited(false)
        setDescriptionEdited(false)
      }} aria-busy={busy} className="grid gap-4">
        <Field data-invalid={Boolean(nameError)}>
          <FieldLabel htmlFor={id + "-name"}>Project name</FieldLabel>
          <Input ref={firstField} id={id + "-name"} name="name" value={name} required disabled={busy}
            aria-invalid={Boolean(nameError)} aria-describedby={nameError ? id + "-name-error" : undefined}
            onChange={event => { setName(event.currentTarget.value); setNameEdited(true) }} className="h-12 px-3.5 text-base" />
          {nameError && <FieldError id={id + "-name-error"}>{nameError}</FieldError>}
        </Field>
        <Field data-invalid={Boolean(descriptionError)}>
          <FieldLabel htmlFor={id + "-description"}>Description <span className="text-muted-ink">(optional)</span></FieldLabel>
          <Textarea id={id + "-description"} name="description" rows={3} value={description} disabled={busy}
            aria-invalid={Boolean(descriptionError)} aria-describedby={id + "-count" + (descriptionError ? " " + id + "-description-error" : "")}
            onChange={event => { setDescription(event.currentTarget.value); setDescriptionEdited(true) }}
            className="min-h-24 resize-y px-3.5 py-3 text-base md:text-base dark:bg-transparent dark:disabled:bg-transparent" />
          <FieldDescription id={id + "-count"}>{descriptionLength}/{projectDescriptionLimit} characters</FieldDescription>
          {descriptionError && <FieldError id={id + "-description-error"}>{descriptionError}</FieldError>}
        </Field>
        {!pending && state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      </form>
    </FormDrawer>
  )
}
