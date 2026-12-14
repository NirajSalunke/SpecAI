"use client"

import { useEffect, useRef } from "react"
import { useWorkspace } from "../workspace-provider"

export function ProjectHeading({ projectId, name }: { projectId: string; name: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const focusProjectId = useWorkspace(state => state.focusProjectId)
  const setFocusProjectId = useWorkspace(state => state.setFocusProjectId)
  useEffect(() => {
    if (focusProjectId === projectId && heading.current) {
      heading.current.focus()
      setFocusProjectId(null)
    }
  }, [focusProjectId, projectId, setFocusProjectId])

  return <h1 ref={heading} tabIndex={-1} className="break-words text-[clamp(2.5rem,5vw,4.75rem)] leading-tight font-semibold tracking-[-.065em]">{name}</h1>
}
