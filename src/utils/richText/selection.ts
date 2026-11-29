/**
 * Selection and block-position helpers for the rich text editor.
 *
 * RichTextEditor.tsx was 1,721 lines: 894 of module-level DOM helpers ahead of
 * an 827-line component. None of these touch React -- they read and move the
 * caret inside a contenteditable -- so they belong here, where they can be
 * tested without mounting an editor.
 */

import { collectLines, type Line, type Point } from "./lines";

export interface ValidatedSelection {
  selection: Selection;
  range: Range;
}

/**
 * The selection, if it is in the document and inside this editor.
 *
 * Every helper here acts on the selection, and the toolbar keeps focus where
 * it was -- so without the editor check, a button acted on whatever was
 * selected anywhere on the page: another editor's text, or the app's own
 * heading, which React owns.
 */
export function getValidatedSelection(editor: HTMLElement): ValidatedSelection | null {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;

  try {
    const range = selection.getRangeAt(0);
    if (!range.startContainer.isConnected || !range.endContainer.isConnected) {
      return null;
    }
    if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) {
      return null;
    }
    return { selection, range };
  } catch {
    return null;
  }
}

/** The selection's range if both of its ends are inside the editor, else null. */
export function getRangeIn(editor: HTMLElement): Range | null {
  return getValidatedSelection(editor)?.range ?? null;
}

export function isRangeValid(range: Range | null): boolean {
  if (!range) return false;
  try {
    return range.startContainer.isConnected && range.endContainer.isConnected;
  } catch {
    return false;
  }
}

export function ensureEditable(element: HTMLElement): void {
  if (!element.firstChild) {
    element.appendChild(document.createElement("br"));
  }
}

export function getCurrentBlock(editor: HTMLDivElement): HTMLElement | null {
  const validated = getValidatedSelection(editor);
  if (!validated) return null;

  let node: Node | null = validated.selection.anchorNode;
  if (!node) return null;

  // Walk up to find the block-level element
  while (node && node !== editor) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement;
      const display = window.getComputedStyle(el).display;
      if (display === "block" || display === "list-item" || el.tagName === "LI") {
        return el;
      }
    }
    node = node.parentNode;
  }
  return null;
}

/** Text on the current line up to the caret. */
export function getLineTextBeforeCursor(editor: HTMLElement): string {
  const validated = getValidatedSelection(editor);
  if (!validated) return "";

  const { range } = validated;
  const node = range.startContainer;

  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent?.substring(0, range.startOffset) || "";
  }
  return "";
}

/** Whether the caret sits at the very start of its block. */
export function isCursorAtBlockStart(editor: HTMLDivElement): boolean {
  const validated = getValidatedSelection(editor);
  if (!validated) return false;

  const { range } = validated;
  if (range.startOffset !== 0) return false;

  // Check if we're at the very beginning of a block
  const block = getCurrentBlock(editor);
  if (!block) return false;

  let node: Node | null = range.startContainer;
  while (node && node !== block) {
    const parent: ParentNode | null = node.parentNode;
    if (!parent) break;
    // Check if there are any siblings before this node with content
    let sibling = node.previousSibling;
    while (sibling) {
      if (sibling.textContent && sibling.textContent.length > 0) {
        return false;
      }
      sibling = sibling.previousSibling;
    }
    node = parent as Node;
  }
  return true;
}

/** Line text minus the markdown trigger the caret just completed. */
export function getTextAfterTrigger(
  editor: HTMLElement,
  triggerLength: number,
): { remainingText: string; textNode: Text | null; block: HTMLElement | null } {
  const validated = getValidatedSelection(editor);
  if (!validated) {
    return { remainingText: "", textNode: null, block: null };
  }

  const { range } = validated;
  const node = range.startContainer;

  if (node.nodeType === Node.TEXT_NODE) {
    const fullText = node.textContent || "";
    // Text after the trigger (everything after the cursor position, since trigger is before cursor)
    const textAfterCursor = fullText.substring(range.startOffset);
    // Text before the trigger (everything before cursor minus trigger length)
    const textBeforeTrigger = fullText.substring(0, range.startOffset - triggerLength);
    const remainingText = (textBeforeTrigger + textAfterCursor).trim();
    return { remainingText, textNode: node as Text, block: null };
  }

  return { remainingText: "", textNode: null, block: null };
}

