import { createRoot } from "react-dom/client"
import "./popup.css"

const { name, version } = chrome.runtime.getManifest()
const root = createRoot(document.getElementById("root")!)

root.render(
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

if (__EXTENSION_SYNC_HOST__) {
  const config = __EXTENSION_SYNC_HOST__
  void import("./sync-host").then(({ SyncHostPopup }) => {
    root.render(<SyncHostPopup {...config} />)
  }).catch(() => {
    root.render(<p role="alert">Could not load the SpecAI popup. Reopen it to try again.</p>)
  })
}
