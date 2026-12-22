import type { Metadata } from "next"
import { AccountProfile } from "../profile-summary"
import { workspacePageFrame } from "../workspace-skeletons"
import { WorkspaceTitle } from "../workspace-ui"

export const metadata: Metadata = { title: "Account | SpecAI Workspace", robots: { index: false } }

export default function AccountPage() {
  return (
    <div className={workspacePageFrame}>
      <WorkspaceTitle className="mb-6">Account</WorkspaceTitle>
      <AccountProfile />
    </div>
  )
}
