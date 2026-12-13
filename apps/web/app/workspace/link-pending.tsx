"use client"

import { useLinkStatus } from "next/link"

export function LinkPending() {
  const { pending } = useLinkStatus()
  return <span aria-hidden="true" data-workspace-nav-pending={pending ? "" : undefined}
    className={"ml-auto size-1.5 shrink-0 rounded-full bg-primary group-data-[collapsible=icon]:hidden " + (pending ? "opacity-100" : "opacity-0")} />
}
