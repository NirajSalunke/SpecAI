"use client"

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { Button } from "@workspace/ui/components/button"
import { saveAccess } from "./access-actions"
import type { Assignment, AuditEvent, Member, Permission, Role } from "../rbac-check"
import { WorkspacePanel } from "../workspace-ui"

const field = "min-h-11 w-full rounded-evidence border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-ring"
const button = "rounded-md"
const checkbox = "size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
type Project = { id: string; name: string }
type Person = Member & { label: string }
export type AccessView = "roles" | "members" | "audit"

function AccessForm({ workspaceId, children }: { workspaceId: string; children: (pending: boolean) => ReactNode }) {
  const [state, action, pending] = useActionState(saveAccess.bind(null, workspaceId), {})
  return (
    <form action={action} aria-busy={pending} className="grid gap-3">
      <fieldset disabled={pending} className="grid gap-3">{children(pending)}</fieldset>
      {pending && <p role="status" className="text-sm text-muted-ink">Saving access change…</p>}
      {!pending && state.error && <p role="alert" className="text-sm text-destructive">{state.error}</p>}
      {!pending && state.message && <p role="status" className="text-sm text-muted-ink">{state.message}</p>}
    </form>
  )
}

function PermissionGroup({ label, permissions, keys, change }: {
  label: string; permissions: Permission[]; keys: string[]; change: (keys: string[], checked: boolean) => void
}) {
  const available = permissions.filter(permission => permission.available).map(permission => permission.key)
  const all = available.length > 0 && available.every(key => keys.includes(key))
  const mixed = !all && available.some(key => keys.includes(key))
  const group = useRef<HTMLInputElement>(null)
  useEffect(() => { if (group.current) group.current.indeterminate = mixed }, [mixed])
  return (
    <fieldset className="min-w-0 rounded-evidence border border-border px-3 pb-2">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <label className="flex min-h-9 items-center gap-2 border-b border-border text-sm font-medium">
        <input ref={group} type="checkbox" className={checkbox} checked={all} disabled={!available.length}
          onChange={event => change(available, event.currentTarget.checked)} />
        All {label.toLowerCase()} permissions
      </label>
      {permissions.map(permission => (
        <label key={permission.key} className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" className={checkbox} name="permissions" value={permission.key} checked={keys.includes(permission.key)}
            disabled={!permission.available} onChange={event => change([permission.key], event.currentTarget.checked)} />
          <span>{permission.label}{!permission.available && <span className="text-muted-ink"> · Unavailable</span>}</span>
        </label>
      ))}
    </fieldset>
  )
}

