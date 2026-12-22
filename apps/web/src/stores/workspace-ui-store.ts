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
  workspace: { id: string; name: string; imageUrl: string | null; role: "Owner" | "Member"; canCreateProject: boolean }
  projects: Project[]
}
type Drawer = "workspace" | "project" | null

export const canCreateProject = (workspace: WorkspaceSeed["workspace"]) =>
  workspace.canCreateProject

export function createWorkspaceStore(seed: WorkspaceSeed) {
  return createStore<WorkspaceSeed & {
    sidebarOpen: boolean
    drawer: Drawer
    setSidebarOpen: (open: boolean) => void
    drawerOpener: HTMLElement | null
    focusProjectId: string | null
    setFocusProjectId: (id: string | null) => void
    setDrawer: (drawer: Drawer, opener?: HTMLElement | null) => void
    reseed: (next: WorkspaceSeed) => void
    upsertProject: (project: Project) => void
  }>()((set, get) => ({
    ...seed,
    sidebarOpen: true,
    drawer: null,
    setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
    drawerOpener: null,
    focusProjectId: null,
    setFocusProjectId: (focusProjectId) => set({ focusProjectId }),
    setDrawer: (drawer, opener = null) => {
      if (drawer === "project" && !canCreateProject(get().workspace)) return
      set(drawer ? { drawer, drawerOpener: opener } : { drawer })
    },
    reseed: (next) => set(state => ({ ...next,
      ...(state.workspace.id !== next.workspace.id ? { drawerOpener: null, focusProjectId: null } : {}),
      drawer: state.workspace.id === next.workspace.id && (state.drawer !== "project" || canCreateProject(next.workspace)) ? state.drawer : null })),
    upsertProject: (project) => set(state => ({
      projects: [...state.projects.filter(item => item.id !== project.id), project],
    })),
  }))
}
