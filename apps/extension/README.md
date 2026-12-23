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

## Local Clerk Sync Host

Enable Native API and append this extension origin to the Clerk development
instance's existing allowed origins. Run the web app at `http://localhost:3000`
and build with `pnpm --filter @workspace/extension build --mode sync-host`.
Load `apps/extension/dist-sync-host` unpacked. This mode reads the web app's
development publishable key and grants cookie and storage access for localhost
and that Clerk Frontend API.

Sign in on the web app and reopen the popup. Compare the account shown there,
then use **Inspect session claims**. With a second membership, **Check another
organization** requests a scoped token without calling `setActive`. The popup
only displays the authorized party, organization ID, lifetime, and whether
the token subject matches the popup user. [Clerk Sync Host](https://clerk.com/docs/guides/sessions/sync-host)

## Production and CI

The unpacked extension ID is `cpkkobiohemijeadfmkpjclnhfaehhob`. The public key in
`extension-identity.json` pins that ID across build folders. The ZIP verifier
requires the same public key in the CI package.

For the future Chrome Web Store release, get the public key from the first
draft item's **Package** tab. Use that key for unpacked builds that need to
match the Store ID, and update the ZIP expectations and origin allowlists
together if the ID changes. Prepare the Store upload separately from the
unpacked test ZIP. [Chrome manifest key guide](https://developer.chrome.com/docs/extensions/reference/manifest/key)

Run `pnpm build` in this directory and load `apps/extension/dist` unpacked to check the production popup without Vite. The load path is different from the development build.

Extension CI runs on pushes to `dev` and pull requests targeting `main`. It validates and uploads the production ZIP as `specai-extension`. GitHub branch protection can require **Extension PR gate** after that check appears on a successful PR. Publishing is a separate future phase.