/** Empty the caret's text node. */
export function clearCurrentLine(textNode: Text | null): void {
  if (textNode) {
    textNode.textContent = "";
  }
}

/** Collapse the selection onto one position. */
function collapseTo(selection: Selection, node: Node, offset: number): void {
  const range = document.createRange();
  try {
    range.setStart(node, offset);
  } catch {
    return;
  }
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

export interface SelectionOffsets {
  start: number;
  end: number;
  /** The focus is before the anchor: the user selected leftwards. */
  backward: boolean;
}

/** -1, 0 or 1 as point a is before, at or after point b. */
function comparePoints(a: Point, b: Point): number {
  const range = document.createRange();
  range.setStart(b.node, b.offset);
  return range.comparePoint(a.node, a.offset);
}

function pointToOffset(lines: Line[], point: Point): number {
  let base = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1];
    if (next && comparePoints(point, next.start) >= 0) {
      base += line.length + 1;
      continue;
    }
    let consumed = 0;
    for (const text of line.texts) {
      if (point.node === text) return base + consumed + Math.min(point.offset, text.data.length);
      if (comparePoints(point, { node: text, offset: 0 }) <= 0) return base + consumed;
      consumed += text.data.length;
    }
    return base + line.length;
  }
  return 0;
}

/** How many inline elements stand between a text node and its line's block. */
function inlineDepth(text: Text, block: HTMLElement): number {
  let depth = 0;
  for (let node = text.parentNode; node && node !== block; node = node.parentNode) depth++;
  return depth;
}

/** Where a caret on an empty line sits: inside a checklist item's span, never on the item. */
function emptyLinePoint(line: Line): Point {
  if (line.block.classList?.contains("checkbox-item")) {
    const span = line.block.querySelector(":scope > span");
    if (span) return { node: span, offset: 0 };
  }
  return line.start;
}

function offsetToPoint(lines: Line[], root: HTMLElement, offset: number): Point {
  if (lines.length === 0) return { node: root, offset: 0 };
  let base = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const isLast = i === lines.length - 1;
    if (offset <= base + line.length || isLast) {
      let remaining = Math.min(Math.max(0, offset - base), line.length);
      if (line.texts.length === 0) return emptyLinePoint(line);
      for (let t = 0; t < line.texts.length; t++) {
        const text = line.texts[t];
        if (remaining < text.data.length) return { node: text, offset: remaining };
        if (remaining === text.data.length) {
          // On the seam between two text nodes, take the one less deep in
          // formatting: after a code span that is the plain text following it,
          // before a bold run it is the plain text in front. Typing at the seam
          // then carries on in plain text, as it would have before the rewrite.
          const following = line.texts[t + 1];
          if (following && inlineDepth(following, line.block) < inlineDepth(text, line.block)) {
            return { node: following, offset: 0 };
          }
          return { node: text, offset: remaining };
        }
        remaining -= text.data.length;
      }
      const last = line.texts[line.texts.length - 1];
      return { node: last, offset: last.data.length };
    }
    base += line.length + 1;
  }
  return { node: root, offset: 0 };
}

/**
 * The selection as offsets into the editor's text, or null if the selection is
 * not in this editor.
 *
 * A saved Range holds node references, so any rewrite invalidates it. Offsets
 * survive the nodes being replaced wholesale -- a new value arriving while the
 * user types, an undo, a block conversion. They count one separator between
 * lines, so the end of one line and the start of the next differ: the
 * text-only count this replaced gave them the same number, and a restore put
 * the caret back at the end of the line above.
 */
export function getSelectionOffsets(editor: HTMLElement): SelectionOffsets | null {
  const validated = getValidatedSelection(editor);
  if (!validated) return null;

  const { selection, range } = validated;
  const lines = collectLines(editor);
  const start = pointToOffset(lines, { node: range.startContainer, offset: range.startOffset });
  const end = range.collapsed ? start : pointToOffset(lines, { node: range.endContainer, offset: range.endOffset });
  const backward =
    !range.collapsed && selection.focusNode === range.startContainer && selection.focusOffset === range.startOffset;
  return { start, end, backward };
}

