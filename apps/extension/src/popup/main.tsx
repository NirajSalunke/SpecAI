import { createRoot } from "react-dom/client"
import "./popup.css"

const { name, version } = chrome.runtime.getManifest()

createRoot(document.getElementById("root")!).render(
  <main>
    <h1>{name}</h1>
    <dl>
      <dt>Version</dt>
      <dd>{version}</dd>
      <dt>Commit SHA</dt>
      <dd><code>{__EXTENSION_COMMIT__}</code></dd>
    </dl>
  </main>,
)
