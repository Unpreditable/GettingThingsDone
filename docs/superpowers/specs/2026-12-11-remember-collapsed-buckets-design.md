# Remember collapsed buckets (GitHub #12)

## Why

Every bucket opens expanded whenever the panel mounts, so a reader who keeps Someday and other
far-off buckets collapsed has to collapse them again on every Obsidian launch. The panel now
remembers which buckets were collapsed and restores them.

## Decided

- The state is per device: a phone and a desktop each keep their own. It lives in Obsidian's
  vault-scoped local storage (`app.saveLocalStorage` / `app.loadLocalStorage`, since 1.8.7, the
  plugin's current `minAppVersion`), never in `data.json`, so it is never synced and a click never
  writes settings.
- No setting. Remembering is always on.

## Approaches

- **Per device, in local storage.** Chosen: matches how Obsidian keeps note folds and workspace
  layout, lets screen sizes differ, and costs no sync traffic.
- **Synced, in `data.json`.** Same state on every device, but each header click becomes a
  settings write pushed to every device.
- **A "start collapsed" setting** (the issue's first suggestion). Dropped: the issue's own
  alternative, remembering, covers it and needs no configuration.

## My calls (check these)

- One key, `gtd-tasks-collapsed`, holding the array of collapsed bucket IDs. A bucket not in the
  list is expanded, so a new bucket starts expanded and the first run behaves as today.
- IDs of buckets that no longer exist are dropped the next time the list is saved.
- To Review is remembered like any other bucket.
- Plan mode shares the same state: collapsing Someday in a plan collapses it outside too.
- A drag onto a collapsed header works as today; nothing about drops changes.
- Changing a bucket's ID in settings is not handled: the bucket opens expanded once. Carrying the
  state over could only work on the device where the ID was edited, and the point is parity
  across devices.

## Left to the builder

- `collapsed` in `BucketGroup.svelte:71` stops being local state; a store owned by the plugin
  loads the list once and saves it on each toggle, so every open panel agrees.
- The load/save logic sits in a small pure module with unit tests; the `App` calls stay in
  `main.ts`.
- An e2e spec: collapse a bucket, reload the panel, and confirm it is still collapsed.
- No UI strings, so no `en.json` change. A changelog line under `## Unreleased`.
