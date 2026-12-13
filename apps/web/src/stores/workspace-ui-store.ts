import { createStore } from "zustand/vanilla"

export const roleLabel = (role: string | null | undefined) =>
  role === "org:admin" || role === "admin" ? "Admin" :
    role === "org:member" || role === "member" ? "Member" : "Workspace access"

export function workspaceRoute(path: string) {
  if (/^\/workspace\/settings(?:\/|$)/.test(path)) return { section: "settings" } as const
  if (/^\/workspace\/account(?:\/|$)/.test(path)) return { section: "account" } as const
  const match = /^\/workspace\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.exec(path)
  return { section: "projects", projectId: match?.[1] } as const
}

type Project = { id: string; name: string; updatedAt: string }
export type WorkspaceSeed = {
  workspace: { id: string; name: string; imageUrl: string | null; role: ReturnType<typeof roleLabel> }
  projects: Project[]
}
type Dialog = "workspace" | "project" | null

export function createWorkspaceStore(seed: WorkspaceSeed) {
  return createStore<WorkspaceSeed & {
    sidebarOpen: boolean
    dialog: Dialog
    setSidebarOpen: (open: boolean) => void
    setDialog: (dialog: Dialog) => void
    reseed: (next: WorkspaceSeed) => void
    upsertProject: (project: Project) => void
  }>()((set) => ({
    ...seed,
    sidebarOpen: true,
    dialog: null,
    setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
    setDialog: (dialog) => set({ dialog }),
    reseed: (next) => set(state => ({ ...next, dialog: state.workspace.id === next.workspace.id ? state.dialog : null })),
    upsertProject: (project) => set(state => ({
      projects: [...state.projects.filter(item => item.id !== project.id), project],
    })),
  }))
}
