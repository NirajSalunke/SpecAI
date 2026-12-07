import Image from "next/image"
import { Scissors } from "lucide-react"

export const sourceNames = ["Gmail", "Jira", "Confluence", "GitHub", "Notion", "Web Clipper"] as const
type Source = typeof sourceNames[number]

export function SourceIcon({ name, size = 24 }: { name: Source; size?: number }) {
  if (name === "Web Clipper") return <Scissors aria-hidden="true" size={size} />
  const slug = name.toLowerCase()
  const themed = name === "Gmail" || name === "GitHub" || name === "Notion"
  if (!themed) return <Image src={`/sources/${slug}.svg`} width={size} height={size} alt="" />
  return (
    <>
      <Image src={`/sources/${slug}-light.svg`} width={size} height={size} alt="" className="dark:hidden" />
      <Image src={`/sources/${slug}-dark.svg`} width={size} height={size} alt="" className="hidden dark:block" />
    </>
  )
}
