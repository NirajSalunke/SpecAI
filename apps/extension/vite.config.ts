import { crx } from "@crxjs/vite-plugin"
import react from "@vitejs/plugin-react"
import { execFileSync } from "node:child_process"
import { defineConfig } from "vite"
import manifest from "./manifest.config.ts"

export default defineConfig(({ command }) => ({
  plugins: [react(), crx({ manifest })],
  define: {
    __EXTENSION_COMMIT__: JSON.stringify(
      execFileSync("git", ["rev-parse", "--verify", "HEAD"], { cwd: import.meta.dirname, encoding: "utf8" }).trim(),
    ),
  },
  build: { outDir: command === "serve" ? "dist-dev" : "dist" },
  server: {
    host: "localhost",
    port: 5178,
    strictPort: true,
    watch: { ignored: "**/{dist,dist-dev}/**" },
  },
}))
