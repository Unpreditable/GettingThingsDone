# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Working agreement

**Only explicit acceptance is acceptance.** Nothing else counts — not a correction, not a question,
not feedback on a draft, not silence, not "that reads better". If the user critiques a proposal and
you incorporate the critique, the result is a *new proposal* that also needs acceptance. Two rounds
of feedback are still zero approvals.

**Show, don't write.** When asked to show, propose, draft, or explain a change, put it in the reply
as text. Do not touch a file. An instruction to show something is never also an instruction to
apply it, however clear the resulting change seems.

**One asked-for thing at a time.** Do what was requested, not the adjacent work you noticed while
doing it. Surface the rest as a list and let the user pick. Finding a real problem is a reason to
mention it, never a licence to fix it uninvited.

**No translations until asked.** A new or changed UI string goes into `en.json` only. Do not add
or update it in the other locale files until the user explicitly asks for translations, even
though `validate-translations` (and so `release-check`) fails meanwhile. English strings get
tweaked several times before a commit, and translating text that will be replaced is wasted work.

**Ask when uncertain, before acting.** If a request could mean two things, say so and wait. Do not
pick the likelier reading and proceed. Guessing wrong wastes more of the user's time than asking.

## Commands

```bash
npm run dev       # esbuild watch mode (rebuilds on save — use with Hot Reload plugin)
npm run build     # TypeScript check + production bundle → main.js
npm test          # Jest unit tests (pure logic only, no Obsidian API)
npm test -- --testPathPattern=BucketManager  # run a single test file
npm run test:perf # wall-clock tests in tests/perf, run serially on their own
npm run release-check  # translations + build + npm test + test:perf
npm run test:e2e  # build, then the end-to-end specs in a real Obsidian
npm run test:all  # build, then npm test, then the end-to-end specs
```

`test:e2e` and `test:all` run on this machine only, through `../ObsidianE2EHarness`; they are not
part of `release-check` or CI. They open an Obsidian window that takes the keyboard until the run
ends. The spec files in `e2e/specs/` must not gain imports — see [e2e/README.md](e2e/README.md).

Run the full `npm run test:e2e` once, at the end of a major task, not after each fix along the way.
Before any commit, confirm it ran after the last change to behaviour, and that its `Spec Files:`
line shows 0 failed. If it hasn't run, say so and ask before committing. Never commit with a
failing spec. Text-only changes (changelog, docs, comments, translations) don't need a run, even
under `src/`. After rewording a string in `en.json`, search `e2e/specs/` for the old wording: some
specs check the English text, and one that does needs updating and a run.