/** Put the selection back at offsets, clamping past the end -- content can shrink in between. */
export function setSelectionOffsets(editor: HTMLElement, offsets: SelectionOffsets): void {
  const selection = window.getSelection();
  if (!selection) return;

  const lines = collectLines(editor);
  const start = offsetToPoint(lines, editor, offsets.start);
  const end = offsets.end === offsets.start ? start : offsetToPoint(lines, editor, offsets.end);
  try {
    if (offsets.backward) {
      selection.setBaseAndExtent(end.node, end.offset, start.node, start.offset);
    } else {
      selection.setBaseAndExtent(start.node, start.offset, end.node, end.offset);
    }
  } catch {
    // A point that cannot hold a caret; leave the selection as it was.
  }
}

/** The caret at the start of an element's first line. */
export function placeCaretAtStart(element: HTMLElement): void {
  setSelectionOffsets(element, { start: 0, end: 0, backward: false });
}

/** The caret at the end of an element's last line. */
export function placeCaretAtContentEnd(element: HTMLElement): void {
  const end = Number.MAX_SAFE_INTEGER;
  setSelectionOffsets(element, { start: end, end, backward: false });
}

/**
 * Put the caret after an element's text, so typing continues the line.
 *
 * The block conversions each rebuild their block and then have to say where the
 * caret went. They said it five different ways, and two of them said "at the
 * start", which is why typing "# " in front of existing text used to leave the
 * next character before it.
 */
export function placeCaretAtEnd(element: HTMLElement): void {
  const selection = window.getSelection();
  if (!selection) return;

  const last = element.lastChild;
  if (last && last.nodeType === Node.TEXT_NODE) {
    collapseTo(selection, last, last.textContent?.length || 0);
  } else if (last && last.nodeName === "BR") {
    // A lone <br> is the placeholder keeping an empty block from collapsing.
    // The caret belongs before it, or the block renders one line too tall.
    collapseTo(selection, element, element.childNodes.length - 1);
  } else {
    collapseTo(selection, element, element.childNodes.length);
  }
}

/** Put a fragment where the caret is, replacing the selection, caret after it. */
function insertFragmentAtCaret(editor: HTMLElement, fragment: DocumentFragment): boolean {
  const validated = getValidatedSelection(editor);
  if (!validated) return false;

  const { selection, range } = validated;

  const lastNode = fragment.lastChild;
  range.deleteContents();
  range.insertNode(fragment);

  if (lastNode) {
    const after = document.createRange();
    after.setStartAfter(lastNode);
    after.collapse(true);
    selection.removeAllRanges();
    selection.addRange(after);
  }
  return true;
}

/**
 * Insert HTML at the caret.
 *
 * The caller sanitises: this parses whatever it is handed. It replaces
 * document.execCommand("insertHTML"), which is deprecated, normalises the
 * markup on the way in, and gives no way to tell whether it did anything.
 */
export function insertHtmlAtCaret(editor: HTMLElement, html: string): boolean {
  const template = document.createElement("template");
  template.innerHTML = html;
  return insertFragmentAtCaret(editor, document.importNode(template.content, true));
}

/**
 * Insert plain text at the caret, keeping its line breaks.
 *
 * Built out of text nodes rather than an escaped HTML string, so there is no
 * escaping to get wrong -- text pasted from a terminal is full of angle
 * brackets and ampersands that mean nothing.
 */
export function insertTextAtCaret(editor: HTMLElement, text: string): boolean {
  const fragment = document.createDocumentFragment();
  const lines = text.split(/\r\n|\r|\n/);
  lines.forEach((line, index) => {
    if (index > 0) fragment.appendChild(document.createElement("br"));
    if (line !== "") fragment.appendChild(document.createTextNode(line));
  });
  return insertFragmentAtCaret(editor, fragment);
}

/** The text node the caret sits in, if it sits in one. */
export function getCaretTextNode(editor: HTMLElement): Text | null {
  const validated = getValidatedSelection(editor);
  if (!validated) return null;

  const node = validated.range.startContainer;
  return node.nodeType === Node.TEXT_NODE ? (node as Text) : null;
}
