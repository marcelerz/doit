/**
 * What Enter, Backspace and Tab do inside a rich text block.
 *
 * Each returns true when it handled the key, so the editor's keydown can try
 * them in order and fall through to the browser's default when none applies.
 * They were module-level functions inside RichTextEditor.tsx; nothing here
 * touches React.
 */

import {
  getValidatedSelection,
  ensureEditable,
  getRangeIn,
  getSelectionOffsets,
  setSelectionOffsets,
} from "./selection";
import {
  getListNestingLevel,
  createBulletListItem,
  createCheckboxListItem,
  synchronizeCheckboxState,
  caretLine,
  isListKind,
  isolateLine,
  lineTypeOf,
  linesInSelection,
  normalizeQuoteLines,
} from "./blocks";
import { collectLines, type Line } from "./lines";

export { synchronizeCheckboxState } from "./blocks";

/** The collapsed caret's line, where that line starts, and the caret's offset. */
function caretAt(editor: HTMLElement): { line: Line; base: number; offset: number } | null {
  const offsets = getSelectionOffsets(editor);
  if (!offsets || offsets.start !== offsets.end) return null;
  const found = caretLine(collectLines(editor), offsets.start);
  return found ? { ...found, offset: offsets.start } : null;
}

function caretTo(editor: HTMLElement, offset: number): void {
  setSelectionOffsets(editor, { start: offset, end: offset, backward: false });
}

const isList = (node: Node) => node.nodeName === "UL" || node.nodeName === "OL";

/** An item whose own line has nothing in it gets a <br> there, ahead of any sub-list. */
function ensureItemLine(li: HTMLLIElement): void {
  const span = li.classList.contains("checkbox-item") ? li.querySelector<HTMLElement>(":scope > span") : null;
  if (span) {
    ensureEditable(span);
    return;
  }
  const own = Array.from(li.childNodes).filter((child) => !isList(child));
  const hasLine = own.some((child) => (child.textContent ?? "") !== "" || child.nodeName === "BR");
  if (!hasLine) {
    own.forEach((child) => child.remove());
    li.insertBefore(document.createElement("br"), li.firstChild);
  }
}

/** Split an item at the caret: the tail, sub-lists included, goes into a new item after it. */
function splitItem(li: HTMLLIElement, at: { node: Node; offset: number }): void {
  const range = document.createRange();
  range.setStart(at.node, at.offset);
  range.setEnd(li, li.childNodes.length);
  const tail = range.extractContents();

  const checklist = li.classList.contains("checkbox-item");
  const next = checklist ? createCheckboxListItem("", false) : createBulletListItem("");
  if (checklist) {
    const span = next.querySelector("span")!;
    for (const node of Array.from(tail.childNodes)) {
      if (node.nodeName === "SPAN") {
        while (node.firstChild) span.appendChild(node.firstChild);
      } else if (isList(node)) {
        next.appendChild(node);
      } else if (node.nodeName !== "INPUT") {
        span.appendChild(node);
      }
    }
  } else {
    next.appendChild(tail);
  }
  li.after(next);
  ensureItemLine(li);
  ensureItemLine(next);
}

/** Split a block at the caret into itself and a new div holding the tail. */
function splitIntoDiv(block: HTMLElement, at: { node: Node; offset: number }): HTMLDivElement {
  const range = document.createRange();
  range.setStart(at.node, at.offset);
  range.setEnd(block, block.childNodes.length);
  const div = document.createElement("div");
  div.appendChild(range.extractContents());
  block.after(div);
  ensureEditable(block);
  ensureEditable(div);
  return div;
}

/**
 * Delete the selection the way the browser would, so the items or blocks on
 * either side join; with no editing commands (jsdom), remove the range.
 */
export function deleteSelection(editor: HTMLElement): void {
  const range = getRangeIn(editor);
  if (!range || range.collapsed) return;
  const deleted = typeof document.execCommand === "function" && document.execCommand("delete");
  if (!deleted) range.deleteContents();
}

/**
 * A line break inside the current block, for Shift+Enter. Left to the
 * browser, WebKit makes a new list item instead.
 */
