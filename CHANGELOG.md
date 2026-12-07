# Changelog

## 0.1.270 - 6 December 2026 - The coverage floor no longer depends on when the tests run

The rich-text change raised the global coverage floor to the figure measured early on Sunday
29 November, with nothing to spare. Part of that figure was reached only on some days or at some
hours, so `main` failed CI and the deploy on Wednesday 2 December, 0.01 under the floor. No product
code changes.

### Fixed

- Three files' coverage followed the real clock. Their tests now reach the same lines whenever they
  run:
  - **`getWeekPeriod`:** a Sunday in a week that starts on Monday was reached only on a Sunday.
    A test now checks it with a fixed date.
  - **`dueDateDisplay`:** a due time outside the named parts of the day was reached only before
    09:00 or after 21:00. A due date months in the past was reached only through a fixed date in
    the export tests, which would have dropped out for good on 15 December 2026. A test now
    checks each.
  - **The Gantt scheduler:** its tests plan from now, and between 13:00 and 14:00 they missed the
    lunch break. They now run at a fixed Thursday morning.
- Checked by running the suite with the clock moved to twelve instants: days of the week, hours,
  a year end, a month end, a leap day and a daylight-saving change. Before, nine of them failed the
  floor; now none does.

### Known gaps

- A few lines are still reached only at some hours or dates, such as the "noon" label between
  12:00 and 14:00. They can only add to the figure, not take from it. A floor raised from a run
  that caught them would leave too little spare again.

## 0.1.269 - 29 November 2026 - Rich-text editing: entering, editing and formatting

