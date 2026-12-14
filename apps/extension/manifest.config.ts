import { defineManifest } from "@crxjs/vite-plugin"
import packageJson from "./package.json" with { type: "json" }

export default defineManifest({
  manifest_version: 3,
  name: "SpecAI",
  version: packageJson.version,
  description: "SpecAI extension development shell.",
  action: { default_popup: "src/popup/index.html" },
})
