import Link from "next/link"

export default function ProjectNotFound() {
  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-10 sm:px-8 lg:px-12">
      <h1 className="text-3xl font-semibold tracking-tight">Project not found</h1>
      <p className="mt-3 text-muted-ink">This project isn’t available in your active workspace.</p>
      <Link href="/workspace" className="mt-4 inline-flex min-h-11 items-center font-semibold text-pine underline underline-offset-4">Back to projects</Link>
    </div>
  )
}
