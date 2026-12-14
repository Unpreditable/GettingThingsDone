# Show tags in the panel (GitHub #13)

## Why

The parser strips every tag from a task's text, so `Check #Workflow` shows in the panel as
"Check" and the reader loses part of what they wrote. The panel now shows a task's tags where they
are written, as the note does.

## Decided

- Tags show in place, never moved to the end of the line.
- Hidden: the bucket tag (`#<tagPrefix>/...`), and the global filter when it is a tag and
  "hide the global filter" is on.
- A new setting, **Show tags**, on by default. Off draws the row exactly as today.
- Clicking a tag follows **Open links from the panel**: on, it opens Obsidian's Search with
  `tag:#Workflow`, as clicking the tag in a note does; off, it opens the task's note, as a click
  anywhere else on the row does. Its description becomes "Clicking a link or tag opens it, not
  the task's note."
- Tags stay out of the task's identity: `task.text` (task id, saved-order key) is unchanged, so no
  saved position moves and nothing is migrated.

- A tag is what Obsidian reads as one: at the start or after a space, in any alphabet, and not
  digits alone. This holds for what is shown and clicked only. The identity text keeps the older
  English-letters pattern, so no saved position moves.
- A subtask's parent is named in the row's popover, not in a tooltip on its ↖ badge: the two
  covered each other.

## Approaches

- **A second, display-only text from the parser.** Chosen: one more cut in the pass that already
  strips metadata, and no change to identity, in the area of the plugin most prone to bugs.
- **Tags in `task.text`, with a one-time re-key of saved order on first launch.** One text and
  better identity (`Call #home` and `Call #work` stop sharing a key), but a startup migration, and
  tags would also change every other place task text shows.
- **Re-inserting tags into the stripped text at render, or re-parsing the raw line in the view.**
  Dropped: positions shift once other metadata is cut, and a second parser would drift.

## My calls (check these)

- Tags draw with Obsidian's `tag` class, so they look like the theme's tag pills.
- Every tag under the bucket tag prefix stays hidden, in both storage modes.
- With the Search core plugin off, a tag click opens the task's note.
- Ctrl/Cmd+click on a tag does the same as a click: Search is a sidebar, not a tab.
- Panel search matches tag text while tags are shown.
- Tags are clickable pills only in the task row. Everywhere else they show as plain text.

## Where task text shows

Every place that shows a task's text shows its tags, and Show tags off hides them in all of them:

- the task row, and the popover's full text for a long task
- the parent's name in a subtask's popover
- blocker names in a waiting task's popover and menu (`blockerLabel`)
- the completion report
- plan mode's conflict banner and its dropped-changes notice
- panel search

## Left to the builder

- `TaskRecord` gains `displayText`: the line with Tasks fields, inline fields, and the block ref cut,
  tags kept. Hiding the bucket and global-filter tags happens at render, next to `hideFilterText`,
  so a settings change needs no reindex. One helper picks the text to show (`displayText` with
  hidden tags cut, or every tag when Show tags is off) and every place above calls it.
- `parseWikilinks` gains a tag segment; `TaskItem.svelte` renders it and dispatches the click.
- New setting and description strings in `en.json` only. A changelog line under `## Unreleased`.
- Unit tests for `displayText` and the hiding; an e2e spec for a shown tag and its click.
