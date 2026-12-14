"use server"

import { auth } from "@clerk/nextjs/server"
import { revalidatePath } from "next/cache"
import { validateProject } from "./project-validation"
import { roleLabel } from "@/src/stores/workspace-ui-store"
import { saveProject } from "./projects-check"

export type CreateProjectState = { error?: string; nameError?: string; descriptionError?: string; projectId?: string }

export async function createProject(orgId: string, _previous: CreateProjectState, data: FormData): Promise<CreateProjectState> {
  const session = await auth()
  if (!session.userId || !session.orgId || session.orgId !== orgId) {
    return { error: "Your active workspace changed. Refresh before creating a project." }
  }
  if (roleLabel(session.orgRole) !== "Admin") return { error: "Only workspace admins can create projects." }

  const { name, description, errors } = validateProject(data.get("name"), data.get("description"))
  if (errors.nameError || errors.descriptionError) return errors
  const result = await saveProject({ name, description: description || null })
  if (!result.project) return { error: result.error }

  revalidatePath("/workspace", "layout")
  return { projectId: result.project.id }
}
