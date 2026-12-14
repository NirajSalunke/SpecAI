# SpecAI extension

The Manifest V3 popup shows the extension name, package version, and checked-out Git commit. The production package works offline and requests no permissions.

## Local development

From the repository root with Node 24 and the workspace’s pinned pnpm version:

```sh
pnpm --filter @workspace/extension... install --frozen-lockfile
cd apps/extension
pnpm dev
```

Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select `apps/extension/dist-dev` and pin **SpecAI** from Chrome’s extensions menu. Keep Vite running while using this folder.

- React and CSS edits use hot reload. If the popup was closed, reopen it.
- After changing the manifest or package version, restart Vite and use **Reload** on the extension’s card. After switching branches or committing, restart Vite to refresh the displayed SHA.
- To debug the popup, open it and right-click inside it → **Inspect**. Use the popup DevTools Console for render errors. Use **Errors** on the extension card for manifest or load errors. If the dev popup cannot load, check the Vite terminal and reload the extension after the dev server is running.

## Production and CI

Run `pnpm build` in this directory and load `apps/extension/dist` unpacked to check the production popup without Vite. The load path is different from the development build.

Extension CI runs on pushes to `dev` and pull requests targeting `main`. It validates and uploads the production ZIP as `specai-extension`. GitHub branch protection can require **Extension PR gate** after that check appears on a successful PR. Publishing is a separate future phase.
