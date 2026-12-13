"use client"

import { create } from "zustand"

type WorkspaceUi = {
  sidebarOpen: boolean
  setSidebarOpen: (open: boolean) => void
}

export const useWorkspaceUi = create<WorkspaceUi>()((set) => ({
  sidebarOpen: true,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
}))
