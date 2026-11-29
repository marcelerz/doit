# Batch 4 — Security hardening

23 units, 28 items: 0 high, 9 medium, 14 low. 6 carry a question for the owner (listed in [decisions.md](../decisions.md)).

Each line: unit, name, kind, priority, behaviour tag, effort, workstream, the items it merges. Tick a unit when its commits have landed. How to run a batch is in the [README](../README.md#how-a-batch-is-run).

## Medium priority

- [ ] **U0258** Security unit, held back until fixed · security · medium · `bugfix` · S · view-state · SEC-14
- [ ] **U0126** Security unit, held back until fixed · security · medium · `none` · M · rich-text-html · SEC-11
- [x] **U0791** Open editor links with noopener, scheme check and closest('a') · security · medium · `bugfix` · S · rich-text-html · BUG-231, SEC-09 · done ahead of the batch, [see below](#security-units-fixed-ahead-of-this-batch)
- [ ] **U0801** Extract findLinkPatternMatches and a shared LinkChips component · dedup · medium · `bugfix` · M · [rich-text-html](../workstreams/rich-text-html.md#u0801) · DUP-45, STRUCT-23, SEC-19 · moved from 6C
- [ ] **U0808** Security unit, held back until fixed · security · medium · `bugfix` · S · rich-text-html · SEC-10
- [ ] **U0606** Security unit, held back until fixed · security · medium · `needs-decision` · S · security-platform · SEC-23 · **question**
- [x] **U0611** Restrict deploy workflow token to read except the deploy job · security · medium · `none` · S · security-platform · SEC-16 · done ahead of the batch, [see below](#security-units-fixed-ahead-of-this-batch)
- [ ] **U0644** Security unit, held back until fixed · security · medium · `none` · S · security-platform · SEC-17
- [ ] **U0778** Security unit, held back until fixed · security · medium · `none` · M · security-platform · SEC-20

## Low priority

- [ ] **U0008** Security unit, held back until fixed · security · low · `needs-decision` · S · pwa-service-worker · SEC-37, DEAD-48 · **question**
- [ ] **U0554** Security unit, held back until fixed · security · low · `bugfix` · S · recurrence · SEC-25
- [ ] **U0509** Security unit, held back until fixed · security · low · `bugfix` · S · smart-input · SEC-34
- [ ] **U0296** Security unit, held back until fixed · security · low · `feature-extension` · M · rich-text-html · UX-122, SEC-31 · **question**
- [x] **U0794** Sanitise HTML dropped into the RichTextEditor · security · low · `bugfix` · M · rich-text-html · SEC-27 · done ahead of the batch, [see below](#security-units-fixed-ahead-of-this-batch)
- [ ] **U0800** Security unit, held back until fixed · security · low · `none` · S · rich-text-html · SEC-28
- [ ] **U0807** Security unit, held back until fixed · security · low · `bugfix` · S · rich-text-html · SEC-26
- [ ] **U0809** Security unit, held back until fixed · security · low · `needs-decision` · M · rich-text-html · SEC-35 · **question**
- [ ] **U0810** Security unit, held back until fixed · security · low · `none` · S · rich-text-html · SEC-29
- [ ] **U0811** Security unit, held back until fixed · bugfix · low · `bugfix` · S · rich-text-html · SEC-30 · moved from 11
- [ ] **U0609** Security unit, held back until fixed · security · low · `none` · S · security-platform · SEC-43
- [ ] **U0641** Security unit, held back until fixed · security · low · `needs-decision` · M · security-platform · SEC-45 · **question**
- [ ] **U0779** Security unit, held back until fixed · docs · low · `none` · S · security-platform · SEC-42
- [ ] **U0780** Security unit, held back until fixed · security · low · `needs-decision` · S · security-platform · SEC-46 · **question**

## Security units fixed ahead of this batch

Their text was held in the untracked local file until the fix had landed.

### <a id="u0611"></a>U0611 — Restrict deploy workflow token to read except the deploy job
*Batch 4 · security · medium · `none` · effort S.* Set top-level contents: read, grant write only to build-and-deploy, and add persist-credentials: false to both checkouts.

**Done on 25 November 2026**, in two steps. Batch 1 set the token to read-only at the top level and gave write access to the deploy job alone, as part of U0610. The [batch 1 follow-up](batch-01.md#follow-ups) added `persist-credentials: false` to both checkouts. The deploy from `main` that followed (commit `b5726b0`, version 0.1.250) ran green, which is this unit's done-when. Two optional parts of the original text are not done; they stay in the local file with their question.

#### <a id="sec-16"></a>SEC-16 — Deploy workflow: read-only token by default, write only for the deploy job, no persisted credentials
*medium · `none` · effort S.* **Where** (line numbers as they were before the fix): `.github/workflows/deploy.yml:9`; `.github/workflows/deploy.yml:10`; `.github/workflows/deploy.yml:7`; `.github/workflows/deploy.yml:22`; `.github/workflows/deploy.yml:31`; `.github/workflows/deploy.yml:40`; `.github/workflows/deploy.yml:51`; `.github/workflows/deploy.yml:60`; `.github/workflows/deploy.yml:68`; `.github/workflows/deploy.yml:70`. **Problem.** contents: write is granted at workflow level, so the read-only verify job holds it too. Neither checkout sets persist-credentials: false, so the token sits in .git/config while npm ci runs: 725 locked packages, 5 with install scripts, plus this repo's postinstall, jest, the eslint plugins and next build. A compromised locked dependency could push to main or create tags. **Proposal.** Set top-level permissions: contents: read, and grant contents: write only on build-and-deploy. Add persist-credentials: false to both checkouts; peaceiris takes github_token explicitly. **Done when.** deploy.yml shows contents: read at top level and write only on the deploy job, and the next push to main deploys successfully.

### <a id="u0791"></a>U0791 — Open editor links with noopener, scheme check and closest('a')
*Batch 4 · security · medium · `bugfix` · effort S.* Both RichTextEditor click handlers call window.open without noopener, skip the protocol check and miss formatted children inside anchors; resolve via closest('a') and open with noopener,noreferrer.

**Done on 29 November 2026**, with the [rich-text editing change](../workstreams/rich-text-html.md#rich-text-editing-change), in the commit "Links open in a new tab, only by Cmd/Ctrl-click while editing". `src/utils/richText/links.ts` finds the link with `closest("a")`, opens only http, https, mailto and tel addresses, and passes `noopener,noreferrer`. In view mode a click on a link never starts editing. Edit mode uses the same lookup and check -- the open question in SEC-09 -- and opens a link only on Cmd- or Ctrl-click, since a plain click there puts the caret in the link (U0789). Component tests spy on `window.open` as the done-when asks.

#### <a id="bug-231"></a>BUG-231 — Rich-text links open without noopener, and formatted link text enters edit mode instead of opening
*low · `bugfix` · effort S.* **Where** (line numbers as they were before the fix): `src/components/input/RichTextEditor.tsx:491-496`; `src/components/input/RichTextEditor.tsx:730-736`. **Problem.** window.open has no noopener (reverse tabnabbing). The instanceof HTMLAnchorElement check misses bold text inside links. **Proposal.** Use closest('a') and window.open(href, '_blank', 'noopener,noreferrer'). **Done when.** Clicking &lt;a>&lt;b>x&lt;/b>&lt;/a> in view mode opens the link with noopener.

#### <a id="sec-09"></a>SEC-09 — Editor link clicks: window.open without noopener (reverse tabnabbing), no scheme check, formatted-child bug
*medium · `bugfix` · effort S.* **Where** (line numbers as they were before the fix): `src/components/input/RichTextEditor.tsx:492-496`; `src/components/input/RichTextEditor.tsx:731-735`; `src/components/input/RichTextEditor.tsx:498-505`; `src/components/input/RichTextEditor.tsx:288`; `src/utils/linkPatternUtils.ts:146`. **Problem.** Both RichTextEditor click handlers call window.open(href, "_blank") with no feature string. The opened page therefore gets window.opener and can navigate the Doit tab to a phishing page, bypassing the rel that the app itself writes. Pages cannot send COOP. In view mode, a click on a formatted child such as &lt;a>&lt;b>x&lt;/b>&lt;/a> fails the instanceof check: the browser follows the link natively and the handler also enters edit mode. An anchor without href opens about:blank. **Proposal.** In view mode, resolve the link with (e.target as Element).closest("a"). Return when it has no href, or when a.protocol is not http:, https:, mailto: or tel:. Otherwise preventDefault and call window.open(a.href, "_blank", "noopener,noreferrer"). Give edit mode the same protocol check and features; whether edit mode also uses closest() is an open question. Prefer a.protocol over sanitizeUrl, which rewrites fragment hrefs. **Done when.** Editor tests spy on window.open and assert the noopener,noreferrer features, no call for a javascript: or href-less anchor, and exactly one open, with no switch to edit mode, for a click on a bold child of a link.

### <a id="u0794"></a>U0794 — Sanitise HTML dropped into the RichTextEditor
*Batch 4 · security · low · `bugfix` · effort M.* Drop bypasses the paste sanitiser and raw HTML persists to storage, backups and exports; on insertFromDrop input, re-sanitise editor.innerHTML and preserve the caret.

**Done on 29 November 2026**, with the [rich-text editing change](../workstreams/rich-text-html.md#rich-text-editing-change), in the commit "Dropped content is cleaned like pasted content". After an `insertFromDrop` input the editor's content goes through the same cleaning as a paste -- the sanitiser, then the clean-up of styles, classes and attributes -- with the selection kept and the whitespace left as it is (`cleanAfterDrop` in `src/utils/richText/paste.ts`). The drop itself is not prevented. In Chromium, WebKit and Firefox a drag inside the editor fires `deleteByDrag` before `insertFromDrop`, so the move is complete when the cleaning runs, and it stays a move. A component test covers the input event, and a Chromium e2e test drops HTML from outside the page through the DevTools protocol.

#### <a id="sec-27"></a>SEC-27 — Sanitise HTML dropped into RichTextEditor (drop bypasses the paste sanitiser)
*low · `bugfix` · effort M.* **Where** (line numbers as they were before the fix): `src/components/input/RichTextEditor.tsx:752-771`; `src/components/input/RichTextEditor.tsx:127-148`; `src/components/input/RichTextEditor.tsx:162-183`; `src/components/input/RichTextEditor.tsx:731-735`. **Problem.** Paste is sanitised, but there is no onDrop handler. The browser inserts dropped HTML, emitChange persists editor.innerHTML unsanitised, and the echoed value short-circuits the value effect. The dropped DOM therefore stays live, and onMouseDown opens its anchors without a scheme check. Render sinks re-sanitise, but backups and exports carry the raw HTML. Browsers' own drop sanitisation strips scripts and javascript: URLs, so this is defence in depth. **Proposal.** In onInput, when (e.nativeEvent as InputEvent).inputType is "insertFromDrop", replace editor.innerHTML with sanitizeHtml(editor.innerHTML) and preserve the caret the way the value effect does. Do not add a blanket preventDefault onDrop, which would turn in-editor drag-moves into copies. **Done when.** An editor test dispatches an insertFromDrop input carrying markup the sanitiser removes, and asserts the emitted value is sanitised while an in-editor move still moves.
