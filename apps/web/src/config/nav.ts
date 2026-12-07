type NavigationPage = {
  label: string
  href: `/${string}`
  ready: boolean
  navbar?: "brand" | "link" | "primary"
  menu?: boolean
  footer?: boolean
  arrow?: boolean
}

// Mark a page ready once its route or rewrite is available.
export const navigationPages: readonly NavigationPage[] = [
  { label: "SpecAI", href: "/", ready: true, navbar: "brand" },
  { label: "Docs", href: "/docs", ready: true, navbar: "link", menu: true, footer: true, arrow: true },
  { label: "Changelog", href: "/changelog", ready: true, menu: true, footer: true },
  { label: "Blog", href: "/blog", ready: false, menu: true },
  { label: "Get started", href: "/auth?mode=signup", ready: true, navbar: "primary" },
]
