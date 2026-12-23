import { crx } from "@crxjs/vite-plugin"
import react from "@vitejs/plugin-react"
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { defineConfig, loadEnv } from "vite"
import manifest, { shellManifest } from "./manifest.config.ts"

function localSyncConfig() {
  const { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: publishableKey } = loadEnv(
    "development", resolve(import.meta.dirname, "../web"), "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
  )
  const encodedHost = publishableKey?.match(/^pk_test_([\w+/=-]+)$/)?.[1]
  const decodedHost = encodedHost && Buffer.from(encodedHost, "base64url").toString("utf8")
  if (!publishableKey || !decodedHost || !/^[a-z0-9-]+\.clerk\.accounts\.dev\$$/.test(decodedHost)) {
    throw new Error("Set the Clerk development publishable key in apps/web/.env.local.")
  }
  return { publishableKey, frontendApi: decodedHost.slice(0, -1), syncHost: "http://localhost" }
}

export default defineConfig(({ command, mode }) => {
  const sync = mode === "sync-host" ? localSyncConfig() : null
  return {
    plugins: [react(), crx({ manifest: sync ? {
      ...shellManifest,
      permissions: ["cookies", "storage"],
      host_permissions: [`${sync.syncHost}/*`, `https://${sync.frontendApi}/*`],
    } : manifest })],
    define: {
      __EXTENSION_COMMIT__: JSON.stringify(
        execFileSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: import.meta.dirname, encoding: "utf8" }).trim(),
      ),
      __EXTENSION_SYNC_HOST__: JSON.stringify(sync),
    },
    build: { outDir: command === "serve" ? "dist-dev" : sync ? "dist-sync-host" : "dist" },
    server: {
      host: "localhost",
      port: 5178,
      strictPort: true,
      watch: { ignored: "**/{dist,dist-dev,dist-sync-host}/**" },
    },
  }
})
