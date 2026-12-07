import { connection } from "next/server"
import { OAuthCallback } from "./sso-callback"

export default async function Page() {
  await connection()
  return <OAuthCallback />
}
