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
  getCurrentBlock,
  isCursorAtBlockStart,
  placeCaretAtStart,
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
function unwrapToBlock(source: Element | null): HTMLDivElement {
  const block = document.createElement("div");
  while (source?.firstChild) {
    block.appendChild(source.firstChild);
  }
  ensureEditable(block);
  return block;
}

// Handle Backspace at the start of a list item
export function handleListBackspace(editor: HTMLDivElement): boolean {
  if (!isCursorAtBlockStart(editor)) return false;

  const block = getCurrentBlock(editor);
  if (!block) return false;

  const li = block.tagName === "LI" ? block as HTMLLIElement : block.closest("li");
  if (!li) return false;

  const list = li.parentElement;
  if (!list || (list.tagName !== "UL" && list.tagName !== "OL")) return false;

  const validated = getValidatedSelection(editor);
  if (!validated) return false;

  // A checkbox item keeps its text in the span beside the input, and the input
  // itself has no business surviving the unwrap.
  const p = unwrapToBlock(li.classList.contains("checkbox-item") ? li.querySelector("span") : li);

  // If this is the only item, replace the list
  if (list.children.length === 1) {
    list.replaceWith(p);
  } else {
    // Insert before the list and remove the item
    li.remove();
    list.insertAdjacentElement("beforebegin", p);
  }

  placeCaretAtStart(p);
  return true;
}

// Handle Backspace at the start of a blockquote
export function handleBlockquoteBackspace(editor: HTMLDivElement): boolean {
  if (!isCursorAtBlockStart(editor)) return false;

  const block = getCurrentBlock(editor);
  if (!block) return false;

  const blockquote = block.tagName === "BLOCKQUOTE" ? block : block.closest("blockquote");
  if (!blockquote) return false;

  const validated = getValidatedSelection(editor);
  if (!validated) return false;

  const p = unwrapToBlock(blockquote);
  blockquote.replaceWith(p);

  placeCaretAtStart(p);
  return true;
}

// Handle Backspace at the start of a header
export function handleHeaderBackspace(editor: HTMLDivElement): boolean {
  if (!isCursorAtBlockStart(editor)) return false;

  const block = getCurrentBlock(editor);
  if (!block) return false;

  const headerTags = ["H1", "H2", "H3", "H4"];
  if (!headerTags.includes(block.tagName)) return false;

  const validated = getValidatedSelection(editor);
  if (!validated) return false;

  const p = unwrapToBlock(block);
  block.replaceWith(p);

  placeCaretAtStart(p);
  return true;
}

// Handle Tab for list indentation
export function handleListIndent(editor: HTMLDivElement, indent: boolean): boolean {
  const block = getCurrentBlock(editor);
  if (!block) return false;

  const li = block.tagName === "LI" ? block as HTMLLIElement : block.closest("li");
  if (!li) return false;

  const list = li.parentElement;
  if (!list || (list.tagName !== "UL" && list.tagName !== "OL")) return false;

  const validated = getValidatedSelection(editor);
  if (!validated) return false;

  if (indent) {
    // Check nesting level (max 3 levels)
    const currentLevel = getListNestingLevel(li);
    if (currentLevel >= 2) return true; // Already at max depth

    // Get the previous sibling
    const prevSibling = li.previousElementSibling;
    if (!prevSibling) return true; // Can't indent first item

    // Create a new nested list inside the previous sibling
    let nestedList = prevSibling.querySelector(`:scope > ${list.tagName.toLowerCase()}`);
    if (!nestedList) {
      nestedList = document.createElement(list.tagName);
      if (list.classList.contains("checklist")) {
        nestedList.className = "checklist";
      }
      prevSibling.appendChild(nestedList);
    }

    // Move current item to nested list
    nestedList.appendChild(li);
  } else {
    // Outdent: move item up one level
    const parentList = list.parentElement;
    if (!parentList) return true;

    const grandparentLi = parentList.tagName === "LI" ? parentList : parentList.closest("li");
    if (!grandparentLi) return true; // Already at top level

    const grandparentList = grandparentLi.parentElement;
    if (!grandparentList) return true;

    // Insert after the grandparent li
    grandparentList.insertBefore(li, grandparentLi.nextSibling);

    // Remove empty nested list
    if (list.children.length === 0) {
      list.remove();
    }
  }

  // Restore cursor position - re-acquire selection after DOM mutation
  const freshSelection = window.getSelection();
  if (!freshSelection) return true;

  const newRange = document.createRange();
  if (li.classList.contains("checkbox-item")) {
    const span = li.querySelector("span");
    if (span?.firstChild) {
      newRange.setStart(span.firstChild, 0);
    } else if (span) {
      newRange.setStart(span, 0);
    } else {
      newRange.setStart(li, li.childNodes.length);
    }
  } else if (li.firstChild) {
    newRange.setStart(li.firstChild, 0);
  } else {
    newRange.setStart(li, 0);
  }
  newRange.collapse(true);
  freshSelection.removeAllRanges();
  freshSelection.addRange(newRange);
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