function RoleFields({ catalog, role }: { catalog: Permission[]; role?: Role }) {
  const [keys, setKeys] = useState(role?.permissions ?? [])
  const [name, setName] = useState(role?.name ?? "")
  const groups = new Map<string, Permission[]>()
  for (const permission of catalog) {
    const group = groups.get(permission.group_key)
    if (group) group.push(permission)
    else groups.set(permission.group_key, [permission])
  }
  function change(changed: string[], checked: boolean) {
    setKeys(current => checked
      ? Array.from(new Set([...current, ...changed, "project:read"]))
      : changed.includes("project:read") ? [] : current.filter(key => !changed.includes(key)))
  }
  return (
    <>
      <label className="grid gap-1 text-sm font-medium">Role name
        <input className={field} name="name" value={name} onChange={event => setName(event.currentTarget.value)} required maxLength={80} />
      </label>
      {role && <input type="hidden" name="roleId" value={role.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from(groups, ([group, permissions]) => (
          <PermissionGroup key={group} label={group.charAt(0).toUpperCase() + group.slice(1)}
            permissions={permissions} keys={keys} change={change} />
        ))}
      </div>
      <p className="text-sm text-muted-ink">Read is required for any other permission in this role.</p>
    </>
  )
}

function AssignmentFields({ members, roles, projects, assignment, projectId }: {
  members: Person[]; roles: Role[]; projects: Project[]; assignment?: Assignment; projectId?: string
}) {
  const [scope, setScope] = useState(assignment?.scope_type ?? "selected")
  const [memberId, setMemberId] = useState(assignment?.membership_id ?? "")
  const [roleId, setRoleId] = useState(assignment?.role_id ?? "")
  const [selected, setSelected] = useState(assignment?.project_ids ?? (projectId ? [projectId] : []))
  const editableRoles = roles.filter(role => role.kind !== "owner")
  return (
    <>
      {assignment && <input type="hidden" name="assignmentId" value={assignment.id} />}
      {assignment ? <input type="hidden" name="memberId" value={assignment.membership_id} /> : (
        <label className="grid gap-1 text-sm">Member
          <select name="memberId" className={field} required value={memberId} onChange={event => setMemberId(event.currentTarget.value)}>
            <option value="" disabled>Select a member</option>
            {members.map(member => <option key={member.id} value={member.id}>{member.label}</option>)}
          </select>
        </label>
      )}
      <label className="grid gap-1 text-sm">Role
        <select name="roleId" className={field} required value={roleId} onChange={event => setRoleId(event.currentTarget.value)}>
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
      {scope === "selected" && <fieldset className="min-w-0 rounded-evidence border border-border px-3 pb-3">
        <legend className="px-1 text-sm font-medium">Included projects</legend>
        <p className="mb-2 text-sm text-muted-ink">An empty selection gives no project access.</p>
        <div className="max-h-40 space-y-1 overflow-auto">
        {projects.length === 0 && <p className="text-sm text-muted-ink">No projects available.</p>}
        {projects.map(project => (
          <label key={project.id} className="flex min-h-8 items-center gap-2 text-sm">
            <input type="checkbox" className={checkbox} name="projectIds" value={project.id}
              checked={selected.includes(project.id)} onChange={event => {
                const checked = event.currentTarget.checked
                setSelected(current => checked ? [...current, project.id] : current.filter(id => id !== project.id))
              }} />
            <span className="wrap-anywhere">{project.name}</span>
          </label>
        ))}
        </div>
      </fieldset>}
    </>
  )
}

const date = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export function AccessSettings({ workspaceId, catalog, roles, members, assignments, audit, projects, projectId, view }: {
  workspaceId: string; catalog: Permission[]; roles: Role[]; members: Person[]; assignments: Assignment[];
  audit: AuditEvent[]; projects: Project[]; projectId?: string; view: AccessView
}) {
  const labels = new Map(members.map(member => [member.id, member.label]))
  const names = new Map(roles.map(role => [role.id, role.name]))
  const owners = new Set(assignments.filter(grant => grant.role_kind === "owner").map(grant => grant.membership_id))
  const grants = assignments.filter(grant => grant.role_kind !== "owner" &&
    (!projectId || grant.scope_type === "all" || grant.project_ids.includes(projectId)))
  const project = projects.find(item => item.id === projectId)
  return (
    <section aria-labelledby="members-roles" className="mt-8 grid gap-4">
      <div>
        <h2 id="members-roles" className="scroll-mt-20 text-xl font-semibold tracking-tight">Workspace access</h2>
        <p className="mt-1 text-sm text-muted-ink">Manage roles, project assignments and workspace Owners.</p>
      </div>
      <nav aria-label="Workspace access" className="flex flex-wrap gap-1 border-b border-border pb-2">
        {(["roles", "members", "audit"] as const).map(tab => (
          <Link key={tab} href={`/workspace/settings?view=${tab}${projectId ? "&project=" + projectId : ""}#members-roles`}
            aria-current={view === tab ? "page" : undefined}
            className="inline-flex min-h-10 items-center rounded-evidence px-3 text-sm font-medium hover:bg-wash focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:bg-mint aria-[current=page]:text-mint-ink">
            {tab === "roles" ? "Roles" : tab === "members" ? "Members" : "Audit history"}
          </Link>
        ))}
      </nav>
      {view === "roles" && <div className="grid items-start gap-4 xl:grid-cols-2">
        <WorkspacePanel>
          <h3 className="mb-4 font-semibold">Create role</h3>
          <AccessForm workspaceId={workspaceId}>{() => <>
            <RoleFields catalog={catalog} />
            <Button className={button + " justify-self-start"} name="command" value="save-role" type="submit">Create role</Button>
          </>}</AccessForm>
        </WorkspacePanel>
        <WorkspacePanel>
          <h3 className="mb-3 font-semibold">Available roles</h3>
          {roles.length === 0 && <p className="text-sm text-muted-ink">No roles available.</p>}
          <ul className="divide-y divide-border">
            {roles.map(role => <li key={role.id} className="py-2">
              {role.kind === "custom" ? <details>
                <summary className="cursor-pointer text-sm font-medium">{role.name}</summary>
                <div className="pt-3">
                  <AccessForm workspaceId={workspaceId}>{() => <>
                    <RoleFields key={JSON.stringify([role.name, role.permissions])} catalog={catalog} role={role} />
                    <div className="flex flex-wrap gap-2">
                      <Button className={button} name="command" value="save-role" type="submit">Save role</Button>
                      <Button className={button} variant="outline" name="command" value="archive-role" type="submit" formNoValidate>Archive role</Button>
                    </div>
                  </>}</AccessForm>
                </div>
              </details> : <p className="text-sm">{role.name} <span className="text-muted-ink">· Built in</span></p>}
            </li>)}
          </ul>
        </WorkspacePanel>
      </div>}
      {view === "members" && <>
      {project && <div className="flex flex-wrap items-center justify-between gap-2 rounded-evidence border border-border bg-wash p-3 text-sm">
        <span className="wrap-anywhere">Assignments for <strong>{project.name}</strong></span>
        <Link href="/workspace/settings?view=members#members-roles" className="font-medium underline underline-offset-4">Show all assignments</Link>
      </div>}
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <WorkspacePanel>
          <h3 className="mb-3 font-semibold">Assign role</h3>
          {!members.length || !roles.some(role => role.kind !== "owner")
            ? <p className="text-sm text-muted-ink">An active member and an assignable role are required.</p>
            : <AccessForm workspaceId={workspaceId}>{() => <>
              <AssignmentFields key={projectId ?? "all"} members={members} roles={roles} projects={projects} projectId={projectId} />
              <Button className={button + " justify-self-start"} name="command" value="save-assignment" type="submit">Assign role</Button>
            </>}</AccessForm>}
        </WorkspacePanel>
        <WorkspacePanel>
          <h3 className="mb-3 font-semibold">Members</h3>
          {members.length === 0 && <p className="text-sm text-muted-ink">No active members.</p>}
          <ul className="divide-y divide-border">
            {members.map(member => <li key={member.id} className="py-3">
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
        </WorkspacePanel>
      </div>
      <WorkspacePanel>
        <h3 className="mb-3 font-semibold">Project assignments</h3>
        {grants.length === 0 && <p className="text-sm text-muted-ink">No project assignments.</p>}
        <ul className="divide-y divide-border">
          {grants.map(grant => <li key={grant.id} className="py-2">
            <details>
              <summary className="cursor-pointer text-sm font-medium">{labels.get(grant.membership_id) ?? grant.membership_id} · {names.get(grant.role_id) ?? "Role"} · {grant.scope_type === "all" ? "All projects" : grant.project_ids.length + " selected"}</summary>
              <div className="mt-3 max-w-lg">
                <AccessForm workspaceId={workspaceId}>{() => <>
                  <AssignmentFields key={JSON.stringify([grant.role_id, grant.scope_type, grant.project_ids])}
                    members={members} roles={roles} projects={projects} assignment={grant} />
                  <div className="flex flex-wrap gap-2">
                    <Button className={button} type="submit" name="command" value="save-assignment">Save assignment</Button>
                    <Button className={button} type="submit" name="command" value="revoke-assignment" variant="outline" formNoValidate>Revoke assignment</Button>
                  </div>
                </>}</AccessForm>
              </div>
            </details>
          </li>)}
        </ul>
      </WorkspacePanel>
      </>}
      {view === "audit" && <WorkspacePanel>
        <h3 className="mb-3 font-semibold">Access history</h3>
        {audit.length === 0 ? <p className="text-sm text-muted-ink">No access changes yet.</p> : (
          <ul className="divide-y divide-border">
            {audit.map(event => <li key={event.id} className="flex flex-wrap justify-between gap-x-4 py-2 text-sm">
              <span>{event.action.replaceAll("_", " ")}{event.actor_membership_id && labels.has(event.actor_membership_id) ? " · " + labels.get(event.actor_membership_id) : ""}</span>
              <time className="text-muted-ink" dateTime={event.recorded_at}>{date.format(new Date(event.recorded_at))} UTC</time>
            </li>)}
          </ul>
        )}
      </WorkspacePanel>}
    </section>
  )
}
