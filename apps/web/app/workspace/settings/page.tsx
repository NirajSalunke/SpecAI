import type { Metadata } from "next"
import { WorkspaceProfile } from "../profile-summary"
import { workspacePageFrame } from "../workspace-skeletons"

export const metadata: Metadata = { title: "Settings | SpecAI Workspace", robots: { index: false } }

export default function SettingsPage() {
  return (
    <div className={workspacePageFrame}>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">Settings</h1>
      <WorkspaceProfile />
    </div>
  )
}
