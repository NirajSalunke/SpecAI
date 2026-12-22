"use client"

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react"
import { Button } from "@workspace/ui/components/button"
import { saveAccess } from "./access-actions"
import type { Assignment, AuditEvent, Member, Permission, Role } from "../rbac-check"

const panel = "rounded-landing-panel border border-border bg-sheet p-5"
const field = "min-h-9 w-full rounded-md border border-border bg-background px-3 text-sm"
const button = "rounded-md"
type Project = { id: string; name: string }
type Person = Member & { label: string }

function AccessForm({ workspaceId, children }: { workspaceId: string; children: (pending: boolean) => ReactNode }) {
  const [state, action, pending] = useActionState(saveAccess.bind(null, workspaceId), {})
  return (
    <form action={action} className="grid gap-3">
      <fieldset disabled={pending} className="grid gap-3">{children(pending)}</fieldset>
      {state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {state.message && <p role="status" className="text-sm text-muted-ink">{state.message}</p>}
    </form>
  )
}

function RoleFields({ catalog, role }: { catalog: Permission[]; role?: Role }) {
  const [keys, setKeys] = useState(role?.permissions ?? [])
  const projects = catalog.filter(perm => perm.group_key === "projects" && perm.available)
  const all = projects.length > 0 && projects.every(perm => keys.includes(perm.key))
  const some = projects.some(perm => keys.includes(perm.key))
  const group = useRef<HTMLInputElement>(null)
  useEffect(() => { if (group.current) group.current.indeterminate = some && !all }, [some, all])
  function change(key: string, checked: boolean) {
    setKeys(current => {
      if (!checked && key === "project:read") return current.filter(selected => !selected.startsWith("project:"))
      if (!checked) return current.filter(selected => selected !== key)
      return [...new Set([...current, key, "project:read"])]
    })
  }
  function control(perm: Permission) {
    return (
      <label key={perm.key} className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="permissions" value={perm.key} checked={keys.includes(perm.key)}
          disabled={!perm.available} onChange={event => change(perm.key, event.currentTarget.checked)} />
        {perm.label}{!perm.available && <span className="text-muted-ink"> · Pending</span>}
      </label>
    )
  }
  return (
    <>
      <label className="grid gap-1 text-sm">Role name<input className={field} name="name" defaultValue={role?.name} required maxLength={80} /></label>
      {role && <input type="hidden" name="roleId" value={role.id} />}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input ref={group} type="checkbox" checked={all} onChange={e => {
              const checked = e.currentTarget.checked
              setKeys(current => checked ? [...new Set([...current, ...projects.map(perm => perm.key)])]
                : current.filter(key => !key.startsWith("project:")))
            }} />
            Projects
          </label>
          <div className="mt-2 grid gap-2 pl-5">{projects.map(control)}</div>
        </div>
        <div className="grid content-start gap-2">
          {catalog.filter(perm => perm.group_key !== "projects").map(control)}
        </div>
      </div>
    </>
  )
}

function AssignmentFields({ members, roles, projects, assignment, projectId }: {
  members: Person[]; roles: Role[]; projects: Project[]; assignment?: Assignment; projectId?: string
}) {
  const [scope, setScope] = useState(assignment?.scope_type ?? "selected")
  const editableRoles = roles.filter(role => role.kind !== "owner")
  return (
    <>
      {assignment && <input type="hidden" name="assignmentId" value={assignment.id} />}
      {assignment ? <input type="hidden" name="memberId" value={assignment.membership_id} /> : (
        <label className="grid gap-1 text-sm">Member
          <select name="memberId" className={field} required defaultValue="">
            <option value="" disabled>Select a member</option>
            {members.map(member => <option key={member.id} value={member.id}>{member.label}</option>)}
          </select>
        </label>
      )}
      <label className="grid gap-1 text-sm">Role
        <select name="roleId" className={field} required defaultValue={assignment?.role_id ?? ""}>
          <option value="" disabled>Select a role</option>
          {editableRoles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-sm">Projects covered
        <select name="scopeType" className={field} value={scope} onChange={e => setScope(e.currentTarget.value === "all" ? "all" : "selected")}>
          <option value="selected">Selected projects</option>
          <option value="all">All current and future projects</option>
        </select>
      </label>
      <div hidden={scope !== "selected"} className="max-h-40 space-y-2 overflow-auto rounded-md border border-border p-3">
        {projects.length === 0 && <p className="text-sm text-muted-ink">No projects available.</p>}
        {projects.map(project => (
          <label key={project.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="projectIds" value={project.id} disabled={scope !== "selected"}
              defaultChecked={assignment ? assignment.project_ids.includes(project.id) : projectId === project.id} />
            {project.name}
          </label>
        ))}
      </div>
    </>
  )
}

const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export function AccessSettings({ workspaceId, catalog, roles, members, assignments, audit, projects, projectId }: {
  workspaceId: string; catalog: Permission[]; roles: Role[]; members: Person[]; assignments: Assignment[];
  audit: AuditEvent[]; projects: Project[]; projectId?: string
}) {
  const labels = new Map(members.map(member => [member.id, member.label]))
  const names = new Map(roles.map(role => [role.id, role.name]))
  const owners = new Set(assignments.filter(grant => grant.role_kind === "owner").map(grant => grant.membership_id))
  const grants = assignments.filter(grant => grant.role_kind !== "owner" &&
    (!projectId || grant.scope_type === "all" || grant.project_ids.includes(projectId)))
  return (
    <section aria-labelledby="members-roles" className="mt-8 grid gap-5">
      <h2 id="members-roles" className="text-2xl font-semibold tracking-tight">Members &amp; Roles</h2>
      <div className="grid gap-5 lg:grid-cols-2">
        <section className={panel}>
          <h3 className="mb-3 font-semibold">Create role</h3>
          <AccessForm workspaceId={workspaceId}>{() => <>
            <RoleFields catalog={catalog} />
            <Button className={button + " justify-self-start"} name="command" value="save-role" type="submit">Create role</Button>
          </>}</AccessForm>
        </section>
        <section className={panel}>
          <h3 className="mb-3 font-semibold">Assign role</h3>
          <AccessForm workspaceId={workspaceId}>{() => <>
            <AssignmentFields members={members} roles={roles} projects={projects} projectId={projectId} />
            <Button className={button + " justify-self-start"} name="command" value="save-assignment" type="submit">Assign role</Button>
          </>}</AccessForm>
        </section>
        <section className={panel}>
          <h3 className="mb-3 font-semibold">Roles</h3>
          <ul className="divide-y divide-border">
            {roles.map(role => <li key={role.id} className="py-2">
              {role.kind === "custom" ? <details>
                <summary className="cursor-pointer text-sm font-medium">{role.name}</summary>
                <div className="pt-3">
                  <AccessForm workspaceId={workspaceId}>{() => <>
                    <RoleFields catalog={catalog} role={role} />
                    <div className="flex flex-wrap gap-2">
                      <Button className={button} name="command" value="save-role" type="submit">Save role</Button>
                      <Button className={button} variant="outline" name="command" value="archive-role" type="submit" formNoValidate>Archive role</Button>
                    </div>
                  </>}</AccessForm>
                </div>
              </details> : <p className="text-sm">{role.name} <span className="text-muted-ink">· Built in</span></p>}
            </li>)}
          </ul>
        </section>
        <section className={panel}>
          <h3 className="mb-3 font-semibold">Members</h3>
          <ul className="divide-y divide-border">
            {members.map(member => <li key={member.id} className="py-2">
              <p className="mb-2 text-sm font-medium wrap-anywhere">{member.label}{owners.has(member.id) ? " · Owner" : ""}</p>
              <AccessForm workspaceId={workspaceId}>{() => <>
                <input type="hidden" name="memberId" value={member.id} />
                <Button className={button + " justify-self-start"} variant="outline" type="submit" name="command"
                  value={owners.has(member.id) ? "revoke-owner" : "grant-owner"}>
                  {owners.has(member.id) ? "Demote Owner" : "Promote to Owner"}
                </Button>
              </>}</AccessForm>
            </li>)}
          </ul>
        </section>
      </div>
      <section className={panel}>
        <h3 className="mb-3 font-semibold">Project assignments</h3>
        {grants.length === 0 && <p className="text-sm text-muted-ink">No project assignments.</p>}
        <ul className="divide-y divide-border">
          {grants.map(grant => <li key={grant.id} className="py-2">
            <details>
              <summary className="cursor-pointer text-sm font-medium">{labels.get(grant.membership_id) ?? grant.membership_id} · {names.get(grant.role_id) ?? "Role"} · {grant.scope_type === "all" ? "All projects" : grant.project_ids.length + " selected"}</summary>
              <div className="mt-3 max-w-lg">
                <AccessForm workspaceId={workspaceId}>{() => <>
                  <AssignmentFields members={members} roles={roles} projects={projects} assignment={grant} />
                  <div className="flex flex-wrap gap-2">
                    <Button className={button} type="submit" name="command" value="save-assignment">Save assignment</Button>
                    <Button className={button} type="submit" name="command" value="revoke-assignment" variant="outline" formNoValidate>Revoke assignment</Button>
                  </div>
                </>}</AccessForm>
              </div>
            </details>
          </li>)}
        </ul>
      </section>
      <section className={panel}>
        <h3 className="mb-3 font-semibold">Access history</h3>
        {audit.length === 0 ? <p className="text-sm text-muted-ink">No access changes yet.</p> : (
          <ul className="divide-y divide-border">
            {audit.map(event => <li key={event.id} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm">
              <span>{event.action.replaceAll("_", " ")}{event.actor_membership_id && labels.has(event.actor_membership_id) ? " · " + labels.get(event.actor_membership_id) : ""}</span>
              <time className="text-muted-ink" dateTime={event.recorded_at}>{date.format(new Date(event.recorded_at))} UTC</time>
            </li>)}
          </ul>
        )}
      </section>
    </section>
  )
}
