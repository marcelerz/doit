/**
 * Tidying up after edits the browser makes on its own.
 *
 * The editor leaves plain typing and deleting to the browser, and the browser
 * leaves two kinds of mess behind:
 *
 * - Joining two blocks with Backspace or Delete -- a paragraph into a heading,
 *   a line into a checklist item -- makes Chromium and WebKit wrap the joined
 *   text in `<span style="font-size: 14px">` (WebKit: `var(--text-sm)`), so
 *   it keeps the look it had. That span is stored with the note, and the text
 *   stays small inside the heading for good.
 * - Deleting a selection across a checklist leaves an item without its
 *   checkbox or its span, and the next characters typed sit in the bare item.
 */

import { getRangeIn, getSelectionOffsets, setSelectionOffsets, ensureEditable } from "./selection";
import { isBlock } from "./lines";

const isList = (node: Node) => node.nodeName === "UL" || node.nodeName === "OL";

function unwrap(element: Element): void {
  const parent = element.parentNode;
  if (!parent) return;
  while (element.firstChild) parent.insertBefore(element.firstChild, element);
  element.remove();
}

/** The block the selection starts in, or the editor for a top-level line. */
function caretBlock(editor: HTMLElement): HTMLElement {
  const range = getRangeIn(editor);
  let node: Node | null = range ? range.startContainer : null;
  while (node && node !== editor) {
    if (isBlock(node)) return node;
    node = node.parentNode;
  }
  return editor;
}

/** Give a checklist item its checkbox and span back, with its text inside the span. */
export function repairChecklistItem(li: HTMLLIElement): boolean {
  let changed = false;
  const checked = li.getAttribute("data-checked") === "true";

  let input = li.querySelector<HTMLInputElement>(':scope > input[type="checkbox"]');
  if (!input) {
    input = document.createElement("input");
    input.type = "checkbox";
    if (checked) {
      input.checked = true;
      input.setAttribute("checked", "checked");
    }
    changed = true;
  }
  if (li.firstChild !== input) {
    li.insertBefore(input, li.firstChild);
    changed = changed || li.firstChild !== input;
  }

  let span = li.querySelector<HTMLSpanElement>(":scope > span");
  if (!span) {
    span = document.createElement("span");
    if (checked) span.className = "checkbox-checked";
    li.insertBefore(span, input.nextSibling);
    changed = true;
  }

  const before: Node[] = [];
  const after: Node[] = [];
  let seenSpan = false;
  for (const child of Array.from(li.childNodes)) {
    if (child === span) {
      seenSpan = true;
      continue;
    }
    if (child === input || isList(child)) continue;
    if (child.nodeType === Node.TEXT_NODE && (child as Text).data === "") {
      child.remove();
      continue;
    }
    (seenSpan ? after : before).push(child);
  }
  if (before.length > 0 || after.length > 0) {
    span.prepend(...before);
    span.append(...after);
    changed = true;
  }
  if (changed) ensureEditable(span);
  return changed;
}

/**
 * Clean up after a delete the browser made: unwrap the styled spans it put in
 * the caret's block, and repair any checklist item it broke. The selection is
 * kept; nothing is touched when there is nothing to tidy.
 */
export function tidyAfterNativeEdit(editor: HTMLElement): boolean {
  const offsets = getSelectionOffsets(editor);
  let changed = false;

  const block = caretBlock(editor);
  for (const element of Array.from(block.querySelectorAll("span[style]:not([class]), font"))) {
    unwrap(element);
    changed = true;
  }
  for (const li of Array.from(editor.querySelectorAll<HTMLLIElement>("li.checkbox-item"))) {
    if (repairChecklistItem(li)) changed = true;
  }

  if (changed) {
    block.normalize();
    if (offsets) setSelectionOffsets(editor, offsets);
  }
  return changed;
}