export function insertLineBreak(editor: HTMLElement): boolean {
  const range = getRangeIn(editor);
  if (!range) return false;
  if (typeof document.execCommand === "function" && document.execCommand("insertLineBreak")) return true;

  // No editing commands (jsdom): a <br>, and a second one when it ends its
  // block, since a trailing <br> alone does not show a new line.
  range.deleteContents();
  const br = document.createElement("br");
  range.insertNode(br);
  let next: Node | null = br.nextSibling;
  while (next && next.nodeType === Node.TEXT_NODE && (next as Text).data === "") next = next.nextSibling;
  if (!next) br.after(document.createElement("br"));
  const selection = window.getSelection();
  if (selection) {
    const after = document.createRange();
    after.setStartAfter(br);
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
  }
  return true;
}

/**
 * What Enter does on a list item, a heading or a quote line. False means a
 * plain line or a selection, which the browser handles (the editor deletes a
 * selection before calling this).
 *
 * - An item, heading or quote line splits at the caret; the tail of a heading
 *   becomes a paragraph, a new checklist item starts unticked, and an item's
 *   sub-list travels with the tail.
 * - At the start of a non-empty item or heading, the new line goes above and
 *   the caret stays with the text.
 * - An empty item leaves the list where it is -- a nested one steps out one
 *   level first -- and an empty quote line leaves the quote.
 *
 * These used to add a line after the block wherever the caret was, never
 * split anything, and send the line after an emptied nested item into its
 * parent item, where every block typed afterwards stayed nested.
 */
export function handleEnter(editor: HTMLDivElement): boolean {
  const found = caretAt(editor);
  if (!found) return false;
  const { line, base, offset } = found;
  const type = lineTypeOf(line, editor);
  const empty = line.length === 0;
  const atStart = offset === base;
  const range = getRangeIn(editor);
  if (!range) return false;
  const caret = { node: range.startContainer, offset: range.startOffset };

  if (isListKind(type)) {
    const li = line.block as HTMLLIElement;
    if (empty) {
      if (getListNestingLevel(li) > 0) {
        handleListIndent(editor, false);
        caretTo(editor, offset);
        return true;
      }
      isolateLine(editor, line);
      caretTo(editor, offset);
      return true;
    }
    if (atStart) {
      const above = type === "checklist" ? createCheckboxListItem("", false) : createBulletListItem("");
      li.before(above);
      ensureItemLine(above);
      caretTo(editor, offset + 1);
      return true;
    }
    splitItem(li, caret);
    caretTo(editor, offset + 1);
    return true;
  }

  if (/^h[1-4]$/.test(type)) {
    const heading = line.block;
    if (atStart && !empty) {
      const above = document.createElement("div");
      above.appendChild(document.createElement("br"));
      heading.before(above);
    } else {
      splitIntoDiv(heading, caret);
    }
    caretTo(editor, offset + 1);
    return true;
  }

  if (type === "quote") {
    if (empty) {
      isolateLine(editor, line);
      caretTo(editor, offset);
      return true;
    }
    if (line.block.tagName === "BLOCKQUOTE") {
      // Legacy quotes hold their text bare; give each line a div first.
      normalizeQuoteLines(line.block);
      caretTo(editor, offset);
      const again = caretAt(editor);
      const retry = getRangeIn(editor);
      if (!again || !retry || again.line.block.tagName === "BLOCKQUOTE") return false;
      splitIntoDiv(again.line.block, { node: retry.startContainer, offset: retry.startOffset });
    } else {
      splitIntoDiv(line.block, caret);
    }
    caretTo(editor, offset + 1);
    return true;
  }

  return false;
}

/**
 * A plain block holding the same content -- the nodes, not their text.
 *
 * These unwraps used to rebuild the block with `div.textContent =
 * source.textContent`, which keeps the characters and discards every element
 * around them. Backspacing out of "<b>Bold</b> tail" gave back "Bold tail" with
 * the bold gone, and the same for links, code spans and italics.
 */
