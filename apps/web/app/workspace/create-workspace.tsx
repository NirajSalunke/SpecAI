"use client"

import { useOrganizationList } from "@clerk/nextjs"
import { ImagePlus, LoaderCircle, X } from "lucide-react"
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { FormDrawer } from "@/components/form-drawer"
import { useWorkspaceTransition } from "./workspace-transition"
import { useWorkspace } from "./workspace-provider"

export function WorkspaceDrawer() {
  const open = useWorkspace(state => state.drawer === "workspace")
  const opener = useWorkspace(state => state.drawerOpener)
  const setDrawer = useWorkspace(state => state.setDrawer)
  const { isLoaded, createOrganization, setActive } = useOrganizationList()
  const { begin } = useWorkspaceTransition()
  const formId = useId()
  const firstField = useRef<HTMLInputElement>(null)
  const submitting = useRef(false)
  const activated = useRef(false)
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const [nameError, setNameError] = useState("")
  const [created, setCreated] = useState<Awaited<ReturnType<NonNullable<typeof createOrganization>>>>()
  const [logo, setLogo] = useState<{ file: File; preview: string }>()
  const [logoError, setLogoError] = useState("")
  const [logoUploaded, setLogoUploaded] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const preview = logo?.preview
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!file) return
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || !file.size || file.size > 10 * 1024 * 1024) {
      setLogoError("Choose a PNG, JPEG or WebP image up to 10 MB.")
      return
    }
    setLogoError("")
    setLogo({ file, preview: URL.createObjectURL(file) })
  }
  const [stage, setStage] = useState<"creating" | "uploading" | "opening">()
  const pending = Boolean(stage)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting.current || activated.current || !createOrganization || !setActive) return

    const value = name.trim()
    if (!created && (!value || Array.from(value).length > 128)) {
      setNameError("Enter a workspace name of 1–128 characters.")
      return
    }

    submitting.current = true
    setStage("creating")
    setError("")
    setNameError("")
    let workspace = created
    let handoff: ReturnType<typeof begin> = null
    try {
      if (!workspace) {
        workspace = await createOrganization({ name: value })
        setCreated(workspace)
      }
      if (logo && !logoUploaded) {
        setStage("uploading")
        try {
          await workspace.setLogo({ file: logo.file })
          setLogoUploaded(true)
          setLogoError("")
        } catch {
          setLogoError("Your workspace was created. Retry the logo upload, or remove the image to continue.")
          return
        }
      }
      setStage("opening")
      handoff = begin({ id: workspace.id, name: workspace.name || value })
      if (!handoff) return
      await setActive({ organization: workspace.id })
      activated.current = true
      setDrawer(null)
      handoff.opened()
    } catch {
      handoff?.failed()
      setError(workspace
        ? "The workspace was created. Try opening it again."
        : "Couldn’t complete that workspace request. Try again.")
    } finally {
      submitting.current = false
      setStage(undefined)
    }
  }

  function finishClose() {
    activated.current = false
    setName("")
    setNameError("")
    setError("")
    setCreated(undefined)
    setLogo(undefined)
    setLogoError("")
    setLogoUploaded(false)
  }

  return (
    <FormDrawer
      open={open}
      onOpenChange={next => { if (!next) setDrawer(null) }}
      onClosed={finishClose}
      title="Create workspace"
      description="Give your workspace a name and add a logo if you have one."
      initialFocus={firstField}
      finalFocus={() => activated.current ? false : opener?.isConnected ? opener : true}
      pending={pending}
      dirty={Boolean(name || created || logo)}
      footer={<>
        <Button type="button" variant="outline" disabled={pending} onClick={() => setDrawer(null)} className="min-h-11 rounded-evidence px-4 text-sm">Cancel</Button>
        <Button form={formId} type="submit" disabled={!isLoaded || pending || !name.trim()} className="min-h-11 rounded-evidence px-4 text-sm">
          {pending && <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" />}
          {stage === "creating" ? "Creating workspace…" : stage === "uploading" ? "Uploading logo…" : stage === "opening" ? "Opening workspace…" : created ? (logo && !logoUploaded ? "Retry upload" : "Open workspace") : "Create workspace"}
        </Button>
      </>}
    >
      <form id={formId} onSubmit={submit} aria-busy={pending} className="grid gap-4">
        <Field data-invalid={Boolean(nameError)}>
          <FieldLabel htmlFor={formId + "-name"}>Workspace name</FieldLabel>
          <Input ref={firstField} id={formId + "-name"} name="workspaceName" value={name}
            required disabled={pending || Boolean(created)} className="h-12 px-3.5 text-base"
            aria-invalid={Boolean(nameError)} aria-describedby={nameError ? formId + "-name-error" : undefined}
            onChange={event => {
              setName(event.currentTarget.value)
              setNameError("")
              setError("")
            }} />
          {nameError && <FieldError id={formId + "-name-error"}>{nameError}</FieldError>}
        </Field>
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Workspace logo <span className="text-muted-foreground">(optional)</span></legend>
          <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
            aria-label="Workspace logo" onChange={chooseLogo} disabled={pending || logoUploaded} />
          <div className="flex min-w-0 items-center gap-3 rounded-evidence border border-border bg-muted/40 p-2">
            <button type="button" onClick={() => fileInput.current?.click()} disabled={pending || logoUploaded}
              aria-label={logo ? "Replace workspace logo" : "Choose workspace logo"} aria-describedby={formId + "-logo-hint"}
              className="flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-evidence text-left focus-visible:outline-2 focus-visible:outline-ring">
              <Avatar className="size-12 shrink-0 overflow-hidden rounded-evidence after:hidden">
                {logo && <AvatarImage src={logo.preview} alt="" className="rounded-none! object-contain" />}
                <AvatarFallback className="rounded-none"><ImagePlus aria-hidden="true" className="size-5" /></AvatarFallback>
              </Avatar>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{logo?.file.name ?? "Choose image"}</span>
                <span className="text-xs text-muted-foreground">{logoUploaded ? "Uploaded" : logo ? "Replace image" : "Square image recommended"}</span>
              </span>
            </button>
            {logo && !logoUploaded && (
              <Button type="button" variant="ghost" disabled={pending} aria-label="Remove workspace logo"
                className="size-11 shrink-0 rounded-evidence" onClick={() => { setLogo(undefined); setLogoError("") }}>
                <X aria-hidden="true" />
              </Button>
            )}
          </div>
          <p id={formId + "-logo-hint"} className="text-xs text-muted-foreground">PNG, JPEG or WebP, up to 10 MB.</p>
          {logoError && <p role="alert" className="text-sm text-destructive">{logoError}</p>}
        </fieldset>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
    </FormDrawer>
  )
}
