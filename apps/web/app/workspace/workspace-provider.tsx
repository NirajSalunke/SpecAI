"use client"

import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react"
import { useStore } from "zustand"
import { createWorkspaceStore, type WorkspaceSeed } from "@/src/stores/workspace-ui-store"

type Store = ReturnType<typeof createWorkspaceStore>
const WorkspaceContext = createContext<Store | null>(null)

export function WorkspaceProvider({ seed, children }: { seed: WorkspaceSeed; children: ReactNode }) {
  const [store] = useState(() => createWorkspaceStore(seed))
  useLayoutEffect(() => { store.getState().reseed(seed) }, [seed, store])
  return <WorkspaceContext.Provider value={store}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace<T>(selector: (state: ReturnType<Store["getState"]>) => T) {
  const store = useContext(WorkspaceContext)
  if (!store) throw new Error("WorkspaceProvider is required")
  return useStore(store, selector)
}