**During development**: symlink this folder into `<vault>/.obsidian/plugins/gtd-tasks/` and install the [Hot Reload](https://github.com/pjeby/hot-reload) community plugin. With `npm run dev` running, any source change auto-reloads the plugin without restarting Obsidian.

## Architecture

**Purpose**: Obsidian plugin that groups markdown checkbox tasks into GTD time-horizon buckets (Today, This Week, Someday, etc.) via a sidebar panel, with one-click moves between buckets.

### Data flow

```
Vault files (*.md)
  → TaskIndex       scans on load; watches vault modify/create/delete events
  → TaskParser      regex-parses checkbox lines → TaskRecord[]
  → TasksPluginParser  single-pass scan of all Tasks-plugin tokens → structured fields
  → BucketManager   maps TaskRecords to BucketGroup[] using date range rules + tags
  → GTDPanel.svelte renders the grouped list

User move action
  → TaskWriter      locates line by lineNumber/rawLine, rewrites the bucket tag / inline field
                    (a bucket move never touches a date; 📅 and ⏳ are written only by the row
                    menu's Change/Set date items)
  → vault.modify()  triggers vault event → TaskIndex re-indexes → UI refreshes
```

### Key files

| File | Role |
|---|---|
| [src/settings.ts](src/settings.ts) | Types (`BucketConfig`, `PluginSettings`, `DateRangeRule`) and defaults |
| [src/core/TaskParser.ts](src/core/TaskParser.ts) | Markdown checkbox parser; also exports `setTagValue`, `setInlineFieldValue`, `setSimpleTag` for write-back |
| [src/core/BucketManager.ts](src/core/BucketManager.ts) | Assignment logic (manual → auto date → To Review); date range matching |
| [src/core/TaskIndex.ts](src/core/TaskIndex.ts) | Live index; vault event registration |
| [src/core/TaskWriter.ts](src/core/TaskWriter.ts) | File write-back; locates task by lineNumber/rawLine, delegates to storage adapters |
| [src/core/StorageMigrator.ts](src/core/StorageMigrator.ts) | Rewrites bucket assignments when switching between storage modes |
| [src/integrations/TasksPluginParser.ts](src/integrations/TasksPluginParser.ts) | Token table + two-phase scanner for all Tasks-plugin metadata; sole owner of that syntax |
| [src/core/TasksFieldText.ts](src/core/TasksFieldText.ts) | Formats a task's Tasks-plugin fields into ordered hover-popover rows |
| [src/core/DateMenu.ts](src/core/DateMenu.ts) | Which Change/Set date items and preset days a task row's menu offers, and which one unpins |
| [src/core/PanelNotices.ts](src/core/PanelNotices.ts) | Picks the newest unsettled "what's new" note for the panel banner |
| [src/notices.json](src/notices.json) | The list of what's new notes, oldest first; text in `en.json` under `whatsNew.notes` |
| [src/changelog/](src/changelog/) | The changelog, one markdown file per locale; release.yml turns `## Unreleased` into the tag |
| [src/integrations/Kalendae.ts](src/integrations/Kalendae.ts) | Finds the Kalendae plugin's calendar for the menu's Custom… item |
| [src/views/GTDPanel.svelte](src/views/GTDPanel.svelte) | Root sidebar; handles context menu and drag-drop coordination |
| [src/views/BucketGroup.svelte](src/views/BucketGroup.svelte) | Collapsible bucket section; SortableJS drag-and-drop |
| [src/views/TaskItem.svelte](src/views/TaskItem.svelte) | Task row; checkbox, truncated text (tooltip on hover), quick-move buttons |
| [src/main.ts](src/main.ts) | Plugin entry point; `ItemView` wrapper bridging Obsidian lifecycle to Svelte |
| [src/settings-tab.ts](src/settings-tab.ts) | Single-page settings UI; bucket list at bottom with ↑/↓ reorder |

### Storage modes

Two modes (user-selectable in settings):
- **`inline-tag`** (default) — appends `#<prefix>/<bucket-id>` (e.g. `#gtd/today`)
- **`inline-field`** — appends `[<fieldname>:: <bucket-id>]` (Dataview-compatible)

Migration between modes via the settings tab.

### Bucket assignment priority

1. Manual (storage-mode tag/field)
2. Tasks plugin `📅` due date matched against bucket `dateRangeRule`
3. No assignment → **To Review** (system bucket, always first)

### Write-back safety

`TaskWriter` locates a task by `lineNumber` first (O(1)), falling back to `rawLine` scan if the file has shifted. If neither matches, it aborts with a notice and re-indexes rather than corrupting the file.

### Tests

Unit tests in `tests/` cover `TaskParser`, `TasksPluginParser`, `BucketManager`, `TaskWriter`, `StorageMigrator`, `DateMenu` and the `Kalendae` bridge, among others — pure logic with no Obsidian API dependency. The mock at `tests/__mocks__/obsidian.ts` stubs the `obsidian` module for Jest.

Timing tests live in `tests/perf/` and are excluded from `npm test`: run in parallel with the
other suites they fail on CPU load, not on real regressions. `npm run test:perf` runs them alone
via `jest.perf.config.js`. Prefer a growth-ratio assertion (time at N vs. time at k·N) over an
absolute budget, and calibrate it by temporarily injecting an O(n²) loop and confirming the test
fails — a 2× step was too small to catch one in `BucketManager.perf.test.ts`.

## CSS rules

- **No `!important`** — increase selector specificity or use CSS variables instead.
- **No inline styles** — always use scoped `<style>` blocks. Svelte scopes with `:where(.svelte-hash)` (zero specificity), so when Obsidian rules win the cascade, fix it by raising selector specificity (e.g. add a tag selector like `div.my-class`) rather than falling back to `style=""`.
- **No partially-supported CSS properties** — Obsidian's embedded Chromium lags behind the latest spec. Known problematic properties: `text-decoration-color`, `text-decoration-thickness`, `text-decoration-skip-ink`. Use `text-decoration: underline` without sub-properties; style links via `color` and the shorthand only.
- **Use Obsidian CSS variables** for all colors, fonts, spacing — never hardcode values that themes should control.
