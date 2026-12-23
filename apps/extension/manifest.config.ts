import { defineManifest } from "@crxjs/vite-plugin"
import identity from "./extension-identity.json" with { type: "json" }
import packageJson from "./package.json" with { type: "json" }

export const shellManifest = {
  manifest_version: 3 as const,
  name: "SpecAI",
  key: identity.publicKey,
  version: packageJson.version,
  description: "SpecAI extension development shell.",
  action: { default_popup: "src/popup/index.html" },
}

export default defineManifest(shellManifest)