function unwrapToBlock(source: Element): HTMLDivElement {
  const block = document.createElement("div");
  while (source.firstChild) {
    block.appendChild(source.firstChild);
  }
  ensureEditable(block);
  source.replaceWith(block);
  return block;
}

/**
 * What Backspace does at the start of a list item, heading or quote line.
 * False means the browser handles it: mid-line, a plain line, or any
 * selection -- the selection is what Backspace deletes.
 *
 * - A list item becomes a paragraph where it is, splitting its list; a
 *   nested item steps out one level instead. It used to be moved above the
 *   whole list, so Backspace in the middle of a list reordered the text.
 * - A heading becomes a paragraph, keeping its formatting.
 * - The first line of a quote leaves it, and the other lines stay quoted. A
 *   later line is left to join the line above, as in any block.
 *
 * With a selection it used to unwrap the block the selection started in and
 * delete nothing, so select-all and Backspace left everything in place.
 */
export function handleBackspace(editor: HTMLDivElement): boolean {
  const found = caretAt(editor);
  if (!found || found.offset !== found.base) return false;
  const { line, offset } = found;
  const type = lineTypeOf(line, editor);

  if (isListKind(type)) {
    if (getListNestingLevel(line.block) > 0) {
      handleListIndent(editor, false);
    } else {
      isolateLine(editor, line);
    }
    caretTo(editor, offset);
    return true;
  }

  if (/^h[1-4]$/.test(type)) {
    unwrapToBlock(line.block);
    caretTo(editor, offset);
    return true;
  }

  if (type === "quote") {
    const quote = line.block.closest("blockquote")!;
    const first = collectLines(quote as HTMLElement)[0];
    if (!first || first.texts[0] !== line.texts[0] || first.block !== line.block) return false;
    isolateLine(editor, line);
    caretTo(editor, offset);
    return true;
  }

  return false;
}

const MAX_NESTING = 2;

/** The list items the caret or selection touches, outermost order kept. */
function selectedItems(editor: HTMLElement): HTMLLIElement[] {
  const offsets = getSelectionOffsets(editor);
  if (!offsets) return [];
  return linesInSelection(collectLines(editor), offsets)
    .map((line) => line.block)
    .filter((block): block is HTMLLIElement => block.tagName === "LI");
}

/** Move an item under its previous sibling, into the sub-list there. */
function indentItem(li: HTMLLIElement): void {
  const list = li.parentElement!;
  const previous = li.previousElementSibling;
  if (!previous || getListNestingLevel(li) >= MAX_NESTING) return;
  const tag = list.tagName;
  let nested = Array.from(previous.children).reverse().find((child) => child.tagName === tag) as HTMLElement | undefined;
  if (!nested) {
    nested = document.createElement(tag);
    if (list.classList.contains("checklist")) nested.className = "checklist";
    previous.appendChild(nested);
  }
  nested.appendChild(li);
}

/**
 * Move an item out of its sub-list to just after the item that held it. The
 * items that followed it in the sub-list nest under it, so the reading order
 * stays as it was; they used to end up above it.
 */
function outdentItem(li: HTMLLIElement): void {
  const list = li.parentElement!;
  const holder = list.parentElement;
  if (!holder || holder.tagName !== "LI" || !holder.parentElement) return;

  const followers: Element[] = [];
  for (let next = li.nextElementSibling; next; next = next.nextElementSibling) followers.push(next);
  if (followers.length > 0) {
    let nested = Array.from(li.children).reverse().find((child) => child.tagName === list.tagName) as HTMLElement | undefined;
    if (!nested) {
      nested = list.cloneNode(false) as HTMLElement;
      li.appendChild(nested);
    }
    for (const follower of followers) nested.appendChild(follower);
  }
  holder.after(li);
  if (list.children.length === 0) list.remove();
}

/**
 * Tab and Shift+Tab in a list: indent or outdent every selected item, keeping
 * the selection where it was. Returns false outside a list, so Tab can move
 * focus on; inside one it consumes Tab even when there is nothing to move.
 *
 * The caret used to jump to the start of the item, so the next character
 * landed in front of its text, and Tab over several items moved only one.
 */
