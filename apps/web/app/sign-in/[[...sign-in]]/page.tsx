import { redirect } from "next/navigation"
import { legacyAuthUrl, type AuthQuery } from "@/src/config/auth-routes"

export default async function Page({ searchParams }: { searchParams: Promise<AuthQuery> }) {
  redirect(legacyAuthUrl("signin", await searchParams))
}
