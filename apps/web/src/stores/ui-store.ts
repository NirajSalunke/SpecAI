"use client"

import { create } from "zustand"

// Shell UI only. Keep feature state under its own owner and subscribe by selector.
type UiStore = {
  menuOpen: boolean
  openMenu: () => void
  closeMenu: () => void
  toggleMenu: () => void
}

export const useUiStore = create<UiStore>()((set) => ({
  menuOpen: false,
  openMenu: () => set({ menuOpen: true }),
  closeMenu: () => set({ menuOpen: false }),
  toggleMenu: () => set(({ menuOpen }) => ({ menuOpen: !menuOpen })),
}))