export function handleListIndent(editor: HTMLDivElement, indent: boolean): boolean {
  const items = selectedItems(editor);
  if (items.length === 0) return false;
  const offsets = getSelectionOffsets(editor)!;

  if (indent) {
    for (const li of items) indentItem(li);
  } else {
    for (const li of items) outdentItem(li);
  }

  setSelectionOffsets(editor, offsets);
  return true;
}

// Convert inline code with backticks (`) - standard markdown style
export function convertInlineCode(editor: HTMLDivElement): boolean {
  const validated = getValidatedSelection(editor);
  if (!validated) return false;

  const { selection, range } = validated;
  const node = range.startContainer;
  if (node.nodeType !== Node.TEXT_NODE) return false;

  const text = node.textContent || "";
  const cursorPos = range.startOffset;

  // Look for pattern: `text` (backticks)
  // The cursor is just after the closing backtick
  const textUpToCursor = text.substring(0, cursorPos);
  const match = textUpToCursor.match(/`([^`]+)`$/);
  if (!match) return false;

  const codeText = match[1];
  const matchStart = cursorPos - match[0].length;

  // Create the code element
  const code = document.createElement("code");
  code.textContent = codeText;

  // Replace the matched text with the code element
  const beforeText = document.createTextNode(text.substring(0, matchStart));
  const afterText = document.createTextNode(text.substring(cursorPos));

  const parent = node.parentNode;
  if (!parent) return false;

  try {
    parent.insertBefore(beforeText, node);
    parent.insertBefore(code, node);
    parent.insertBefore(afterText, node);
    parent.removeChild(node);
  } catch {
    // DOM operation failed, likely due to node being detached
    return false;
  }

  // Position cursor after the code element
  const newRange = document.createRange();
  newRange.setStartAfter(code);
  newRange.collapse(true);
  selection.removeAllRanges();
  selection.addRange(newRange);

  return true;
}

/**
 * Toggle the nth checkbox inside an HTML string, returning the new string.
 *
 * View mode does not render the stored content directly: link patterns are
 * turned into anchors first. Toggling a checkbox in that rendered DOM and
 * saving what comes back bakes those generated <a> elements into the stored
 * note for good, so a pattern that is later edited or removed leaves dead links
 * behind. Working on the source instead keeps the two apart.
 *
 * Indexing by position is safe because link-pattern processing only rewrites
 * text nodes -- it never adds or removes an <input>, so the nth checkbox on
 * screen is the nth checkbox in the source.
 */
export function toggleCheckboxInHtml(html: string, index: number): string | null {
  const container = document.createElement("div");
  container.innerHTML = html;

  const checkbox = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[index];
  if (!checkbox) return null;

  const li = checkbox.closest("li") as HTMLLIElement | null;
  const checked = !checkbox.checked;

  if (li) {
    synchronizeCheckboxState(checked, checkbox, li, li.querySelector("span"));
  } else if (checked) {
    checkbox.setAttribute("checked", "checked");
  } else {
    checkbox.removeAttribute("checked");
  }

  return container.innerHTML;
}

// Toggle checkbox state
export function toggleCheckbox(
  checkbox: HTMLInputElement,
  onChange: (html: string) => void,
  onBlur?: (html: string) => void,
  container?: HTMLElement | null
): void {
  const newChecked = !checkbox.checked;
  const li = checkbox.closest("li") as HTMLLIElement | null;

  if (li) {
    const span = li.querySelector("span") as HTMLSpanElement | null;
    synchronizeCheckboxState(newChecked, checkbox, li, span);
  } else {
    // Fallback if no li found
    checkbox.checked = newChecked;
    if (newChecked) {
      checkbox.setAttribute("checked", "checked");
    } else {
      checkbox.removeAttribute("checked");
    }
  }

  // Trigger onChange with updated HTML to persist the change
  if (container) {
    const html = container.innerHTML;
    onChange(html);
    if (onBlur) {
      onBlur(html);
    }
  }
}
