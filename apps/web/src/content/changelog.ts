type ChangelogEntry = {
  id: string
  date: `${number}-${number}-${number}`
  title: string
  description: string
}

export const changelog: readonly ChangelogEntry[] = [
  {
    id: "next-16-5",
    date: "2026-12-04",
    title: "Website framework update",
    description: "Upgraded the web app from Next.js 16.4.3 to 16.5.0.",
  },
  {
    id: "docs-routing",
    date: "2026-11-01",
    title: "Documentation at /docs",
    description: "Moved the documentation rewrites into Next.js and fixed image paths for the public docs.",
  },
  {
    id: "account-access",
    date: "2026-11-01",
    title: "Sign-in and sign-up",
    description: "Added Clerk sign-in and sign-up actions to the SpecAI site.",
  },
]
