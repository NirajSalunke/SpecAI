import { createStore } from "zustand/vanilla"

export function workspaceRoute(path: string) {
  if (/^\/workspace\/settings(?:\/|$)/.test(path)) return { section: "settings" } as const
  if (/^\/workspace\/account(?:\/|$)/.test(path)) return { section: "account" } as const
  const match = /^\/workspace\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})(?:\/(settings|inbox|access)(?:\/([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}))?)?\/?$/i.exec(path)
  if (match?.[1]) {
    const projectId = match[1].toLowerCase()
    if (match[2]?.toLowerCase() === "inbox") return { section: "project", projectId, page: "inbox" } as const
    if (match[2]?.toLowerCase() === "settings" && !match[3]) return { section: "project", projectId, page: "settings" } as const
    if (match[2]?.toLowerCase() === "access" && !match[3]) return { section: "project", projectId, page: "access" } as const
    if (!match[2]) return { section: "project", projectId } as const
  }
  return { section: "projects" } as const
}

export type WorkspaceRoute = ReturnType<typeof workspaceRoute>
export type ProjectPage = "settings" | "inbox" | "access"
export type WorkspaceProject = { id: string; name: string; updatedAt: string; canChange?: boolean; canReadEmail?: boolean }
export type WorkspaceSeed = {
  workspace: { id: string; name: string; imageUrl: string | null; role: "Owner" | "Member" | null; canCreateProject: boolean }
  projects: WorkspaceProject[]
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
    upsertProject: (project: WorkspaceProject) => void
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
