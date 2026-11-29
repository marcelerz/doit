# Workstream: rich-text-html

RichTextEditor, the sanitiser, link patterns, raw-HTML sinks. 12 units, 20 items, ordered by batch and then priority. Line numbers are as of commit `0596933`; re-check them when the unit's batch starts.

## <a id="u0804"></a>U0804 — Keep formatted text when markdown shortcuts convert a block
*Batch 3B · bugfix · high · `bugfix` · effort M.* Markdown shortcuts rebuild the block from the caret's text node, deleting bold text and earlier lines and nesting lists; trigger only at block start and move existing children.

**Done on 29 November 2026**, ahead of batch 3B, with the [rich-text editing change](#rich-text-editing-change).

### <a id="bug-55"></a>BUG-55 — Markdown shortcuts replace the whole block with one text node, deleting formatted text
*high · `bugfix` · effort M.* **Where:** `src/utils/richText/blocks.ts:83-221`; `src/utils/richText/selection.ts:67-110`; `src/components/input/RichTextEditor.tsx:893`. **Problem.** The trigger and remaining text come from the caret's text node only, then block.replaceWith rebuilds the block from that. '#' + Space before '&lt;b>Bold&lt;/b> rest' empties the line. After a &lt;br> it wipes earlier lines, and inside an li it nests &lt;ul>&lt;ul>. Ctrl+Z can't recover the text. **Proposal.** Trigger only at the true start of the block, strip the trigger, and move the existing child nodes into the new element. Skip conversion inside an li. **Done when.** '&lt;div>#&lt;b>Bold&lt;/b> rest&lt;/div>' gives an h1 containing &lt;b>Bold&lt;/b> and ' rest'.

## <a id="u0584"></a>U0584 — Replace regex HTML stripping with a shared htmlToPlainText
*Batch 3B · bugfix · medium · `bugfix` · effort M.* Seven regex strips leave entities encoded and glue blocks together in previews, search and the notes CSV; add htmlToPlainText and truncate to sanitize.ts and use them everywhere.

### <a id="dup-35"></a>DUP-35 — Regex HTML stripping copied seven times leaks entities into previews, CSV and search
*medium · `bugfix` · effort S.* **Where:** `src/models/NoteModel.ts:386-390`; `src/models/NoteModel.ts:452`; `src/models/ReviewModel.ts:415-419`; `src/models/ReviewModel.ts:466`; `src/models/ReviewModel.ts:475`; `src/components/items/TodoListItem.tsx:34`; `src/components/views/ReviewEditView.tsx:164-166`; `src/components/items/ReviewItem.tsx:233`; `src/utils/export.ts:380`. **Problem.** replace(/&lt;[^>]*>/g, '') leaves entities and glues blocks together. A todo context 'R&D' previews as 'R&amp;D' in TodoListItem and ReviewItem summaries, the notes CSV preview reads 'Priorities&nbsp;Wins', searching 'nbsp' matches notes that do not visibly contain it, and '&lt;' never matches. Truncate-with-ellipsis is also written three times. **Proposal.** Add htmlToPlainText(html) to sanitize.ts. It uses DOMParser textContent with block boundaries as spaces, and falls back to regex plus entity decoding when there is no DOM. Add truncate(text, max), and use both at the seven sites. **Done when.** Unit tests assert htmlToPlainText('&lt;p>R&amp;D&lt;/p>&lt;p>x&lt;/p>') === 'R&D x' in node and jsdom, and the regex grep is empty outside sanitize.ts.

### <a id="bug-123"></a>BUG-123 — Note and review search and previews strip HTML by regex: entities stay encoded and blocks run together
*medium · `bugfix` · effort S.* **Where:** `src/models/NoteModel.ts:386-452`; `src/models/ReviewModel.ts:416-475`; `src/utils/export.ts:380`. **Problem.** Searching 'R&D' misses 'R&amp;D', 'amp' matches every such note, and '&lt;p>a&lt;/p>&lt;p>b&lt;/p>' previews and searches as 'ab'. The notes CSV export shows entities. **Proposal.** Add htmlToPlainText (DOMParser, with block elements and br as separators) and use it in the previews, matchesSearch and the CSV export. **Done when.** A note '&lt;p>R&amp;D&lt;/p>&lt;p>plan&lt;/p>' matches 'R&D plan' and previews as 'R&D plan'.

### SEC-24 — security item, held back
*Its text is in the untracked local security file until the batch that fixes it lands.*

## <a id="u0801"></a>U0801 — Extract findLinkPatternMatches and a shared LinkChips component
*Batch 4 · dedup · medium · `bugfix` · effort M.* Four hand-copied link-pattern matchers rebuild regex, {id} substitution and sanitizeUrl; export one helper with replaceAll and sanitizeUrl built in, use it everywhere, share the Links chip list.

### <a id="dup-45"></a>DUP-45 — Link-pattern matching and URL sanitising copied four times; Links chips copied twice
*medium · `none` · effort M.* **Where:** `src/utils/linkPatternUtils.ts:85-121`; `src/components/shared/MarkedText.tsx:171-203`; `src/components/overlays/TodoDetailsOverlay.tsx:984-1034`; `src/components/views/NoteDetailView.tsx:447-475`; `src/components/views/NoteDetailView.tsx:721-748`. **Problem.** Each copy builds the escaped prefix regex, substitutes {id} into the user-entered urlTemplate and calls sanitizeUrl, and each carries its own comment about the scheme check. That is security-relevant code that has to be kept identical in four places. The two Links chip lists are identical, including the empty state. NoteDetailView searches text plus content and dedupes; TodoDetailsOverlay searches text only and does not dedupe. **Proposal.** Export findLinkPatternMatches(text, patterns) → {start, end, text, id, url, color, description, prefix}[] with sanitizeUrl applied and nulls skipped. Use it in all four places, and add a shared LinkChips component with an opt-in dedupe flag. **Done when.** git grep 'urlTemplate.replace' returns one hit, and tests assert a javascript: template yields no link.

### <a id="struct-23"></a>STRUCT-23 — Link-pattern matching, including the sanitizeUrl check, is rebuilt in four places
*medium · `none` · effort M.* **Where:** `src/utils/linkPatternUtils.ts:85`; `src/utils/linkPatternUtils.ts:162`; `src/components/overlays/TodoDetailsOverlay.tsx:983`; `src/components/overlays/TodoDetailsOverlay.tsx:988`; `src/components/shared/MarkedText.tsx:180`; `src/components/views/NoteDetailView.tsx:448`; `src/components/views/NoteDetailView.tsx:452`; `src/components/views/NoteDetailView.tsx:720`. **Problem.** linkPatternUtils keeps the matching steps private (escaped prefix plus \d{4,}, slicing out the id, substituting {id}, and dropping the match when sanitizeUrl returns null) and exports only escapeRegex. TodoDetailsOverlay (983-1034), MarkedText, and NoteDetailView (448-460 and 720-748) each rebuild those steps, including the security-relevant sanitizeUrl check, and the two detail panels also duplicate the Links chip section. Changing the digit rule or the URL scheme check takes four edits, and one copy once lacked the prefix escaping. **Proposal.** Export findLinkPatternMatches(text, linkPatterns), which returns {start, end, text, idDigits, url, color, description, prefix} with sanitizeUrl applied once. Use it in processTextForPatterns, TodoDetailsOverlay, MarkedText and NoteDetailView, keeping each caller's own de-duplication. Add a shared LinksSection for the two detail panels. **Done when.** linkPatternUtils tests cover the new function, including a rejected javascript: template; a grep finds the \d{4,} pattern only in linkPatternUtils; visual snapshots of both detail screens are unchanged.

### SEC-19 — security item, held back
*Its text is in the untracked local security file until the batch that fixes it lands.*

## <a id="u0805"></a>U0805 — Respect caret position and selection in list and heading key handlers
*Batch 6C · bugfix · medium · `bugfix` · effort M.* Enter mid-item does not split, Enter at start inserts after, Backspace on a selected heading unwraps it; ignore non-collapsed ranges and extractContents from the caret.

**Done on 29 November 2026**, ahead of batch 6C, with the [rich-text editing change](#rich-text-editing-change).

### <a id="bug-152"></a>BUG-152 — List and heading Enter and Backspace handlers ignore the caret position and selected text
*medium · `bugfix` · effort M.* **Where:** `src/utils/richText/keyHandlers.ts:46-247`; `src/utils/richText/selection.ts:81`; `src/components/input/RichTextEditor.tsx:844`. **Problem.** Enter mid-item doesn't split, and Enter at the start inserts after the item. Backspace on a fully selected heading unwraps it and keeps the text. **Proposal.** Return false for non-collapsed ranges, and use extractContents from the caret to move the trailing text into the new block. **Done when.** Enter after 'Hello' in '&lt;li>Hello world&lt;/li>' gives a second li containing ' world'.

## <a id="u0803"></a>U0803 — Consolidate rich-text caret, block-conversion and toolbar helpers
*Batch 7B · dedup · low · `none` · effort M.* Export collapseTo, add getListContext and HEADER_TAGS, merge five convertTo* functions and unwrap handlers, and in the editor add closeLinkInput, ToolbarButton and a key-command map.

**Done on 29 November 2026**, ahead of batch 7B, with the [rich-text editing change](#rich-text-editing-change): one `setBlockType` replaces the five converters, the key handlers place the caret through the selection helpers, the link field resets through one `closeLinkField`, and the toolbar buttons share one class helper. Not done: the key-to-command map; Cmd+B, I and U are still three short branches.

### <a id="dup-99"></a>DUP-99 — Rich-text block conversions and RichTextEditor toolbar code repeat one skeleton
*low · `none` · effort M.* **Where:** `src/utils/richText/blocks.ts:72-230`; `src/utils/richText/keyHandlers.ts:113-172`; `src/utils/richText/keyHandlers.ts:227-264`; `src/utils/richText/selection.ts:140-150`; `src/components/input/RichTextEditor.tsx:238-309`; `src/components/input/RichTextEditor.tsx:399-410`; `src/components/input/RichTextEditor.tsx:533-819`. **Problem.** There are five convertTo* functions with one skeleton. keyHandlers inlines the private collapseTo three times. The two backspace-unwrap handlers differ only in their matcher. In RichTextEditor, the link-reset trio appears seven times, 14 toolbar buttons share a base class, Cmd+B/I/U are copies and the h1-h4 cases differ only by level. **Proposal.** Add replaceCurrentLine(editor, triggerLength, build), export collapseTo and share one unwrap helper. In the editor add closeLinkInput(), ToolbarButton, a key-to-command map and convertToHeader(level). Defer until the recent rewrite settles. **Done when.** The richText unit tests and the rich text editor e2e suite stay green.

### <a id="struct-108"></a>STRUCT-108 — richText keyHandlers bypass the caret helpers that selection.ts centralised
*low · `none` · effort M.* **Where:** `src/utils/richText/keyHandlers.ts:77`; `src/utils/richText/keyHandlers.ts:94`; `src/utils/richText/keyHandlers.ts:139`; `src/utils/richText/keyHandlers.ts:156`; `src/utils/richText/keyHandlers.ts:168`; `src/utils/richText/keyHandlers.ts:253`; `src/utils/richText/keyHandlers.ts:325`; `src/utils/richText/keyHandlers.ts:389`; `src/utils/richText/blocks.ts:72`; `src/utils/richText/selection.ts:140`; `src/utils/richText/selection.ts:222`. **Problem.** selection.ts introduced placeCaretAtEnd, a private collapseTo and ensureEditable because placing the caret had been 'said five different ways'. keyHandlers still writes out createRange, setStart, collapse and addRange by hand in six places, re-implements ensureEditable inline (99-112), repeats the same code for finding the enclosing list (51, 200, 271), and declares headerTags twice (156, 253). blocks.ts has five nearly identical convertTo* functions (72, 101, 130, 167, 200). **Proposal.** Export collapseTo from selection.ts as setCaret(node, offset) and use it in keyHandlers; it wraps setStart in try/catch, so only error handling differs. Extract getListContext(editor) and a HEADER_TAGS constant, and merge the five converters into one replaceCurrentBlock(editor, build, initialText, triggerLength). **Done when.** The three richText suites and e2e/smoke/rich-text-editor.spec.ts pass unchanged.

## <a id="u0790"></a>U0790 — Make RichTextEditor display mode keyboard-editable and name the editor
*Batch 8B · a11y · high · `bugfix` · effort S.* Display div has no tabIndex, role or key handler so context fields cannot be edited by keyboard; add button semantics with Enter/Space, a label prop, and textbox role on the editor.

**Done on 29 November 2026**, ahead of batch 8B, with the [rich-text editing change](#rich-text-editing-change).

### <a id="ux-20"></a>UX-20 — RichTextEditor display mode cannot be put into edit mode by keyboard
*high · `bugfix` · effort S.* **Where:** `src/components/input/RichTextEditor.tsx:470-515`; `src/components/input/RichTextEditor.tsx:707-712`; `src/components/overlays/TodoDetailsOverlay.tsx:520`; `src/components/overlays/EntityDetailsOverlay.tsx:283`; `src/components/overlays/SprintDetailsOverlay.tsx:381`; `src/components/views/ReviewEditView.tsx:222`. **Problem.** Without alwaysEditable, the editor shows a div whose onClick switches to edit mode, and that div has no tabIndex, role or key handler. Task Context, person and project context, sprint text and review text therefore cannot be edited by keyboard at all. The editing contenteditable has no role=textbox, no aria-multiline and no name, and its placeholder exists only in CSS. **Proposal.** Give the display div tabIndex=0, role=button, aria-label='Edit {label}' and Enter/Space handling that runs the existing enter-edit branch; links and checkboxes keep working by click. Add a label prop, and set role=textbox, aria-multiline=true and aria-label on the editor div. **Done when.** Playwright: Tab to the Context field in task details, press Enter, type, Tab away, and the text is saved.

## <a id="u0792"></a>U0792 — Give the RichTextEditor toolbar toolbar semantics, labels and active states
*Batch 8B · a11y · low · `none` · effort M.* Add role=toolbar with arrow-key movement, aria-labels on glyph buttons, aria-pressed active state from selection, a label on the URL field and larger touch targets.

**Half done on 29 November 2026**, with the [rich-text editing change](#rich-text-editing-change): the toolbar is a group named Formatting, every button has a name, and the buttons show pressed for the formatting at the caret. Left for batch 8B: `role="toolbar"` with arrow-key movement, and larger touch targets.

### <a id="ux-119"></a>UX-119 — RichTextEditor toolbar has no toolbar role, no active-state feedback and cryptic glyph buttons
*low · `none` · effort M.* **Where:** `src/components/input/RichTextEditor.tsx:522-531`; `src/components/input/RichTextEditor.tsx:533-657`; `src/components/input/RichTextEditor.tsx:663-701`. **Problem.** The buttons rely on title alone and show glyphs: B, I, U, '1.', '☑', '⇤', '⇥', '❝', '&lt;/>', H1–H3. Their accessible names are therefore 'B' or '⇤'. Nothing shows whether bold, a list or a heading is active at the caret. There is no role=toolbar and no arrow-key movement, the URL field has no label, and targets are about 24px. **Proposal.** Add role=toolbar with an aria-label, and an aria-label on every button ('Bold (⌘B)'). Track queryCommandState and the current block on selectionchange to set aria-pressed and an active style. Label the URL field 'Link URL'. Use p-2 at touch breakpoints. **Done when.** RTL finds getByRole('toolbar') and a button named 'Bold' with aria-pressed=true after bolding.

## <a id="u0789"></a>U0789 — Make the rich-text Link action work without selection and allow editing
*Batch 8C · ux · medium · `feature-extension` · effort M.* applyLink silently does nothing with no selection, stale selection or rejected URL; insert the URL as text, show inline errors, add Remove link, open links only on Cmd/Ctrl-click in edit mode.

**Done on 29 November 2026**, ahead of batch 8C, with the [rich-text editing change](#rich-text-editing-change). The selection is kept as offsets, so it no longer goes stale, and of MSG-84's three messages only "That link type isn't allowed" is needed.

### <a id="ux-52"></a>UX-52 — RichTextEditor Link does nothing with no selection or a rejected URL, and links cannot be edited
*medium · `feature-extension` · effort M.* **Where:** `src/components/input/RichTextEditor.tsx:231-310`; `src/components/input/RichTextEditor.tsx:313-342`; `src/components/input/RichTextEditor.tsx:730-736`. **Problem.** applyLink inserts only when text is selected, and it closes silently when the saved selection is stale or sanitizeUrl rejects the URL. Placing the caret, clicking Link, typing a URL and pressing Enter makes the field disappear with nothing inserted. Existing links cannot be edited or removed: the field pre-fills but there is no selection, and in edit mode mousedown on a link opens it in a new tab. **Proposal.** With no selection, insert the URL itself as the link text. Show an inline error when the URL is rejected. Add a 'Remove link' button when the selection is inside an &lt;a>. In edit mode, open links only on Cmd/Ctrl-click. **Done when.** RichTextEditor tests: a caret-only link inserts an anchor, a 'javascript:' URL shows the error, and Remove link unwraps the anchor.

### <a id="msg-84"></a>MSG-84 — Applying a link in the rich-text editor fails silently
*low · `feature-extension` · effort S.* **Where:** `src/components/input/RichTextEditor.tsx:237`; `src/components/input/RichTextEditor.tsx:262`; `src/components/input/RichTextEditor.tsx:282`. **Problem.** applyLink closes the URL field and does nothing in three cases: the saved selection is stale or invalid, the URL is rejected (for example javascript:), or no text is selected. The user is never told why the link did not appear. **Proposal.** Before closing, show a short inline message in the toolbar: 'Select some text first', 'That link type isn't allowed', or 'The selection changed. Select the text again.' Reuse sanitizeUrl's rules unchanged. **Done when.** A RichTextEditor test applies 'javascript:alert(1)', sees the not-allowed message, and finds no link inserted.

## <a id="u0295"></a>U0295 — Make link-pattern help text match the actual matcher
*Batch 9 · wording · medium · `none` · effort S.* The tooltip, notice, Help example and placeholder describe JIRA-123, $1/$2 groups and T-123. Describe a 1-3 letter prefix plus 4+ digits with an {id} placeholder.

### <a id="doc-52"></a>DOC-52 — Link-pattern docs contradict the matcher (JIRA-123, $1/$2, T-123)
*medium · `none` · effort S.* **Where:** `src/components/settings/LinksTab.tsx:12-20`; `src/components/settings/LinksTab.tsx:116-120`; `src/components/settings/LinksTab.tsx:230`; `src/components/overlays/help/SettingsSection.tsx:148-153`; `src/utils/linkPatternUtils.ts:95-109`. **Problem.** The LinksTab tooltip offers 'Define patterns like "JIRA-123"' and 'Use $1, $2 for captured groups'. The matcher actually looks for the prefix followed by four or more digits, ignores case, allows no hyphen, and supports only the {id} placeholder. Help says 'T-123 becomes a clickable link', but T-123 never links. The NoticeBox says 'Capital letter followed by 4+ digits', though prefixes can be up to three letters. **Proposal.** Change the tooltip to 'Prefix of 1-3 letters followed by 4+ digits, e.g. T12345 → URL with {id}'. Change the Help example to T12345 and the NoticeBox to '1-3 letter prefix'. Supporting hyphens or capture groups would be a feature change for the owner to decide. **Done when.** A linkPatternUtils test proves the documented example T12345 becomes a link and T-123 does not, matching the help text.

### <a id="msg-26"></a>MSG-26 — Link Patterns help describes a syntax the feature does not support
*medium · `none` · effort S.* **Where:** `src/components/settings/LinksTab.tsx:16`; `src/components/settings/LinksTab.tsx:18`; `src/components/settings/LinksTab.tsx:116`; `src/components/settings/LinksTab.tsx:120`; `src/components/settings/LinksTab.tsx:131`; `src/components/settings/LinksTab.tsx:209`; `src/components/settings/LinksTab.tsx:230`; `src/utils/linkPatternUtils.ts:97`. **Problem.** The tooltip says to define patterns like 'JIRA-123' and to use '$1, $2 for captured groups'. The implementation matches a 1-3 character prefix followed by 4 or more digits, case-insensitively, and substitutes only {id}. There are no groups and no hyphen, and JIRA is four letters. The notice says 'Capital letter followed by 4+ digits', which ignores multi-letter prefixes. The list header shows five '#', and the URL placeholder is http://www.google.com/{id}. **Proposal.** Tooltip: '1-3 letter prefix followed by 4 or more digits (e.g. T12345); use {id} in the URL'. Notice: '1-3 letters followed by 4 or more digits'. Header: '{prefix}1234…'. Placeholder: 'https://tracker.example.com/{id}'. **Done when.** Searching LinksTab for 'JIRA-123', '$1, $2' and 'google.com' finds nothing, and the new wording matches the regex at linkPatternUtils.ts:97.

## <a id="u0188"></a>U0188 — Apply link patterns in the Notes list and review views
*Batch 10 · feature · low · `feature-extension` · effort S.* Thread settings.linkPatterns from TodoApp through NotesView into NoteItem and into ReviewEditView and ReviewDetailView, running processLinkPatternsInHtml after sanitisation.

### <a id="part-60"></a>PART-60 — Link patterns are not applied in the Notes list or in Reviews
*low · `feature-extension` · effort S.* **Where:** `src/components/items/NoteItem.tsx:48`; `src/components/items/NoteItem.tsx:275`; `src/components/views/NotesView.tsx:457`; `src/components/views/ReviewDetailView.tsx:154`; `src/components/views/ReviewDetailView.tsx:228`; `src/components/input/RichTextEditor.tsx:227`. **Problem.** NoteItem accepts linkPatterns, but NotesView never receives or passes them, so configured patterns are not linked in the Notes list, although they are in todos and in note detail. No review view receives linkPatterns either, and ReviewDetailView renders HTML without running processLinkPatternsInHtml. **Proposal.** Pass settings.linkPatterns from TodoApp through NotesView into NoteItem, and into ReviewEditView and ReviewDetailView. In the review views, run processLinkPatternsInHtml on the rendered HTML after sanitization. **Done when.** Component tests: a 'JIRA-123' pattern renders as a link in a NoteItem and in a review summary.

## <a id="u0806"></a>U0806 — Keep following siblings in order when outdenting a list item
*Batch 11 · bugfix · low · `bugfix` · effort S.* Outdenting a2 in [A[a1,a2,a3],B] places a3 above a2; nest the following siblings under the moved item first.

**Done on 29 November 2026**, ahead of batch 11, with the [rich-text editing change](#rich-text-editing-change).

### <a id="bug-193"></a>BUG-193 — Outdenting a list item reorders its following siblings above it
*low · `bugfix` · effort S.* **Where:** `src/utils/richText/keyHandlers.ts:301-313`. **Problem.** Outdenting a2 in [A[a1,a2,a3],B] gives a3 above a2. **Proposal.** Nest the following siblings under the moved item first. **Done when.** Reading order stays A, a1, a2, a3, B.

## <a id="u0826"></a>U0826 — Treat empty note markup as empty and cut previews on whole characters
*Batch 11 (proposed) · bugfix · low · `bugfix` · effort S.* The note twin of U0587, and previews that can split an emoji. *Found while running batch 1.*

### <a id="b1-30"></a>B1-30 — NoteModel.hasContent is true for markup with no text
*low · `bugfix` · effort S.* **Where:** `src/models/NoteModel.ts:288-290`. **Problem.** `<p></p>` and `<p><br></p>` count as content. U0587 fixes the same in ReviewModel only. `hasContent` has no production caller today. **Proposal.** Fix it with U0587, or delete it with U0162 if it stays unused. **Done when.** The `it.todo` naming this unit passes, or the getter is gone.

### <a id="b1-31"></a>B1-31 — Previews are cut by UTF-16 code unit
*low · `bugfix` · effort S.* **Where:** `src/models/NoteModel.ts:380`; `src/models/NoteModel.ts:389`; `src/models/ReviewModel.ts:418`. **Problem.** `getSummary`, `getContentPreview` and `getSummaryPreview` cut with `slice`, which can split an emoji and leave half of it before the ellipsis. Two of them are shown to users, in the Markdown export and on review rows. **Proposal.** Cut on code points or grapheme clusters, for example with `Array.from` or `Intl.Segmenter`. **Done when.** A preview cut inside an emoji ends with the whole emoji or without it.

## <a id="rich-text-editing-change"></a>The rich-text editing change (29 November 2026)

Not a batch. The owner asked for the common ways of entering, editing and formatting text in the
rich-text editor to be tested and every defect found to be fixed. The editor was driven in a real
browser -- note body, task Context, comment box -- and the findings re-tested in Chromium, WebKit
and Firefox. The change is described in [`CHANGELOG.md`](../../../CHANGELOG.md), and the owner's
answers are in [`decisions.md`](../decisions.md#rich-text-editing-change).

It finished U0804, U0805, U0803 (all but its key-to-command map), U0790, U0789 and U0806, and
U0791 and U0794 of batch 4. It did half of U0792 and the rich-text editor's half of U0504. These
defects were not in the backlog; all are fixed:

- **RT-01** Toolbar buttons acted on the page's selection wherever it was: in another editor on the same page, or on the app's own heading.
- **RT-02** Tab, Shift+Tab and the indent buttons moved the caret to the start of the item, and Tab with two items selected indented one.
- **RT-03** A click into a click-to-edit field put the caret at the start, wherever it landed.
- **RT-04** Enter on an empty nested item added a `div` inside its parent, and everything typed after it stayed inside the list.
- **RT-05** Enter on an empty middle item sent the new line below the whole list; on the only item, it added another.
- **RT-06** Enter in a quote started a second quote box and never left the quote.
- **RT-07** Enter with a selection across items did not delete the selection.
- **RT-08** Shift+Enter in a note's list made a new item; a comment box had no way to make one.
- **RT-09** Backspace at the start of an item moved its text above the whole list.
- **RT-10** Backspace from a paragraph into a heading stored a `span` with a font size; WebKit did the same on Delete into a checklist.
- **RT-11** Deleting a selection across a checklist left an item with no checkbox.
- **RT-12** Bullet or a heading button on part of a line deleted the rest of it; on several lines it made one block, and on `first<br>second` it merged them.
- **RT-13** A list button on an item nested a list in it; nothing toggled off or switched list type.
- **RT-14** `2. ` started the list at 1.
- **RT-15** After a closing backtick, or Code on a selection, typing continued inside the code, and → did not leave it.
- **RT-16** Typed quickly, `` `a`b `` never converted.
- **RT-17** Code with nothing selected stored a zero-width space; Code inside code nested.
- **RT-18** Cmd+K opened the command palette over the link field, and the URL was typed into the palette.
- **RT-19** Linking a link nested anchors; a link across two lines wrapped both `div`s.
- **RT-20** Once focus had left the URL field, it could not be clicked into again.
- **RT-21** Escape in the URL field closed the whole note or task.
- **RT-22** New links stored an inline colour.
- **RT-23** After the link field had been used, a click elsewhere left the field editing, and the next click added a second toolbar.
- **RT-24** Undo removed text it had not added -- "intro", Enter, "- item", Cmd+Z twice deleted "intro" -- and Tab and code conversions could not be undone.
- **RT-25** Pasted HTML kept foreign fonts, sizes and colours (black text on the dark theme), and Google Docs' normal-weight wrapper.
- **RT-26** Pasted blocks landed inside the heading or item at the caret, tables ran together, plain lines pasted into an item stayed one item, indentation collapsed, and a partial checklist lost its checkboxes.
- **RT-27** A nested checklist rendered on its parent's row.
- **RT-28** Posted comments, the activity list, review summaries and sprint goals showed lists without bullets.
- **RT-29** An editor emptied by deleting everything kept a `<br>`, so its placeholder never came back.
- **RT-30** The note view's autosave could copy an older value back into the editor while the user was typing.
- **RT-31** A URL with leading spaces got `https://` added in front of its own `https://`.

Still open: keyboards that report every key as 229 (Android) skip the typed shortcuts, which could
move to `beforeinput`; existing notes keep their old markup until an edit touches it; display mode
keeps `white-space: pre-wrap` for old plain-text context.
