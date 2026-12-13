"use client"

import { ClerkFailed, useClerk, useOrganizationList } from "@clerk/nextjs"
import { ImagePlus, X } from "lucide-react"
import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar"
import { Button } from "@workspace/ui/components/button"
import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import { AuthField } from "./auth-field"
import { authButton, authTextAction } from "./auth-styles"

const primary = authButton + " border-pine! bg-pine! font-semibold text-on-pine! hover:bg-pine/90! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
const secondary = authButton + " border-line! bg-sheet! text-ink! hover:bg-wash! focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
const logoTypes = ["image/png", "image/jpeg", "image/webp"]
const logoLimit = 10 * 1024 * 1024
const formatLogoSize = (bytes: number) => bytes >= 1024 * 1024
  ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  : `${Math.max(1, Math.round(bytes / 1024))} KB`

export function WorkspacePicker({ destination }: { destination: string }) {
  const clerk = useClerk()
  const { isLoaded, createOrganization, setActive, userMemberships, userInvitations } = useOrganizationList({
    userMemberships: { infinite: true },
    userInvitations: { infinite: true },
  })
  const [name, setName] = useState("")
  const [createdWorkspace, setCreatedWorkspace] = useState<Awaited<ReturnType<NonNullable<typeof createOrganization>>>>()
  const [logo, setLogo] = useState<{ file: File; preview: string }>()
  const [logoError, setLogoError] = useState("")
  const [logoUploaded, setLogoUploaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const working = useRef(false)
  const accepted = useRef(new Set<string>())
  const fileInput = useRef<HTMLInputElement>(null)
  const uploadButton = useRef<HTMLButtonElement>(null)
  const uploadHint = useId()
  const preview = logo?.preview

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview)
  }, [preview])

  function selectLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ""
    if (!file) return
    if (!logoTypes.includes(file.type) || file.size === 0 || file.size > logoLimit) {
      setLogoError("Choose a PNG, JPEG or WebP image up to 10 MB.")
      return
    }
    setLogoError("")
    setLogo({ file, preview: URL.createObjectURL(file) })
  }

  async function run(action: () => Promise<unknown>, failure: string) {
    if (working.current) return
    working.current = true
    setBusy(true)
    setError("")
    try {
      await action()
    } catch {
      setError(failure)
    } finally {
      working.current = false
      setBusy(false)
    }
  }

  async function openWorkspace(id: string) {
    if (!setActive) throw new Error("Workspace session is unavailable")
    await setActive({
      organization: id,
      navigate: ({ session, decorateUrl }) => {
        // Another session task, if any, is completed in the existing auth flow.
        if (session.currentTask?.key === "choose-organization") {
          throw new Error("Workspace did not become active")
        }
        const next = session.currentTask ? window.location.pathname + window.location.search : destination
        window.location.replace(decorateUrl(next))
      },
    })
  }

  async function createOrContinue() {
    if (!createOrganization || !name.trim()) return
    await run(async () => {
      // Keep the created workspace so retries only repeat the unfinished step.
      const workspace = createdWorkspace ?? await createOrganization({ name: name.trim() })
      setCreatedWorkspace(workspace)
      if (logo && !logoUploaded) {
        setLogoError("")
        try {
          await workspace.setLogo({ file: logo.file })
          setLogoUploaded(true)
        } catch {
          setLogoError("Your workspace was created. Retry the logo upload, choose another image, or remove it to continue.")
          return
        }
      }
      await openWorkspace(workspace.id)
    }, "Could not create or open your workspace. Try again.")
  }

  const memberships = userMemberships.data ?? []
  const invitations = userInvitations.data ?? []
  const canChoose = memberships.length > 0 || invitations.length > 0
  const listFailed = userMemberships.isError || userInvitations.isError
  // Clerk can return an empty array while its paginated query is still loading.
  const listsReady = isLoaded && !userMemberships.isLoading && !userInvitations.isLoading &&
    userMemberships.data !== undefined && userInvitations.data !== undefined &&
    (canChoose || (!userMemberships.isFetching && !userInvitations.isFetching))
  const signOut = (
    <button type="button" className={authTextAction + " mt-3 min-h-11 text-sm"} disabled={busy}
      onClick={() => void run(() => clerk.signOut({ redirectUrl: "/auth?mode=signin" }), "Could not sign out. Try again.")}>
      Sign out
    </button>
  )

  if (listFailed) {
    return (
      <div className="w-full max-w-md">
        <h1 className="text-2xl font-semibold">Could not load your workspaces</h1>
        <p role="alert" className="mt-3 text-muted-ink">{error || "Try loading your workspaces again."}</p>
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Button type="button" disabled={busy} className={primary + " w-auto!"}
            onClick={() => run(() => Promise.all([
              userMemberships.isError ? userMemberships.revalidate?.() : undefined,
              userInvitations.isError ? userInvitations.revalidate?.() : undefined,
            ]), "Could not reload your workspaces. Try again.")}>
            Retry
          </Button>
          {signOut}
        </div>
      </div>
    )
  }

  if (!listsReady) return (
    <div className="w-full max-w-md">
      <ClerkFailed><p role="alert" className="mt-4 text-sm text-red">Workspaces could not load. Refresh and try again.</p></ClerkFailed>
      <p role="status" className="mt-5 text-muted-ink">Loading your workspaces…</p>
    </div>
  )

  return (
    <div className="w-full max-w-md">
      <h1 className="text-[clamp(2.3rem,4.2vw,3.75rem)] leading-[1.05] font-semibold tracking-[-.065em]">
        {canChoose ? "Choose a workspace" : "Create your workspace"}
      </h1>
      <p className="mt-3 text-muted-ink">
        {canChoose ? "Open a workspace to continue." : "Give your workspace a name. You can add projects once it’s ready."}
      </p>
      {canChoose && (
        <ul className="mt-6 grid gap-2">
          {memberships.map(({ organization }) => (
            <li key={organization.id}>
              <Button type="button" variant="outline" disabled={busy} className={secondary}
                onClick={() => void run(() => openWorkspace(organization.id), "Could not open that workspace. Try again.")}>
                <span className="truncate">{organization.name}</span>
              </Button>
            </li>
          ))}
          {invitations.map(invitation => (
            <li key={invitation.id}>
              <Button type="button" variant="outline" disabled={busy} className={secondary}
                onClick={() => void run(async () => {
                  if (!accepted.current.has(invitation.id)) {
                    await invitation.accept()
                    accepted.current.add(invitation.id)
                  }
                  await openWorkspace(invitation.publicOrganizationData.id)
                }, "Could not join that workspace. Try again.")}>
                <span className="truncate">Join {invitation.publicOrganizationData.name}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {(userMemberships.hasNextPage || userInvitations.hasNextPage) && (
        <button type="button" className={authTextAction + " mt-2 min-h-11"}
          disabled={busy || userMemberships.isFetching || userInvitations.isFetching}
          onClick={() => {
            if (userMemberships.hasNextPage) userMemberships.fetchNext()
            if (userInvitations.hasNextPage) userInvitations.fetchNext()
          }}>
          Show more workspaces
        </button>
      )}
      {!canChoose && <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault()
        void createOrContinue()
      }} className="mt-7 grid gap-5">
        <fieldset className="grid min-w-0 gap-2">
          <legend className="mb-2 text-sm font-medium">Workspace logo <span className="text-muted-ink">(optional)</span></legend>
          <input ref={fileInput} type="file" accept={logoTypes.join(",")} onChange={selectLogo}
            className="hidden" aria-label="Workspace logo" disabled={busy || logoUploaded} />
          <div className="flex min-w-0 items-center gap-2">
            <button ref={uploadButton} type="button"
              aria-label={logo ? "Replace workspace logo" : "Choose workspace logo"}
              aria-describedby={uploadHint} disabled={busy || logoUploaded}
              onClick={() => fileInput.current?.click()}
              className="group flex min-w-0 items-center gap-3 rounded-evidence text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pine disabled:cursor-default">
              <Avatar className="size-14 overflow-hidden rounded-evidence! bg-sheet after:hidden">
                {logo && <AvatarImage src={logo.preview} alt="" className="rounded-none! object-contain" />}
                <AvatarFallback className="rounded-evidence! border border-dashed border-line bg-sheet text-pine transition-colors group-enabled:group-hover:border-pine group-enabled:group-hover:bg-wash motion-reduce:transition-none">
                  <ImagePlus aria-hidden="true" size={20} />
                </AvatarFallback>
              </Avatar>
              <span className="grid min-w-0 gap-0.5">
                <span className="truncate text-sm font-semibold" title={logo?.file.name}>
                  {logo?.file.name ?? "Choose image"}
                </span>
                <span id={uploadHint} className="text-xs leading-relaxed text-muted-ink">
                  {logo ? (
                    <>
                      {formatLogoSize(logo.file.size)}
                      <span className="ml-2 text-pine group-enabled:group-hover:underline">
                        {logoUploaded ? "Uploaded" : "Replace"}
                      </span>
                    </>
                  ) : "PNG, JPEG or WebP · Up to 10 MB"}
                </span>
              </span>
            </button>
            {logo && !logoUploaded && (
              <button type="button" aria-label="Remove logo" title="Remove logo" disabled={busy}
                className="grid size-11 shrink-0 place-items-center rounded-evidence text-muted-ink hover:bg-wash hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine disabled:opacity-50"
                onClick={() => {
                  setLogo(undefined)
                  setLogoError("")
                  uploadButton.current?.focus()
                }}>
                <X aria-hidden="true" size={17} />
              </button>
            )}
          </div>
          {logoError && <p role="alert" className="text-sm text-red">{logoError}</p>}
        </fieldset>
        <AuthField label="Workspace name" name="workspaceName" value={name} required maxLength={128}
          autoComplete="organization" disabled={busy || Boolean(createdWorkspace)}
          onChange={event => setName(event.currentTarget.value)} />
        {error && <p role="alert" className="text-sm text-red">{error}</p>}
        <Button type="submit" className={primary} disabled={busy || !createOrganization || !setActive || !name.trim()}>
          {createdWorkspace ? (logo && !logoUploaded ? "Retry logo and continue" : "Open workspace") : "Create workspace"}
        </Button>
      </form>}
      {canChoose && (
        <>
          {error && <p role="alert" className="mt-3 text-sm text-red">{error}</p>}
          {createdWorkspace && logoError && (
            <div className="mt-4 grid gap-3">
              <p role="alert" className="text-sm text-red">{logoError}</p>
              <Button type="button" disabled={busy} className={primary} onClick={() => void createOrContinue()}>
                Retry logo and continue
              </Button>
              <button type="button" disabled={busy} className={authTextAction + " min-h-11 text-sm"}
                onClick={() => void run(() => openWorkspace(createdWorkspace.id), "Could not open your workspace. Try again.")}>
                Continue without logo
              </button>
            </div>
          )}
        </>
      )}
      <p role="status" className="mt-2 text-sm text-muted-ink">{busy ? "Working on your workspace…" : ""}</p>
      {signOut}
    </div>
  )
}
