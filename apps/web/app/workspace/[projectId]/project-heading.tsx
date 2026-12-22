"use client"

import { useEffect, useRef } from "react"
import { useWorkspace } from "../workspace-provider"
import { WorkspaceTitle } from "../workspace-ui"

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

  return <WorkspaceTitle ref={heading} tabIndex={-1}>{name}</WorkspaceTitle>
}
