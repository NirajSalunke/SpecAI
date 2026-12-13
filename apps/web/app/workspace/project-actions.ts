"use server"

import { auth } from "@clerk/nextjs/server"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { roleLabel } from "@/src/stores/workspace-ui-store"
import { saveProject } from "./projects-check"

export type CreateProjectState = { error?: string; nameError?: string; descriptionError?: string }

export async function createProject(orgId: string, _previous: CreateProjectState, data: FormData): Promise<CreateProjectState> {
  const session = await auth()
  if (!session.userId || !session.orgId || session.orgId !== orgId) {
    return { error: "Your active workspace changed. Refresh before creating a project." }
  }
  if (roleLabel(session.orgRole) !== "Admin") return { error: "Only workspace admins can create projects." }

  const normalize = (value: FormDataEntryValue | null) =>
    typeof value === "string" ? value.trim().replace(/\s+/gu, " ") : ""
  const name = normalize(data.get("name"))
  const description = normalize(data.get("description"))
  const invalid: CreateProjectState = {
    nameError: !name || [...name].length > 80 ? "Enter a project name of 1–80 characters." : undefined,
    descriptionError: [...description].length > 280 ? "Use no more than 280 characters." : undefined,
  }
  if (invalid.nameError || invalid.descriptionError) return invalid
  const result = await saveProject({ name, description: description || null })
  if (!result.project) return { error: result.error }

  revalidatePath("/workspace", "layout")
  redirect("/workspace/" + result.project.id)
}
