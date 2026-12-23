import { Button } from "@workspace/ui/components/button"
import { useState } from "react"
import type { Option } from "./selection"
import "./picker.css"

export type PickerState = "signed-out" | "loading" | "workspace" | "projects-loading" | "projects" |
  "no-workspaces" | "no-projects" | "error" | "expired" | "signing-out"

type Props = {
  state: PickerState
  webOrigin: string
  account?: string
  workspace?: Option
  project?: Option
  workspaces?: readonly Option[]
  projects?: readonly Option[]
  notice?: string
  onWorkspace?: (id: string) => void
  onProject?: (id: string) => void
  onRetry?: () => void
  onSignOut?: () => void
}

export function PickerView(props: Props) {
  const { state, webOrigin, account, workspace, project, workspaces, projects, notice } = props
  const signedIn = Boolean(account) && state !== "expired"
  const showWorkspace = signedIn && Boolean(workspaces?.length)
  const signInUrl = new URL("/sign-in", webOrigin).href

  return (
    <main className="picker">
      <header className="picker-header">
        <h1>SpecAI</h1>
        {signedIn && <span className="picker-account" title={account}>{account}</span>}
      </header>
      <div className="picker-current" aria-live="polite">
        <span>Workspace / Project</span>
        <strong>{workspace?.name ?? "Choose workspace"} / {project?.name ?? "Choose project"}</strong>
      </div>
      <div className="picker-content">
        {state === "signed-out" || state === "expired" ? (
          <section className="picker-message">
            <h2>{state === "expired" ? "Session expired" : "Sign in to SpecAI"}</h2>
            <p>Sign in on the web app, then reopen this popup.</p>
            <a className="picker-button primary" href={signInUrl} target="_blank" rel="noreferrer">Sign in on web</a>
          </section>
        ) : state === "signing-out" ? (
          <p role="status">Signing out…</p>
        ) : (
          <>
            {showWorkspace && (
              <label className="picker-field">
                <span>Workspace</span>
                <select value={workspace?.id ?? ""} onChange={event => props.onWorkspace?.(event.target.value)}>
                  <option value="" disabled>Choose a workspace</option>
                  {workspaces?.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            {notice && <p className="picker-notice" role="status">{notice}</p>}
            {state === "loading" && <p role="status">{signedIn ? "Loading workspaces…" : "Checking your session…"}</p>}
            {state === "projects-loading" && <p role="status">Loading projects…</p>}
            {state === "workspace" && <p>Select a workspace to see your projects.</p>}
            {state === "no-workspaces" && <section className="picker-message"><h2>No workspaces</h2><p>Your account has no workspace memberships.</p></section>}
            {state === "no-projects" && <section className="picker-message"><h2>No accessible projects</h2><p>Ask a workspace admin if you need project access.</p></section>}
            {state === "error" && <section className="picker-message" role="alert">
              <h2>Couldn’t load your selection</h2>
              <p>Try again to refresh your workspace and project access.</p>
              <Button type="button" className="picker-button" onClick={props.onRetry}>Retry</Button>
            </section>}
            {state === "projects" && (
              <ProjectChoices key={workspace?.id} projects={projects ?? []} selected={project?.id} onSelect={props.onProject} />
            )}
          </>
        )}
      </div>
      <footer className="picker-footer">
        <a href={webOrigin} target="_blank" rel="noreferrer">Open SpecAI</a>
        {signedIn && <Button variant="ghost" className="picker-signout" type="button"
          disabled={state === "signing-out"} onClick={props.onSignOut}>Sign out</Button>}
      </footer>
    </main>
  )
}

function ProjectChoices({ projects, selected, onSelect }: {
  projects: readonly Option[]
  selected?: string
  onSelect?: (id: string) => void
}) {
  const [search, setSearch] = useState("")
  const matches = projects.filter(project => project.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))
  return (
    <div className="picker-projects">
      <label className="picker-field">
        <span>Project</span>
        <input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search projects" />
      </label>
      {matches.length ? (
        <fieldset className="picker-options">
          <legend className="picker-sr">Choose a project</legend>
          {matches.map(item => (
            <label className="picker-option" key={item.id}>
              <input type="radio" name="project" checked={selected === item.id} onChange={() => onSelect?.(item.id)} />
              <span>{item.name}</span>
            </label>
          ))}
        </fieldset>
      ) : <p role="status">No projects match your search.</p>}
    </div>
  )
}
