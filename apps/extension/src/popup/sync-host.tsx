import { ClerkFailed, ClerkLoaded, ClerkLoading, ClerkProvider, useClerk, useOrganizationList, useSession, useUser } from "@clerk/chrome-extension"
import { useEffect, useRef, useState } from "react"
import { PickerView, type PickerState } from "./picker-view"
import { parsePreferences, parseProjects, restoredChoice, type Option, type Preferences } from "./selection"

const webOrigin = "http://localhost:3000"
type Session = NonNullable<ReturnType<typeof useSession>["session"]>
type ProjectResult =
  | { state: "projects"; organizationId: string; projects: Option[] }
  | { state: "error" | "expired"; organizationId: string; forbidden?: boolean }

function WorkspacePicker({ session, userId, account }: { session: Session; userId: string; account: string }) {
  const { signOut } = useClerk()
  const { isLoaded, userMemberships: memberships } = useOrganizationList({
    userMemberships: { infinite: true },
  })
  const { fetchNext, hasNextPage, isFetching, isError } = memberships
  const storageKey = "specai:selection:" + userId
  const latest = useRef<Preferences | null>(null)
  const [preferences, setPreferences] = useState<Preferences>()
  const [storageError, setStorageError] = useState(false)
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<ProjectResult & { attempt: number }>()
  const [signingOut, setSigningOut] = useState(false)
  const [notice, setNotice] = useState("")
  const workspaces = memberships.data?.map(({ organization }) => ({ id: organization.id, name: organization.name })) ?? []
  const membershipsReady = isLoaded && !memberships.isLoading && !memberships.isError && !memberships.hasNextPage
  const workspaceChoice = restoredChoice(workspaces, preferences?.workspaceId ?? undefined)
  const workspace = membershipsReady && preferences ? workspaces.find(item => item.id === workspaceChoice.id) : undefined
  const organizationId = workspace?.id

  useEffect(() => {
    if (isLoaded && hasNextPage && !isFetching && !isError) {
      void fetchNext()
    }
  }, [isLoaded, hasNextPage, isFetching, isError, fetchNext])

  useEffect(() => {
    if (latest.current) return
    let current = true
    void chrome.storage.local.get(storageKey).then(value => {
      if (!current) return
      latest.current = parsePreferences(value[storageKey])
      setPreferences(latest.current)
      setStorageError(false)
    }).catch(() => { if (current) setStorageError(true) })
    return () => { current = false }
  }, [storageKey, retry])

  function save(next: Preferences) {
    latest.current = next
    setPreferences(next)
    void chrome.storage.local.set({ [storageKey]: next }).catch(() => {
      setNotice("The selection could not be saved on this device.")
    })
  }

  useEffect(() => {
    if (!organizationId) return
    const controller = new AbortController()
    let current = true
    async function load(id: string) {
      let next: ProjectResult
      try {
        const token = await session.getToken({ organizationId: id, skipCache: true })
        if (!token) {
          next = { state: "expired", organizationId: id }
        } else {
          if (!current) return
          const response = await fetch(webOrigin + "/api/extension/v1/projects", {
            headers: { Authorization: "Bearer " + token },
            credentials: "omit",
            redirect: "error",
            signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
          })
          if (response.status === 401) next = { state: "expired", organizationId: id }
          else if (!response.ok) {
            const body: unknown = await response.json().catch(() => null)
            next = { state: "error", organizationId: id,
              forbidden: response.status === 403 && Boolean(body && typeof body === "object" &&
                "code" in body && body.code === "forbidden") }
          } else {
            const projects = parseProjects(await response.json(), id)
            next = projects ? { state: "projects", organizationId: id, projects } : { state: "error", organizationId: id }
          }
        }
      } catch {
        next = { state: "error", organizationId: id }
      }
      if (!current) return
      const previous = latest.current
      if (previous) {
        const remembered = previous.projects[id]
        const choice = next.state === "projects" ? restoredChoice(next.projects, remembered) : undefined
        const invalidate = Boolean(choice?.invalidated || (next.state === "error" && next.forbidden && remembered))
        if (invalidate || (choice && (previous.workspaceId !== id || (choice.id && choice.id !== remembered)))) {
          const projects = invalidate || choice?.id
            ? { ...previous.projects, [id]: invalidate ? null : choice?.id ?? null }
            : previous.projects
          const updated = { workspaceId: id, projects }
          latest.current = updated
          setPreferences(updated)
          void chrome.storage.local.set({ [storageKey]: updated }).catch(() => {
            setNotice("The selection could not be saved on this device.")
          })
        }
        if (invalidate) setNotice("Your saved project is no longer accessible. Choose a project when one is available.")
      }
      setResult({ ...next, attempt: retry })
    }
    void load(organizationId)
    return () => { current = false; controller.abort() }
  }, [organizationId, retry, session, storageKey])

  const projectsResult = result?.organizationId === organizationId && result?.attempt === retry ? result : undefined
  const projects = projectsResult?.state === "projects" ? projectsResult.projects : []
  const project = organizationId ? projects.find(item => item.id === preferences?.projects[organizationId]) : undefined
  let state: PickerState = "loading"
  if (signingOut) state = "signing-out"
  else if (storageError || memberships.isError) state = "error"
  else if (preferences && membershipsReady) {
    state = !workspaces.length ? "no-workspaces" : !workspace ? "workspace" : !projectsResult ? "projects-loading" :
      projectsResult.state === "projects" ? projects.length ? "projects" : "no-projects" : projectsResult.state
  }
  return <PickerView
    state={state} webOrigin={webOrigin} account={account} workspace={workspace} project={project}
    workspaces={membershipsReady && preferences ? workspaces : undefined} projects={projects}
    notice={notice || (workspaceChoice.invalidated && membershipsReady ? "Your saved workspace is unavailable. Choose a workspace." :
      organizationId && preferences?.projects[organizationId] === null && projects.length ?
        "Your saved project is unavailable. Choose a project." : undefined)}
    onWorkspace={id => {
      if (!latest.current || !workspaces.some(item => item.id === id) || id === organizationId) return
      setNotice("")
      setRetry(value => value + 1)
      save({ ...latest.current, workspaceId: id })
    }}
    onProject={id => {
      if (!organizationId || !latest.current || !projects.some(item => item.id === id)) return
      setNotice("")
      save({ workspaceId: organizationId, projects: { ...latest.current.projects, [organizationId]: id } })
    }}
    onRetry={() => {
      setNotice("")
      setRetry(value => value + 1)
      if (memberships.isError) void memberships.revalidate()
    }}
    onSignOut={() => {
      setSigningOut(true)
      void signOut().catch(() => {
        setSigningOut(false)
        setNotice("Sign-out failed. Please try again.")
      })
    }}
  />
}

function SessionPicker() {
  const { isLoaded, session } = useSession()
  const { isLoaded: userLoaded, user } = useUser()
  if (!isLoaded || !userLoaded) return <PickerView state="loading" webOrigin={webOrigin} />
  if (!session || !user) return <PickerView state="signed-out" webOrigin={webOrigin} />
  return <WorkspacePicker key={session.id + ":" + user.id} session={session} userId={user.id}
    account={user.primaryEmailAddress?.emailAddress ?? user.fullName ?? "Signed in"} />
}

export function SyncHostPopup({ publishableKey, syncHost }: { publishableKey: string; syncHost: string }) {
  return <ClerkProvider publishableKey={publishableKey} syncHost={syncHost} telemetry={false}>
    <ClerkFailed><PickerView state="error" webOrigin={webOrigin} onRetry={() => window.location.reload()} /></ClerkFailed>
    <ClerkLoading><PickerView state="loading" webOrigin={webOrigin} /></ClerkLoading>
    <ClerkLoaded><SessionPicker /></ClerkLoaded>
  </ClerkProvider>
}
