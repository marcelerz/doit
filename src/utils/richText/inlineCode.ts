/**
 * Inline code: the backtick shortcut, the Code button, and getting back out.
 *
 * At the end of a code span the caret has two positions that look the same:
 * the end of the code's text and just after the span. Browsers always pick the
 * first, so after `` `npm test` `` the next characters went into the code,
 * and so did everything typed after the Code button wrapped a selection. → at
 * the end did not help either: it has nowhere further to go.
 *
 * The editor remembers "just after this span" when the user plainly means it
 * -- a closing backtick, the Code button on a selection, → at a span's end --
 * and the next typed text then goes into a text node after the span
 * (insertTextAfter).
 */

import { getRangeIn, getValidatedSelection } from "./selection";

function indexIn(node: Node): number {
  return Array.prototype.indexOf.call(node.parentNode!.childNodes, node);
}

function placeCaret(node: Node, offset: number): void {
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

/** The code element holding a node, inside the editor. */
function codeAround(editor: HTMLElement, node: Node | null): HTMLElement | null {
  const element = node && (node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement);
  const code = element?.closest("code") as HTMLElement | null;
  return code && code !== editor && editor.contains(code) ? code : null;
}

/** Whether a collapsed caret sits at the end of this code span, inside or just after it. */
export function isCaretAtCodeEnd(editor: HTMLElement, code: HTMLElement): boolean {
  const range = getRangeIn(editor);
  if (!range || !range.collapsed || !code.isConnected) return false;
  const { startContainer: node, startOffset: offset } = range;
  if (node === code.parentNode && offset === indexIn(code) + 1) return true;
  if (node.nodeType === Node.TEXT_NODE && node.previousSibling === code && offset === 0) return true;
  if (node === code && offset === code.childNodes.length) return true;
  if (node.nodeType === Node.TEXT_NODE && code.contains(node) && offset === (node as Text).data.length) {
    // The last text inside the span, with nothing after it there.
    const walker = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
    let last: Node | null = null;
    for (let current = walker.nextNode(); current; current = walker.nextNode()) last = current;
    return last === node;
  }
  return false;
}

/** The code span whose end the caret is at, from inside it. */
export function codeEndingAtCaret(editor: HTMLElement): HTMLElement | null {
  const range = getRangeIn(editor);
  if (!range || !range.collapsed) return null;
  const code = codeAround(editor, range.startContainer);
  return code && isCaretAtCodeEnd(editor, code) ? code : null;
}

/** Type text just after a code span instead of into it; the caret follows the text. */
export function insertTextAfter(code: HTMLElement, text: string): void {
  const next = code.nextSibling;
  const target = next && next.nodeType === Node.TEXT_NODE ? (next as Text) : null;
  // A space at the very end of a line collapses and the browser drops it,
  // taking the caret back into the span; browsers type such a space as a
  // non-breaking one for the same reason.
  const typed = target && target.data !== "" ? text : text.replace(/ $/, "\u00a0");
  if (target) {
    target.insertData(0, typed);
    placeCaret(target, typed.length);
    return;
  }
  const node = document.createTextNode(typed);
  code.after(node);
  placeCaret(node, typed.length);
}

/** A new code span holding text, at the caret, with the caret inside it at the end. */
export function insertCodeAtCaret(editor: HTMLElement, text: string): HTMLElement | null {
  const range = getRangeIn(editor);
  if (!range) return null;
  range.deleteContents();
  const code = document.createElement("code");
  const node = document.createTextNode(text);
  code.appendChild(node);
  range.insertNode(code);
  placeCaret(node, text.length);
  return code;
}

/**
 * The backtick shortcut, run once the closing backtick is in the text: turn
 * "`text`" just before the caret into a code span, caret after it. Returns the
 * span, or null if the text before the caret is not a code span.
 */
export function convertInlineCode(editor: HTMLElement): HTMLElement | null {
  const validated = getValidatedSelection(editor);
  if (!validated) return null;

  const { range } = validated;
  const node = range.startContainer;
  if (node.nodeType !== Node.TEXT_NODE || !range.collapsed) return null;
  if (codeAround(editor, node)) return null;

  const text = (node as Text).data;
  const caret = range.startOffset;
  const match = text.substring(0, caret).match(/`([^`]+)`$/);
  if (!match) return null;

  const start = caret - match[0].length;
  const code = document.createElement("code");
  code.textContent = match[1];
  const before = document.createTextNode(text.substring(0, start));
  const after = document.createTextNode(text.substring(caret));
  const parent = node.parentNode!;
  parent.insertBefore(before, node);
  parent.insertBefore(code, node);
  parent.insertBefore(after, node);
  parent.removeChild(node);
  if (before.data === "") before.remove();

  placeCaret(after, 0);
  return code;
}

export type CodeButtonResult =
  | { kind: "unwrapped" }
  | { kind: "wrapped"; code: HTMLElement }
  | { kind: "armed" }
  | { kind: "none" };

/**
 * The Code button. Inside a code span it takes the span away again; on a
 * selection it wraps it; on a caret it arms the next typed text to start a
 * span -- the caller holds that state -- rather than inserting an empty span
 * held open by a zero-width space, which then ended up in the note.
 */
export function toggleInlineCode(editor: HTMLElement): CodeButtonResult {
  const range = getRangeIn(editor);
  if (!range) return { kind: "none" };

  const existing = codeAround(editor, range.startContainer) ?? codeAround(editor, range.endContainer);
  if (existing) {
    const parent = existing.parentNode!;
    while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
    existing.remove();
    return { kind: "unwrapped" };
  }

  if (range.collapsed) return { kind: "armed" };

  const code = document.createElement("code");
  code.textContent = range.toString();
  range.deleteContents();
  range.insertNode(code);
  placeCaret(code.parentNode!, indexIn(code) + 1);
  return { kind: "wrapped", code };
}