Typing, editing and formatting in the rich-text editor -- note bodies, task Context, comments and
the other click-to-edit fields -- went wrong at almost every step. The defects were found by
driving the editor in Chromium, WebKit and Firefox, and every fix starts from a test that failed.
They, and the backlog units this finishes, are listed in
[`docs/sweep-2026-11/workstreams/rich-text-html.md`](docs/sweep-2026-11/workstreams/rich-text-html.md#rich-text-editing-change).

### Fixed

- **Toolbar**: acts on its own editor only. It acted on the selection wherever it was on the page:
  in another editor, or on the app's own heading.
- **Block buttons and shortcuts** (`#`, `-`, `1.`, `>`, `[]`) convert every line the caret or
  selection touches and keep the formatting in it; applied again they toggle off, a list button
  switches the list kind in place, and nothing nests a list inside an item. `2. ` starts at 2.
- **Enter** splits items, headings and quote lines at the caret, and at the start of a line adds an
  empty line above. On an empty item it leaves the list, a nested item moving out one level first;
  on an empty quote line it leaves the quote. A selection is deleted first. Shift+Enter is a line
  break in a note, and in a comment box it does what Enter does in a note. Enter and Space do
  nothing to the editor while an input method is composing.
- **Backspace and Delete**: at the start of an item, the item becomes a paragraph where it is (a
  nested one moves out a level) instead of its text jumping above the list. Select-all and delete
  empties the editor. The styled spans browsers leave when blocks join are removed, and checklist
  items keep their checkbox.
- **Tab** keeps the caret where it is and indents every selected item; outdenting keeps the
  following items in order.
- **Inline code**: what is typed after a closing backtick, after Code on a selection, or after → at
  the end of a span goes outside the span. Fast typing converts. Code with nothing selected starts
  a span with what is typed next; Code inside code takes the span away.
- **Undo and redo** -- Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z, Ctrl+Y, and the Edit menu -- undo every change
  one step at a time, the editor's own changes included; typing within a second is one step.
- **Paste** keeps bold, italic, underline, links, lists, headings and checklists, and drops foreign
  fonts, sizes, colours and classes. Tables become lines; preformatted and plain text keep their
  indentation. Pasted blocks split the line they land in instead of ending up inside a heading or
  an item, and lines pasted into a list become items.
- **Drop**: dropped content is cleaned the way pasted content is. Dragging text inside the editor
  still moves it.
- **Links** open in a new tab, only for web, email and phone addresses, and the page opened has no
  handle on the app. A click on a link in a shown field opens it without starting to edit; while
  editing, a click puts the caret in the link and Cmd- or Ctrl-click opens it.
- **The link field**: Cmd+K opens it rather than the command palette. With only a caret the URL
  goes in as a link; with the caret in a link it edits that link and offers Remove link. A URL that
  cannot be linked says so. The field takes a click, and Escape closes just the field. Linking a
  link replaces it, a link across lines is one link per line, and new links carry no inline colour.
- **Click-to-edit fields** (Context, sprint goal, review summary): reached with Tab and opened with
  Enter, Space or F2; a click puts the caret where it landed; editing ends when focus leaves the
  field, its toolbar and link field included; a field emptied by deleting everything saves nothing
  and shows its placeholder again.
- Nested checklists render on their own row. Posted comments, activity entries, review summaries
  and sprint goals show lists with bullets.
- The note view's autosave no longer copies an older value back into the editor while typing.

### Added

- Toolbar button names, and pressed states for the formatting at the caret; the toolbar is a group
  named Formatting.
- A `label` prop on `RichTextEditor`: the field's accessible name.
- Rich-text e2e specs, `e2e/smoke/rich-text-{blocks,inline,history,fields}.spec.ts`, which run in
  Chromium, WebKit and Firefox, and unit suites for the editor's line model, block conversion,
  undo history, paste, links and format state.

### Changed

- Coverage floor raised to 85.7 / 73.5 / 84.9 / 86.9 (statements / branches / functions / lines);
  `RichTextEditor.tsx` to 90.5 / 81.5 / 84 / 94, and `src/components/input/` to
  91.9 / 77.3 / 85.3 / 94.4.
- `sanitizeUrl` trims the URL before looking for its scheme.

### Known limits

- Keyboards that report every key as 229, as Android ones do, skip the typed shortcuts.
- Existing notes keep their old markup until an edit touches it.
- Firefox drops the data of a paste event a script makes, so the e2e paste tests are skipped there.
- The editor keeps its own undo history, so the browser's Edit menu Undo may be greyed out after a
  change only the editor made.

## 0.1.250 - 24 November 2026 - Sweep batch 1 follow-ups: lint upgrade and the open answers

Batch 1 left five questions for the owner; this applies the answers. Details are in
[`docs/sweep-2026-11/phases/batch-01.md`](docs/sweep-2026-11/phases/batch-01.md#follow-ups).

### Changed

- **`eslint-config-next` 16.0.5 to 16.4.6**, the release `next` is on. Its newer hook rules
  reported six errors and one warning in product code. Each is fixed in the code and none is
  suppressed; `src` has two suppression comments fewer.
- **Switching off the view that is open**: the app falls back to the list before the switched-off
  view is drawn, instead of one frame after.
- **Reloading**: the stored tab is no longer overwritten with the list for a moment before the
  saved tab is restored.
- `package.json` has no `version` field. `version.json` is the only version.
- The deploy workflow's two checkouts do not persist credentials.

### Added

- Smoke specs for the list export, with and without a filter, and for a view that cannot be shown:
  one that is switched off, and a stored tab that is not a view.
- Unit tests for the last-backup date that the backup hook keeps in step with the stored backups.

### Fixed

- A unit test gave the IndexedDB probe a fixed 10 ms to delete its probe database and could fail
  on a busy machine. It now waits for the database to go.

## 0.1.238 - 22 November 2026 - Sweep batch 1: guard rails

The first batch of the November 2026 sweep puts the safety net in place before any fix batch
touches product code. Almost nothing here changes what the app does; it changes how much is
checked before a change lands. Details and what was left for later are in
[`docs/sweep-2026-11/phases/batch-01.md`](docs/sweep-2026-11/phases/batch-01.md).

### Added

- **CI on every pull request and push to `main`** (`.github/workflows/ci.yml`): typecheck, lint,
  unit tests with the coverage floor, the unit tests again in a time zone ahead of UTC, the static
  build, and the Chromium smoke suite.
- **444 unit tests**, 1,922 to 2,366: storage initialisation and both migrations, the notes and
  reviews hooks and models, the note templates, SmartInput, the activity list, backups, the notes
  exporters, list grouping and presets, date shortcuts, drag reorder.
- **End-to-end specs** for reviews, sprints, backup and restore, import, time reports, Kanban
  keyboard moves and calendar modes. A smoke subset now runs in WebKit and Firefox
  (`npm run test:browsers`), and `npm run test:pwa` tests the static export with its service
  worker: reloading offline and the update prompt.
- **A scoped logger** (`src/utils/logger.ts`). Debug and info output is silent in a production
  build unless `localStorage["doit-debug"]` is `"true"`.
- `npm run test:tz`, which runs the unit tests in four time zones.
- A Versioning section in `CLAUDE.md` and `README.md`.

### Changed

- **Next 16.0.5 to 16.4.6, React 19.2.0 to 19.2.9**, which clears what `npm audit` reported for
  them. Node 24 is pinned in `.nvmrc`; CI and the deploy workflow read it from there.
- **Coverage floor** raised from 70.9 / 60.8 / 65 / 72.5 to 83.9 / 71 / 83.8 / 85.2 (statements /
  branches / functions / lines). Components and types are now measured.
- **Smoke tests assert real outcomes.** About 25 steps could not fail; each now checks what the
  step is named for, and was seen to fail with its feature broken.
- **Visual baselines** regenerated with a fixed clock, so they no longer depend on the day or the
  hour they are compared on.
- Storage keys are registered in one module, `src/storage/keys.ts`. Warnings and errors go through
  the logger and carry a `[doit:scope]` prefix.
- `CLAUDE.md`, `README.md`, `docs/e2e-testing.md` and both `.claude/agents` definitions rewritten
  against the code as it is.
- The deploy workflow's token is read-only except for the job that publishes.

### Fixed

- `npm run validate` passes. It had failed on every day but the one the visual baselines were
  captured on.
- The pre-commit hook no longer writes an invalid `version.json` when `node` is missing or the
  file is malformed; it aborts the commit instead. Its installer leaves a hook it did not write
  alone, including one set through a global `core.hooksPath`.
- `LocalStorageAdapter.clear()` removes only the app's own keys.
- The "mobile" smoke tests ran at desktop width. They run at a phone viewport now.

### Known gaps

- `eslint-config-next` stays at 16.0.5. Its 16.4.6 release reports six errors in product code;
  fixing them is filed as U0814.
- The visual suite, the WebKit and Firefox subset and the installed-app run are not in CI.
- The visual tolerance still lets a changed digit or a small icon pass (U0816).
- 109 `it.todo` cases and seven `test.fixme` cases mark behaviour that is known to be wrong. Each
  names the backlog unit that fixes it.
- In Firefox the app stays on "Loading..." until the browser's persistent-storage prompt is
  answered (U0089). The Firefox tests grant the request up front and do not see it.

## 0.1.199 - 21 November 2026 - Codebase sweep: backlog and roadmap

A read-only sweep of the whole codebase across twelve review items — dead code, documentation,
messages, duplication, structure, bugs, logging, UI usability, inconsistencies, support, partly
implemented features and security — and the plan for working through what it found. Nothing under
`src/` changes in this entry. Start at
[`docs/sweep-2026-11/README.md`](docs/sweep-2026-11/README.md).

### Added

- `docs/sweep-2026-11/` — the backlog: 1,235 review items merged into 729 work units, each with
  where, problem, proposal and a done-when check.
- A roadmap of 21 batches in twelve phases, ordered data safety first, fixes before refactors,
  cleanup before polish. Each batch is run on request with its own plan.
- `decisions.md` — the 188 work units that wait on an answer from the owner, by batch.
- The twelve review lists, each with its context, its items from high to low, dependencies,
  dropped findings and the areas no reviewer read.

### Known gaps

- Nothing was built or run; every finding comes from reading the code as of `0596933`. Each fix
  starts with a reproducer.
- Security findings are not in the repository. They sit in an untracked local file until the batch
  that fixes them lands.
- Documentation, messages, UI and support findings were spot-checked, not independently verified
  like the other eight lists.
- Three areas had no reviewer and have a gap review scheduled: some stored-data loaders and the
  third-party import parsers, several settings tabs, and the live-rendered UI.

## 0.1.179 - 5 September 2026 - Rich text editor rewrite

The editor lost text, lost formatting, and had no tests. Seven defects were reproduced in a
browser first, then fixed and re-verified the same way. Full evidence in
[`docs/rich-text-editor-defects-2026-09-04.md`](docs/rich-text-editor-defects-2026-09-04.md).

### Fixed

- **Escape in a note no longer discards what you typed.** Two debounces were stacked — the
  editor's 150ms and the view's 500ms autosave — and closing the note cancelled both instead of
  running them.
- **A comment box empties when you press Enter.** It used to keep the text, and a second Enter
  posted a duplicate.
- **A visually empty box can no longer post a comment.** An empty editor serialises to `<br>`,
  which three of the four composers read as non-empty.
- **Pasted content is sanitised as it arrives**, so what you see is what gets stored. There was no
  paste handler at all; the clipboard went in raw and was silently stripped at render time.
- **Block toolbar buttons convert the line the caret is on.** Bullet, Numbered, Checkbox,
  Blockquote and the headings used to append an empty block and strand the line's text outside it.
- **Backspacing out of a list, quote or heading keeps its formatting.** Bold, links and code spans
  were being flattened to plain text.
- **`# ` and `> ` in front of existing text leave the caret after it**, not in front of it.
- Toggling a checkbox in view mode no longer writes generated link-pattern anchors into the note.
- The inline-code button wraps the selection instead of inserting an empty span when focus has
  moved.

### Changed

- One `emitChange` replaces fourteen copies of "read innerHTML, call onChange". Typing debounced
  while every other path fired immediately without cancelling it, so typing and then clicking a
  toolbar button inside 150ms let the older text win.
- The DOM↔prop contract no longer hinges on whether the editor has focus. Incoming `value` is
  compared against what this component last emitted, and applied with the caret preserved as a
  character offset.
- `useDebouncedSave` replaces three hand-rolled autosave effects. Its cleanup tells "a newer save
  is coming" apart from "nothing else is coming", and running on unmount is the difference.
- `execCommand` is gone except for bold/italic/underline, where it remains the only primitive that
  splits inline ranges correctly and takes part in the native undo stack. `styleWithCSS` is pinned
  off so its output is deterministic.
- All four comment composers share one emptiness rule.

### Added

- First tests for `RichTextEditor.tsx` — 50 of them, and a place in the coverage ratchet. The file
  had none, and was absent from `collectCoverageFrom`, so no gate could see 867 lines.
- `e2e/smoke/rich-text-editor.spec.ts` — 12 browser cases covering what jsdom cannot: a real
  caret, real key events, a real selection.
- Live app URL and the GitHub Pages deploy flow in the README.

### Known gaps

- Undo/redo is untested. The mix of `execCommand` and direct DOM mutation suggests it is
  incoherent, but that is a hypothesis, not a measurement.
- Four visual baselines fail because they bake in relative dates; three fail identically on the
  commit before this work.
