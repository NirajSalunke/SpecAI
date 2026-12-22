"use server"

import { auth } from "@clerk/nextjs/server"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { validateProject } from "./project-validation"
import { changeProject, saveProject } from "./projects-check"
import { getWorkspaceAccess, isUuid } from "./rbac-check"

export type CreateProjectState = { error?: string; nameError?: string; descriptionError?: string; projectId?: string }

export async function createProject(orgId: string, _previous: CreateProjectState, data: FormData): Promise<CreateProjectState> {
  const session = await auth()
  if (!session.userId || !session.orgId || session.orgId !== orgId) {
    return { error: "Your active workspace changed. Refresh before creating a project." }
  }

  const { name, description, errors } = validateProject(data.get("name"), data.get("description"))
  if (errors.nameError || errors.descriptionError) return errors
  const result = await saveProject({ name, description: description || null })
  if (!result.project) return { error: result.error }

  revalidatePath("/workspace", "layout")
  return { projectId: result.project.id }
}

export async function updateProjectAccess(workspaceId: string, projectId: string,
  _previous: { error?: string; message?: string }, data: FormData): Promise<{ error?: string; message?: string }> {
  const access = await getWorkspaceAccess()
  if (!access || access.workspaceId !== workspaceId || !isUuid(projectId) ||
    !access.permissions.projects[projectId]?.includes("project:change")) return { error: "You don’t have permission to change this project." }
  const command = data.get("command")
  if (command !== "rename" && command !== "archive") return { error: "Choose a project action." }
  const { name, errors } = validateProject(data.get("name"), "")
  if (command === "rename" && errors.nameError) return { error: errors.nameError }
  const result = await changeProject(projectId, command, name)
  if (!result.success) return { error: result.error }
  revalidatePath("/workspace", "layout")
  if (command === "archive") redirect("/workspace")
  return { message: "Project renamed." }
}
