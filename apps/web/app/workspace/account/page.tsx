import type { Metadata } from "next"
import { AccountProfile } from "../profile-summary"
import { workspacePageFrame } from "../workspace-skeletons"

export const metadata: Metadata = { title: "Account | SpecAI Workspace", robots: { index: false } }

export default function AccountPage() {
  return (
    <div className={workspacePageFrame}>
      <h1 className="mb-6 text-3xl font-semibold tracking-tight">Account</h1>
      <AccountProfile />
    </div>
  )
}
